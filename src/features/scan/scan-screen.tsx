import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { BackButton } from '@/components/back-button';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { Screen } from '@/components/screen';
import { ScreenState } from '@/components/screen-state';
import { Text } from '@/components/text';
import { Notice } from '@/components/notice';
import type { OffApi } from '@/data/off-foods';
import { OwnFoodsError, type OwnFoodsApi } from '@/data/own-foods';
import { showBarcode } from '@/domain/barcode';
import type { OwnFood } from '@/domain/own-food';
import { useLoad } from '@/features/diary/use-load';
import { FoodsFailure } from '@/features/foods/foods-failure';
import { ReferenceFoodRow } from '@/features/foods/reference-food-row';
import { lt } from '@/i18n/lt';
import { store } from '@/mock/store';
import { SPACING } from '@/theme/layout';
import type { CameraProps } from './camera-view';
import { zxingDecoder, type Decoder } from './decoder';
import { OffLookup } from './off-lookup';
import { ScanPanel, type GoodCode } from './scan-panel';

type Camera = (props: CameraProps) => React.ReactElement | null;

/**
 * Skenuoti: read a code, then look among the person's own products (foods.barcode). Routes: no parameter = look the code up;
 * `produktui=<id>` = put the code on that product. `valgis` / `diena` are only carried on to the product screen.
 * A code that is not among the person's own products is asked from Open Food Facts (when the app has it) and otherwise can be put on a product or become a new one.
 */
export function ScanScreen({ api, off, decoder = zxingDecoder, Camera }: { api: OwnFoodsApi; off?: OffApi; decoder?: Decoder; Camera?: Camera }) {
  const router = useRouter();
  const params = useLocalSearchParams<{ produktui?: string; valgis?: string; diena?: string }>();
  const target = typeof params.produktui === 'string' ? params.produktui : null;
  const carry = { ...(typeof params.valgis === 'string' ? { valgis: params.valgis } : {}), ...(typeof params.diena === 'string' ? { diena: params.diena } : {}) };
  const [code, setCode] = useState<GoodCode | null>(null);
  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/produktai'));
  const s = lt.scan;

  return (
    <Screen title={s.title} top={<BackButton onPress={goBack} />} bottomSafeArea>
      {code === null ? (
        <ScanPanel decoder={decoder} onCode={setCode} Camera={Camera} />
      ) : target ? (
        <Attach api={api} foodId={target} code={code} carry={{}} onAgain={() => setCode(null)} />
      ) : (
        <Lookup api={api} off={off} code={code} carry={carry} onAgain={() => setCode(null)} />
      )}
    </Screen>
  );
}

function CodeLine({ code }: { code: GoodCode }) {
  return (
    <Text variant="h2" accessibilityLabel={lt.scan.codeLine(code.code)}>
      {showBarcode(code.code)}
    </Text>
  );
}

function Lookup({ api, off, code, carry, onAgain }: { api: OwnFoodsApi; off?: OffApi; code: GoodCode; carry: Record<string, string>; onAgain: () => void }) {
  const router = useRouter();
  const [picking, setPicking] = useState(false);
  const find = useCallback(() => api.findByBarcode(code.code), [api, code.code]);
  const found = useLoad(find, code.code);
  const s = lt.scan;

  if (picking) return <Pick api={api} code={code} carry={carry} onBack={() => setPicking(false)} />;
  return (
    <View style={styles.wrap}>
      <CodeLine code={code} />
      {found.state.kind === 'loading' ? (
        <>
          <ScreenState kind="loading" />
          <Text tone="textMuted" role="status">{s.searching}</Text>
        </>
      ) : null}
      {found.state.kind === 'error' ? (
        <FoodsFailure
          reason={found.state.reason === 'conflict' ? 'failed' : found.state.reason}
          onRetry={found.reload}
          titles={{ offline: s.offlineTitle, auth: s.authTitle, failed: s.failedTitle }}
        />
      ) : null}
      {found.state.kind === 'ready' && found.state.data ? (
        <Card>
          <Text variant="h2">{s.foundTitle}</Text>
          <ReferenceFoodRow food={found.state.data} onOpen={() => router.replace({ pathname: `/produktas/${found.state.kind === 'ready' ? found.state.data?.id : ''}`, params: { ...carry, budas: 'kodas' } })} />
          <Button label={s.open} onPress={() => router.replace({ pathname: `/produktas/${found.state.kind === 'ready' ? found.state.data?.id : ''}`, params: { ...carry, budas: 'kodas' } })} fullWidth />
        </Card>
      ) : null}
      {found.state.kind === 'ready' && !found.state.data && off ? <OffLookup off={off} code={code} carry={carry} onAddToExisting={() => setPicking(true)} /> : null}
      {found.state.kind === 'ready' && !found.state.data && !off ? (
        <Card>
          <Text variant="h2">{s.notFoundTitle}</Text>
          <Text tone="textMuted">{s.notFoundHint}</Text>
          <Button label={s.addToExisting} icon="nuoroda" variant="secondary" onPress={() => setPicking(true)} fullWidth />
          <Button label={s.newWithCode} icon="irasyti" onPress={() => router.replace({ pathname: '/mano-produktas', params: { kodas: code.code, ...carry } })} fullWidth />
        </Card>
      ) : null}
      <Button label={s.again} icon="kodas" variant="secondary" onPress={onAgain} fullWidth />
    </View>
  );
}

