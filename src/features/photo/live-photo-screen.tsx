import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';

import { BackButton } from '@/components/back-button';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { ProgressBar } from '@/components/progress-bar';
import { Screen } from '@/components/screen';
import { ScreenState } from '@/components/screen-state';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import { Notice } from '@/components/notice';
import type { DiaryApi } from '@/data/diary';
import type { FoodsApi } from '@/data/foods';
import { PHOTO_WAIT_MS, PhotoError, type PhotoApi, type PhotoErrorKind } from '@/data/photo';
import { localHour } from '@/domain/dates';
import { defaultMealForHour, isMealId, type MealId } from '@/domain/meals';
import type { PhotoResponse, PreviousPayload } from '@/domain/photo';
import { lt } from '@/i18n/lt';
import { useAuth } from '@/features/auth/auth-context';
import { newId, useOpenDay, useToday } from '@/features/diary/describe';

import { giveConsent, hasConsent } from './consent';
import { newSession, PhotoReview, type ReviewSession } from './photo-review';
import { pickPhoto, prepareImage, PrepareError, type PreparedImage, type PrepareErrorKind } from './prepare-image';
import { RADII, SPACE } from '@/theme/shapes';

export type Problem = { kind: PhotoErrorKind } | { kind: 'prepare'; why: PrepareErrorKind };
type Stage = 'consent' | 'start' | 'preparing' | 'ready' | 'sending' | 'review' | 'empty';

const NOTE_MAX = 300;

/** The title and hint for each way the recognition can end without a result. */
export function problemText(p: Problem): { title: string; hint: string } {
  const t = lt.photo;
  if (p.kind === 'prepare') {
    return p.why === 'too_big'
      ? { title: t.prepareTooBig, hint: t.prepareTooBigHint }
      : p.why === 'unsupported'
        ? { title: t.prepareUnsupported, hint: t.prepareUnsupportedHint }
        : { title: t.prepareUnreadable, hint: t.prepareUnreadableHint };
  }
  switch (p.kind) {
    case 'not_configured': return { title: t.notConfiguredTitle, hint: t.notConfiguredHint };
    case 'no_credit': return { title: t.noCreditTitle, hint: t.noCreditHint };
    case 'day_limit': return { title: t.dayLimitTitle, hint: t.dayLimitHint };
    case 'month_limit': return { title: t.monthLimitTitle, hint: t.monthLimitHint };
    case 'busy': return { title: t.busyTitle, hint: t.busyHint };
    case 'running': return { title: t.runningTitle, hint: t.runningHint };
    case 'expired': return { title: t.expiredTitle, hint: t.expiredHint };
    case 'timeout': return { title: t.timeoutTitle, hint: t.timeoutHint };
    case 'offline': return { title: t.offlineTitle, hint: t.offlineHint };
    case 'refused': return { title: t.refusedTitle, hint: t.refusedHint };
    case 'bad_answer': return { title: t.badAnswerTitle, hint: t.badAnswerHint };
    case 'rejected': return { title: t.rejectedTitle, hint: t.rejectedHint };
    case 'too_large': return { title: t.tooLargeTitle, hint: t.tooLargeHint };
    case 'auth': return { title: t.authTitle, hint: t.authHint };
    case 'cancelled': return { title: t.cancelled, hint: t.cancelledHint };
    default: return { title: t.failedTitle, hint: t.failedHint };
  }
}

/** Kinds where the same photo may be sent again (same request id). The rest need another photo, or the hand. */
export const RETRY: ReadonlySet<PhotoErrorKind> = new Set(['offline', 'timeout', 'busy', 'running', 'failed', 'bad_answer', 'cancelled', 'expired']);

/**
 * "Fotografuoti": consent (once) → camera or gallery + optional note → sent for recognition (with progress and "Atšaukti")
 * → review → one log_meal. The photo and the note stay on the screen until the meal is logged or the person leaves, so a
 * lost connection never loses them; "Bandyti dar kartą" sends them again with the SAME request id (no second paid call).
 * A new photo always gets a new request id.
 */
