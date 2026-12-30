// /dizainas: the design preview of style B. Shows colours (with their contrast), fonts, the type scale, shapes, all icons in both line-end variants
// and every component in its states, in the phone's theme or in the other one. Nothing here is saved.
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Text as RNText, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ICON_NAMES, Icon } from '@/components/icon';
import { DayHeaderPreview } from '@/features/design/day-header-preview';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Button, IconButton } from '@/components/button';
import { Card } from '@/components/card';
import { MacroBar } from '@/components/ui/macro-bar';
import { MacroChip } from '@/components/ui/macro-chip';
import { NutritionTable } from '@/components/ui/nutrition-table';
import { ProgressRing } from '@/components/ui/progress-ring';
import { SegmentedControl } from '@/components/segmented-control';
import { Tag } from '@/components/tag';
import { Notice } from '@/components/notice';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import { Toast } from '@/components/toast';
import { lt } from '@/i18n/lt';
import type { ThemeName } from '@/theme/tokens';
import { contrastPairs, pairRatio } from '@/theme/pairs';
import { HAIR, RADII, SPACE } from '@/theme/shapes';
import { ThemeOverrideContext, useTokens } from '@/theme/theme-override';
import { FONT, TYPE, type TypeVariant } from '@/theme/typography';
import { useCustomFonts } from '@/theme/use-font-gate';

type ThemeChoice = 'phone' | ThemeName;

const RING_SIZES = [176, 140] as const;
const RING_CASES = [
  { key: 'zero', value: 0, goal: 2000 },
  { key: 'part', value: 1450, goal: 2000 },
  { key: 'exact', value: 2000, goal: 2000 },
  { key: 'over7', value: 2135, goal: 2000 },
  { key: 'over125', value: 4500, goal: 2000 },
  { key: 'huge', value: 12345, goal: 2000 },
  { key: 'nogoal', value: 1450, goal: null },
] as const;

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text variant="h2" role="heading" aria-level={2}>
        {title}
      </Text>
      {hint ? (
        <Text variant="small" tone="textMuted">
          {hint}
        </Text>
      ) : null}
      {children}
    </View>
  );
}

