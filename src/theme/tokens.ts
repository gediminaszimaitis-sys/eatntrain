// The design tokens of style B ("Sportiška ir tiksli"): one source of colours for the light and the dark theme.
// Components of the new design (src/components/ui, src/components/icon.tsx, src/features/design) take colours ONLY from here;
// no colour literal may be written anywhere else (docs/BRANDBOOK.md; PR 2 of UI.1 widens the checking test to all of src/ and app/).
// The old palette (colors.ts) is a thin layer over these tokens until UI.1 PR 2b removes it.
export type ThemeName = 'light' | 'dark';

export type StateColors = { text: string; bg: string };
export type MacroColors = {
  /** Fill of bars: a graphic, needs 3:1 against the surface and the background. */
  fill: string;
  /** Text of the macro (letters, values): needs 4.5:1. */
  text: string;
};

export type Tokens = {
  name: ThemeName;
  color: {
    primary: string;
    onPrimary: string;
    /** Lime: ONLY the background of the main action button and of the progress emphasis; the text on it is `onAccent`. */
    accent: string;
    onAccent: string;
    /** Background of a chosen option (e.g. the selected "150 g"). */
    accentSoft: string;
    bg: string;
    surface: string;
    text: string;
    textMuted: string;
    /** Dividers ONLY (about 1.2:1): never the border of something the person must find. */
    line: string;
    /** Borders of fields, secondary buttons, tags and options: at least 3:1 against bg, surface and accentSoft. */
    lineStrong: string;
    /** The black of table headers and of the toast, the same in both themes, with its text colour. */
    ink: string;
    onInk: string;
    /**
     * ONLY for "more than the goal": the second arc of the progress ring and the words "+135 kcal · +7 %" (always with an icon).
     * As text it needs 4.5:1 on bg and surface; the arc needs 3:1 against the ring track and against bg/surface (it lies on a halo in that
     * colour). Against the full ring (`primary`) it is 3.1:1 in light and only 1.74:1 in dark (the lime ring is too bright for a text-readable
     * red): the halo around the arc, the words and the icon set it apart, not the colour pair.
     */
    over: string;
  };
  macro: { protein: MacroColors; fat: MacroColors; carbs: MacroColors };
  state: { verified: StateColors; estimated: StateColors; unclear: StateColors; error: StateColors };
};

export const tokens: Record<ThemeName, Tokens> = {
  light: {
    name: 'light',
    color: {
      primary: '#111312',
      onPrimary: '#FFFFFF',
      accent: '#C8F031',
      onAccent: '#111312',
      accentSoft: '#ECF8C8',
      bg: '#F2F3F0',
      surface: '#FFFFFF',
      text: '#0E100F',
      textMuted: '#555B57',
      line: '#DADDD7',
      // the owner's first guess #8B918C gave only 2.9:1 on the background; this one gives 3.4:1 (BRANDBOOK: adjustments)
      lineStrong: '#7F8580',
      ink: '#111312',
      onInk: '#F2F4F0',
      over: '#C21F1F',
    },
    macro: {
      protein: { fill: '#1F5BFF', text: '#1747CC' },
      fat: { fill: '#E06A00', text: '#A44A00' },
      // the owner's #00A38A gave only 2.85:1 on the background and on accentSoft; this one gives 3.1:1 (BRANDBOOK: adjustments)
      carbs: { fill: '#009C84', text: '#00725F' },
    },
    state: {
      verified: { text: '#0E7A3E', bg: '#ECF8C8' },
      estimated: { text: '#1747CC', bg: '#E5ECFF' },
      unclear: { text: '#8A4B00', bg: '#FFF1D6' },
      error: { text: '#C21F1F', bg: '#FDE7E7' },
    },
  },
  dark: {
    name: 'dark',
    color: {
      primary: '#C8F031',
      onPrimary: '#111312',
      accent: '#C8F031',
      onAccent: '#111312',
      accentSoft: '#1E2610',
      bg: '#0B0C0B',
      surface: '#161816',
      text: '#F2F4F0',
      textMuted: '#9BA19C',
      line: '#2A2D2A',
      lineStrong: '#6B716C',
      ink: '#111312',
      onInk: '#F2F4F0',
      over: '#FF8A80',
    },
    macro: {
      protein: { fill: '#6E95FF', text: '#6E95FF' },
      fat: { fill: '#FF9640', text: '#FF9640' },
      carbs: { fill: '#2FD3B5', text: '#2FD3B5' },
    },
    state: {
      verified: { text: '#B5E65A', bg: '#1F2B0E' },
      estimated: { text: '#9DB8FF', bg: '#17224A' },
      unclear: { text: '#FFC05A', bg: '#3A2A0A' },
      error: { text: '#FF8A80', bg: '#3A1414' },
    },
  },
};

export type StatusKey = keyof Tokens['state'];
export type MacroKey = keyof Tokens['macro'];

/** Colours that must NOT follow the theme: the camera picture and its aiming line (always on a black picture), and the white a see-through photo is drawn on. */
export const FIXED_COLORS = {
  cameraBackdrop: '#000000',
  cameraGuide: 'rgba(255,255,255,0.7)',
  photoBackground: '#FFFFFF',
} as const;
