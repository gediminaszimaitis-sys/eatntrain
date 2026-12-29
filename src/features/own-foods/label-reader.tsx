import { useEffect, useRef, useState } from 'react';
import { Image, StyleSheet } from 'react-native';

import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { ProgressBar } from '@/components/progress-bar';
import { ScreenState } from '@/components/screen-state';
import { Text } from '@/components/text';
import { PHOTO_WAIT_MS, PhotoError, type PhotoApi, type PhotoErrorKind } from '@/data/photo';
import type { LabelResult } from '@/domain/own-food';
import { lt } from '@/i18n/lt';
import { newId } from '@/features/diary/describe';
import { giveConsent, hasConsent } from '@/features/photo/consent';
import { ProblemCard, RETRY, type Problem } from '@/features/photo/live-photo-screen';
import { pickPhoto, prepareLabelImage, PrepareError, type PreparedImage } from '@/features/photo/prepare-image';
import { RADII } from '@/theme/shapes';

type Stage = 'consent' | 'start' | 'preparing' | 'ready' | 'sending' | 'none';

/**
 * A photo of a nutrition label -> the printed numbers. Same care as the plate photo: consent first, the picture is shrunk
 * (bigger than a plate: small print) and its EXIF/place removed, the same request id is kept for a retry (no second paid call),
 * "Atšaukti" while waiting. Nothing is saved here: the numbers go to the form for the person to check.
 */
export function LabelReader({ photo, onRead, onHand, onBack }: { photo: PhotoApi; onRead: (label: LabelResult, dropped: number) => void; onHand: () => void; onBack: () => void }) {
  const [stage, setStage] = useState<Stage>(() => (hasConsent() ? 'start' : 'consent'));
  const [image, setImage] = useState<PreparedImage | null>(null);
  const [requestId, setRequestId] = useState(() => newId());
  const [problem, setProblem] = useState<Problem | null>(null);
  const [seconds, setSeconds] = useState(0);
  const abort = useRef<AbortController | null>(null);
  const sending = useRef(false);
  const o = lt.own;

  useEffect(() => {
    if (stage !== 'sending') return;
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [stage]);
  useEffect(() => () => abort.current?.abort(), []);

  const choose = async (source: 'camera' | 'gallery') => {
    const file = await pickPhoto(source);
    if (!file) return;
    setStage('preparing');
    setProblem(null);
    try {
      setImage(await prepareLabelImage(file));
      setRequestId(newId()); // a new photo is a new request
      setStage('ready');
    } catch (e) {
      setImage(null);
      setProblem({ kind: 'prepare', why: e instanceof PrepareError ? e.kind : 'unreadable' });
      setStage('start');
    }
  };

  const send = async () => {
    if (!image || sending.current) return;
    sending.current = true;
    const ctl = new AbortController();
    abort.current = ctl;
    setProblem(null);
    setSeconds(0);
    setStage('sending');
    try {
      const { label, dropped } = await photo.readLabel({ requestId, imageBase64: image.base64, mediaType: image.mediaType, signal: ctl.signal });
      if (label.variants.length === 0) setStage('none');
      else onRead(label, dropped);
    } catch (e) {
      setProblem({ kind: e instanceof PhotoError ? e.kind : 'failed' });
      setStage('ready');
    } finally {
      sending.current = false;
      abort.current = null;
    }
  };

  const otherPhoto = () => {
    setImage(null);
    setProblem(null);
    setRequestId(newId());
    setStage('start');
  };

  return (
    <>
      {stage === 'consent' ? (
        <Card>
          <Text variant="h2" role="heading" aria-level={2}>
            {lt.photo.consentTitle}
          </Text>
          <Text>{lt.photo.consentBody}</Text>
          <Text variant="small" tone="textMuted">
            {lt.photo.consentNote}
          </Text>
          <Button label={lt.photo.consentYes} onPress={() => { giveConsent(); setStage('start'); }} fullWidth />
          <Button label={lt.photo.consentNo} variant="secondary" onPress={onBack} fullWidth />
        </Card>
      ) : null}

      {stage === 'start' || stage === 'preparing' ? (
        <>
          <Text variant="h2" role="heading" aria-level={2}>
            {o.labelStartTitle}
          </Text>
          <Text tone="textMuted">{o.labelStartHint}</Text>
          {stage === 'preparing' ? (
            <ScreenState kind="loading" />
          ) : (
            <>
              {problem ? <ProblemCard problem={problem} /> : null}
              <Button label={o.labelTake} icon="nuotrauka" onPress={() => void choose('camera')} fullWidth />
              <Button label={o.labelGallery} icon="nuotraukos" variant="secondary" onPress={() => void choose('gallery')} fullWidth />
            </>
          )}
          <Button label={o.handInstead} variant="secondary" onPress={onHand} fullWidth />
        </>
      ) : null}

      {(stage === 'ready' || stage === 'sending') && image ? <Image source={{ uri: image.dataUrl }} accessibilityLabel={lt.photo.previewLabel} style={styles.preview} resizeMode="contain" /> : null}

      {stage === 'sending' ? (
        <Card>
          <Text variant="h2" role="status" aria-live="polite">
            {o.reading}
          </Text>
          <ProgressBar value={seconds} max={PHOTO_WAIT_MS / 1000} label={o.reading} text={o.readingHint(seconds)} />
          <Text tone="textMuted">{o.readingHint(seconds)}</Text>
          <Button label={lt.common.cancel} variant="secondary" onPress={() => abort.current?.abort()} fullWidth />
        </Card>
      ) : null}

      {stage === 'ready' && image ? (
        <>
          {problem ? <ProblemCard problem={problem} /> : null}
          {!problem || RETRY.has(problem.kind as PhotoErrorKind) ? <Button label={problem ? o.tryAgain : lt.photo.send} onPress={() => void send()} fullWidth /> : null}
          <Button label={o.otherPhoto} variant="secondary" onPress={otherPhoto} fullWidth />
          <Button label={o.handInstead} variant="secondary" onPress={onHand} fullWidth />
        </>
      ) : null}

      {stage === 'none' ? (
        <Card>
          <ScreenState kind="empty" title={o.labelNone} hint={o.labelNoneHint} actionLabel={o.otherPhoto} onAction={otherPhoto} />
          <Button label={o.handInstead} variant="secondary" onPress={onHand} fullWidth />
        </Card>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({ preview: { width: '100%', height: 220, borderRadius: RADII.card } });
