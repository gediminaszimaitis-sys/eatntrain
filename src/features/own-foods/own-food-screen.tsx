import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';

import { BackButton } from '@/components/back-button';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { Screen } from '@/components/screen';
import { ScreenState } from '@/components/screen-state';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import type { DiaryApi } from '@/data/diary';
import type { DiaryEntry } from '@/domain/diary';
import type { OwnFoodInput, OwnFoodsApi } from '@/data/own-foods';
import type { PhotoApi } from '@/data/photo';
import { emptyText, textFromFood, type FormText, type LabelResult, type LabelVariant, type OwnFood } from '@/domain/own-food';
import { productCode, showBarcode } from '@/domain/barcode';
import { parseDecimal } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { newId } from '@/features/diary/describe';
import { useLoad } from '@/features/diary/use-load';
import { FoodsFailure } from '@/features/foods/foods-failure';
import { store } from '@/mock/store';
import { LabelReader } from './label-reader';
import { OwnFoodForm } from './own-food-form';
import { toFormDraft, type FormDraft } from './provenance';

type Step =
  | { k: 'choose' }
  | { k: 'label' }
  | { k: 'variants'; label: LabelResult; dropped: number }
  | { k: 'density'; label: LabelResult; variants: LabelVariant[]; dropped: number }
  | { k: 'form'; drafts: FormDraft[]; index: number; banner: string | null };

const round1 = (n: number) => String(Math.round(n * 10) / 10).replace('.', ',');

const shortText = (v: unknown): string => (typeof v === 'string' ? Array.from(v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim()).slice(0, 200).join('') : '');

const blankDraft = (prefill: Prefill = { name: '', brand: '' }): FormDraft => ({ saveId: newId(), start: { name: prefill.name, brand: prefill.brand, text: emptyText(), origin: 'manual', form: null, tick: false }, notes: [], upper: [], converted: [] });

/** The values of a whole entry as "per 100 g" text, or null when the entry's grams are not known. */
function textFromEntry(e: { grams: number | null; kcal: number | null; protein: number | null; fat: number | null; carbs: number | null; fiber: number | null; sugar: number | null; satFat: number | null; salt: number | null }): FormText | null {
  if (!e.grams || e.grams <= 0) return null;
  const per = (v: number | null) => (v === null ? '' : String(Math.round(((v * 100) / (e.grams as number)) * 1000) / 1000).replace('.', ','));
  const t = emptyText();
  t.kcal = e.kcal === null ? '' : round1((e.kcal * 100) / e.grams);
  t.protein = per(e.protein); t.fat = per(e.fat); t.carbs = per(e.carbs); t.fiber = per(e.fiber);
  t.sugar = per(e.sugar); t.satFat = per(e.satFat); t.salt = per(e.salt);
  return t;
}

/**
 * Add, change or save an own product. Routes: no parameter = choose a way; `nuo=etikete|ranka`; `id` = change; `irasas` = make a
 * product from a diary entry that has none ("Neaišku").
 */
export function OwnFoodScreen({ api, diary, photo }: { api: OwnFoodsApi; diary: DiaryApi | null; photo: PhotoApi | null }) {
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string; irasas?: string; nuo?: string; kodas?: string; vardas?: string; gamintojas?: string; valgis?: string; diena?: string }>();
  const id = typeof params.id === 'string' ? params.id : null;
  const entryId = typeof params.irasas === 'string' ? params.irasas : null;

  const load = useCallback(async () => {
    const [all, one, entry] = await Promise.all([api.list(), id ? api.get(id) : Promise.resolve(null), entryId && diary ? diary.entry(entryId) : Promise.resolve(null)]);
    return { all, one, entry };
  }, [api, diary, id, entryId]);
  const loaded = useLoad(load, `${id}|${entryId}`);

  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/produktai'));
  const o = lt.own;
  const back = <BackButton onPress={goBack} />;
  const title = id ? o.editTitle : entryId ? o.fromEntryTitle : o.addTitle;

  if (loaded.state.kind === 'loading') {
    return (
      <Screen title={title} top={back} bottomSafeArea>
        <ScreenState kind="loading" />
      </Screen>
    );
  }
  if (loaded.state.kind === 'error') {
    return (
      <Screen title={title} top={back} bottomSafeArea>
        <FoodsFailure reason={loaded.state.reason === 'conflict' ? 'failed' : loaded.state.reason} onRetry={loaded.reload} titles={{ offline: lt.foods.search.offlineTitle, auth: lt.foods.search.authTitle, failed: o.loadFailed }} />
      </Screen>
    );
  }
  const { all, one, entry } = loaded.state.data;
  if ((id && (!one || one.own.deleted)) || (!id && entryId && !entry)) {
    return (
      <Screen title={title} top={back} bottomSafeArea>
        <ScreenState kind="empty" title={o.notFoundTitle} hint={o.notFoundHint} actionLabel={lt.foods.title} onAction={goBack} />
      </Screen>
    );
  }
  return <OwnFoodFlow api={api} photo={photo} all={all} one={one} entry={entry} id={id} entryId={entryId} nuo={params.nuo} code={productCode(params.kodas)} prefill={{ name: shortText(params.vardas), brand: shortText(params.gamintojas) }} carry={{ ...(typeof params.valgis === 'string' ? { valgis: params.valgis } : {}), ...(typeof params.diena === 'string' ? { diena: params.diena } : {}) }} title={title} goBack={goBack} />;
}

