import { Tag } from '@/components/tag';
import { lt } from '@/i18n/lt';
import type { EntryStatus } from '@/domain/types';

const MAP = {
  verified: { icon: 'shield-checkmark-outline', tone: 'primary' },
  estimated: { icon: 'analytics-outline', tone: 'textMuted' },
  unclear: { icon: 'help-circle-outline', tone: 'warning' },
} as const;

export function StatusTag({ status }: { status: EntryStatus }) {
  const m = MAP[status];
  return <Tag label={lt.status[status]} icon={m.icon} tone={m.tone} />;
}
