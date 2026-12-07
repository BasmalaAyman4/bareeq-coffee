import {
  AlertTriangle,
  ArrowDownRight,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Bell,
  BookOpen,
  Boxes,
  Building2,
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  Clock,
  Coffee,
  Coins,
  CreditCard,
  Download,
  Edit3,
  Eye,
  FileText,
  Filter,
  Home,
  ImagePlus,
  Info,
  Languages,
  Layers,
  LayoutGrid,
  LogOut,
  Mail,
  MapPin,
  Menu,
  MoreVertical,
  Package,
  PackageCheck,
  PackagePlus,
  Phone,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  Scale,
  Search,
  Settings2,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  Store,
  Tag,
  Trash2,
  TrendingUp,
  Truck,
  Upload,
  User,
  Users,
  Utensils,
  Wallet,
  X,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';

const ICONS = {
  home: Home,
  overview: LayoutGrid,
  orders: ShoppingBag,
  clipboardList: ClipboardList,
  payments: Wallet,
  creditCard: CreditCard,
  menu: Utensils,
  coffee: Coffee,
  inventory: Boxes,
  inventoryOverview: Layers,
  vendors: Truck,
  purchases: ShoppingCart,
  recipes: BookOpen,
  movements: ArrowLeftRight,
  wastage: Trash2,
  counts: ClipboardCheck,
  expenses: Receipt,
  reports: BarChart3,
  employees: Users,
  settings: Settings2,
  package: Package,
  packageCheck: PackageCheck,
  packagePlus: PackagePlus,
  search: Search,
  refresh: RefreshCw,
  filter: Filter,
  plus: Plus,
  edit: Edit3,
  trash: Trash2,
  eye: Eye,
  check: Check,
  checkCircle: CheckCircle2,
  x: X,
  xCircle: XCircle,
  clock: Clock,
  alertTriangle: AlertTriangle,
  info: Info,
  shieldCheck: ShieldCheck,
  bell: Bell,
  logOut: LogOut,
  languages: Languages,
  hamburger: Menu,
  moreVertical: MoreVertical,
  chevronDown: ChevronDown,
  chevronLeft: ChevronLeft,
  chevronRight: ChevronRight,
  arrowLeft: ArrowLeft,
  arrowRight: ArrowRight,
  arrowUpRight: ArrowUpRight,
  arrowDownRight: ArrowDownRight,
  trendingUp: TrendingUp,
  scale: Scale,
  coins: Coins,
  user: User,
  phone: Phone,
  mail: Mail,
  mapPin: MapPin,
  building: Building2,
  store: Store,
  tag: Tag,
  calendar: Calendar,
  fileText: FileText,
  upload: Upload,
  imagePlus: ImagePlus,
  camera: Camera,
  download: Download,
  printer: Printer,
  sparkles: Sparkles,
} satisfies Record<string, LucideIcon>;

export type AppIconName = keyof typeof ICONS;

export type AppIconProps = {
  name: AppIconName;
  size?: number;
  strokeWidth?: number;
  className?: string;
};

export function AppIcon({
  name,
  size = 18,
  strokeWidth = 1.9,
  className,
}: AppIconProps) {
  const Icon = ICONS[name];
  return (
    <Icon
      size={size}
      strokeWidth={strokeWidth}
      className={cn('shrink-0', className)}
      aria-hidden="true"
    />
  );
}

export type IconTileTone =
  | 'brand'
  | 'solid'
  | 'success'
  | 'warning'
  | 'danger'
  | 'info'
  | 'neutral';

const TILE_TONES: Record<IconTileTone, string> = {
  brand: 'bg-[#F7ECE9] text-[#741F28]',
  solid: 'bg-[#741F28] text-white',
  success: 'bg-[#EAF6EE] text-[#1B6E3E]',
  warning: 'bg-[#FEF5E4] text-[#9A6012]',
  danger: 'bg-[#FDECEC] text-[#B42318]',
  info: 'bg-[#F1ECFA] text-[#5B21B6]',
  neutral: 'bg-[#F4EFEA] text-[#5A4E48]',
};

const TILE_SIZES = {
  sm: 'size-8 rounded-lg',
  md: 'size-10 rounded-xl',
  lg: 'size-12 rounded-2xl',
};

export function IconTile({
  icon,
  tone = 'brand',
  size = 'md',
  iconSize,
  className,
}: {
  icon: AppIconName;
  tone?: IconTileTone;
  size?: 'sm' | 'md' | 'lg';
  iconSize?: number;
  className?: string;
}) {
  const resolvedIconSize =
    iconSize ?? (size === 'sm' ? 15 : size === 'lg' ? 22 : 18);
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center justify-center',
        TILE_TONES[tone],
        TILE_SIZES[size],
        className,
      )}
    >
      <AppIcon name={icon} size={resolvedIconSize} />
    </span>
  );
}
