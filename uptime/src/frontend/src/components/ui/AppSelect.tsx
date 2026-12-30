import { Check, ChevronDown } from 'lucide-react'
import { Select as RadixSelect } from 'radix-ui'
import { overlayCollisionPadding } from '#/lib/host-layout'

const EMPTY_SENTINEL = '__uptime_empty__'

export interface SelectOption {
  value: string
  label: string
}

export interface AppSelectProps {
  value: string
  onValueChange: (value: string) => void
  options: Array<SelectOption>
  placeholder?: string
  disabled?: boolean
  variant?: 'field' | 'pill'
  className?: string
  id?: string
  'aria-label'?: string
}

/**
 * 统一 Radix Select 封装（全项目零原生 <select>）：
 * - EMPTY_SENTINEL 兼容 value=""
 * - variant="pill" 用于筛选条，variant="field" 用于抽屉/弹窗表单
 * - Portal + popper + collisionPadding(overlayCollisionPadding()) + z-[80]
 */
export function AppSelect({
  value,
  onValueChange,
  options,
  placeholder,
  disabled,
  variant = 'field',
  className = '',
  id,
  'aria-label': ariaLabel,
}: AppSelectProps) {
  const hasEmptyOption = options.some((opt) => opt.value === '')
  const safeValue = value === '' ? (hasEmptyOption ? EMPTY_SENTINEL : '') : value

  const triggerClass =
    variant === 'pill'
      ? 'inline-flex h-8 pointer-coarse:h-10 max-w-full shrink-0 items-center justify-between gap-1.5 whitespace-nowrap rounded-full border border-transparent bg-[var(--fill)] px-3 text-xs pointer-coarse:text-sm font-medium text-[var(--text)] outline-none transition-colors duration-150 hover:border-[var(--input-border-hover)] focus:border-[var(--input-border-focus)] focus:bg-[var(--block)] data-[placeholder]:text-[var(--text-3)] disabled:opacity-50'
      : 'flex h-8 pointer-coarse:h-10 w-full min-w-0 items-center justify-between gap-2 rounded-lg pointer-coarse:rounded-[10px] border-[1.5px] border-transparent bg-[var(--fill)] px-2.5 pointer-coarse:px-3 text-[14px] pointer-coarse:text-[16px] text-[var(--text)] outline-none transition-colors duration-150 hover:border-[var(--input-border-hover)] focus:border-[var(--input-border-focus)] focus:bg-[var(--block)] data-[placeholder]:text-[var(--text-3)] disabled:opacity-50'

  return (
    <RadixSelect.Root
      value={safeValue}
      onValueChange={(next) =>
        onValueChange(next === EMPTY_SENTINEL ? '' : next)
      }
      disabled={disabled}
    >
      <RadixSelect.Trigger
        id={id}
        aria-label={ariaLabel}
        className={`${triggerClass} ${className}`}
      >
        <span className="min-w-0 flex-1 truncate text-left">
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
          className="z-[80] max-h-72 min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-xl bg-[var(--overlay)] p-1 text-[var(--text)] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 duration-150"
          style={{ boxShadow: 'var(--overlay-shadow)' }}
        >
          <RadixSelect.Viewport className="p-0.5">
            {options.map((opt) => {
              const itemVal = opt.value === '' ? EMPTY_SENTINEL : opt.value
              return (
                <RadixSelect.Item
                  key={itemVal}
                  value={itemVal}
                  className="relative flex cursor-pointer select-none items-center rounded-lg py-1.5 pr-3 pl-7 text-[13px] outline-none transition-colors data-[highlighted]:bg-[var(--fill-hover)] data-[state=checked]:font-medium data-[state=checked]:text-[var(--primary-text)]"
                >
                  <span className="absolute left-2 flex h-3.5 w-3.5 items-center justify-center">
                    <RadixSelect.ItemIndicator>
                      <Check className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                    </RadixSelect.ItemIndicator>
                  </span>
                  <RadixSelect.ItemText>{opt.label}</RadixSelect.ItemText>
                </RadixSelect.Item>
              )
            })}
          </RadixSelect.Viewport>
        </RadixSelect.Content>
      </RadixSelect.Portal>
    </RadixSelect.Root>
  )
}
