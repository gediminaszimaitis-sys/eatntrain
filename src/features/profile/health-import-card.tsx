import { useCallback, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { Collapsible } from '@/components/collapsible';
import { ScreenState } from '@/components/screen-state';
import { Text } from '@/components/text';
import { Notice } from '@/components/notice';
import type { HealthKey } from '@/data/health-keys';
import { makeImportKey, withNewKeyId, type NewImportKey } from '@/domain/import-key';
import { dateShort } from '@/features/eat/day-label';
import { lt } from '@/i18n/lt';

import { RADII, SPACE } from '@/theme/shapes';
import { useTokens } from '@/theme/theme-override';
import { useLoad } from '@/features/diary/use-load';
import { useAccountApis } from './account-context';

type Phase =
  | { kind: 'idle' }
  | { kind: 'confirmReplace' }
  | { kind: 'creating' }
  | { kind: 'shown'; key: string }
  | { kind: 'confirmRevoke' }
  | { kind: 'revoking' }
  | { kind: 'error'; reason: 'offline' | 'auth' | 'failed'; retry: 'create' | 'revoke' };

const errorText = (reason: 'offline' | 'auth' | 'failed') => (reason === 'offline' ? lt.healthImport.errOffline : reason === 'auth' ? lt.healthImport.errAuth : lt.healthImport.errFailed);
const dayOf = (iso: string) => (/^\d{4}-\d{2}-\d{2}/.test(iso) ? dateShort(iso.slice(0, 10)) : '');

/** Copies a text with the browser's clipboard; false when that is not allowed. */
async function copyText(text: string): Promise<boolean> {
  try {
    const nav = (globalThis as { navigator?: { clipboard?: { writeText(t: string): Promise<void> } } }).navigator;
    if (!nav?.clipboard) return false;
    await nav.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * Profilis: the personal key of the Apple Health import. The key is made HERE (crypto.getRandomValues), shown ONCE from memory and never kept:
 * not in storage, not in the address, not in any request (the database gets only its public id and its SHA-256 hash).
 * A failed save is repeated with the SAME key, so one tap never makes two keys.
 */
export function HealthImportCard() {
  const apis = useAccountApis();
  const tok = useTokens();
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const [copied, setCopied] = useState<string | null>(null);
  const pending = useRef<NewImportKey | null>(null); // the key being saved (memory only); dropped as soon as the save worked
  const busy = useRef(false);

  const api = apis?.healthKeys ?? null;
  const fetchActive = useCallback(() => (api ? api.active() : Promise.resolve(null as HealthKey | null)), [api]);
  const { state: load, reload } = useLoad(fetchActive, 'health-key', { keepOnReload: true });
  if (!api || Platform.OS !== 'web') return null;
  const active = load.kind === 'ready' ? load.data : null;

  const create = async () => {
    if (busy.current) return;
    busy.current = true;
    setPhase({ kind: 'creating' });
    try {
      if (!pending.current) pending.current = await makeImportKey();
      let key = pending.current;
      try {
        await api.create({ keyId: key.keyId, keyHash: key.keyHash });
      } catch (e) {
        if ((e as { reason?: unknown } | null)?.reason !== 'key_id_taken') throw e;
        key = await withNewKeyId(key); // that public id is taken: another one, once
        pending.current = key;
        await api.create({ keyId: key.keyId, keyHash: key.keyHash });
      }
      pending.current = null;
      setCopied(null);
      setPhase({ kind: 'shown', key: key.key });
      reload();
    } catch (e) {
      const kind = (e as { kind?: unknown } | null)?.kind;
      if ((e as { message?: unknown } | null)?.message === 'no_crypto') {
        setPhase({ kind: 'error', reason: 'failed', retry: 'create' });
        pending.current = null;
      } else setPhase({ kind: 'error', reason: kind === 'offline' || kind === 'auth' ? kind : 'failed', retry: 'create' });
    } finally {
      busy.current = false;
    }
  };

  const revoke = async () => {
    if (busy.current || !active) return;
    busy.current = true;
    setPhase({ kind: 'revoking' });
    try {
      await api.revoke(active.id);
      setPhase({ kind: 'idle' });
      reload();
    } catch (e) {
      const kind = (e as { kind?: unknown } | null)?.kind;
      setPhase({ kind: 'error', reason: kind === 'offline' || kind === 'auth' ? kind : 'failed', retry: 'revoke' });
    } finally {
      busy.current = false;
    }
  };

  const copy = async (what: 'key' | 'address', text: string) => setCopied((await copyText(text)) ? what : 'failed');

  const shown = phase.kind === 'shown' ? phase.key : null;
  return (
    <Card>
      <Text variant="h2" role="heading" aria-level={2}>
        {lt.healthImport.title}
      </Text>
      <Text>{lt.healthImport.intro}</Text>

      {shown ? (
        <View style={styles.gap}>
          <Text variant="bodyStrong">{lt.healthImport.shownTitle}</Text>
          <Notice tone="unclear" variant="smallStrong" role="alert">
            {lt.healthImport.shownWarn}
          </Notice>
          <Text tone="unclear" variant="smallStrong">
            {lt.healthImport.shownWarn2}
          </Text>
          <Text variant="small" tone="textMuted">
            {lt.healthImport.keyBoxLabel}
          </Text>
          <View style={[styles.box, { borderColor: tok.color.lineStrong, backgroundColor: tok.color.surface }]}>
            <Text selectable testID="health-key-value" style={styles.mono}>
              {shown}
            </Text>
          </View>
          <Button label={lt.healthImport.copyKey} accessibilityLabel={lt.healthImport.copyKey} icon="kopijuoti" variant="secondary" onPress={() => void copy('key', shown)} />
          <Text variant="small" tone="textMuted">
            {lt.healthImport.addressLabel}
          </Text>
          <View style={[styles.box, { borderColor: tok.color.lineStrong, backgroundColor: tok.color.surface }]}>
            <Text selectable style={styles.mono}>
              {api.address}
            </Text>
          </View>
          <Button label={lt.healthImport.copyAddress} accessibilityLabel={lt.healthImport.copyAddress} icon="kopijuoti" variant="secondary" onPress={() => void copy('address', api.address)} />
          {copied === 'failed' ? <Text tone="error" role="alert">{lt.healthImport.copyFailed}</Text> : copied ? <Text role="status">{lt.healthImport.copied}</Text> : null}
          <Text variant="small" tone="textMuted">
            {lt.healthImport.savedHint}
          </Text>
          <Button
            label={lt.healthImport.saved}
            onPress={() => {
              setCopied(null);
              setPhase({ kind: 'idle' });
            }}
          />
        </View>
      ) : (
        <>
          {load.kind === 'loading' ? <ScreenState kind="loading" /> : null}
          {load.kind === 'error' ? (
            <View style={styles.gap}>
              <Notice tone="error" role="alert">
                {(load.reason === 'offline' ? lt.healthImport.loadOffline : load.reason === 'auth' ? lt.healthImport.loadAuth : lt.healthImport.loadFailed)}
              </Notice>
              <Button label={lt.healthImport.retry} variant="secondary" onPress={reload} />
            </View>
          ) : null}
          {load.kind === 'ready' && phase.kind !== 'creating' && phase.kind !== 'revoking' ? (
            active ? (
              <View style={styles.gap}>
                <Text variant="bodyStrong">{lt.healthImport.activeTitle}</Text>
                <Text>{lt.healthImport.keyIdLine(active.keyId)}</Text>
                <Text>{lt.healthImport.createdLine(dayOf(active.createdAt))}</Text>
                <Text>{active.lastUsedAt ? lt.healthImport.lastUsedLine(dayOf(active.lastUsedAt)) : lt.healthImport.neverUsed}</Text>
                <Text variant="small" tone="textMuted">
                  {lt.healthImport.activeNote}
                </Text>
              </View>
            ) : (
              <Text tone="textMuted">{lt.healthImport.noKey}</Text>
            )
          ) : null}
          {phase.kind === 'creating' || phase.kind === 'revoking' ? <ScreenState kind="loading" /> : null}

          {phase.kind === 'confirmReplace' ? (
            <View style={styles.gap}>
              <Text variant="bodyStrong">{lt.healthImport.replaceTitle}</Text>
              <Notice tone="unclear" variant="smallStrong">
                {lt.healthImport.replaceWarn}
              </Notice>
              <Button label={lt.healthImport.replaceYes} onPress={() => void create()} />
              <Button label={lt.healthImport.cancel} variant="secondary" onPress={() => setPhase({ kind: 'idle' })} />
            </View>
          ) : null}
          {phase.kind === 'confirmRevoke' ? (
            <View style={styles.gap}>
              <Text variant="bodyStrong">{lt.healthImport.revokeTitle}</Text>
              <Notice tone="unclear" variant="smallStrong">
                {lt.healthImport.revokeWarn}
              </Notice>
              <Button label={lt.healthImport.revokeYes} onPress={() => void revoke()} />
              <Button label={lt.healthImport.cancel} variant="secondary" onPress={() => setPhase({ kind: 'idle' })} />
            </View>
          ) : null}
          {phase.kind === 'error' ? (
            <View style={styles.gap}>
              <Notice tone="error" role="alert">
                {errorText(phase.reason)}
              </Notice>
              <Button label={lt.healthImport.retry} onPress={() => void (phase.retry === 'create' ? create() : revoke())} />
              <Button
                label={lt.healthImport.cancel}
                variant="secondary"
                onPress={() => {
                  pending.current = null;
                  setPhase({ kind: 'idle' });
                }}
              />
            </View>
          ) : null}

          {load.kind === 'ready' && phase.kind === 'idle' ? (
            <View style={styles.gap}>
              <Button label={active ? lt.healthImport.replaceTitle : lt.healthImport.create} onPress={() => (active ? setPhase({ kind: 'confirmReplace' }) : void create())} />
              {active ? <Button label={lt.healthImport.revoke} variant="secondary" onPress={() => setPhase({ kind: 'confirmRevoke' })} /> : null}
            </View>
          ) : null}
        </>
      )}

      <HealthImportHowTo />
    </Card>
  );
}

/** The instructions for the Shortcuts app (the same text as docs/APPLE-SVEIKATA.md). */
export function HealthImportHowTo() {
  const h = lt.healthImport;
  return (
    <Collapsible title={h.howTitle}>
      <Text>{h.howIntro}</Text>
      <Text tone="unclear" variant="smallStrong">
        {h.howBefore}
      </Text>
      {h.steps.map((s, i) => (
        <Text key={i}>{`${i + 1}. ${s}`}</Text>
      ))}
      <Text variant="bodyStrong">{h.lockedTitle}</Text>
      <Text>{h.locked}</Text>
      <Text variant="bodyStrong">{h.firstTitle}</Text>
      {h.first.map((s, i) => (
        <Text key={i}>{`• ${s}`}</Text>
      ))}
      <Text variant="bodyStrong">{h.keyTitle}</Text>
      <Text>{h.key}</Text>
      <Text variant="bodyStrong">{h.answerTitle}</Text>
      <Text>{h.answerIntro}</Text>
      {h.reasons.map((s, i) => (
        <Text key={i}>{`• ${s}`}</Text>
      ))}
      <Text tone="textMuted">{h.versionsNote}</Text>
    </Collapsible>
  );
}

const styles = StyleSheet.create({
  gap: { gap: SPACE.sm },
  box: { borderWidth: 1, borderRadius: RADII.button, padding: SPACE.sm },
  mono: { fontFamily: Platform.select({ web: 'ui-monospace, Menlo, Consolas, monospace', default: 'monospace' }), fontSize: 14, wordBreak: 'break-all' } as never,
});
