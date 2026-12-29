// Shapes and spacing of style B.
export const RADII = { card: 12, button: 8, tag: 6, sheetTop: 16 } as const;
export const SPACE = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
/** 2 px: ONLY for tight stacks of text lines (a name over its details); everywhere else the SPACE steps. */
export const HAIR = 2;
/** Heights: every button is at least 44 px; the main button 52–56. */
export const HEIGHTS = { touch: 44, button: 48, primary: 54 } as const;
export const STROKE = { icon: 1.75, ring: 12, bar: 10 } as const;
