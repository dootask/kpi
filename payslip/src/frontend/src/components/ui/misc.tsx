import { Loader2, Wallet } from 'lucide-react'
import { cn } from '#/lib/utils'
import { useT } from '#/lib/i18n'

export function Spinner({ className }: { className?: string }) {
  return (
    <Loader2 className={cn('size-4 animate-spin text-text-3', className)} />
  )
}

export function Loading({ label }: { label?: string }) {
  const { t } = useT()
  return (
    <div className="flex items-center justify-center gap-2 py-12 text-sm text-text-3">
      <Spinner /> {label ?? t('common.loading')}
    </div>
  )
}

export function EmptyState({
  title,
  hint,
  action,
}: {
  title: string
  hint?: string
  action?: React.ReactNode
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-2xl bg-[var(--block)] px-6 py-14 text-center [[data-slot=dialog-content]_&]:bg-[var(--fill-subtle)] [[data-slot=drawer-content]_&]:bg-[var(--fill-subtle)]">
      <div className="mb-1 flex size-10 items-center justify-center rounded-2xl bg-[var(--fill)] text-text-3">
        <Wallet className="size-5" />
      </div>
      <p className="text-sm font-semibold text-foreground">{title}</p>
      {hint && <p className="max-w-sm text-xs leading-relaxed text-text-2">{hint}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  )
}
