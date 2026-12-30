import { daysBetween, dayOfMonth, monthIndex, weekdayIndex } from '@/domain/dates';
import { lt } from '@/i18n/lt';

/** "Trečiadienis, gruodžio 16 d." */
export function dateLabel(iso: string): string {
  const w = lt.weekdays[weekdayIndex(iso)];
  return `${w.charAt(0).toUpperCase()}${w.slice(1)}, ${lt.monthsGenitive[monthIndex(iso)]} ${dayOfMonth(iso)}\u00a0d.`;
}

/** "Antr., gruodžio 29 d." – the short form for the one-line row "‹ date ›" of a day that is not today. */
export function dateLabelShort(iso: string): string {
  const w = lt.weekdaysShort[weekdayIndex(iso)];
  return `${w.charAt(0).toUpperCase()}${w.slice(1)}, ${lt.monthsGenitive[monthIndex(iso)]} ${dayOfMonth(iso)}\u00a0d.`;
}

/** "Vakar · antradienis, gruodžio 15 d." for yesterday, plain label otherwise. */
export function dayLabelWithRelative(iso: string, today: string): string {
  return daysBetween(iso, today) === 1 ? `${lt.day.yesterday} · ${dateLabel(iso).toLowerCase()}` : dateLabel(iso);
}

/** "gruodžio 16 d." (no weekday: where the day is only a date, not a day to look at) */
export function dateShort(iso: string): string {
  return `${lt.monthsGenitive[monthIndex(iso)]} ${dayOfMonth(iso)}\u00a0d.`;
}

/** "gruod. 19" (short month, for the words on a button: "Kaip gruod. 19") */
export function dateTiny(iso: string): string {
  return `${lt.copy.monthsShort[monthIndex(iso)]} ${dayOfMonth(iso)}`;
}