/** Choose the product that gets the code. */
function Pick({ api, code, carry, onBack }: { api: OwnFoodsApi; code: GoodCode; carry: Record<string, string>; onBack: () => void }) {
  const [chosen, setChosen] = useState<OwnFood | null>(null);
  const list = useLoad(useCallback(() => api.list(), [api]), 'pick');
  const s = lt.scan;
  if (chosen) return <Attach api={api} foodId={chosen.id} code={code} carry={{ ...carry, budas: 'kodas' }} onAgain={() => setChosen(null)} />;
  return (
    <View style={styles.wrap}>
      <CodeLine code={code} />
      <Text variant="h2">{s.pickTitle}</Text>
      {list.state.kind === 'loading' ? <ScreenState kind="loading" /> : null}
      {list.state.kind === 'error' ? <FoodsFailure reason={list.state.reason === 'conflict' ? 'failed' : list.state.reason} onRetry={list.reload} titles={{ offline: s.offlineTitle, auth: s.authTitle, failed: s.failedTitle }} /> : null}
      {list.state.kind === 'ready' && list.state.data.length === 0 ? <ScreenState kind="empty" title={s.pickEmpty} hint="" /> : null}
      {list.state.kind === 'ready' ? list.state.data.map((f) => <ReferenceFoodRow key={f.id} food={f} onOpen={() => setChosen(f)} />) : null}
      <Button label={lt.common.back} variant="secondary" onPress={onBack} fullWidth />
    </View>
  );
}

type AttachState = { kind: 'saving' } | { kind: 'replace'; name: string; old: string } | { kind: 'taken'; holder: OwnFood | null } | { kind: 'error'; reason: 'offline' | 'auth' | 'failed' };

/** Puts the code on the product, then goes to the product. A code another product already has is explained, never moved silently. */
function Attach({ api, foodId, code, carry, onAgain }: { api: OwnFoodsApi; foodId: string; code: GoodCode; carry: Record<string, string>; onAgain: () => void }) {
  const router = useRouter();
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<AttachState>({ kind: 'saving' });
  // the person has agreed to replace another code on this product
  const [confirmed, setConfirmed] = useState(false);
  const s = lt.scan;
  // what is carried on to the product (a new object on every draw, so it is read from a ref and never restarts the effect)
  const carryRef = useRef(carry);
  useEffect(() => {
    carryRef.current = carry;
  });

  useEffect(() => {
    let alive = true;
    // A product that already has another code is never changed silently: the old and the new code are shown and the person confirms.
    const check = confirmed ? Promise.resolve(null) : api.get(foodId);
    check
      .then((food) => {
        if (!alive) return null;
        const old = food?.own.barcode ?? null;
        if (food && old && old !== code.code) {
          setState({ kind: 'replace', name: food.name, old });
          return null;
        }
        return api.setBarcode(foodId, code.code);
      })
      .then(
      (food) => {
        if (!alive || !food) return;
        store.showNotice({ text: s.attached(food.name) });
        router.replace({ pathname: `/produktas/${food.id}`, params: carryRef.current });
      },
      (e: unknown) => {
        if (!alive) return;
        if (e instanceof OwnFoodsError && e.kind === 'barcode-taken') setState({ kind: 'taken', holder: e.holder });
        else setState({ kind: 'error', reason: e instanceof OwnFoodsError && (e.kind === 'offline' || e.kind === 'auth') ? e.kind : 'failed' });
      },
    );
    return () => {
      alive = false;
    };
  }, [api, foodId, code.code, attempt, confirmed, router, s]);

  return (
    <View style={styles.wrap}>
      <CodeLine code={code} />
      {state.kind === 'saving' ? <ScreenState kind="loading" /> : null}
      {state.kind === 'replace' ? (
        <Card>
          <Notice variant="h2" role="alert">{s.replaceTitle(state.name)}</Notice>
          <Text>{s.replaceOld(showBarcode(state.old))}</Text>
          <Text>{s.replaceNew(showBarcode(code.code))}</Text>
          <Button
            label={s.replaceConfirm}
            onPress={() => {
              setState({ kind: 'saving' });
              setConfirmed(true);
            }}
            fullWidth
          />
          <Button label={s.replaceKeep} variant="secondary" onPress={() => router.replace({ pathname: `/produktas/${foodId}`, params: carry })} fullWidth />
        </Card>
      ) : null}
      {state.kind === 'taken' ? (
        <Card>
          <Notice variant="h2" role="alert">{(state.holder ? s.taken(state.holder.name) : s.takenUnknown)}</Notice>
          {state.holder ? <Button label={s.openHolder} variant="secondary" onPress={() => router.replace({ pathname: `/produktas/${(state.holder as OwnFood).id}` })} fullWidth /> : null}
        </Card>
      ) : null}
      {state.kind === 'error' ? (
        <FoodsFailure
          reason={state.reason}
          onRetry={() => {
            setState({ kind: 'saving' });
            setAttempt((n) => n + 1);
          }}
          titles={{ offline: s.offlineTitle, auth: s.authTitle, failed: s.attachFailed }}
        />
      ) : null}
      {state.kind !== 'saving' ? <Button label={s.again} icon="kodas" variant="secondary" onPress={onAgain} fullWidth /> : null}
    </View>
  );
}

const styles = StyleSheet.create({ wrap: { gap: SPACING.md } });
