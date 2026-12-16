export type ThemeName = 'light' | 'dark';

export type Palette = {
  background: string;
  surface: string;
  text: string;
  textMuted: string;
  border: string;
  primary: string;
  onPrimary: string;
  danger: string;
  warning: string;
  primarySoft: string;
  track: string;
};

export const palettes: Record<ThemeName, Palette> = {
  light: {
    background: '#F7F8FA',
    surface: '#FFFFFF',
    text: '#14181F',
    textMuted: '#4B5563',
    border: '#D5DAE1',
    primary: '#1B6E3C',
    onPrimary: '#FFFFFF',
    danger: '#B42318',
    warning: '#8A4B00',
    primarySoft: '#E3F3E9',
    track: '#DDE2E9',
  },
  dark: {
    background: '#0F1318',
    surface: '#1A2028',
    text: '#F2F4F7',
    textMuted: '#A8B0BC',
    border: '#2E3742',
    primary: '#5FCB8A',
    onPrimary: '#0B1A12',
    danger: '#F97066',
    warning: '#F5B84A',
    primarySoft: '#1F3A2B',
    track: '#34404D',
  },
};
