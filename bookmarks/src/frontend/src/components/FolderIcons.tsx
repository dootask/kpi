import {
  BookOpen,
  Briefcase,
  Code2,
  Folder,
  Globe,
  Palette,
  Server,
  ShieldCheck,
  Sparkles,
  Wrench,
  type LucideIcon,
} from 'lucide-react'

export const FOLDER_ICON_LIST: Array<{ key: string; Icon: LucideIcon }> = [
  { key: 'folder', Icon: Folder },
  { key: 'globe', Icon: Globe },
  { key: 'code', Icon: Code2 },
  { key: 'book-open', Icon: BookOpen },
  { key: 'server', Icon: Server },
  { key: 'palette', Icon: Palette },
  { key: 'briefcase', Icon: Briefcase },
  { key: 'shield', Icon: ShieldCheck },
  { key: 'wrench', Icon: Wrench },
  { key: 'sparkles', Icon: Sparkles },
]

export const FOLDER_COLOR_LIST = [
  { key: 'brand', swatch: 'bg-[var(--brand)]' },
  { key: 'info', swatch: 'bg-[var(--info)]' },
  { key: 'cyan', swatch: 'bg-[var(--cyan)]' },
  { key: 'violet', swatch: 'bg-[var(--violet)]' },
  { key: 'warning', swatch: 'bg-[var(--warning)]' },
] as const

export function FolderIconGlyph({
  icon,
  className = 'h-4 w-4',
}: {
  icon: string
  className?: string
}) {
  const entry = FOLDER_ICON_LIST.find((item) => item.key === icon)
  const Comp = entry ? entry.Icon : Folder
  return <Comp className={className} />
}
