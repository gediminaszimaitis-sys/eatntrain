import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';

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
import { chooseFood, type PreviousPayload } from '@/domain/photo';
import { TEXT_MAX, cleanText, linesFromTextResponse, type TextResponse } from '@/domain/text-log';
import { lt } from '@/i18n/lt';
import { useAuth } from '@/features/auth/auth-context';
import { newId, useOpenDay, useToday } from '@/features/diary/describe';
import { giveConsent, hasConsent } from '@/features/photo/consent';
import { isMoneyProblem, ProblemCard, problemText, RETRY, type Problem } from '@/features/photo/live-photo-screen';
import { store } from '@/mock/store';
import { textDraft, resetTextDraft, type TextSession } from './text-draft';
import { newTextSession, TextReview } from './text-review';

type Stage = 'consent' | 'write' | 'sending' | 'review' | 'empty';

/** The words for a problem of a text (the photo texts talk about photos). */
export function textProblem(kind: PhotoErrorKind): { title: string; hint: string } | null {
  const t = lt.text;
  const p = lt.photo;
  switch (kind) {
    case 'cancelled': return { title: p.cancelled, hint: t.cancelledHint };
    case 'timeout': return { title: p.timeoutTitle, hint: t.timeoutHint };
    case 'offline': return { title: p.offlineTitle, hint: t.offlineHint };
    case 'day_limit': return { title: p.dayLimitTitle, hint: t.dayLimitHint };
    case 'month_limit': return { title: p.monthLimitTitle, hint: t.monthLimitHint };
    case 'running': return { title: t.runningTitle, hint: p.runningHint };
    case 'expired': return { title: p.expiredTitle, hint: t.expiredHint };
    case 'refused': return { title: t.refusedTitle, hint: t.refusedHint };
    case 'rejected': return { title: p.rejectedTitle, hint: t.rejectedHint };
    case 'too_large': return { title: t.tooLargeTitle, hint: t.tooLargeHint };
    default: return null;
  }
}

