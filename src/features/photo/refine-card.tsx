import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { ProgressBar } from '@/components/progress-bar';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import { Notice } from '@/components/notice';
import { PHOTO_WAIT_MS, PhotoError, type PhotoErrorKind } from '@/data/photo';
import { CORRECTION_MAX, cleanCorrection } from '@/domain/photo';
import { lt } from '@/i18n/lt';
import { SPACING } from '@/theme/layout';

type Props = {
  /** Sends the correction; resolves when the review has taken the new answer, throws PhotoError when it failed (the review is then unchanged). */
  onRefine: (correction: string, signal: AbortSignal) => Promise<void>;
  /** Lines the person changed by hand: they stay as they are. */
  keptCount: number;
  /** The words for a failure (the photo and the text screens have their own). */
  describe: (kind: PhotoErrorKind) => { title: string; hint: string };
};

/** "Patikslinti": a text box and a button under the review. A failure leaves the review as it was and says why. */
export function RefineCard({ onRefine, keptCount, describe }: Props) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [failure, setFailure] = useState<PhotoErrorKind | null>(null);
  const [done, setDone] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const sending = useRef(false);
  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [busy]);

  const cleaned = cleanCorrection(text);
  const length = text.replace(/\s+/g, ' ').trim().length;
  const tooLong = length > CORRECTION_MAX;

  const send = async () => {
    if (cleaned === null || sending.current) return; // a second tap while waiting sends nothing
    sending.current = true;
    const ctl = new AbortController();
    abort.current = ctl;
    setBusy(true);
    setSeconds(0);
    setFailure(null);
    setDone(false);
    try {
      await onRefine(cleaned, ctl.signal);
      setText('');
      setDone(true);
    } catch (e) {
      setFailure(e instanceof PhotoError ? e.kind : 'failed');
    } finally {
      sending.current = false;
      abort.current = null;
      setBusy(false);
    }
  };

  const problem = failure ? describe(failure) : null;
  return (
    <Card>
      <Text variant="h2" role="heading" aria-level={2}>
        {lt.refine.title}
      </Text>
      <Text tone="textMuted">{lt.refine.hint}</Text>
      {keptCount > 0 ? <Text variant="caption" tone="textMuted">{lt.refine.kept(keptCount)}</Text> : null}
      <TextField
        label={lt.refine.label}
        value={text}
        onChangeText={setText}
        placeholder={lt.refine.placeholder}
        multiline
        editable={!busy}
        error={tooLong ? lt.refine.tooLong(CORRECTION_MAX) : undefined}
      />
      <Text variant="caption" tone={tooLong ? 'danger' : 'textMuted'}>{lt.refine.counter(length, CORRECTION_MAX)}</Text>
      <Text variant="caption" tone="textMuted">{lt.refine.cost}</Text>
      {busy ? (
        <View style={styles.gap}>
          <Text variant="strong" role="status" aria-live="polite">{lt.refine.working}</Text>
          <ProgressBar value={seconds} max={PHOTO_WAIT_MS / 1000} label={lt.refine.working} text={lt.refine.workingHint(seconds)} />
          <Text variant="caption" tone="textMuted">{lt.refine.workingHint(seconds)}</Text>
          <Button label={lt.common.cancel} variant="secondary" onPress={() => abort.current?.abort()} fullWidth />
        </View>
      ) : (
        <Button label={lt.refine.button} onPress={() => void send()} disabled={cleaned === null} fullWidth />
      )}
      {problem ? (
        <View accessibilityRole="alert" style={styles.gap}>
          <Notice variant="strong" tone="danger">{problem.title}</Notice>
          <Text tone="textMuted">{problem.hint}</Text>
          <Text variant="caption" tone="textMuted">{lt.refine.failed}</Text>
        </View>
      ) : null}
      {done && !busy && !problem ? <Text variant="strong" role="status">{lt.refine.done}</Text> : null}
    </Card>
  );
}

const styles = StyleSheet.create({ gap: { gap: SPACING.xs } });
