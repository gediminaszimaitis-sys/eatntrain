// ONE icon component. Line icons, stroke 1.75, from Lucide (ISC licence) via react-native-svg: works in the browser and on the phone.
// Every icon is imported by its own file path: the package's main file (barrel) would pull all ~1 500 icons into the app, and a test forbids it.
import type { ComponentType } from 'react';
import { View } from 'react-native';

import { useTokens } from '@/theme/theme-override';
import { STROKE } from '@/theme/shapes';

import CalendarDays from 'lucide-react-native/icons/calendar-days';
import Plus from 'lucide-react-native/icons/plus';
import Camera from 'lucide-react-native/icons/camera';
import ScanBarcode from 'lucide-react-native/icons/scan-barcode';
import Search from 'lucide-react-native/icons/search';
import Apple from 'lucide-react-native/icons/apple';
import ChefHat from 'lucide-react-native/icons/chef-hat';
import TrendingUp from 'lucide-react-native/icons/trending-up';
import User from 'lucide-react-native/icons/user';
import Droplet from 'lucide-react-native/icons/droplet';
import Scale from 'lucide-react-native/icons/scale';
import Dumbbell from 'lucide-react-native/icons/dumbbell';
import Flame from 'lucide-react-native/icons/flame';
import CircleCheck from 'lucide-react-native/icons/circle-check';
import CircleDashed from 'lucide-react-native/icons/circle-dashed';
import CircleHelp from 'lucide-react-native/icons/circle-help';
import CircleAlert from 'lucide-react-native/icons/circle-alert';
import Clock from 'lucide-react-native/icons/clock';
import Copy from 'lucide-react-native/icons/copy';
import X from 'lucide-react-native/icons/x';
import ChevronLeft from 'lucide-react-native/icons/chevron-left';
import ChevronRight from 'lucide-react-native/icons/chevron-right';
import Trash2 from 'lucide-react-native/icons/trash-2';
import Pencil from 'lucide-react-native/icons/pencil';

type IconProps = { size?: number; color?: string; strokeWidth?: number; strokeLinecap?: 'butt' | 'round' | 'square'; strokeLinejoin?: 'miter' | 'round' | 'bevel' };

const ICONS = {
  diena: CalendarDays,
  irasyti: Plus,
  nuotrauka: Camera,
  kodas: ScanBarcode,
  paieska: Search,
  produktai: Apple,
  receptas: ChefHat,
  pokytis: TrendingUp,
  profilis: User,
  vanduo: Droplet,
  svoris: Scale,
  treniruote: Dumbbell,
  kalorijos: Flame,
  patikrinta: CircleCheck,
  ivertinta: CircleDashed,
  neaisku: CircleHelp,
  klaida: CircleAlert,
  laikas: Clock,
  kopijuoti: Copy,
  uzdaryti: X,
  atgal: ChevronLeft,
  pirmyn: ChevronRight,
  istrinti: Trash2,
  taisyti: Pencil,
} as const satisfies Record<string, ComponentType<IconProps>>;

export type IconName = keyof typeof ICONS;
export const ICON_NAMES = Object.keys(ICONS) as IconName[];

/** `square`: square line ends and sharp corners (the owner's choice); `round`: soft ends, shown next to it in /dizainas to compare. */
export type IconVariant = 'square' | 'round';

type Props = {
  name: IconName;
  size?: number;
  /** A colour of the current theme (from the tokens); the text colour by default. */
  color?: string;
  variant?: IconVariant;
  /** Gives the icon a name for screen readers. Without it the icon is decoration and is hidden from them: put the words next to it. */
  label?: string;
};

export function Icon({ name, size = 20, color, variant = 'square', label }: Props) {
  const t = useTokens();
  const Glyph = ICONS[name];
  const cap = variant === 'square' ? ('square' as const) : ('round' as const);
  const join = variant === 'square' ? ('miter' as const) : ('round' as const);
  const glyph = <Glyph size={size} color={color ?? t.color.text} strokeWidth={STROKE.icon} strokeLinecap={cap} strokeLinejoin={join} />;
  if (label) {
    return (
      <View accessible accessibilityRole="image" accessibilityLabel={label} aria-label={label} role="img">
        {glyph}
      </View>
    );
  }
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden>
      {glyph}
    </View>
  );
}
