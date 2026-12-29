import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { ScreenState } from '@/components/screen-state';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import { Notice } from '@/components/notice';
import { parseBarcode, type BarcodeParsed } from '@/domain/barcode';
import { createScanFilter } from '@/domain/scan-filter';
import { lt } from '@/i18n/lt';

import { pickPhoto } from '@/features/photo/prepare-image';
import { CameraView, type CameraProps, type CameraStatus } from './camera-view';
import type { Decoder } from './decoder';
import { SPACE } from '@/theme/shapes';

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
    const stable = filter.current.feed(text);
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

  const takePhoto = async () => {
    const f = await pickPhoto('camera');
    if (f) await readPhoto(f);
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
      {status === 'denied' || status === 'unavailable' || status === 'failed' || status === 'stopped' ? (
        <Card>
          <ScreenState
            kind="empty"
            icon="klaida"
            title={{ denied: s.deniedTitle, unavailable: s.unavailableTitle, failed: s.readerFailedTitle, stopped: s.stoppedTitle }[status]}
            hint={{ denied: s.deniedHint, unavailable: s.unavailableHint, failed: s.readerFailedHint, stopped: s.stoppedHint }[status]}
            actionLabel={status === 'denied' ? s.cameraRetry : status === 'failed' || status === 'stopped' ? s.cameraRetryShort : undefined}
            onAction={
              status === 'unavailable'
                ? undefined
                : () => {
                    // the camera view is shown again (it was replaced by this card) and starts anew
                    setStatus('starting');
                    setAttempt((n) => n + 1);
                  }
            }
          />
        </Card>
      ) : (
        <>
          <Camera decoder={decoder} onText={onText} onStatus={onStatus} torch={torch} attempt={attempt} />
          <Text tone="textMuted" role="status">
            {status === 'starting' ? s.starting : slow ? s.slowHint : s.cameraHint}
          </Text>
          {canTorch ? <Button label={torch ? s.torchOff : s.torchOn} icon="zibintuvelis" variant="secondary" onPress={() => setTorch((t) => !t)} fullWidth /> : null}
        </>
      )}

      {internal ? (
        <Card>
          <Notice variant="h2" role="alert">
            {s.internalTitle}
          </Notice>
          <Text tone="textMuted">{s.internalHint}</Text>
        </Card>
      ) : null}

      <Button label={s.photoButton} icon="nuotrauka" variant="secondary" onPress={() => void takePhoto()} fullWidth />
      {photo?.kind === 'reading' ? <Text tone="textMuted" role="status">{s.photoReading}</Text> : null}
      {photo?.kind === 'none' ? <Notice role="alert">{s.photoNone}</Notice> : null}
      {photo?.kind === 'failed' ? <Notice role="alert">{s.photoFailed}</Notice> : null}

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

const styles = StyleSheet.create({ wrap: { gap: SPACE.lg } });
