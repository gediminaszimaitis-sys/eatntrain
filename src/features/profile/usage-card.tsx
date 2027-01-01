import { useCallback } from 'react';

import { Card } from '@/components/card';
import { ScreenState } from '@/components/screen-state';
import { Text } from '@/components/text';
import { firstOfMonth } from '@/domain/ai-usage';
import { lt } from '@/i18n/lt';
import { useToday } from '@/features/diary/describe';
import { useLoad, useRefreshOnFocus } from '@/features/diary/use-load';
import { useAccountApis } from './account-context';

const MONTHS = ['sausis', 'vasaris', 'kovas', 'balandis', 'gegužė', 'birželis', 'liepa', 'rugpjūtis', 'rugsėjis', 'spalis', 'lapkritis', 'gruodis'];
/** US dollars with the digits that matter: a photo costs about a cent or two. */
export const usd = (v: number): string => `$${v.toFixed(v > 0 && v < 1 ? 3 : 2).replace('.', ',')}`;

/** Profilis: this month's photos, name translations and what they cost, from the person's own ai_usage rows (failed calls that cost are included). */
export function UsageCard() {
  const apis = useAccountApis();
  const today = useToday();
  const month = firstOfMonth(today);
  const fetchUsage = useCallback(() => (apis ? apis.usage.month(month) : Promise.resolve(null)), [apis, month]);
  const { state: load, reload } = useLoad(fetchUsage, month, { keepOnReload: true });
  useRefreshOnFocus(reload); // the tab stays open: coming back shows photos taken meanwhile
  if (!apis) return null;
  const usage = load.kind === 'ready' ? load.data : null;
  const translations = usage?.translations || 0; // tolerant: an older answer without the figure

  return (
    <Card>
      <Text variant="h2" role="heading" aria-level={2}>
        {lt.aiUsage.title}
      </Text>
      <Text variant="smallStrong" tone="textMuted">
        {lt.aiUsage.month(MONTHS[Number(month.slice(5, 7)) - 1])}
      </Text>
      {load.kind === 'loading' ? <ScreenState kind="loading" /> : null}
      {load.kind === 'error' ? <ScreenState kind="error" onRetry={reload} /> : null}
      {usage ? (
        usage.photos === 0 && translations === 0 && usage.failed === 0 ? (
          <Text tone="textMuted">{lt.aiUsage.none}</Text>
        ) : (
          <>
            <Text variant="bodyStrong">{lt.aiUsage.photos(usage.photos)}</Text>
            {translations > 0 ? (
              <>
                <Text variant="bodyStrong">{lt.aiUsage.translations(translations)}</Text>
                <Text variant="small" tone="textMuted">{lt.aiUsage.translationsHint}</Text>
              </>
            ) : null}
            <Text variant="bodyStrong">{lt.aiUsage.cost(`${usage.costUnknown > 0 ? '≥ ' : ''}${usd(usage.costUsd)}`)}</Text>
            {usage.failed > 0 ? <Text tone="textMuted">{lt.aiUsage.failedLine(usage.failed, usage.failedCostUsd > 0 ? usd(usage.failedCostUsd) : '')}</Text> : null}
            {usage.costUnknown > 0 ? <Text tone="unclear">{lt.aiUsage.costUnknown(usage.costUnknown)}</Text> : null}
          </>
        )
      ) : null}
      <Text variant="small" tone="textMuted">
        {lt.aiUsage.hint}
      </Text>
    </Card>
  );
}
