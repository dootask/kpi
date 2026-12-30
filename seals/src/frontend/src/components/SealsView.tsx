import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Building2,
  CheckCircle2,
  Cpu,
  Edit3,
  FileCheck2,
  MapPin,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Stamp,
} from 'lucide-react'
import { SealFormModal } from '@/components/SealFormModal'
import {
  SealStatusBadge,
  SealTypeTag,
  UserChip,
} from '@/components/SealBadges'
import { setSealStatusApi } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { formatDateTimeShort } from '@/lib/domain'
import { confirmAction, showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type { MeResponse, SealRecord } from '@/lib/types'

export function SealsView({
  seals,
  me,
  highlightedSealId = null,
  onClearHighlight,
  onApplyWithSeal,
  onMutated,
}: {
  seals: Array<SealRecord>
  me: MeResponse | null
  highlightedSealId?: string | null
  onClearHighlight?: () => void
  onApplyWithSeal: (sealId: string) => void
  onMutated: () => void
}) {
  const { t } = useLocale()
  const [formOpen, setFormOpen] = useState(false)
  const [editingSeal, setEditingSeal] = useState<SealRecord | null>(null)
  const [disableTarget, setDisableTarget] = useState<SealRecord | null>(null)
  const [disableReason, setDisableReason] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const disableOpen = Boolean(disableTarget)
  const disablePresence = useAnimatedPresence(disableOpen, 180)
  const retainedDisableRef = useRef<SealRecord | null>(null)
  if (disableOpen && disableTarget) retainedDisableRef.current = disableTarget
  const activeDisableTarget = disableOpen
    ? disableTarget
    : retainedDisableRef.current

  useBackLayer(disableOpen, () => setDisableTarget(null))

  useEffect(() => {
    if (!highlightedSealId || seals.length === 0) return
    const card = document.querySelector<HTMLElement>(
      `[data-seal-id="${CSS.escape(highlightedSealId)}"]`,
    )
    if (card) {
      card.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
    const timer = window.setTimeout(() => {
      onClearHighlight?.()
    }, 4500)
    return () => window.clearTimeout(timer)
  }, [highlightedSealId, seals.length, onClearHighlight])

  const isAdmin = me?.isAdmin ?? false
  const currentUserId = me?.user.userid ?? 0

  function openNew() {
    setEditingSeal(null)
    setFormOpen(true)
  }

  function openEdit(seal: SealRecord) {
    setEditingSeal(seal)
    setFormOpen(true)
  }

  async function handleConfirmDisable() {
    if (!disableTarget) return
    if (!disableReason.trim()) {
      await showToast('warning', '请填写停用/挂失原因')
      return
    }
    setBusyId(disableTarget.id)
    try {
      await setSealStatusApi(
        disableTarget.id,
        'disabled',
        disableReason.trim(),
      )
      await showToast('success', `已挂失/停用印章「${disableTarget.name}」`)
      setDisableTarget(null)
      setDisableReason('')
      onMutated()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusyId(null)
    }
  }

  async function handleEnable(seal: SealRecord) {
    const ok = await confirmAction({
      title: `恢复启用「${seal.name}」？`,
      content: '恢复后印章将回到「在库可用」状态，成员可再次发起用印申请。',
      okType: 'primary',
    })
    if (!ok) return
    setBusyId(seal.id)
    try {
      await setSealStatusApi(seal.id, 'in_stock')
      await showToast('success', `已恢复启用「${seal.name}」`)
      onMutated()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-[var(--text)]">
            企业印章档案库（{seals.length} 枚）
          </h2>
          <p className="mt-0.5 text-xs text-[var(--text-3)]">
            管理实体/电子印章保管人、外带许可、强制留底门禁及挂失停用状态
          </p>
        </div>
        {isAdmin && (
          <button
            type="button"
            onClick={openNew}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-primary px-3.5 text-xs font-medium text-primary-foreground sl-hover-primary"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t('addSeal')}</span>
          </button>
        )}
      </div>

      {seals.length === 0 ? (
        <div className="rounded-2xl bg-[var(--block)] px-6 py-14 text-center">
          <Stamp className="mx-auto h-9 w-9 text-[var(--text-4)]" />
          <div className="mt-2.5 text-sm font-semibold text-[var(--text-2)]">
            {t('emptySeals')}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {seals.map((seal) => {
            const canToggle = isAdmin || seal.keeperId === currentUserId
            const isElectronic = seal.medium === 'electronic'
            const isHighlighted = highlightedSealId === seal.id
            return (
              <div
                key={seal.id}
                data-seal-id={seal.id}
                onClick={isHighlighted ? () => onClearHighlight?.() : undefined}
                className={`flex flex-col justify-between rounded-2xl bg-[var(--block)] p-4 sl-card-hover ${
                  isHighlighted
                    ? 'sl-card-selected ring-2 ring-inset ring-[var(--brand)]'
                    : seal.isOverdue
                      ? 'sl-card-selected-danger ring-1 ring-inset ring-[var(--danger)]/45'
                      : ''
                }`}
              >
                <div>
                  {/* Top Row */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                          seal.status === 'disabled'
                            ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                            : seal.status === 'checked_out'
                              ? 'bg-[var(--info-soft)] text-[var(--info-text)]'
                              : 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                        }`}
                      >
                        {isElectronic ? (
                          <Cpu className="h-4 w-4" />
                        ) : (
                          <Stamp className="h-4 w-4" />
                        )}
                      </span>
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold text-[var(--text)]">
                          {seal.name}
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[var(--text-3)]">
                          <span className="font-mono font-medium">
                            {seal.sealCode}
                          </span>
                          <span>·</span>
                          <span className="truncate">{seal.entityName}</span>
                        </div>
                      </div>
                    </div>
                    <SealStatusBadge
                      status={seal.status}
                      isOverdue={seal.isOverdue}
                    />
                  </div>

                  {/* Governance Badges */}
                  <div className="mt-3 flex flex-wrap items-center gap-1.5">
                    <SealTypeTag sealType={seal.sealType} />
                    <span className="inline-flex items-center rounded-md bg-[var(--fill)] px-1.5 py-0.5 text-[11px] text-[var(--text-2)]">
                      {t(`medium_${seal.medium}`)}
                    </span>
                    <span
                      className={`inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[11px] font-medium ${
                        seal.allowOuting
                          ? 'bg-[var(--info-soft)] text-[var(--info-text)]'
                          : 'bg-[var(--fill)] text-[var(--text-3)]'
                      }`}
                    >
                      <MapPin className="h-3 w-3" />
                      <span>
                        {seal.allowOuting
                          ? t('allowOutingYes')
                          : t('allowOutingNo')}
                      </span>
                    </span>
                    <span
                      className={`inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[11px] font-medium ${
                        seal.requireProof
                          ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                          : 'bg-[var(--fill)] text-[var(--text-3)]'
                      }`}
                    >
                      <FileCheck2 className="h-3 w-3" />
                      <span>
                        {seal.requireProof
                          ? t('requireProofYes')
                          : t('requireProofNo')}
                      </span>
                    </span>
                  </div>

                  {/* Custodian & Location */}
                  <div className="mt-3 space-y-1.5 text-xs text-[var(--text-2)]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[var(--text-3)]">保管人</span>
                      <UserChip
                        userid={seal.keeperId}
                        name={seal.keeperName}
                        avatar={seal.keeperAvatar}
                        size="xs"
                      />
                    </div>
                    {seal.location && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="shrink-0 text-[var(--text-3)]">
                          存放位置
                        </span>
                        <span className="truncate text-right text-[var(--text-2)]">
                          {seal.location}
                        </span>
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[var(--text-3)]">
                        累计用印 / 外带
                      </span>
                      <span className="font-mono font-medium text-[var(--text)]">
                        {seal.usageCount} 次 / {seal.outingCount} 次
                      </span>
                    </div>
                  </div>

                  {/* Active Outing Info */}
                  {seal.status === 'checked_out' && (
                    <div
                      className={`mt-3 rounded-xl p-2.5 text-xs ${
                        seal.isOverdue
                          ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                          : 'bg-[var(--info-soft)] text-[var(--info-text)]'
                      }`}
                    >
                      <div className="font-medium">
                        当前借用人：{seal.currentBorrowerName}
                      </div>
                      <div className="mt-0.5 text-[11px] opacity-90">
                        预计归还：{formatDateTimeShort(seal.expectedReturnAt)}
                        {seal.isOverdue && `（已超期 ${seal.overdueHours}h）`}
                      </div>
                    </div>
                  )}

                  {/* Disabled Reason */}
                  {seal.status === 'disabled' && seal.disabledReason && (
                    <div className="mt-3 rounded-xl bg-[var(--danger-soft)] p-2.5 text-xs text-[var(--danger-text)]">
                      停用原因：{seal.disabledReason}
                    </div>
                  )}
                </div>

                {/* Footer Actions */}
                <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--separator)] pt-3">
                  <button
                    type="button"
                    disabled={seal.status === 'disabled'}
                    onClick={() => onApplyWithSeal(seal.id)}
                    className="inline-flex h-8 items-center gap-1 rounded-full bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)] disabled:opacity-40"
                  >
                    <Building2 className="h-3.5 w-3.5" />
                    <span>{t('applyWithSeal')}</span>
                  </button>

                  <div className="flex items-center gap-1.5">
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => openEdit(seal)}
                        className="inline-flex h-8 items-center gap-1 rounded-full bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text-2)] sl-hover-fill"
                      >
                        <Edit3 className="h-3 w-3" />
                        <span>{t('editSeal')}</span>
                      </button>
                    )}
                    {canToggle && seal.status !== 'disabled' && (
                      <button
                        type="button"
                        disabled={busyId === seal.id}
                        onClick={() => {
                          setDisableTarget(seal)
                          setDisableReason('')
                        }}
                        className="inline-flex h-8 items-center gap-1 rounded-full bg-[var(--danger-soft)] px-2.5 text-xs font-medium text-[var(--danger-text)] hover:opacity-90 disabled:opacity-40"
                      >
                        <ShieldAlert className="h-3 w-3" />
                        <span>{t('disableSeal')}</span>
                      </button>
                    )}
                    {canToggle && seal.status === 'disabled' && (
                      <button
                        type="button"
                        disabled={busyId === seal.id}
                        onClick={() => void handleEnable(seal)}
                        className="inline-flex h-8 items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)] disabled:opacity-40"
                      >
                        <ShieldCheck className="h-3 w-3" />
                        <span>{t('enableSeal')}</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Disable / Report Lost Reason Dialog */}
      {disablePresence.rendered &&
        activeDisableTarget &&
        createPortal(
          <div className="fixed inset-0 z-[75] flex items-center justify-center px-4 pt-[calc(var(--overlay-top,0px)+12px)] pb-[calc(var(--safe-area-bottom,0px)+12px)]">
            <div
              data-state={disablePresence.state}
              onClick={() => setDisableTarget(null)}
              className="sl-backdrop fixed inset-0 bg-[var(--mask)]"
            />
            <div
              role="dialog"
              aria-modal="true"
              data-state={disablePresence.state}
              className="sl-modal-panel relative z-10 flex max-h-full w-full max-w-[420px] flex-col overflow-hidden rounded-2xl bg-[var(--block)] p-5"
              style={{ boxShadow: 'var(--overlay-shadow)' }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex shrink-0 items-center gap-2 text-sm font-semibold text-[var(--danger-text)]">
                <ShieldAlert className="h-4 w-4 shrink-0" />
                <span className="truncate">
                  挂失 / 停用印章「{activeDisableTarget.name}」
                </span>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                <p className="mt-1.5 text-xs text-[var(--text-2)]">
                  停用后将立即触发全局门禁，拦截任何新建用印申请及待盖章单据的执行操作。
                </p>
                <textarea
                  value={disableReason}
                  onChange={(e) => setDisableReason(e.target.value)}
                  placeholder="请填写挂失或停用原因（必填，如印章遗失、磨损报废、公司更名缴销）..."
                  className="sl-textarea mt-3"
                  rows={3}
                />
              </div>
              <div className="mt-4 flex shrink-0 items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDisableTarget(null)}
                  className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center rounded-[10px] md:rounded-lg pointer-coarse:rounded-[10px] bg-[var(--fill-button)] px-4 text-xs text-[var(--text-2)] sl-hover-fill"
                >
                  {t('cancel')}
                </button>
                <button
                  type="button"
                  disabled={busyId === activeDisableTarget.id}
                  onClick={() => void handleConfirmDisable()}
                  className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1 rounded-[10px] md:rounded-lg pointer-coarse:rounded-[10px] bg-[var(--danger)] px-4 text-xs font-medium text-white disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>确认停用</span>
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}

      <SealFormModal
        open={formOpen}
        seal={editingSeal}
        currentUser={me?.user ?? null}
        onClose={() => setFormOpen(false)}
        onSaved={onMutated}
      />
    </div>
  )
}
