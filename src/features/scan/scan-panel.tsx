import { createElement, useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { ScreenState } from '@/components/screen-state';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import { parseBarcode, type BarcodeParsed } from '@/domain/barcode';
import { createScanFilter } from '@/domain/scan-filter';
import { lt } from '@/i18n/lt';
import { SPACING } from '@/theme/layout';
import { CameraView, type CameraProps, type CameraStatus } from './camera-view';
import type { Decoder } from './decoder';

/** A code that is usable as a product code: valid digits, and not an in-store / variable-weight code. */
export type GoodCode = Extract<BarcodeParsed, { ok: true }> & { kind: 'product' };

const SLOW_MS = 8000;

const PROBLEM_TEXT = { empty: lt.scan.problem.empty, 'not-digits': lt.scan.problem.notDigits, length: lt.scan.problem.length, 'check-digit': lt.scan.problem.checkDigit } as const;

/**
 * The three ways to give a code: the live camera, a photo of the code, the digits typed by hand. `onCode` gets a checked code.
 * An in-store code (weighed goods) is explained and not passed on. The camera is a prop only so tests can replace it.
 */
export function ScanPanel({ decoder, onCode, Camera = CameraView }: { decoder: Decoder; onCode: (code: GoodCode) => void; Camera?: (props: CameraProps) => React.ReactElement | null }) {
  const [status, setStatus] = useState<CameraStatus>('starting');
  const [canTorch, setCanTorch] = useState(false);
  const [torch, setTorch] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [slow, setSlow] = useState(false);
  const [internal, setInternal] = useState(false);
  const [typed, setTyped] = useState('');
  const [typedError, setTypedError] = useState<string | null>(null);
  const [photo, setPhoto] = useState<{ kind: 'reading' } | { kind: 'none' } | { kind: 'failed' } | null>(null);
  const filter = useRef(createScanFilter());
  const file = useRef<HTMLInputElement | null>(null);
  const done = useRef(false);

  const give = (p: BarcodeParsed): boolean => {
    if (!p.ok) return false;
    if (p.kind !== 'product') {
      setInternal(true);
      return false;
    }
    if (done.current) return true;
    done.current = true;
    onCode(p as GoodCode);
    return true;
  };

  // "Nothing read for a while": suggest what helps. Starts when the camera is live, restarts after every attempt.
  useEffect(() => {
    if (status !== 'live') return;
    const t = setTimeout(() => setSlow(true), SLOW_MS);
    return () => {
      clearTimeout(t);
      setSlow(false);
    };
  }, [status, attempt]);

  const onText = (text: string) => {
    const stable = filter.current.feed(text, Date.now());
    if (stable) give(parseBarcode(stable));
  };

  const onStatus = (s: CameraStatus, extra?: { torch: boolean }) => {
    setStatus(s);
    setCanTorch(!!extra?.torch);
    if (s !== 'live') setTorch(false);
  };

  const readPhoto = async (blob: Blob) => {
    setPhoto({ kind: 'reading' });
    setInternal(false);
    let texts: string[];
    try {
      texts = await decoder.decodeBlob(blob);
    } catch {
      setPhoto({ kind: 'failed' });
      return;
    }
    // a photo is one still picture: the first valid code is enough (no second reading is needed)
    const parsed = texts.map(parseBarcode);
    const good = parsed.find((p) => p.ok && p.kind === 'product');
    if (good) {
      setPhoto(null);
      give(good);
    } else {
      setPhoto(parsed.some((p) => p.ok) ? null : { kind: 'none' });
      if (parsed.some((p) => p.ok && p.kind === 'internal')) setInternal(true);
    }
  };

  const submitTyped = () => {
    setInternal(false);
    const p = parseBarcode(typed);
    if (!p.ok) {
      setTypedError(PROBLEM_TEXT[p.problem]);
      return;
    }
    setTypedError(null);
    give(p);
  };

  const s = lt.scan;
  return (
    <View style={styles.wrap}>
      {status === 'denied' || status === 'unavailable' ? (
        <Card>
          <ScreenState
            kind="empty"
            title={status === 'denied' ? s.deniedTitle : s.unavailableTitle}
            hint={status === 'denied' ? s.deniedHint : s.unavailableHint}
            actionLabel={status === 'denied' ? s.cameraRetry : undefined}
            onAction={
              status === 'denied'
                ? () => {
                    // the camera view is shown again (it was replaced by this card) and starts anew
                    setStatus('starting');
                    setAttempt((n) => n + 1);
                  }
                : undefined
            }
          />
        </Card>
      ) : (
        <>
          <Camera decoder={decoder} onText={onText} onStatus={onStatus} torch={torch} attempt={attempt} />
          <Text tone="textMuted" role="status">
            {status === 'starting' ? s.starting : slow ? s.slowHint : s.cameraHint}
          </Text>
          {canTorch ? <Button label={torch ? s.torchOff : s.torchOn} icon={torch ? 'flashlight' : 'flashlight-outline'} variant="secondary" onPress={() => setTorch((t) => !t)} fullWidth /> : null}
        </>
      )}

      {internal ? (
        <Card>
          <Text variant="h2" role="alert">
            {'⚠ ' + s.internalTitle}
          </Text>
          <Text tone="textMuted">{s.internalHint}</Text>
        </Card>
      ) : null}

      <Button label={s.photoButton} icon="camera-outline" variant="secondary" onPress={() => file.current?.click()} fullWidth />
      {Platform.OS === 'web'
        ? createElement('input', {
            ref: file,
            type: 'file',
            accept: 'image/*',
            capture: 'environment',
            'aria-label': s.photoButton,
            'data-testid': 'barcode-photo',
            style: { display: 'none' },
            onChange: (e: { target: HTMLInputElement }) => {
              const f = e.target.files?.[0];
              e.target.value = ''; // the same photo may be chosen again
              if (f) void readPhoto(f);
            },
          })
        : null}
      {photo?.kind === 'reading' ? <Text tone="textMuted" role="status">{s.photoReading}</Text> : null}
      {photo?.kind === 'none' ? <Text role="alert">{'⚠ ' + s.photoNone}</Text> : null}
      {photo?.kind === 'failed' ? <Text role="alert">{'⚠ ' + s.photoFailed}</Text> : null}

      <TextField
        label={s.manualLabel}
        value={typed}
        onChangeText={(t) => {
          setTyped(t);
          setTypedError(null);
        }}
        placeholder={s.manualPlaceholder}
        inputMode="numeric"
        returnKeyType="search"
        onSubmitEditing={submitTyped}
        maxLength={20}
        error={typedError ?? undefined}
      />
      <Button label={s.manualButton} onPress={submitTyped} fullWidth />
    </View>
  );
}

const styles = StyleSheet.create({ wrap: { gap: SPACING.md } });
