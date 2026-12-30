import { Check, ChevronDown } from 'lucide-react'
import { Select as RadixSelect } from 'radix-ui'
import { overlayCollisionPadding } from '@/lib/host-layout'

const EMPTY_SENTINEL = '__fm_empty__'

export interface SelectOption {
  value: string
  label: string
  disabled?: boolean
}

export interface AppSelectProps {
  value: string
  onValueChange: (val: string) => void
  options: Array<SelectOption>
  placeholder?: string
  disabled?: boolean
  className?: string
  id?: string
  ariaLabel?: string
}

export function AppSelect({
  value,
  onValueChange,
  options,
  placeholder,
  disabled,
  className = '',
  id,
  ariaLabel,
}: AppSelectProps) {
  const hasEmptyOption = options.some((opt) => opt.value === '')
  const safeValue =
    value === '' ? (hasEmptyOption ? EMPTY_SENTINEL : '') : value

  // 去重避免设计器编辑中出现重复选项名导致 Radix key 冲突
  const seen = new Set<string>()
  const deduped: Array<SelectOption & { itemVal: string }> = []
  for (const opt of options) {
    const itemVal = opt.value === '' ? EMPTY_SENTINEL : opt.value
    if (seen.has(itemVal)) continue
    seen.add(itemVal)
    deduped.push({ ...opt, itemVal })
  }

  // 若当前值不在选项中，透传 '' 保持受控并展示 placeholder
  const hasCurrent = deduped.some((o) => o.itemVal === safeValue)
  const rootValue = hasCurrent ? safeValue : ''

  return (
    <RadixSelect.Root
      value={rootValue}
      onValueChange={(next) =>
        onValueChange(next === EMPTY_SENTINEL ? '' : next)
      }
      disabled={disabled}
    >
      <RadixSelect.Trigger
        id={id}
        aria-label={ariaLabel}
        className={`flex h-10 md:h-8 pointer-coarse:h-10 w-full min-w-0 items-center justify-between gap-2 rounded-[10px] md:rounded-lg pointer-coarse:rounded-[10px] bg-[var(--fill)] px-3 text-[16px] md:text-[13px] pointer-coarse:text-[16px] text-[var(--text)] border-[1.5px] border-transparent outline-none transition-colors hover:border-[var(--input-border-hover)] focus:border-[var(--input-border-focus)] focus:bg-[var(--block)] data-[state=open]:border-[var(--input-border-focus)] data-[state=open]:bg-[var(--block)] data-[placeholder]:text-[var(--text-3)] disabled:opacity-50 disabled:cursor-not-allowed text-left ${className}`}
      >
        <span className="min-w-0 flex-1 truncate">
          <RadixSelect.Value placeholder={placeholder} />
        </span>
        <RadixSelect.Icon className="shrink-0 text-[var(--text-3)]">
          <ChevronDown className="h-3.5 w-3.5" />
        </RadixSelect.Icon>
      </RadixSelect.Trigger>
      <RadixSelect.Portal>
        <RadixSelect.Content
          position="popper"
          sideOffset={4}
          collisionPadding={overlayCollisionPadding()}
          className="z-[80] max-h-72 min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-xl bg-overlay p-1 text-foreground"
          style={{ boxShadow: 'var(--overlay-shadow)' }}
        >
          <RadixSelect.Viewport className="p-0.5">
            {deduped.map((opt) => (
              <RadixSelect.Item
                key={opt.itemVal}
                value={opt.itemVal}
                disabled={opt.disabled}
                className="relative flex cursor-pointer select-none items-center rounded-lg py-2 pr-3 pl-8 text-sm outline-none data-[highlighted]:bg-fill-hover data-[state=checked]:font-medium data-[state=checked]:text-primary-text data-[disabled]:opacity-45 data-[disabled]:pointer-events-none"
              >
                <span className="absolute left-2.5 flex h-4 w-4 items-center justify-center">
                  <RadixSelect.ItemIndicator>
                    <Check className="h-3.5 w-3.5 text-primary-text" />
                  </RadixSelect.ItemIndicator>
                </span>
                <RadixSelect.ItemText>{opt.label}</RadixSelect.ItemText>
              </RadixSelect.Item>
            ))}
          </RadixSelect.Viewport>
        </RadixSelect.Content>
      </RadixSelect.Portal>
    </RadixSelect.Root>
  )
}
