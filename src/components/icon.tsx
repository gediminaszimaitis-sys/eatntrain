// ONE icon component. Line icons, stroke 1.75, from Lucide (ISC licence) via react-native-svg: works in the browser and on the phone.
// Every icon is imported by its own file path: the package's main file (barrel) would pull all ~1 500 icons into the app, and a test forbids it.
import type { ComponentType } from 'react';
import { View } from 'react-native';

import { useTokens } from '@/theme/theme-override';
import { STROKE } from '@/theme/shapes';

import Languages from 'lucide-react-native/icons/languages';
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
import CircleArrowUp from 'lucide-react-native/icons/circle-arrow-up';
import Download from 'lucide-react-native/icons/download';
import LogOut from 'lucide-react-native/icons/log-out';
import Link from 'lucide-react-native/icons/link';
import Images from 'lucide-react-native/icons/images';
import RefreshCw from 'lucide-react-native/icons/refresh-cw';
import BookOpen from 'lucide-react-native/icons/book-open';
import UserPlus from 'lucide-react-native/icons/user-plus';
import Flashlight from 'lucide-react-native/icons/flashlight';
import ExternalLink from 'lucide-react-native/icons/external-link';
import Check from 'lucide-react-native/icons/check';
import Minus from 'lucide-react-native/icons/minus';
import Library from 'lucide-react-native/icons/library';
import Globe from 'lucide-react-native/icons/globe';
import Sparkles from 'lucide-react-native/icons/sparkles';
import FlaskConical from 'lucide-react-native/icons/flask-conical';
import TriangleAlert from 'lucide-react-native/icons/triangle-alert';
import ChevronUp from 'lucide-react-native/icons/chevron-up';
import ChevronDown from 'lucide-react-native/icons/chevron-down';
import SquareCheck from 'lucide-react-native/icons/square-check';
import Square from 'lucide-react-native/icons/square';
import Info from 'lucide-react-native/icons/info';
import Eye from 'lucide-react-native/icons/eye';
import EyeOff from 'lucide-react-native/icons/eye-off';
import SlidersHorizontal from 'lucide-react-native/icons/sliders-horizontal';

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
  virsyta: CircleArrowUp,
  atsisiusti: Download,
  atsijungti: LogOut,
  nuoroda: Link,
  nuotraukos: Images,
  atnaujinti: RefreshCw,
  knyga: BookOpen,
  naujasZmogus: UserPlus,
  zibintuvelis: Flashlight,
  isore: ExternalLink,
  varnele: Check,
  minusas: Minus,
  biblioteka: Library,
  pasaulis: Globe,
  vertimas: Languages,
  pasiulymas: Sparkles,
  pavyzdys: FlaskConical,
  ispejimas: TriangleAlert,
  aukstyn: ChevronUp,
  zemyn: ChevronDown,
  pazymeta: SquareCheck,
  nepazymeta: Square,
  informacija: Info,
  rodoma: Eye,
  paslepta: EyeOff,
  tvarkyti: SlidersHorizontal,
} as const satisfies Record<string, ComponentType<IconProps>>;

export type IconName = keyof typeof ICONS;
export const ICON_NAMES = Object.keys(ICONS) as IconName[];

type Props = {
  name: IconName;
  size?: number;
  /** A colour of the current theme (from the tokens); the text colour by default. */
  color?: string;
  /** Gives the icon a name for screen readers. Without it the icon is decoration and is hidden from them: put the words next to it. */
  label?: string;
};

export function Icon({ name, size = 20, color, label }: Props) {
  const t = useTokens();
  const Glyph = ICONS[name];
  const glyph = <Glyph size={size} color={color ?? t.color.text} strokeWidth={STROKE.icon} strokeLinecap="square" strokeLinejoin="miter" />;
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
