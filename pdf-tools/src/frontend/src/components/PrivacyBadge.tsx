import { Server, ShieldCheck } from 'lucide-react'
import { useI18n } from '@/lib/i18n'
import { cn } from '@/lib/utils'

export function PrivacyBadge({
  mode,
  className,
}: {
  mode: 'local' | 'server'
  className?: string
}) {
  const { t } = useI18n()
  const isLocal = mode === 'local'
  return (
    <span
      title={isLocal ? t('badgeLocalDesc') : t('badgeServerDesc')}
      className={cn(
        'inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium whitespace-nowrap select-none',
        isLocal
          ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
          : 'bg-[var(--info-soft)] text-[var(--info-text)]',
        className,
      )}
    >
      {isLocal ? (
        <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
      ) : (
        <Server className="h-3.5 w-3.5 shrink-0" />
      )}
      <span className="leading-none">
        {isLocal ? t('badgeLocal') : t('badgeServer')}
      </span>
    </span>
  )
}