/** "Aprašyti tekstu": consent (once) → text → recognition → review by day and meal → one log_meal per group. */
export function TextScreen({ photo, foods, diary }: { photo: PhotoApi; foods: FoodsApi; diary: DiaryApi }) {
  // A fresh open is ALWAYS empty: the draft is only kept for the trip to the label photo screen and back (`returning`).
  // Resetting is harmless to repeat (React may run an initializer twice).
  useState(() => {
    if (!textDraft.returning) resetTextDraft();
  });
  // Getting focus again (back from the label screen, with or without a saved product): the trip is over.
  useFocusEffect(
    useCallback(() => {
      textDraft.returning = false;
    }, []),
  );
  // Leaving the screen throws the draft away, unless it is only off to the label screen.
  useEffect(
    () => () => {
      if (!textDraft.returning) resetTextDraft();
    },
    [],
  );
  const router = useRouter();
  const auth = useAuth();
  const { valgis, diena } = useLocalSearchParams<{ valgis?: string; diena?: string }>();
  // the link's day and meal are kept in the draft: coming back from the label photo has no link
  const dayParam = typeof diena === 'string' ? diena : textDraft.day ?? undefined;
  const mealParam = typeof valgis === 'string' ? valgis : textDraft.meal ?? undefined;
  const { day } = useOpenDay(dayParam);
  const today = useToday();
  const [opened] = useState(() => defaultMealForHour(localHour(new Date())));
  const meal: MealId = isMealId(mealParam) ? mealParam : opened;
  useEffect(() => {
    textDraft.day = typeof dayParam === 'string' ? dayParam : null;
    textDraft.meal = typeof mealParam === 'string' ? mealParam : null;
  }, [dayParam, mealParam]);

  // coming back from "Nufotografuoti etiketę": the product that was just saved goes to the line that asked
  const [session, setSessionState] = useState<TextSession | null>(() => {
    const s = textDraft.session;
    const made = textDraft.created;
    if (s && made && textDraft.labelLine) {
      const key = textDraft.labelLine;
      const next: TextSession = {
        ...s,
        touched: true,
        lines: s.lines.map((l) => (l.key === key ? { ...chooseFood(l, { id: made.id, name: made.name, source: 'own', basis: made.basis }), day: l.day, meal: l.meal } : l)),
      };
      textDraft.session = next;
      textDraft.created = null;
      textDraft.labelLine = null;
      store.showNotice({ text: lt.text.labelDone(made.name) });
      return next;
    }
    textDraft.created = null;
    textDraft.labelLine = null;
    return s;
  });
  const [response, setResponseState] = useState<TextResponse | null>(textDraft.response);
  const [text, setTextState] = useState(textDraft.text);
  const [requestId, setRequestIdState] = useState(() => textDraft.requestId ?? newId());
  const [sentText, setSentTextState] = useState<string | null>(textDraft.sentText);
  const [stage, setStage] = useState<Stage>(() => (textDraft.session && textDraft.response ? 'review' : hasConsent() ? 'write' : 'consent'));
  const [problem, setProblem] = useState<Problem | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [warnChanged, setWarnChanged] = useState(false);
  // A correction (Patikslinti) is a NEW request with its own id; the same correction on the same lines, sent again after a failure, keeps its id
  const refineId = useRef<{ sig: string; id: string } | null>(null);
  const refine = async (correction: string, previous: PreviousPayload[], signal: AbortSignal): Promise<TextResponse> => {
    if (sentText === null) throw new PhotoError('failed');
    const sig = JSON.stringify([requestId, correction, previous]);
    const id = refineId.current?.sig === sig ? refineId.current.id : newId();
    refineId.current = { sig, id };
    const answer = await photo.recognizeText({ requestId: id, text: sentText, refine: { correction, previous }, signal });
    refineId.current = null;
    return answer;
  };
  const abort = useRef<AbortController | null>(null);
  const sending = useRef(false);
  const sessionRef = useRef<TextSession | null>(session);

  const setSession = (s: TextSession | null) => {
    sessionRef.current = s;
    textDraft.session = s;
    setSessionState(s);
  };
  const setText = (t: string) => {
    textDraft.text = t;
    setTextState(t);
  };
  const setRequestId = (id: string) => {
    textDraft.requestId = id;
    setRequestIdState(id);
  };
  const setSentText = (t: string | null) => {
    textDraft.sentText = t;
    setSentTextState(t);
  };
  const setResponse = (r: TextResponse | null) => {
    textDraft.response = r;
    setResponseState(r);
  };

  useEffect(() => {
    if (stage !== 'sending') return;
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [stage]);
  useEffect(() => () => abort.current?.abort(), []);

  const manualParams = { valgis: meal, ...(day === today ? {} : { diena: day }) };
  const goManual = () => router.replace({ pathname: '/irasyti', params: manualParams });
  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));

  const cleaned = cleanText(text);
  const tooLong = text.replace(/\s+/g, ' ').trim().length > TEXT_MAX;
  const changed = sentText !== null && cleaned !== sentText;
  const hasReview = session !== null && session.requestId === requestId && response !== null;

  const send = async (fresh = false, discard = false) => {
    if (cleaned === null || sending.current) return;
    // the same text was already read: the kept review is the answer, nothing is asked again
    if (!fresh && sentText !== null && cleaned === sentText && hasReview) {
      setProblem(null);
      setStage('review');
      return;
    }
    const newQuestion = fresh || (sentText !== null && cleaned !== sentText);
    if (newQuestion && !discard && sessionRef.current?.touched) {
      setWarnChanged(true);
      return;
    }
    sending.current = true;
    setWarnChanged(false);
    const id = newQuestion ? newId() : requestId;
    if (newQuestion) {
      setRequestId(id);
      setSession(null);
      setResponse(null);
    }
    setSentText(cleaned);
    const ctl = new AbortController();
    abort.current = ctl;
    setProblem(null);
    setSeconds(0);
    setStage('sending');
    try {
      const answer = await photo.recognizeText({ requestId: id, text: cleaned, signal: ctl.signal });
      if (answer.items.length === 0) {
        setStage('empty');
      } else {
        if (sessionRef.current?.requestId !== id) setSession(newTextSession(id, linesFromTextResponse(answer, newId)));
        setResponse(answer);
        setStage('review');
      }
    } catch (e) {
      setProblem({ kind: e instanceof PhotoError ? e.kind : 'failed' });
      setStage('write');
    } finally {
      sending.current = false;
      abort.current = null;
    }
  };

  const startOver = () => {
    resetTextDraft();
    textDraft.day = typeof dayParam === 'string' ? dayParam : null;
    textDraft.meal = typeof mealParam === 'string' ? mealParam : null;
    setTextState('');
    setSentTextState(null);
    setResponseState(null);
    setSessionState(null);
    sessionRef.current = null;
    setRequestIdState(newId());
    textDraft.requestId = null;
    setProblem(null);
    setWarnChanged(false);
    setStage('write');
  };

  if (stage === 'review' && response && session) {
    return (
      <TextReview
        response={response}
        session={session}
        onSession={setSession}
        foods={foods}
        diary={diary}
        defaults={{ day, meal }}
        today={today}
        onBack={() => setStage('write')}
        onDone={resetTextDraft}
        onRefine={sentText !== null ? refine : undefined}
        describeProblem={(kind) => textProblem(kind) ?? problemText({ kind })}
        onLabel={(key) => {
          textDraft.labelLine = key;
          textDraft.created = null;
          textDraft.returning = true;
          router.push({ pathname: '/mano-produktas', params: { nuo: 'etikete', grizti: 'tekstas' } });
        }}
      />
    );
  }

  const showProblem = problem ? (problem.kind === 'prepare' ? null : textProblem(problem.kind)) : null;

  return (
    <Screen title={lt.text.title} top={<BackButton onPress={goBack} />} bottomSafeArea>
      {stage === 'consent' ? (
        <Card>
          <Text variant="h2" role="heading" aria-level={2}>
            {lt.text.consentTitle}
          </Text>
          <Text>{lt.text.consentBody}</Text>
          <Text variant="small" tone="textMuted">
            {lt.text.consentNote}
          </Text>
          <Button
            label={lt.photo.consentYes}
            onPress={() => {
              giveConsent();
              setStage('write');
            }}
            fullWidth
          />
          <Button label={lt.photo.consentNo} variant="secondary" onPress={goBack} fullWidth />
        </Card>
      ) : null}

      {stage === 'write' || stage === 'sending' ? (
        <>
          <Text variant="h2" role="heading" aria-level={2}>
            {lt.text.startTitle}
          </Text>
          <Text tone="textMuted">{lt.text.startHint}</Text>
          <TextField
            label={lt.text.label}
            value={text}
            onChangeText={setText}
            placeholder={lt.text.placeholder}
            multiline
            editable={stage === 'write'}
            error={tooLong ? lt.text.tooLong(TEXT_MAX) : undefined}
          />
          <Text variant="small" tone={tooLong ? 'error' : 'textMuted'} role="status">
            {lt.text.counter(text.replace(/\s+/g, ' ').trim().length, TEXT_MAX)}
          </Text>
        </>
      ) : null}

      {stage === 'sending' ? (
        <Card>
          <Text variant="h2" role="status" aria-live="polite">
            {lt.text.sending}
          </Text>
          <ProgressBar value={seconds} max={PHOTO_WAIT_MS / 1000} label={lt.text.sending} text={lt.photo.sendingHint(seconds)} />
          <Text tone="textMuted">{lt.photo.sendingHint(seconds)}</Text>
          <Button label={lt.common.cancel} variant="secondary" onPress={() => abort.current?.abort()} fullWidth />
        </Card>
      ) : null}

      {stage === 'write' ? (
        <>
          {problem ? (
            showProblem ? (
              <Card>
                {problem.kind === 'cancelled' ? <Text variant="h2" role="alert">{showProblem.title}</Text> : <Notice variant="h2" role="alert">{showProblem.title}</Notice>}
                <Text tone="textMuted">{showProblem.hint}</Text>
              </Card>
            ) : (
              <ProblemCard problem={problem} onManual={goManual} />
            )
          ) : null}
          {warnChanged ? (
            <Card>
              <Text variant="h2" role="alert">
                {lt.text.textChangedTitle}
              </Text>
              <Text>{lt.text.textChangedHint}</Text>
              <Button label={lt.text.textChangedSend} onPress={() => void send(false, true)} fullWidth />
              <Button
                label={lt.text.textChangedKeep}
                variant="secondary"
                onPress={() => {
                  setText(sentText ?? '');
                  setWarnChanged(false);
                }}
                fullWidth
              />
            </Card>
          ) : null}
          {hasReview && !changed && !problem ? <Button label={lt.text.backToReview} onPress={() => setStage('review')} fullWidth /> : null}
          {warnChanged ? null : problem?.kind === 'auth' ? (
            <Button label={lt.photo.authAction} onPress={() => void auth?.signOut()} fullWidth />
          ) : !problem || RETRY.has(problem.kind as PhotoErrorKind) ? (
            <Button
              variant={hasReview && !changed ? 'secondary' : 'primary'}
              label={problem ? (problem.kind === 'cancelled' ? lt.text.send : lt.text.sendAgain) : lt.text.send}
              onPress={() => void send(problem?.kind === 'expired')}
              disabled={cleaned === null}
              fullWidth
            />
          ) : null}
          {cleaned === null && text.trim() === '' ? <Text variant="small" tone="textMuted">{lt.text.empty}</Text> : null}
          {sentText !== null ? <Button label={lt.text.startOver} variant="secondary" onPress={startOver} fullWidth /> : null}
          {isMoneyProblem(problem) ? null : <Button label={lt.text.manual} variant="secondary" onPress={goManual} fullWidth />}
        </>
      ) : null}

      {stage === 'empty' ? (
        <Card>
          <ScreenState kind="empty" title={lt.text.noFoodTitle} hint={lt.text.noFoodHint} actionLabel={lt.text.editText} onAction={() => setStage('write')} />
          <Button label={lt.text.manual} variant="secondary" onPress={goManual} fullWidth />
        </Card>
      ) : null}
    </Screen>
  );
}