export function LivePhotoScreen({ photo, foods, diary }: { photo: PhotoApi; foods: FoodsApi; diary: DiaryApi }) {
  const router = useRouter();
  const auth = useAuth();
  const { valgis, diena } = useLocalSearchParams<{ valgis?: string; diena?: string }>();
  const { day } = useOpenDay(diena);
  const today = useToday();
  const [opened] = useState(() => defaultMealForHour(localHour(new Date())));
  const [meal, setMeal] = useState<MealId>(isMealId(valgis) ? valgis : opened);

  const [stage, setStage] = useState<Stage>(() => (hasConsent() ? 'start' : 'consent'));
  const [note, setNote] = useState('');
  const [image, setImage] = useState<PreparedImage | null>(null);
  const [requestId, setRequestId] = useState(() => newId());
  const [problem, setProblem] = useState<Problem | null>(null);
  const [response, setResponse] = useState<PhotoResponse | null>(null);
  const [seconds, setSeconds] = useState(0);
  const abort = useRef<AbortController | null>(null);
  const sending = useRef(false);
  // The review of THIS photo (its lines with every correction, and the meal's batch id) and the note that went with the last request.
  // (state for what is drawn, a ref beside it for what the async handlers must read fresh)
  const sessionRef = useRef<ReviewSession | null>(null);
  const [session, setSessionState] = useState<ReviewSession | null>(null);
  const sentNoteRef = useRef<string | null>(null);
  const [sentNote, setSentNoteState] = useState<string | null>(null);
  const setSession = (s: ReviewSession | null) => {
    sessionRef.current = s;
    setSessionState(s);
  };
  const setSentNote = (n: string | null) => {
    sentNoteRef.current = n;
    setSentNoteState(n);
  };
  const [warnNote, setWarnNote] = useState(false);
  // A correction (Patikslinti) is a NEW request with its own id; the same correction on the same lines, sent again after a failure, keeps its id
  const refineId = useRef<{ sig: string; id: string } | null>(null);
  const refine = async (correction: string, previous: PreviousPayload[], signal: AbortSignal): Promise<PhotoResponse> => {
    if (!image) throw new PhotoError('failed');
    const sig = JSON.stringify([requestId, correction, previous]);
    const id = refineId.current?.sig === sig ? refineId.current.id : newId();
    refineId.current = { sig, id };
    const answer = await photo.recognize({ requestId: id, imageBase64: image.base64, mediaType: image.mediaType, note: sentNoteRef.current || null, refine: { correction, previous }, signal });
    refineId.current = null;
    return answer;
  };

  useEffect(() => {
    if (stage !== 'sending') return;
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [stage]);
  // leaving the screen stops a request that is still waiting
  useEffect(() => () => abort.current?.abort(), []);

  const manualParams = { ...(meal ? { valgis: meal } : {}), ...(day === today ? {} : { diena: day }) };
  const goManual = () => router.replace({ pathname: '/irasyti', params: manualParams });
  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));

  const choose = async (source: 'camera' | 'gallery') => {
    const file = await pickPhoto(source);
    if (!file) return;
    setStage('preparing');
    setProblem(null);
    try {
      const prepared = await prepareImage(file);
      setImage(prepared);
      setRequestId(newId()); // a new photo is a new request
      setSession(null);
      setSentNote(null);
      setResponse(null);
      setWarnNote(false);
      setStage('ready');
    } catch (e) {
      setImage(null);
      setProblem({ kind: 'prepare', why: e instanceof PrepareError ? e.kind : 'unreadable' });
      setStage('start');
    }
  };

  const noteChanged = sentNote !== null && note.trim() !== sentNote;
  const hasReview = session !== null && session.requestId === requestId && response !== null;

  const send = async (fresh = false, discard = false) => {
    if (!image || sending.current) return; // a second tap while waiting sends nothing
    // the photo was already recognised and the note is the same: the kept review is the answer, nothing is asked again
    if (!fresh && sentNoteRef.current !== null && note.trim() === sentNoteRef.current && sessionRef.current?.requestId === requestId && response !== null) {
      setProblem(null);
      setStage('review');
      return;
    }
    // another note = another question: a new request id (the old one would hand back the old answer)
    const newQuestion = fresh || (sentNoteRef.current !== null && note.trim() !== sentNoteRef.current);
    if (newQuestion && !discard && sessionRef.current?.touched) {
      setWarnNote(true); // the corrections would go: say so first
      return;
    }
    sending.current = true;
    setWarnNote(false);
    const id = newQuestion ? newId() : requestId;
    if (newQuestion) {
      setRequestId(id);
      setSession(null);
      setResponse(null);
    }
    setSentNote(note.trim());
    const ctl = new AbortController();
    abort.current = ctl;
    setProblem(null);
    setSeconds(0);
    setStage('sending');
    try {
      const answer = await photo.recognize({ requestId: id, imageBase64: image.base64, mediaType: image.mediaType, note: note.trim() || null, signal: ctl.signal });
      if (answer.items.length === 0) {
        setStage('empty');
      } else {
        // the same request id always gives the same answer: keep the review (lines, batch id) that already exists for it
        if (sessionRef.current?.requestId !== id) setSession(newSession(id, answer));
        setResponse(answer);
        setStage('review');
      }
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
    setResponse(null);
    setRequestId(newId());
    setSession(null);
    setSentNote(null);
    setWarnNote(false);
    setStage('start');
  };

  if (stage === 'review' && response && session) {
    return (
      <PhotoReview
        response={response}
        session={session}
        onSession={setSession}
        foods={foods}
        diary={diary}
        day={day}
        today={today}
        meal={meal}
        onMealChange={setMeal}
        onBack={() => setStage('ready')}
        onRefine={image ? refine : undefined}
        describeProblem={(kind) => problemText({ kind })}
      />
    );
  }

  return (
    <Screen title={lt.photo.title} top={<BackButton onPress={goBack} />} bottomSafeArea>
      {stage === 'consent' ? (
        <Card>
          <Text variant="h2" role="heading" aria-level={2}>
            {lt.photo.consentTitle}
          </Text>
          <Text>{lt.photo.consentBody}</Text>
          <Text variant="small" tone="textMuted">
            {lt.photo.consentNote}
          </Text>
          <Button
            label={lt.photo.consentYes}
            onPress={() => {
              giveConsent();
              setStage('start');
            }}
            fullWidth
          />
          <Button label={lt.photo.consentNo} variant="secondary" onPress={goBack} fullWidth />
        </Card>
      ) : null}

      {stage === 'start' || stage === 'preparing' ? (
        <>
          <Text variant="h2" role="heading" aria-level={2}>
            {lt.photo.startTitle}
          </Text>
          <Text tone="textMuted">{lt.photo.startHint}</Text>
          <TextField label={lt.photo.noteLabel} value={note} onChangeText={(t) => setNote(t.slice(0, NOTE_MAX))} placeholder={lt.photo.notePlaceholder} maxLength={NOTE_MAX} multiline />
          <Text variant="small" tone="textMuted">
            {lt.photo.noteHint}
          </Text>
          {stage === 'preparing' ? (
            <ScreenState kind="loading" />
          ) : (
            <>
              {problem ? <ProblemCard problem={problem} onManual={goManual} /> : null}
              <Button label={lt.photo.take} icon="nuotrauka" onPress={() => void choose('camera')} fullWidth />
              <Button label={lt.photo.gallery} icon="nuotraukos" variant="secondary" onPress={() => void choose('gallery')} fullWidth />
            </>
          )}
          {isMoneyProblem(problem) ? null : <Button label={lt.photo.manual} variant="secondary" onPress={goManual} fullWidth />}
        </>
      ) : null}

      {(stage === 'ready' || stage === 'sending') && image ? (
        <>
          <Image source={{ uri: image.dataUrl }} accessibilityLabel={lt.photo.previewLabel} style={styles.preview} resizeMode="contain" />
          <TextField label={lt.photo.noteLabel} value={note} onChangeText={(t) => setNote(t.slice(0, NOTE_MAX))} placeholder={lt.photo.notePlaceholder} maxLength={NOTE_MAX} multiline editable={stage === 'ready'} />
        </>
      ) : null}

      {stage === 'sending' ? (
        <Card>
          <Text variant="h2" role="status" aria-live="polite">
            {lt.photo.sending}
          </Text>
          <ProgressBar value={seconds} max={PHOTO_WAIT_MS / 1000} label={lt.photo.sending} text={lt.photo.sendingHint(seconds)} />
          <Text tone="textMuted">{lt.photo.sendingHint(seconds)}</Text>
          <Button label={lt.common.cancel} variant="secondary" onPress={() => abort.current?.abort()} fullWidth />
        </Card>
      ) : null}

      {stage === 'ready' && image ? (
        <>
          {problem ? <ProblemCard problem={problem} onManual={goManual} /> : null}
          {warnNote ? (
            <Card>
              <Text variant="h2" role="alert">
                {lt.photo.noteChangedTitle}
              </Text>
              <Text>{lt.photo.noteChangedHint}</Text>
              <Button label={lt.photo.noteChangedSend} onPress={() => void send(false, true)} fullWidth />
              <Button
                label={lt.photo.noteChangedKeep}
                variant="secondary"
                onPress={() => {
                  setNote(sentNote ?? '');
                  setWarnNote(false);
                }}
                fullWidth
              />
            </Card>
          ) : null}
          {hasReview && !noteChanged && !problem ? <Button label={lt.photo.backToReview} onPress={() => setStage('review')} fullWidth /> : null}
          {warnNote ? null : problem?.kind === 'auth' ? (
            <Button label={lt.photo.authAction} onPress={() => void auth?.signOut()} fullWidth />
          ) : !problem || RETRY.has(problem.kind as PhotoErrorKind) ? (
            <Button
              variant={hasReview && !noteChanged ? 'secondary' : 'primary'}
              label={problem ? (problem.kind === 'cancelled' ? lt.photo.send : lt.photo.sendAgain) : lt.photo.send}
              onPress={() => void send(problem?.kind === 'expired')}
              fullWidth
            />
          ) : null}
          <Button label={lt.photo.otherPhoto} variant="secondary" onPress={otherPhoto} fullWidth />
          {isMoneyProblem(problem) ? null : <Button label={lt.photo.manual} variant="secondary" onPress={goManual} fullWidth />}
        </>
      ) : null}

      {stage === 'empty' ? (
        <Card>
          <ScreenState kind="empty" title={lt.photo.noFoodTitle} hint={lt.photo.noFoodHint} actionLabel={lt.photo.otherPhoto} onAction={otherPhoto} />
          <Button label={lt.photo.manual} variant="secondary" onPress={goManual} fullWidth />
        </Card>
      ) : null}
    </Screen>
  );
}

/** The AI is out of money (no_credit): the card itself offers the way on, "Įrašyti ranka" (daily / monthly limits are our own usage counts, not money, and keep their own words). */
export const isMoneyProblem = (problem: Problem | null): boolean => problem?.kind === 'no_credit';

export function ProblemCard({ problem, onManual }: { problem: Problem; onManual?: () => void }) {
  const text = problemText(problem);
  return (
    <Card>
      <View accessibilityRole="alert" style={styles.problem}>
        {problem.kind === 'cancelled' ? <Text variant="h2">{text.title}</Text> : <Notice variant="h2">{text.title}</Notice>}
        <Text tone="textMuted">{text.hint}</Text>
        {onManual && isMoneyProblem(problem) ? <Button label={lt.photo.manual} onPress={onManual} fullWidth /> : null}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  preview: { width: '100%', height: 220, borderRadius: RADII.card },
  problem: { gap: SPACE.xs },
});
