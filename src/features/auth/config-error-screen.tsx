import { Screen } from '@/components/screen';
import { Text } from '@/components/text';
import type { ConfigProblem } from '@/config/app-mode';
import { lt } from '@/i18n/lt';

/** Shown instead of the app when the publishing settings are wrong. It never switches to fictional data by itself. */
export function ConfigErrorScreen({ problems }: { problems: ConfigProblem[] }) {
  return (
    <Screen title={lt.config.title}>
      <Text role="alert" tone="textMuted">
        {lt.config.hint}
      </Text>
      {problems.map((p) => (
        <Text key={p.name} variant="bodyStrong">
          {`${lt.config[p.kind]}: ${p.name}`}
        </Text>
      ))}
    </Screen>
  );
}
