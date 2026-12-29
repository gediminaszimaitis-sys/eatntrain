import { Tag } from '@/components/tag';
import type { EntryStatus } from '@/domain/types';

/** The status of an entry (Patikrinta / Įvertinta / Neaišku): always the status tag with its own icon and colours. */
export function StatusTag({ status }: { status: EntryStatus }) {
  return <Tag status={status} />;
}
