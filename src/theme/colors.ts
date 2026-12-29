// REMOVE in UI.1 PR 2b: the old colour names, kept only as a thin layer over the new tokens (src/theme/tokens.ts) so that the screens that are
// not moved over yet already show the new colours. Nothing new may use it: take colours from useTokens().
import { tokens, type ThemeName } from './tokens';

export type { ThemeName };

export type Palette = {
  background: string;
  surface: string;
  text: string;
  textMuted: string;
  /** A divider (the `line` token); the border of something to find (field, button, tag) comes from the new components (`lineStrong`). */
  border: string;
  primary: string;
  onPrimary: string;
  /** Error text. */
  danger: string;
  /** Warning text ("unclear" state colour). */
  warning: string;
  primarySoft: string;
  track: string;
};

const from = (name: ThemeName): Palette => {
  const t = tokens[name];
  return {
    background: t.color.bg,
    surface: t.color.surface,
    text: t.color.text,
    textMuted: t.color.textMuted,
    border: t.color.line,
    primary: t.color.primary,
    onPrimary: t.color.onPrimary,
    danger: t.state.error.text,
    warning: t.state.unclear.text,
    primarySoft: t.color.accentSoft,
    track: t.color.line,
  };
};

export const palettes: Record<ThemeName, Palette> = { light: from('light'), dark: from('dark') };