function Colors() {
  const t = useTokens();
  const pairs = contrastPairs(t);
  const swatches: [string, string][] = [
    ...(Object.entries(t.color) as [string, string][]).map(([k, v]): [string, string] => [k, v]),
    ...(['protein', 'fat', 'carbs'] as const).flatMap((k): [string, string][] => [[`${k}.fill`, t.macro[k].fill], [`${k}.text`, t.macro[k].text]]),
    ...(['verified', 'estimated', 'unclear', 'error'] as const).flatMap((k): [string, string][] => [[`${k}.text`, t.state[k].text], [`${k}.bg`, t.state[k].bg]]),
  ];
  return (
    <View style={styles.gap}>
      <View style={styles.swatches}>
        {swatches.map(([name, hex]) => (
          <View key={name} style={styles.swatch}>
            <View style={[styles.chipBox, { backgroundColor: hex, borderColor: t.color.lineStrong }]} />
            <Text variant="micro" numberOfLines={1}>{name}</Text>
            <Text variant="micro" tone="textMuted">{hex}</Text>
          </View>
        ))}
      </View>
      <View style={styles.gap} testID="contrast-list">
        {pairs.map((p) => {
          const ratio = pairRatio(p);
          const ok = ratio >= p.min;
          return (
            <View key={p.label} style={styles.pairRow}>
              <View style={[styles.pairSample, { backgroundColor: p.bg, borderColor: t.color.lineStrong }]}>
                <RNText style={{ color: p.fg, fontWeight: '700' }}>Aa</RNText>
              </View>
              <Text variant="small" style={styles.flex}>{p.label}</Text>
              <Text variant="number">{`${ratio.toFixed(1).replace('.', ',')} : 1`}</Text>
              <Icon name={ok ? 'patikrinta' : 'klaida'} size={16} color={ok ? t.state.verified.text : t.state.error.text} />
              <Text variant="smallStrong">{ok ? lt.design.pass : lt.design.fail}</Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

function Fonts() {
  const custom = useCustomFonts();
  const t = useTokens();
  const sample = (key: keyof typeof FONT, label: string) => (
    <View key={key} style={styles.fontBox}>
      <Text variant="micro" tone="textMuted">{`${label} (${FONT[key]})`}</Text>
      <RNText testID={`font-${key}`} style={[styles.fontSample, custom ? { fontFamily: FONT[key] } : null, { fontSize: key === 'mono' ? 16 : 18, color: t.color.text }]}>
        {lt.design.sample}
      </RNText>
    </View>
  );
  return (
    <View style={styles.gap}>
      {sample('heading', lt.design.fontHeading)}
      {sample('body', 'Inter 400')}
      {sample('bodyMedium', 'Inter 500')}
      {sample('bodySemi', 'Inter 600')}
      {sample('bodyBold', 'Inter 700')}
      {sample('mono', lt.design.fontMono)}
      <Text variant="body">{lt.design.quotes}</Text>
    </View>
  );
}

function Scale() {
  return (
    <View style={styles.gap}>
      {(Object.keys(TYPE) as TypeVariant[]).map((v) => (
        <View key={v} style={styles.gap}>
          <Text variant="micro" tone="textMuted">{`${v} · ${TYPE[v].size}/${TYPE[v].lineHeight}`}</Text>
          <Text variant={v}>{v === 'big' || v === 'numberLarge' || v === 'number' || v === 'numberStrong' ? '1 450' : 'Ąžuolas čiulba'}</Text>
        </View>
      ))}
    </View>
  );
}

function Shapes() {
  const t = useTokens();
  return (
    <View style={styles.gap}>
      <View style={styles.rowWrap}>
        {Object.entries(RADII).map(([k, r]) => (
          <View key={k} style={styles.swatch}>
            <View style={[styles.shapeBox, { borderRadius: r, borderColor: t.color.lineStrong, backgroundColor: t.color.surface }]} />
            <Text variant="micro">{`${k} ${r}`}</Text>
          </View>
        ))}
      </View>
      <View style={styles.rowWrap}>
        {Object.entries(SPACE).map(([k, v]) => (
          <View key={k} style={styles.swatch}>
            <View style={{ width: v, height: 16, backgroundColor: t.color.primary }} />
            <Text variant="micro">{`${k} ${v}`}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

function Icons() {
  const t = useTokens();
  return (
    <View style={styles.gap} testID="icon-table">
      <View style={styles.iconRow}>
        <Text variant="micro" tone="textMuted" style={styles.iconName}> </Text>
      </View>
      {ICON_NAMES.map((name) => (
        <View key={name} style={styles.iconRow}>
          <Text variant="micro" style={styles.iconName}>{name}</Text>
          <View style={[styles.iconGroup, styles.iconSizes]}>
            {[16, 20, 24].map((size) => (
              <Icon key={size} name={name} size={size} color={t.color.text} />
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}

function Components() {
  const t = useTokens();
  const [pick, setPick] = useState('150');
  const [part, setPart] = useState('all');
  const [name, setName] = useState('');
  const [sheet, setSheet] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [sheetText, setSheetText] = useState('');
  return (
    <View style={styles.gap}>
      <Text variant="bodyStrong">{lt.design.buttons}</Text>
      <Button label={lt.design.buttonPrimary} onPress={() => undefined} fullWidth />
      <Button label={lt.design.buttonPrimary} icon="irasyti" onPress={() => undefined} fullWidth />
      <Button label={lt.design.buttonSecondary} variant="secondary" onPress={() => undefined} fullWidth />
      <Button label={lt.design.buttonSoft} variant="soft" onPress={() => undefined} fullWidth />
      <Button label={lt.design.buttonText} variant="text" onPress={() => undefined} fullWidth />
      <Button label={lt.design.buttonDisabled} disabled onPress={() => undefined} fullWidth />
      <Button label={lt.design.buttonLoading} loading onPress={() => undefined} fullWidth />

      <Text variant="bodyStrong">{lt.design.iconButtons}</Text>
      <View style={styles.rowWrap}>
        <IconButton icon="uzdaryti" label={lt.design.iconButtonLabel} variant="plain" onPress={() => undefined} />
        <IconButton icon="taisyti" label={lt.units.g} variant="outlined" onPress={() => undefined} />
        <IconButton icon="istrinti" label={lt.profile.signOut} variant="outlined" disabled onPress={() => undefined} />
      </View>

      <Text variant="bodyStrong">{lt.design.tags}</Text>
      <View style={styles.rowWrap}>
        <Tag status="verified" />
        <Tag status="estimated" />
        <Tag status="unclear" />
        <Tag status="error" />
      </View>
      <View style={styles.rowWrap}>
        <Tag label={lt.own.tag} icon="profilis" />
        <Tag label={lt.recipes.tag} icon="receptas" />
        <Tag label={lt.off.tag} icon="pasaulis" />
      </View>

      <Text variant="bodyStrong">{lt.design.chips}</Text>
      <View style={styles.rowWrap}>
        <MacroChip macro="protein" value="120 g" />
        <MacroChip macro="fat" value="60 g" />
        <MacroChip macro="carbs" value="210 g" />
      </View>

      <Text variant="bodyStrong">{lt.design.segmented}</Text>
      <SegmentedControl semantics="radio" label={lt.design.segmentedLabel} value={part} onChange={setPart} options={[{ value: 'all', label: 'Viską' }, { value: '3', label: '¾' }, { value: '2', label: '½' }, { value: '1', label: '¼' }]} />
      <SegmentedControl semantics="radio" label={lt.design.segmentedLabel} value={pick} onChange={setPick} options={[{ value: '50', label: '50 g' }, { value: '100', label: '100 g' }, { value: '150', label: '150 g' }, { value: '200', label: '200 g' }]} />

      <Text variant="bodyStrong">{lt.design.textFields}</Text>
      <TextField label={lt.design.fieldLabel} value={name} onChangeText={setName} placeholder={lt.design.fieldPlaceholder} />
      <TextField label={lt.design.fieldLabel} value="" onChangeText={() => undefined} error={lt.design.fieldError} />

      <Text variant="bodyStrong">{lt.design.notices}</Text>
      <Notice tone="ok">{lt.design.noticeOk}</Notice>
      <Notice tone="unclear">{lt.design.noticeUnclear}</Notice>
      <Notice tone="error" role="alert">{lt.design.noticeError}</Notice>
      <Notice>{lt.design.noticeText}</Notice>

      <Text variant="bodyStrong">{lt.design.ring}</Text>
      {RING_SIZES.map((size) => (
        <View key={size} style={styles.gap}>
          <Text variant="micro" tone="textMuted">{lt.design.ringSize(size)}</Text>
          <View style={styles.ringGrid}>
            {RING_CASES.map((c, i) => (
              <View key={c.key} style={styles.ringCell}>
                <Text variant="micro" tone="textMuted" style={styles.center}>{lt.design.ringCases[i]}</Text>
                <ProgressRing value={c.value} goal={c.goal} unit={lt.units.kcal} size={size} testID={`ring-${size}-${c.key}`} />
              </View>
            ))}
          </View>
        </View>
      ))}

      <Text variant="bodyStrong">{lt.design.bars}</Text>
      <Card>
        <MacroBar protein={{ value: 80, goal: 120 }} fat={{ value: 45, goal: 60 }} carbs={{ value: 190, goal: 210 }} />
      </Card>

      <Text variant="bodyStrong">{lt.design.table}</Text>
      <NutritionTable columns={[lt.design.tableColumns[0], lt.design.tableColumns[1]]} rows={lt.design.tableRows.map(([label, value]) => ({ label, value }))} total={{ label: lt.ui.total, value: lt.design.tableTotal }} />

      <Text variant="bodyStrong">{lt.design.sheet}</Text>
      <Button label={lt.design.sheetOpen} variant="secondary" onPress={() => setSheet(true)} fullWidth />
      <Text variant="bodyStrong">{lt.design.toast}</Text>
      <Button label={lt.design.toastShow} variant="secondary" onPress={() => setToast(lt.design.toastText)} fullWidth />

      <BottomSheet visible={sheet} onClose={() => setSheet(false)} title={lt.design.sheetTitle}>
        <Text>{lt.design.sheetBody}</Text>
        <TextField label={lt.design.fieldLabel} value={sheetText} onChangeText={setSheetText} />
        <Button label={lt.common.save} onPress={() => setSheet(false)} fullWidth />
      </BottomSheet>
      <View style={{ height: 1, backgroundColor: t.color.line }} />
      <Toast message={toast === null ? null : { text: toast, onUndo: () => setToast(lt.design.toastUndone) }} onDismiss={() => setToast(null)} bottom={SPACE.xl} />
    </View>
  );
}

function Page({ onChoice, choice }: { onChoice: (c: ThemeChoice) => void; choice: ThemeChoice }) {
  const t = useTokens();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  return (
    <View testID="design-root" style={[styles.root, { backgroundColor: t.color.bg, paddingTop: insets.top }]}>
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: SPACE.xxl + insets.bottom }]} keyboardShouldPersistTaps="handled">
        <View style={styles.top}>
          <IconButton variant="plain" icon="atgal" label={lt.design.back} onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
        </View>
        <Text variant="h1" role="heading" aria-level={1}>{lt.design.title}</Text>
        <Text tone="textMuted">{lt.design.intro}</Text>
        <SegmentedControl
          semantics="radio"
          label={lt.design.themeLabel}
          value={choice}
          onChange={onChoice}
          options={[{ value: 'phone', label: lt.design.themePhone }, { value: 'light', label: lt.design.themeLight }, { value: 'dark', label: lt.design.themeDark }]}
        />
        <Section title={lt.design.colors} hint={lt.design.colorsHint}><Colors /></Section>
        <Section title={lt.design.fonts}><Fonts /></Section>
        <Section title={lt.design.scale}><Scale /></Section>
        <Section title={lt.design.shapes}><Shapes /></Section>
        <Section title={lt.design.icons} hint={lt.design.iconsHint}><Icons /></Section>
        <Section title={lt.design.components}><Components /></Section>
        <Section title={lt.dayHeader.section} hint={lt.dayHeader.sectionHint}><DayHeaderPreview /></Section>
      </ScrollView>
    </View>
  );
}

export function DesignScreen() {
  const [choice, setChoice] = useState<ThemeChoice>('phone');
  return (
    <ThemeOverrideContext.Provider value={choice === 'phone' ? null : choice}>
      <Page choice={choice} onChoice={setChoice} />
    </ThemeOverrideContext.Provider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { padding: SPACE.lg, gap: SPACE.xl },
  top: { flexDirection: 'row' },
  section: { gap: SPACE.md },
  gap: { gap: SPACE.md },
  flex: { flex: 1 },
  center: { alignItems: 'center' },
  ringGrid: { gap: SPACE.lg, alignItems: 'center' },
  ringCell: { gap: SPACE.xs, alignItems: 'center' },
  rowWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.md, alignItems: 'center' },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.md },
  swatch: { width: 100, gap: HAIR },
  chipBox: { height: 36, borderRadius: RADII.tag, borderWidth: 1 },
  shapeBox: { width: 56, height: 56, borderWidth: 1.5 },
  pairRow: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm },
  pairSample: { width: 36, height: 28, borderRadius: RADII.tag, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  fontBox: { gap: HAIR },
  fontSample: { lineHeight: 26 },
  iconRow: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm },
  iconName: { width: 82 },
  iconGroup: { flex: 1 },
  iconSizes: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md },
});
