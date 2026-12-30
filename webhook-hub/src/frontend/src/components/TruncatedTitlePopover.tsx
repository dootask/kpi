import { Popover as RadixPopover } from 'radix-ui'
import { overlayCollisionPadding } from '#/lib/host-layout'

export function TruncatedTitlePopover({
  text,
  className = '',
  defaultOpen = false,
}: {
  text: string
  className?: string
  defaultOpen?: boolean
}) {
  return (
    <RadixPopover.Root defaultOpen={defaultOpen}>
      <RadixPopover.Trigger asChild>
        <button
          type="button"
          onClick={(e) => e.stopPropagation()}
          title={text}
          className={`block max-w-full truncate text-left ${className}`}
        >
          {text}
        </button>
      </RadixPopover.Trigger>
      <RadixPopover.Portal>
        <RadixPopover.Content
          sideOffset={6}
          collisionPadding={overlayCollisionPadding()}
          className="z-50 max-w-xs break-words rounded-xl bg-overlay px-3 py-2 text-xs leading-relaxed text-foreground"
          style={{ boxShadow: 'var(--overlay-shadow)' }}
        >
          {text}
        </RadixPopover.Content>
      </RadixPopover.Portal>
    </RadixPopover.Root>
  )
}
