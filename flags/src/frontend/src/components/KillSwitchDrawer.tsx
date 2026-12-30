import { useEffect, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { Drawer } from '@/components/Drawer'
import { EnvBadge } from '@/components/StatusBadge'
import { api, ApiError } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useT } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { EnvKey, FlagRecord } from '@/lib/types'

interface KillSwitchDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  flag: FlagRecord | null
  envKey: EnvKey
  onKilled: () => void
}

export function KillSwitchDrawer({
  open,
  onOpenChange,
  flag,
  envKey,
  onKilled,
}: KillSwitchDrawerProps) {
  const t = useT()
  const displayFlag = useFrozenSnapshot(flag, open)
  const [reason, setReason] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (open) {
      setReason('')
    }
  }, [open, flag])

  const handleConfirm = async () => {
    if (!displayFlag) return
    const finalReason =
      reason.trim() || 'Emergency kill switch triggered from workbench'
    const ok = await confirmAction({
      title: `${t('killTitle')} · ${displayFlag.key}`,
      content: `Target environment: ${envKey.toUpperCase()}\nPending rollout steps (${displayFlag.activeSteps}) will be cancelled immediately.\n\nReason: ${finalReason}`,
      okType: 'danger',
    })
    if (!ok) return

    setSubmitting(true)
    try {
      const res = await api.triggerKillSwitch(
        displayFlag.key,
        envKey,
        finalReason,
      )
      void showToast(
        'warning',
        `${displayFlag.key} killed (rev #${res.revision.revision}, cancelled ${res.cancelledSteps} steps)`,
      )
      onOpenChange(false)
      onKilled()
    } catch (err) {
      void showToast(
        'error',
        err instanceof ApiError ? err.message : String(err),
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      sizeClassName="md:max-w-md"
      title={
        <span className="inline-flex items-center gap-2 text-[var(--danger-text)]">
          <AlertTriangle className="size-4 shrink-0" />
          <span>{t('killTitle')}</span>
        </span>
      }
      description={displayFlag ? `${displayFlag.name} (${displayFlag.key})` : undefined}
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill-button)] px-3.5 text-[13px] font-medium text-[var(--text-2)] ff-hover-button"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleConfirm()}
            className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--danger)] px-4 text-[13px] font-medium text-white hover:bg-[var(--danger-hover)] disabled:opacity-50"
          >
            <AlertTriangle className="size-3.5" />
            {submitting ? t('loading') : t('killConfirmBtn')}
          </button>
        </>
      }
    >
      {displayFlag && (
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            <EnvBadge env={envKey} />
            <span className="font-mono text-xs text-[var(--text-3)]">
              rev #{displayFlag.envState.currentRevision}
            </span>
          </div>

          <div className="rounded-xl bg-[var(--danger-soft)] p-3.5 text-xs leading-relaxed text-[var(--danger-text)]">
            {t('killWarning')}
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('killReasonLabel')}
            </label>
            <textarea
              rows={3}
              className="ff-textarea"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t('killReasonPlaceholder')}
            />
          </div>
        </div>
      )}
    </Drawer>
  )
}
