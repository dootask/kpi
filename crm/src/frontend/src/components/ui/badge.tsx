import * as React from 'react'
import { cva } from 'class-variance-authority'
import type { VariantProps } from 'class-variance-authority'
import { Slot } from 'radix-ui'

import { cn } from '#/lib/utils.ts'
import { useOptionMeta } from '#/lib/use-options'

// ---- CRM 业务徽章（基于 shadcn Badge + 语义色）----
import { OPPORTUNITY_STATUS } from '#/lib/types'
import type {
  CustomerStatus,
  OpportunityStage,
  OpportunityStatus,
} from '#/lib/types'

const badgeVariants = cva(
  'inline-flex w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-full border border-transparent px-2 py-0.5 text-xs font-medium whitespace-nowrap transition-[color,box-shadow] focus-visible:ring-2 focus-visible:ring-ring/50 [&>svg]:pointer-events-none [&>svg]:size-3',
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground [a&]:hover:bg-brand-hover',
        secondary: 'bg-fill text-text-2 [a&]:hover:bg-fill-hover',
        destructive: 'bg-danger-soft text-danger-text',
        outline: 'border-separator text-foreground [a&]:hover:bg-fill',
        ghost: '[a&]:hover:bg-fill',
        link: 'text-link underline-offset-4 [a&]:hover:underline',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
)

function Badge({
  className,
  variant = 'default',
  asChild = false,
  ...props
}: React.ComponentProps<'span'> &
  VariantProps<typeof badgeVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : 'span'

  return (
    <Comp
      data-slot="badge"
      data-variant={variant}
      className={cn(badgeVariants({ variant }), className)}
      {...props}
    />
  )
}

export { Badge, badgeVariants }

export type Tone =
  | 'gray'
  | 'blue'
  | 'green'
  | 'amber'
  | 'red'
  | 'violet'
  | 'cyan'

// 颜色选择器（管理页选项编辑）复用的 tone 列表。
export const TONES: ReadonlyArray<Tone> = [
  'gray',
  'blue',
  'green',
  'amber',
  'red',
  'violet',
  'cyan',
]

// 选项颜色映射到主题 token：灰=填充、蓝=信息、绿=主色、黄=警告、红=危险，紫/青是 styles.css 里补的
const toneClass: Record<Tone, string> = {
  gray: 'bg-fill text-text-2',
  blue: 'bg-info-soft text-info-text',
  green: 'bg-primary-soft text-primary-text',
  amber: 'bg-warning-soft text-warning-text',
  red: 'bg-danger-soft text-danger-text',
  violet: 'bg-violet-soft text-violet-text',
  cyan: 'bg-cyan-soft text-cyan-text',
}

// 实心小圆点，用于 Select 等无法承载整枚徽章的场景体现状态颜色。
const toneDotClass: Record<Tone, string> = {
  gray: 'bg-text-4',
  blue: 'bg-info',
  green: 'bg-primary',
  amber: 'bg-warning',
  red: 'bg-danger',
  violet: 'bg-violet',
  cyan: 'bg-cyan',
}

export function ToneDot({
  tone = 'gray',
  className,
}: {
  tone?: Tone
  className?: string
}) {
  return (
    <span
      className={cn(
        'inline-block size-2 shrink-0 rounded-full',
        toneDotClass[tone],
        className,
      )}
    />
  )
}

export function ToneBadge({
  tone = 'gray',
  className,
  children,
}: {
  tone?: Tone
  className?: string
  children: React.ReactNode
}) {
  return <Badge className={cn(toneClass[tone], className)}>{children}</Badge>
}

export function CustomerStatusBadge({ status }: { status: CustomerStatus }) {
  const meta = useOptionMeta('customer_status', status)
  return <ToneBadge tone={meta.tone as Tone}>{meta.label}</ToneBadge>
}

export function StageBadge({ stage }: { stage: OpportunityStage }) {
  const meta = useOptionMeta('opportunity_stage', stage)
  return <ToneBadge tone={meta.tone as Tone}>{meta.label}</ToneBadge>
}

const oppStatusTone: Record<OpportunityStatus, Tone> = {
  open: 'blue',
  won: 'green',
  lost: 'red',
}
export function OppStatusBadge({ status }: { status: OpportunityStatus }) {
  return (
    <ToneBadge tone={oppStatusTone[status]}>
      {OPPORTUNITY_STATUS[status]}
    </ToneBadge>
  )
}
