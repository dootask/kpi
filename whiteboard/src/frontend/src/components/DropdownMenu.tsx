import { DropdownMenu as RadixDropdown } from 'radix-ui'
import { overlayCollisionPadding } from '@/lib/host-layout'
import { cn } from '@/lib/utils'

export const DropdownRoot = RadixDropdown.Root
export const DropdownTrigger = RadixDropdown.Trigger

export function DropdownContent({
  children,
  align = 'end',
  className,
}: {
  children: React.ReactNode
  align?: 'start' | 'center' | 'end'
  className?: string
}) {
  return (
    <RadixDropdown.Portal>
      <RadixDropdown.Content
        align={align}
        sideOffset={6}
        collisionPadding={overlayCollisionPadding()}
        className={cn(
          'z-[90] min-w-48 max-w-60 rounded-xl bg-[var(--overlay)] p-1.5 text-[var(--text)] animate-in fade-in-0 zoom-in-95 duration-150',
          className,
        )}
        style={{ boxShadow: 'var(--overlay-shadow)' }}
      >
        {children}
      </RadixDropdown.Content>
    </RadixDropdown.Portal>
  )
}

export function DropdownItem({
  icon,
  label,
  danger,
  disabled,
  onSelect,
}: {
  icon?: React.ReactNode
  label: string
  danger?: boolean
  disabled?: boolean
  onSelect: () => void
}) {
  return (
    <RadixDropdown.Item
      disabled={disabled}
      onSelect={onSelect}
      className={cn(
        'flex cursor-pointer select-none items-center gap-2.5 rounded-lg px-2.5 py-2 pointer-coarse:py-2.5 text-[13px] outline-none transition-colors data-[disabled]:opacity-40 data-[disabled]:pointer-events-none',
        danger
          ? 'text-[var(--danger-text)] data-[highlighted]:bg-[var(--danger-soft)]'
          : 'text-[var(--text)] data-[highlighted]:bg-[var(--fill-hover)]',
      )}
    >
      {icon && <span className="h-4 w-4 shrink-0 flex items-center justify-center">{icon}</span>}
      <span className="min-w-0 flex-1 truncate">{label}</span>
    </RadixDropdown.Item>
  )
}

export function DropdownSeparator() {
  return <RadixDropdown.Separator className="my-1 mx-2 h-px bg-[var(--separator)]" />
}
