import { useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { ScreenState } from '@/components/screen-state';
import { Text } from '@/components/text';
import { Notice } from '@/components/notice';
import type { ExportErrorKind, ExportProgress } from '@/data/export';
import { COPY_TABLES, copyFileName, totalRows, type CopyCounts, type CopyTable } from '@/domain/json-copy';
import { formatNumber } from '@/i18n/format';
import { lt } from '@/i18n/lt';

import { useAccountApis } from './account-context';
import { downloadTextFile } from './download-file';
import { SPACE } from '@/theme/shapes';

type State =
  | { kind: 'idle' }
  | { kind: 'working'; progress: ExportProgress | null }
  | { kind: 'done'; file: string; counts: CopyCounts; skipped: CopyTable[] }
  | { kind: 'error'; reason: ExportErrorKind | 'download' };

const errorText = (reason: ExportErrorKind | 'download') =>
  reason === 'offline' ? lt.exportCopy.errOffline : reason === 'auth' ? lt.exportCopy.errAuth : reason === 'download' ? lt.exportCopy.errDownload : lt.exportCopy.errFailed;

/**
 * Profilis: "Atsisiųsti visus duomenis". Reads the person's own rows, builds ONE json file (the format of docs/KOPIJA-RANKA.md) and
 * lets the browser download it. A file is only handed over when EVERY table was read in full; one export runs at a time.
 */
export function ExportCard({ download = downloadTextFile }: { download?: (name: string, text: string) => boolean }) {
  const apis = useAccountApis();
  const [state, setState] = useState<State>({ kind: 'idle' });
  const running = useRef(false);
  if (!apis) return null;

  const start = async () => {
    if (running.current) return;
    running.current = true;
    setState({ kind: 'working', progress: null });
    try {
      const { json, counts, skipped } = await apis.export.build((progress) => setState({ kind: 'working', progress }));
      const file = copyFileName(new Date());
      if (!download(file, json)) setState({ kind: 'error', reason: 'download' });
      else setState({ kind: 'done', file, counts, skipped });
    } catch (e) {
      const kind = (e as { kind?: unknown } | null)?.kind;
      setState({ kind: 'error', reason: kind === 'offline' || kind === 'auth' ? kind : 'failed' });
    } finally {
      running.current = false;
    }
  };

  const working = state.kind === 'working';
  return (
    <Card>
      <Text variant="h2" role="heading" aria-level={2}>
        {lt.exportCopy.title}
      </Text>
      <Text>{lt.exportCopy.hint}</Text>
      <Notice tone="unclear" variant="smallStrong">
        {lt.exportCopy.warning}
      </Notice>
      {Platform.OS !== 'web' ? (
        <Text tone="textMuted">{lt.exportCopy.webOnly}</Text>
      ) : state.kind === 'error' ? null : (
        <Button label={lt.exportCopy.button} accessibilityLabel={lt.exportCopy.button} icon="atsisiusti" variant="secondary" disabled={working} onPress={() => void start()} />
      )}
      {state.kind === 'working' ? (
        <View>
          <ScreenState kind="loading" />
          {state.progress ? <Text tone="textMuted">{lt.exportCopy.working(state.progress.done, state.progress.total)}</Text> : null}
        </View>
      ) : null}
      {state.kind === 'error' ? (
        <View style={styles.gap}>
          <Notice tone="error" role="alert">
            {errorText(state.reason)}
          </Notice>
          <Button label={lt.exportCopy.retry} onPress={() => void start()} />
        </View>
      ) : null}
      {state.kind === 'done' ? (
        <View style={styles.gap} accessibilityLiveRegion="polite">
          <Text variant="bodyStrong">{lt.exportCopy.doneTitle(state.file)}</Text>
          {totalRows(state.counts) === 0 ? <Text tone="textMuted">{lt.exportCopy.emptyAccount}</Text> : null}
          <Text tone="textMuted">{lt.exportCopy.doneHint}</Text>
          {COPY_TABLES.map((t) => (
            <View key={t} style={styles.row}>
              <Text style={styles.flex}>{`${lt.exportCopy.tables[t]} (${t})`}</Text>
              <Text variant="bodyStrong">{state.skipped.includes(t) ? lt.exportCopy.notYet : formatNumber(state.counts[t])}</Text>
            </View>
          ))}
          {state.skipped.length > 0 ? <Text tone="textMuted">{lt.exportCopy.skippedNote}</Text> : null}
          <Text variant="bodyStrong">{lt.exportCopy.total(totalRows(state.counts))}</Text>
          <Text variant="small" tone="textMuted">
            {lt.exportCopy.countsHint}
          </Text>
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  gap: { gap: SPACE.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm, minHeight: 32 },
  flex: { flex: 1 },
});
