import { Ionicons } from '@expo/vector-icons';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { Screen } from '@/components/screen';
import { Snackbar, type SnackbarMessage } from '@/components/snackbar';
import { Text } from '@/components/text';
import { useAuth } from '@/features/auth/auth-context';
import { HealthImportCard } from '@/features/profile/health-import-card';
import { ExportCard } from '@/features/profile/export-card';
import { GoalCalcCard } from '@/features/profile/goal-calc-card';
import { GoalsCard } from '@/features/profile/goals-card';
import { UsageCard } from '@/features/profile/usage-card';
import { formatGrams, formatKcal, formatNumber } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { TARGETS } from '@/mock/day';
import { SketchGate } from '@/sketch/sketch-gate';
import { useRouter } from 'expo-router';
import { useSketch } from '@/sketch/use-sketch';
import { SPACING } from '@/theme/layout';
import { useTheme } from '@/theme/use-theme';

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.flex}>{label}</Text>
      <Text variant="strong">{value}</Text>
    </View>
  );
}

export default function ProfileScreen() {
  const { colors } = useTheme();
  const sketch = useSketch();
  const router = useRouter();
  const auth = useAuth(); // null in the sketch build
  const email = auth?.state.status === 'signedIn' ? auth.state.email : null;
  const [snack, setSnack] = useState<SnackbarMessage | null>(null);
  const dismiss = useCallback(() => setSnack(null), []);
  const notice = () => setSnack({ text: lt.sketch.notice });
  const [signOutFailed, setSignOutFailed] = useState(false);
  // a confirmed calculation changes the goal: the manual card above loads it again
  const [goalsVersion, setGoalsVersion] = useState(0);
  const signOut = async () => {
    setSignOutFailed(!(await auth?.signOut()));
  };

  return (
    <SketchGate title={lt.profile.title} state={sketch.state} onRetry={sketch.clear}>
      <Screen title={lt.profile.title} sampleData={!auth} overlay={<Snackbar message={snack} onDismiss={dismiss} />}>
        {auth ? (
          <Card>
            <Text variant="h2" role="heading" aria-level={2}>{lt.auth.account}</Text>
            <Text>{email ? `${lt.auth.signedInAs}: ${email}` : lt.auth.signedInAs}</Text>
            <Button label={lt.profile.signOut} variant="secondary" icon="log-out-outline" onPress={signOut} />
            {signOutFailed ? (
              <Text tone="danger" role="alert">
                {'⚠ ' + lt.auth.signOutFailed}
              </Text>
            ) : null}
          </Card>
        ) : null}

        {auth ? null : (
        <Card>
          <Text variant="h2" role="heading" aria-level={2}>{lt.profile.about}</Text>
          <Row label={lt.profile.height} value={`${formatNumber(182)} ${lt.units.cm}`} />
          <Row label={lt.profile.birthYear} value="1990" />
          <Row label={lt.profile.sex} value="vyras" />
          <Row label={lt.profile.activity} value="vidutinis" />
        </Card>
        )}

        {auth ? <GoalsCard key={goalsVersion} /> : null}
        {auth ? <GoalCalcCard onSaved={() => setGoalsVersion((v) => v + 1)} /> : null}
        {auth ? <UsageCard /> : null}
        {auth ? <HealthImportCard /> : null}
        {auth ? <ExportCard /> : null}

        {auth ? null : (
        <Card>
          <Text variant="h2" role="heading" aria-level={2}>{lt.profile.goals}</Text>
          <Row label={lt.day.calories} value={formatKcal(TARGETS.kcal)} />
          <Row label={lt.day.protein} value={formatGrams(TARGETS.protein)} />
          <Row label={lt.day.fat} value={formatGrams(TARGETS.fat)} />
          <Row label={lt.day.carbs} value={formatGrams(TARGETS.carbs)} />
          <Text variant="caption" tone="textMuted">{lt.profile.goalsHint}</Text>
        </Card>
        )}

        {auth ? null : (
        <Card>
          <Text variant="h2" role="heading" aria-level={2}>{lt.profile.connections}</Text>
          <View style={styles.row}>
            <Ionicons name="close-circle-outline" size={22} color={colors.textMuted} />
            <Text variant="strong" style={styles.flex}>{`${lt.profile.claude}: ${lt.profile.notConnected}`}</Text>
          </View>
          <Button label={lt.profile.connect} variant="secondary" icon="link-outline" onPress={notice} />
        </Card>
        )}

        <Card>
          <Text variant="h2" role="heading" aria-level={2}>{lt.profile.data}</Text>
          <Row label={lt.profile.language} value={lt.profile.languageValue} />
          <Row label={lt.profile.theme} value={lt.profile.themeValue} />
          {auth ? null : <Button label={lt.profile.export} variant="secondary" icon="download-outline" onPress={notice} />}
          {auth ? null : <Button label={lt.profile.signOut} variant="secondary" icon="log-out-outline" onPress={notice} />}
        </Card>
        {auth ? null : <Text variant="caption" tone="textMuted">{lt.sketch.fictional}</Text>}
        <Pressable accessibilityRole="link" onPress={() => router.push('/dizainas')} style={styles.designLink}>
          <Text variant="caption" tone="textMuted" style={styles.underline}>{lt.design.link}</Text>
        </Pressable>
      </Screen>
    </SketchGate>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, minHeight: 32 },
  flex: { flex: 1 },
  designLink: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  underline: { textDecorationLine: 'underline' },
});