/** Name and maker that are written in the form in advance (from an Open Food Facts product that has no usable numbers). Never numbers. */
type Prefill = { name: string; brand: string };

type FlowProps = { api: OwnFoodsApi; photo: PhotoApi | null; all: OwnFood[]; one: OwnFood | null; entry: DiaryEntry | null; id: string | null; entryId: string | null; nuo: string | undefined; code: string | null; prefill: Prefill; carry: Record<string, string>; title: string; goBack: () => void };

function OwnFoodFlow({ api, photo, all, one, entry, id, entryId, nuo, code, prefill, carry, title, goBack }: FlowProps) {
  const router = useRouter();
  const o = lt.own;
  const back = <BackButton onPress={goBack} />;
  const [density, setDensity] = useState('');
  const [densityError, setDensityError] = useState(false);
  // the step the link asks for, made once (its product id must not change on every draw)
  const [step, setStep] = useState<Step>(() => {
    if (id && one) return { k: 'form', index: 0, banner: null, drafts: [{ saveId: one.id, start: { name: one.name, brand: one.own.brand ?? '', text: textFromFood(one), origin: one.own.origin ?? 'manual', form: one.own.form, tick: one.own.verified }, notes: [], upper: [], converted: [] }] };
    if (entryId && entry) {
      const text = textFromEntry(entry);
      return { k: 'form', index: 0, banner: text ? o.entryGuessNote : o.entryNoValues, drafts: [{ saveId: newId(), start: { name: entry.name, brand: '', text: text ?? emptyText(), origin: 'ai_guess', form: null, tick: false }, notes: [], upper: [], converted: [] }] };
    }
    if (nuo === 'ranka') return { k: 'form', drafts: [blankDraft(prefill)], index: 0, banner: null };
    if (nuo === 'etikete' && photo) return { k: 'label' };
    return { k: 'choose' };
  });
  const current = step;

  const finish = (food: OwnFood, text: string) => {
    store.showNotice({ text });
    // Meal and day (and "found by code") go on to the product, so the entry is still written for the same meal, as method 'barcode'.
    router.replace({ pathname: '/produktas/[id]', params: { id: food.id, ...carry, ...(code ? { budas: 'kodas' } : {}) } });
  };

  // ---- label steps -----------------------------------------------------------------------------------------
  const openForms = (variants: LabelVariant[], label: LabelResult, dropped: number, g100ml: number | null): boolean => {
    const drafts: FormDraft[] = [];
    for (const v of variants) {
      const r = toFormDraft(v, label, g100ml, newId());
      if (r.status === 'needs-density') {
        setStep({ k: 'density', label, variants, dropped });
        return false;
      }
      // a name or maker the label did not give is the one that was known already (never a number)
      if (r.status === 'ok') drafts.push({ ...r.draft, start: { ...r.draft.start, name: r.draft.start.name || prefill.name, brand: r.draft.start.brand || prefill.brand } });
    }
    if (drafts.length === 0) {
      setStep({ k: 'choose' });
      return false;
    }
    setStep({ k: 'form', drafts, index: 0, banner: dropped > 0 ? o.labelDropped : null });
    return true;
  };
  const onRead = (label: LabelResult, dropped: number) => {
    if (label.variants.length > 1) setStep({ k: 'variants', label, dropped });
    else openForms(label.variants, label, dropped, null);
  };

  const onSave = async (draft: FormDraft, drafts: FormDraft[], index: number, input: OwnFoodInput, updateId: string | null, useCode: boolean) => {
    // A code that came from the scanner goes with the first product (a label with a dry and a prepared table makes two products and
    // a code belongs to one product only). It also goes to an existing product that was chosen instead of a new one ("Atnaujinti
    // esamą"); the form has already asked when that product has another code.
    const withCode = code && useCode && !id && index === 0 ? { ...input, barcode: code } : input;
    const food = updateId ? await api.update(updateId, withCode) : await api.create(draft.saveId, withCode);
    if (index + 1 < drafts.length) {
      store.showNotice({ text: o.saved(food.name) });
      setStep({ k: 'form', drafts, index: index + 1, banner: null });
      return;
    }
    finish(food, drafts.length > 1 ? o.savedTwo : o.saved(food.name));
  };

  if (current.k === 'form') {
    const { drafts, index } = current;
    const draft = drafts[index];
    if (!draft) return null;
    const step2 = drafts.length > 1 ? o.bothStep(index + 1, drafts.length, draft.start.form ? o.form[draft.start.form] : '') : null;
    return (
      <OwnFoodForm
        key={draft.saveId}
        title={step2 ?? title}
        start={draft.start}
        notes={draft.notes}
        upper={draft.upper}
        converted={draft.converted}
        existing={all}
        editing={id ? one : null}
        allowGuessOrigin={draft.start.origin === 'ai_guess'}
        banner={current.banner ?? (code && !id && index === 0 ? lt.scan.willSaveCode(showBarcode(code)) + (prefill.name ? ' ' + lt.scan.prefillHint : '') : null)}
        unsaved={!id && draft.start.origin !== 'manual'}
        scannedCode={code && !id && index === 0 ? code : null}
        onSave={(input, updateId, useCode) => onSave(draft, drafts, index, input, updateId, useCode)}
        onBack={goBack}
      />
    );
  }

  return (
    <Screen title={title} top={back} bottomSafeArea>
      {current.k === 'choose' ? (
        <>
          <Text tone="textMuted">{o.addHint}</Text>
          {photo ? (
            <Card>
              <Text variant="h2">{o.pathLabel}</Text>
              <Text tone="textMuted">{o.pathLabelHint}</Text>
              <Button label={o.pathLabel} icon="camera-outline" onPress={() => setStep({ k: 'label' })} fullWidth />
            </Card>
          ) : null}
          <Card>
            <Text variant="h2">{o.pathHand}</Text>
            <Text tone="textMuted">{o.pathHandHint}</Text>
            <Button label={o.pathHand} icon="create-outline" variant={photo ? 'secondary' : 'primary'} onPress={() => setStep({ k: 'form', drafts: [blankDraft(prefill)], index: 0, banner: null })} fullWidth />
          </Card>
        </>
      ) : null}

      {current.k === 'label' && photo ? (
        <LabelReader photo={photo} onRead={onRead} onHand={() => setStep({ k: 'form', drafts: [blankDraft(prefill)], index: 0, banner: null })} onBack={goBack} />
      ) : null}

      {current.k === 'variants' ? (
        <Card>
          <Text variant="h2" role="heading" aria-level={2}>
            {o.variantTitle}
          </Text>
          <Text>{o.variantHint}</Text>
          {(['dry', 'prepared'] as const).map((f) => {
            const v = (current as Extract<Step, { k: 'variants' }>).label.variants.find((x) => x.form === f);
            const cur = current as Extract<Step, { k: 'variants' }>;
            return v ? <Button key={f} label={f === 'dry' ? o.variantDry : o.variantPrepared} variant="secondary" onPress={() => openForms([v], cur.label, cur.dropped, null)} fullWidth /> : null;
          })}
          {(() => {
            const cur = current as Extract<Step, { k: 'variants' }>;
            const named = cur.label.variants.filter((x) => x.form !== 'as_sold');
            const chosen = named.length >= 2 ? named : cur.label.variants;
            return <Button label={o.variantBoth} onPress={() => openForms(chosen, cur.label, cur.dropped, null)} fullWidth />;
          })()}
        </Card>
      ) : null}

      {current.k === 'density' ? (
        <Card>
          <Text variant="h2" role="heading" aria-level={2}>
            {o.densityTitle}
          </Text>
          <Text>{o.densityHint}</Text>
          <TextField
            label={o.densityLabel}
            value={density}
            onChangeText={(t) => { setDensity(t); setDensityError(false); }}
            inputMode="decimal"
            error={densityError ? o.densityInvalid : undefined}
          />
          <Button
            label={o.densityApply}
            onPress={() => {
              const g = parseDecimal(density);
              const cur = current as Extract<Step, { k: 'density' }>;
              if (g === null || !(g >= 10 && g <= 300)) {
                setDensityError(true);
                return;
              }
              openForms(cur.variants, cur.label, cur.dropped, g);
            }}
            fullWidth
          />
          <Button label={o.handInstead} variant="secondary" onPress={() => setStep({ k: 'form', drafts: [blankDraft(prefill)], index: 0, banner: null })} fullWidth />
        </Card>
      ) : null}
    </Screen>
  );
}
