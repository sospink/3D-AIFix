import React from 'react';
import {
  Archive,
  ArrowLeft,
  Box,
  Cable,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  CircleHelp,
  CircleX,
  ClipboardCheck,
  CloudUpload,
  Cog,
  Crosshair,
  Eye,
  FileUp,
  FlaskConical,
  FolderOpen,
  Grid3x3,
  Hand,
  Hourglass,
  Info,
  LayoutDashboard,
  LayoutGrid,
  Link2,
  RefreshCw,
  Rows3,
  Ruler,
  Scan,
  ScanSearch,
  Search,
  Settings,
  SquareDashedMousePointer,
  TriangleAlert,
  WandSparkles,
  X,
} from 'lucide-react';

export type IconName =
  | 'dashboard'
  | 'folder_open'
  | 'view_in_ar'
  | 'precision_manufacturing'
  | 'inventory_2'
  | 'cable'
  | 'settings'
  | 'help'
  | 'upload_file'
  | 'search'
  | 'grid_view'
  | 'table_rows'
  | 'auto_fix_high'
  | 'check_circle'
  | 'analytics'
  | 'cancel'
  | 'autorenew'
  | 'sync'
  | 'arrow_back'
  | 'info'
  | 'cloud_upload'
  | 'warning'
  | 'straighten'
  | 'science'
  | 'chevron_left'
  | 'chevron_right'
  | 'visibility'
  | 'pan_tool'
  | 'select_all'
  | 'crop_free'
  | 'grid_on'
  | 'center_focus_strong'
  | 'hourglass_empty'
  | 'fact_check'
  | 'link'
  | 'close';

const ICON_MAP: Record<IconName, React.ComponentType<{ size?: number; strokeWidth?: number; className?: string; 'aria-hidden'?: boolean }>> = {
  dashboard: LayoutDashboard,
  folder_open: FolderOpen,
  view_in_ar: Box,
  precision_manufacturing: Cog,
  inventory_2: Archive,
  cable: Cable,
  settings: Settings,
  help: CircleHelp,
  upload_file: FileUp,
  search: Search,
  grid_view: LayoutGrid,
  table_rows: Rows3,
  auto_fix_high: WandSparkles,
  check_circle: CircleCheck,
  analytics: ScanSearch,
  cancel: CircleX,
  autorenew: RefreshCw,
  sync: RefreshCw,
  arrow_back: ArrowLeft,
  info: Info,
  cloud_upload: CloudUpload,
  warning: TriangleAlert,
  straighten: Ruler,
  science: FlaskConical,
  chevron_left: ChevronLeft,
  chevron_right: ChevronRight,
  visibility: Eye,
  pan_tool: Hand,
  select_all: SquareDashedMousePointer,
  crop_free: Scan,
  grid_on: Grid3x3,
  center_focus_strong: Crosshair,
  hourglass_empty: Hourglass,
  fact_check: ClipboardCheck,
  link: Link2,
  close: X,
};

interface AppIconProps {
  name: IconName;
  size?: number;
  className?: string;
}

export const AppIcon: React.FC<AppIconProps> = ({ name, size = 18, className = '' }) => {
  const IconComponent = ICON_MAP[name];
  return (
    <IconComponent
      size={size}
      strokeWidth={1.75}
      className={`shrink-0 ${className}`}
      aria-hidden={true}
    />
  );
};
