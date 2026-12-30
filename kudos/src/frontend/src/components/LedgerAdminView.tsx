import { useEffect, useRef, useState } from 'react'
import {
  CheckCircle2,
  ClipboardCheck,
  Edit3,
  Plus,
  ReceiptText,
  Settings2,
  Ticket,
  Trash2,
  Users,
  X,
  XCircle,
} from 'lucide-react'
import {
  BADGE_COLOR_OPTIONS,
  BADGE_ICON_OPTIONS,
  RedemptionStatusBadge,
  RewardItemIcon,
  UserAvatar,
  ValueBadgePill,
} from '@/components/KudosBadges'
import { AppSelect } from '@/components/ui/AppSelect'
import {
  cancelRedemptionApi,
  createBadgeApi,
  deleteBadgeApi,
  fetchLedger,
  fetchRedemptions,
  fulfillRedemptionApi,
  updateBadgeApi,
  updateSettingsApi,
} from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import {
  confirmAction,
  pickDooTaskGroup,
  showToast,
  useDooTask,
} from '@/lib/dootask'
import { type MessageKey, useLocale } from '@/lib/i18n'
import type {
  BadgeColorKey,
  CultureSettings,
  LedgerEntry,
  RedemptionRecord,
  RedemptionStatus,
  ValueBadge,
} from '@/lib/types'
import { useAnimatedPresence } from '@/lib/use-animated-presence'

type SubTab = 'mine' | 'fulfillment' | 'config'

interface LedgerAdminViewProps {
  isAdmin: boolean
  settings: CultureSettings | null
  badges: Array<ValueBadge>
  onChanged: () => void
}

export function LedgerAdminView({
  isAdmin,
  settings,
  badges,
  onChanged,
}: LedgerAdminViewProps) {
  const { t } = useLocale()
  const { hosted } = useDooTask()

  const [subTab, setSubTab] = useState<SubTab>('mine')
  const [myRedemptions, setMyRedemptions] = useState<Array<RedemptionRecord>>(
    [],
  )
  const [allRedemptions, setAllRedemptions] = useState<Array<RedemptionRecord>>(
    [],
  )
  const [fulfillStatusFilter, setFulfillStatusFilter] = useState<
    RedemptionStatus | 'all'
  >('all')
  const [ledgerScope, setLedgerScope] = useState<'mine' | 'all'>('mine')
  const [ledger, setLedger] = useState<Array<LedgerEntry>>([])
  const [reloadTick, setReloadTick] = useState(0)

  // Fulfill modal + frozen snapshot
  const [fulfillTarget, setFulfillTarget] = useState<RedemptionRecord | null>(
    null,
  )
  const frozenFulfillRef = useRef<RedemptionRecord | null>(null)
  if (fulfillTarget) frozenFulfillRef.current = fulfillTarget
  const activeFulfill = fulfillTarget ?? frozenFulfillRef.current
  const fulfillPresence = useAnimatedPresence(Boolean(fulfillTarget), 180)
  useBackLayer(Boolean(fulfillTarget), () => setFulfillTarget(null))
  const [voucherCode, setVoucherCode] = useState('')
  const [adminNote, setAdminNote] = useState('')
  const [fulfilling, setFulfilling] = useState(false)

  // Cancel / Reject modal + frozen snapshot
  const [cancelTarget, setCancelTarget] = useState<RedemptionRecord | null>(
    null,
  )
  const frozenCancelRef = useRef<RedemptionRecord | null>(null)
  if (cancelTarget) frozenCancelRef.current = cancelTarget
  const activeCancel = cancelTarget ?? frozenCancelRef.current
  const cancelPresence = useAnimatedPresence(Boolean(cancelTarget), 180)
  useBackLayer(Boolean(cancelTarget), () => setCancelTarget(null))
  const [cancelReason, setCancelReason] = useState('')
  const [cancelling, setCancelling] = useState(false)

  // Culture settings form
  const [allowanceVal, setAllowanceVal] = useState<number>(
    settings?.monthlyAllowance ?? 100,
  )
  const [wallDialogId, setWallDialogId] = useState<number>(
    settings?.wallDialogId ?? 0,
  )
  const [wallDialogName, setWallDialogName] = useState<string>(
    settings?.wallDialogName ?? '',
  )
  const [wallSyncEnabled, setWallSyncEnabled] = useState<boolean>(
    settings?.wallSyncEnabled ?? true,
  )
  const [savingSettings, setSavingSettings] = useState(false)

  // Value Badge Editor Modal
  const [badgeModalOpen, setBadgeModalOpen] = useState(false)
  const [editingBadge, setEditingBadge] = useState<ValueBadge | null>(null)
  const badgePresence = useAnimatedPresence(badgeModalOpen, 180)
  useBackLayer(badgeModalOpen, () => setBadgeModalOpen(false))
  const [bName, setBName] = useState('')
  const [bNameEn, setBNameEn] = useState('')
  const [bDesc, setBDesc] = useState('')
  const [bIcon, setBIcon] = useState('award')
  const [bColor, setBColor] = useState<BadgeColorKey>('emerald')
  const [savingBadge, setSavingBadge] = useState(false)

  useEffect(() => {
    if (!settings) return
    setAllowanceVal(settings.monthlyAllowance)
    setWallDialogId(settings.wallDialogId)
    setWallDialogName(settings.wallDialogName)
    setWallSyncEnabled(settings.wallSyncEnabled)
  }, [settings])

  useEffect(() => {
    let cancelled = false
    async function load() {
      const [myRd, led, allRd] = await Promise.all([
        fetchRedemptions({ scope: 'mine' }).catch(() => null),
        fetchLedger(isAdmin ? ledgerScope : 'mine').catch(() => null),
        isAdmin
          ? fetchRedemptions({
              scope: 'all',
              status: fulfillStatusFilter,
            }).catch(() => null)
          : Promise.resolve(null),
      ])
      if (cancelled) return
      if (myRd) setMyRedemptions(myRd.items ?? [])
      if (led) setLedger(led.items ?? [])
      if (allRd) setAllRedemptions(allRd.items ?? [])
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [isAdmin, ledgerScope, fulfillStatusFilter, reloadTick])

  function refreshAll() {
    setReloadTick((n) => n + 1)
    onChanged()
  }

  async function handleFulfill() {
    if (!fulfillTarget) return
    setFulfilling(true)
    try {
      await fulfillRedemptionApi(fulfillTarget.id, {
        voucherCode: voucherCode.trim(),
        adminNote: adminNote.trim(),
      })
      void showToast('success', t('fulfillSuccessToast'))
      setFulfillTarget(null)
      refreshAll()
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setFulfilling(false)
    }
  }

  async function handleCancel() {
    if (!cancelTarget) return
    setCancelling(true)
    try {
      await cancelRedemptionApi(cancelTarget.id, cancelReason.trim())
      void showToast('success', t('cancelSuccessToast'))
      setCancelTarget(null)
      refreshAll()
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setCancelling(false)
    }
  }

  async function handlePickGroup() {
    const g = await pickDooTaskGroup(wallDialogId)
    if (!g) return
    setWallDialogId(g.dialogId)
    setWallDialogName(g.name)
  }

  async function handleSaveSettings() {
    setSavingSettings(true)
    try {
      await updateSettingsApi({
        monthlyAllowance: allowanceVal,
        wallDialogId,
        wallDialogName,
        wallSyncEnabled,
      })
      void showToast('success', t('settingsSavedToast'))
      refreshAll()
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setSavingSettings(false)
    }
  }

  function openBadgeModal(b: ValueBadge | null) {
    setEditingBadge(b)
    if (b) {
      setBName(b.name)
      setBNameEn(b.nameEn)
      setBDesc(b.description)
      setBIcon(b.icon)
      setBColor(b.color)
    } else {
      setBName('')
      setBNameEn('')
      setBDesc('')
      setBIcon('award')
      setBColor('emerald')
    }
    setBadgeModalOpen(true)
  }

  async function handleSaveBadge() {
    if (!bName.trim()) return
    setSavingBadge(true)
    try {
      if (editingBadge) {
        await updateBadgeApi(editingBadge.id, {
          name: bName.trim(),
          nameEn: bNameEn.trim(),
          description: bDesc.trim(),
          icon: bIcon,
          color: bColor,
        })
      } else {
        await createBadgeApi({
          name: bName.trim(),
          nameEn: bNameEn.trim(),
          description: bDesc.trim(),
          icon: bIcon,
          color: bColor,
        })
      }
      void showToast('success', t('badgeSavedToast'))
      setBadgeModalOpen(false)
      refreshAll()
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setSavingBadge(false)
    }
  }

  async function handleDeleteBadge(b: ValueBadge) {
    const ok = await confirmAction({
      title: t('delete'),
      content: t('deleteBadgeConfirm'),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deleteBadgeApi(b.id)
      void showToast('success', t('badgeDeletedToast'))
      refreshAll()
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  const pendingCount = allRedemptions.filter(
    (r) => r.status === 'pending',
  ).length

  return (
    <div className="kd-safe-bottom -mx-4 flex-1 space-y-4 overflow-y-auto px-4 md:-mx-6 md:px-6">
      {/* 二级页签 */}
      <div className="flex items-center gap-2">
        <div className="inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-[12px] bg-[var(--fill)] p-0.5 kd-no-scrollbar">
          <button
            type="button"
            onClick={() => setSubTab('mine')}
            className={`inline-flex h-8 items-center gap-1.5 rounded-[10px] px-3 text-xs whitespace-nowrap transition md:h-7 ${
              subTab === 'mine'
                ? 'bg-[var(--segment)] font-semibold text-[var(--text)] shadow-xs'
                : 'font-medium text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
          >
            <ReceiptText className="h-3.5 w-3.5" />
            <span>{t('subTabMyLedger')}</span>
          </button>

          {isAdmin && (
            <button
              type="button"
              onClick={() => setSubTab('fulfillment')}
              className={`inline-flex h-8 items-center gap-1.5 rounded-[10px] px-3 text-xs whitespace-nowrap transition md:h-7 ${
                subTab === 'fulfillment'
                  ? 'bg-[var(--segment)] font-semibold text-[var(--text)] shadow-xs'
                  : 'font-medium text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
            >
              <ClipboardCheck className="h-3.5 w-3.5" />
              <span>{t('subTabFulfillment')}</span>
              {pendingCount > 0 && (
                <span className="inline-flex h-[16px] min-w-[16px] shrink-0 items-center justify-center rounded-full bg-[var(--warning-soft)] px-1 text-[10px] font-semibold leading-none tabular-nums text-[var(--warning-text)]">
                  <span>{pendingCount}</span>
                </span>
              )}
            </button>
          )}

          {isAdmin && (
            <button
              type="button"
              onClick={() => setSubTab('config')}
              className={`inline-flex h-8 items-center gap-1.5 rounded-[10px] px-3 text-xs whitespace-nowrap transition md:h-7 ${
                subTab === 'config'
                  ? 'bg-[var(--segment)] font-semibold text-[var(--text)] shadow-xs'
                  : 'font-medium text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
            >
              <Settings2 className="h-3.5 w-3.5" />
              <span>{t('subTabCultureConfig')}</span>
            </button>
          )}
        </div>
      </div>

      {/* 子视图 1：我的收支与兑换 */}
      {subTab === 'mine' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* 我的福利兑换记录 */}
          <section className="rounded-2xl bg-[var(--block)] p-4 lg:col-span-5">
            <h2 className="mb-3 text-sm font-bold text-[var(--text)]">
              {t('myRedemptionsTitle')}
            </h2>
            {myRedemptions.length === 0 ? (
              <p className="py-8 text-center text-xs text-[var(--text-3)]">
                {t('noRedemptions')}
              </p>
            ) : (
              <div className="space-y-2.5">
                {myRedemptions.map((rec) => (
                  <div
                    key={rec.id}
                    className="rounded-xl bg-[var(--block-2)] p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--primary-soft)] text-[var(--primary-text)]">
                          <RewardItemIcon
                            icon={rec.rewardIcon}
                            className="h-4 w-4"
                          />
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-[var(--text)]">
                            {rec.rewardTitle} × {rec.quantity}
                          </p>
                          <p className="text-[11px] tabular-nums text-[var(--text-3)]">
                            -{rec.pointsSpent} {t('ptsUnit')} ·{' '}
                            {rec.createdAt.slice(0, 16).replace('T', ' ')}
                          </p>
                        </div>
                      </div>
                      <RedemptionStatusBadge status={rec.status} />
                    </div>

                    {rec.voucherCode && (
                      <div className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-[var(--primary-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--primary-text)]">
                        <Ticket className="h-3.5 w-3.5" />
                        <span>
                          {t('voucherCodeLabel')}: {rec.voucherCode}
                        </span>
                      </div>
                    )}

                    {rec.adminNote && (
                      <p className="mt-1.5 text-[11px] text-[var(--text-2)]">
                        {t('adminNoteLabel')}: {rec.adminNote}
                      </p>
                    )}

                    {rec.status === 'pending' && (
                      <div className="mt-2 flex justify-end">
                        <button
                          type="button"
                          onClick={() => {
                            setCancelReason('')
                            setCancelTarget(rec)
                          }}
                          className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--danger-soft)] px-2.5 text-[11px] font-medium text-[var(--danger-text)] transition hover:opacity-90"
                        >
                          <XCircle className="h-3 w-3" />
                          <span>{t('cancelSelfBtn')}</span>
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* 积分收支明细账本 */}
          <section className="rounded-2xl bg-[var(--block)] p-4 lg:col-span-7">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-[var(--text)]">
                {t('myLedgerTitle')}
              </h2>
              {isAdmin && (
                <AppSelect
                  variant="pill"
                  surface="card"
                  value={ledgerScope}
                  onValueChange={(v) => setLedgerScope(v as 'mine' | 'all')}
                  options={[
                    { value: 'mine', label: t('ledgerScopeMine') },
                    { value: 'all', label: t('ledgerScopeAll') },
                  ]}
                />
              )}
            </div>

            {ledger.length === 0 ? (
              <p className="py-8 text-center text-xs text-[var(--text-3)]">
                {t('noLedger')}
              </p>
            ) : (
              <div className="divide-y divide-[var(--separator)]">
                {ledger.map((row) => (
                  <div
                    key={row.id}
                    className="flex items-center justify-between gap-3 py-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-semibold text-[var(--text)]">
                          {t(`kind_${row.kind}` as MessageKey)}
                        </span>
                        {ledgerScope === 'all' && (
                          <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 text-[10px] text-[var(--text-2)]">
                            {row.userName}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 truncate text-[11px] text-[var(--text-3)]">
                        {row.note}
                      </p>
                    </div>
                    <div className="shrink-0 text-right tabular-nums">
                      <p
                        className={`text-sm font-bold ${
                          row.delta >= 0
                            ? 'text-[var(--primary-text)]'
                            : 'text-[var(--danger-text)]'
                        }`}
                      >
                        {row.delta >= 0 ? `+${row.delta}` : row.delta}
                      </p>
                      <p className="text-[10px] text-[var(--text-3)]">
                        {row.createdAt.slice(0, 16).replace('T', ' ')}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* 子视图 2：行政 / HR 兑换核销台 */}
      {subTab === 'fulfillment' && isAdmin && (
        <section className="space-y-3 rounded-2xl bg-[var(--block)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[var(--text)]">
              {t('subTabFulfillment')}
            </h2>
            <AppSelect
              variant="pill"
              surface="card"
              value={fulfillStatusFilter}
              onValueChange={(v) =>
                setFulfillStatusFilter(v as RedemptionStatus | 'all')
              }
              options={[
                { value: 'all', label: t('status_all') },
                { value: 'pending', label: t('status_pending') },
                { value: 'fulfilled', label: t('status_fulfilled') },
                { value: 'cancelled', label: t('status_cancelled') },
              ]}
            />
          </div>

          {allRedemptions.length === 0 ? (
            <p className="py-10 text-center text-xs text-[var(--text-3)]">
              {t('noRedemptions')}
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {allRedemptions.map((rec) => (
                <div
                  key={rec.id}
                  className="flex flex-col justify-between rounded-xl bg-[var(--block-2)] p-3.5"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <UserAvatar
                          userid={rec.userid}
                          name={rec.userName}
                          avatar={rec.userAvatar}
                          size="md"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-[var(--text)]">
                            {rec.userName} · {rec.rewardTitle} × {rec.quantity}
                          </p>
                          <p className="text-[11px] tabular-nums text-[var(--text-3)]">
                            {rec.pointsSpent} {t('ptsUnit')} ·{' '}
                            {rec.createdAt.slice(0, 16).replace('T', ' ')}
                          </p>
                        </div>
                      </div>
                      <RedemptionStatusBadge status={rec.status} />
                    </div>

                    {rec.userNote && (
                      <p className="mt-2 rounded-lg bg-[var(--block)] px-2.5 py-1.5 text-xs text-[var(--text-2)]">
                        {t('userNoteLabel')}: {rec.userNote}
                      </p>
                    )}

                    {rec.voucherCode && (
                      <p className="mt-2 text-xs font-semibold text-[var(--primary-text)]">
                        {t('voucherCodeLabel')}: {rec.voucherCode}
                      </p>
                    )}
                    {rec.adminNote && (
                      <p className="mt-1 text-[11px] text-[var(--text-3)]">
                        {t('adminNoteLabel')}: {rec.adminNote}
                      </p>
                    )}
                  </div>

                  {rec.status === 'pending' && (
                    <div className="mt-3 flex items-center justify-end gap-2 border-t border-[var(--separator)] pt-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          setCancelReason('')
                          setCancelTarget(rec)
                        }}
                        className="inline-flex h-8 items-center gap-1 rounded-full bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)] transition hover:opacity-90"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        <span>{t('rejectRefundBtn')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setVoucherCode('')
                          setAdminNote('')
                          setFulfillTarget(rec)
                        }}
                        className="inline-flex h-8 items-center gap-1 rounded-full bg-primary px-3 text-xs font-semibold text-primary-foreground transition kd-hover-primary"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>{t('fulfillBtn')}</span>
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* 子视图 3：文化规则与徽章管理 */}
      {subTab === 'config' && isAdmin && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* 规则配置 */}
          <section className="space-y-4 rounded-2xl bg-[var(--block)] p-4 lg:col-span-5">
            <h2 className="text-sm font-bold text-[var(--text)]">
              {t('subTabCultureConfig')}
            </h2>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold">
                {t('configAllowanceTitle')}
              </label>
              <p className="text-[11px] text-[var(--text-3)]">
                {t('configAllowanceDesc')}
              </p>
              <input
                type="number"
                min={10}
                max={10000}
                value={allowanceVal}
                onChange={(e) =>
                  setAllowanceVal(Math.max(10, Number(e.target.value) || 100))
                }
                className="kd-input tabular-nums"
              />
            </div>

            <div className="space-y-2">
              <label className="text-xs font-semibold">
                {t('configWallGroupTitle')}
              </label>
              <p className="text-[11px] text-[var(--text-3)]">
                {t('configWallGroupDesc')}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {hosted ? (
                  <button
                    type="button"
                    onClick={() => void handlePickGroup()}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)] transition hover:bg-[var(--primary-soft-hover)] md:h-8"
                  >
                    <Users className="h-3.5 w-3.5" />
                    <span>{t('pickGroupBtn')}</span>
                  </button>
                ) : (
                  <input
                    type="number"
                    min={0}
                    value={wallDialogId || ''}
                    onChange={(e) => {
                      const v = Math.max(0, Number(e.target.value) || 0)
                      setWallDialogId(v)
                      setWallDialogName(v > 0 ? `群组 #${v}` : '')
                    }}
                    placeholder="Dialog ID"
                    className="kd-input w-36 tabular-nums"
                  />
                )}

                {wallDialogId > 0 ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--fill)] px-3 py-1 text-xs font-medium text-[var(--text)]">
                    <span>{wallDialogName || `#${wallDialogId}`}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setWallDialogId(0)
                        setWallDialogName('')
                      }}
                      className="text-[var(--text-3)] hover:text-[var(--text)]"
                      aria-label={t('clearGroupBtn')}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ) : (
                  <span className="text-xs text-[var(--text-3)]">
                    {t('groupNotBound')}
                  </span>
                )}
              </div>
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={wallSyncEnabled}
                onChange={(e) => setWallSyncEnabled(e.target.checked)}
                className="h-4 w-4 accent-[var(--brand)]"
              />
              <span>{t('configSyncSwitch')}</span>
            </label>

            <button
              type="button"
              disabled={savingSettings}
              onClick={() => void handleSaveSettings()}
              className="inline-flex h-9 items-center rounded-full bg-primary px-5 text-xs font-semibold text-primary-foreground transition kd-hover-primary disabled:opacity-50 md:h-8"
            >
              {savingSettings ? t('saving') : t('save')}
            </button>
          </section>

          {/* 价值观徽章 CRUD */}
          <section className="space-y-3 rounded-2xl bg-[var(--block)] p-4 lg:col-span-7">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-[var(--text)]">
                {t('badgesSectionTitle')}
              </h2>
              <button
                type="button"
                onClick={() => openBadgeModal(null)}
                className="inline-flex h-8 items-center gap-1 rounded-full bg-primary px-3 text-xs font-medium text-primary-foreground transition kd-hover-primary"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{t('addBadgeBtn')}</span>
              </button>
            </div>

            <div className="space-y-2">
              {badges.map((b) => (
                <div
                  key={b.id}
                  className="flex items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-3 py-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <ValueBadgePill
                        name={b.name}
                        nameEn={b.nameEn}
                        icon={b.icon}
                        color={b.color}
                      />
                      {b.nameEn && (
                        <span className="text-[11px] text-[var(--text-3)]">
                          {b.nameEn}
                        </span>
                      )}
                    </div>
                    {b.description && (
                      <p className="mt-1 truncate text-xs text-[var(--text-2)]">
                        {b.description}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openBadgeModal(b)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] kd-hover-fill"
                      aria-label={t('edit')}
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteBadge(b)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--danger-soft)] text-[var(--danger-text)]"
                      aria-label={t('delete')}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* 核销发放弹窗 */}
      {fulfillPresence.rendered && activeFulfill && (
        <div
          data-state={fulfillPresence.state}
          onClick={() => setFulfillTarget(null)}
          className="kd-backdrop fixed inset-0 z-50 flex items-center justify-center bg-[var(--mask)] px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]"
        >
          <div
            role="dialog"
            aria-modal="true"
            data-state={fulfillPresence.state}
            onClick={(e) => e.stopPropagation()}
            className="kd-modal-panel flex max-h-full w-full max-w-md flex-col overflow-hidden rounded-2xl bg-[var(--overlay)] text-[var(--text)]"
            style={{ boxShadow: 'var(--overlay-shadow)' }}
          >
            <div className="flex shrink-0 items-center justify-between border-b border-[var(--separator)] px-5 py-4">
              <h3 className="text-sm font-bold">{t('fulfillModalTitle')}</h3>
              <button
                type="button"
                onClick={() => setFulfillTarget(null)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] kd-hover-fill"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto px-5 py-4">
              <p className="text-xs text-[var(--text-2)]">
                {activeFulfill.userName} · {activeFulfill.rewardTitle} ×{' '}
                {activeFulfill.quantity}
              </p>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold">
                  {t('voucherCodeLabel')}
                </label>
                <input
                  type="text"
                  value={voucherCode}
                  onChange={(e) => setVoucherCode(e.target.value)}
                  placeholder={t('fulfillVoucherPlaceholder')}
                  className="kd-input"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold">
                  {t('adminNoteLabel')}
                </label>
                <textarea
                  rows={2}
                  value={adminNote}
                  onChange={(e) => setAdminNote(e.target.value)}
                  placeholder={t('fulfillNotePlaceholder')}
                  className="kd-textarea"
                />
              </div>
            </div>
            <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--separator)] px-5 py-3.5">
              <button
                type="button"
                onClick={() => setFulfillTarget(null)}
                className="inline-flex h-9 items-center rounded-full bg-[var(--fill-button)] px-4 text-xs font-medium md:h-8"
              >
                {t('cancel')}
              </button>
              <button
                type="button"
                disabled={fulfilling}
                onClick={() => void handleFulfill()}
                className="inline-flex h-9 items-center rounded-full bg-primary px-4 text-xs font-semibold text-primary-foreground transition kd-hover-primary disabled:opacity-50 md:h-8"
              >
                {fulfilling ? t('saving') : t('fulfillBtn')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 取消 / 驳回退分弹窗 */}
      {cancelPresence.rendered && activeCancel && (
        <div
          data-state={cancelPresence.state}
          onClick={() => setCancelTarget(null)}
          className="kd-backdrop fixed inset-0 z-50 flex items-center justify-center bg-[var(--mask)] px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]"
        >
          <div
            role="dialog"
            aria-modal="true"
            data-state={cancelPresence.state}
            onClick={(e) => e.stopPropagation()}
            className="kd-modal-panel flex max-h-full w-full max-w-md flex-col overflow-hidden rounded-2xl bg-[var(--overlay)] text-[var(--text)]"
            style={{ boxShadow: 'var(--overlay-shadow)' }}
          >
            <div className="flex shrink-0 items-center justify-between border-b border-[var(--separator)] px-5 py-4">
              <h3 className="text-sm font-bold">{t('cancelReasonTitle')}</h3>
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] kd-hover-fill"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4">
              <p className="text-xs text-[var(--text-2)]">
                {activeCancel.rewardTitle} (+{activeCancel.pointsSpent}{' '}
                {t('ptsUnit')})
              </p>
              <textarea
                rows={2}
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder={t('cancelReasonPlaceholder')}
                className="kd-textarea"
              />
            </div>
            <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--separator)] px-5 py-3.5">
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                className="inline-flex h-9 items-center rounded-full bg-[var(--fill-button)] px-4 text-xs font-medium md:h-8"
              >
                {t('cancel')}
              </button>
              <button
                type="button"
                disabled={cancelling}
                onClick={() => void handleCancel()}
                className="inline-flex h-9 items-center rounded-full bg-[var(--danger)] px-4 text-xs font-semibold text-white transition hover:bg-[var(--danger-hover)] disabled:opacity-50 md:h-8"
              >
                {t('confirm')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 价值观徽章编辑弹窗 */}
      {badgePresence.rendered && (
        <div
          data-state={badgePresence.state}
          onClick={() => setBadgeModalOpen(false)}
          className="kd-backdrop fixed inset-0 z-50 flex items-center justify-center bg-[var(--mask)] px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]"
        >
          <div
            role="dialog"
            aria-modal="true"
            data-state={badgePresence.state}
            onClick={(e) => e.stopPropagation()}
            className="kd-modal-panel flex max-h-full w-full max-w-md flex-col overflow-hidden rounded-2xl bg-[var(--overlay)] text-[var(--text)]"
            style={{ boxShadow: 'var(--overlay-shadow)' }}
          >
            <div className="flex shrink-0 items-center justify-between border-b border-[var(--separator)] px-5 py-4">
              <h3 className="text-sm font-bold">
                {editingBadge ? t('badgeModalEdit') : t('badgeModalCreate')}
              </h3>
              <button
                type="button"
                onClick={() => setBadgeModalOpen(false)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] kd-hover-fill"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto px-5 py-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold">
                    {t('badgeNameLabel')} *
                  </label>
                  <input
                    type="text"
                    value={bName}
                    onChange={(e) => setBName(e.target.value)}
                    className="kd-input"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold">
                    {t('badgeNameEnLabel')}
                  </label>
                  <input
                    type="text"
                    value={bNameEn}
                    onChange={(e) => setBNameEn(e.target.value)}
                    className="kd-input"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold">
                    {t('badgeIconLabel')}
                  </label>
                  <AppSelect
                    value={bIcon}
                    onValueChange={setBIcon}
                    options={BADGE_ICON_OPTIONS}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold">
                    {t('badgeColorLabel')}
                  </label>
                  <AppSelect
                    value={bColor}
                    onValueChange={(v) => setBColor(v as BadgeColorKey)}
                    options={BADGE_COLOR_OPTIONS}
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold">
                  {t('badgeDescLabel')}
                </label>
                <textarea
                  rows={2}
                  value={bDesc}
                  onChange={(e) => setBDesc(e.target.value)}
                  className="kd-textarea"
                />
              </div>
            </div>
            <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--separator)] px-5 py-3.5">
              <button
                type="button"
                onClick={() => setBadgeModalOpen(false)}
                className="inline-flex h-9 items-center rounded-full bg-[var(--fill-button)] px-4 text-xs font-medium md:h-8"
              >
                {t('cancel')}
              </button>
              <button
                type="button"
                disabled={savingBadge || !bName.trim()}
                onClick={() => void handleSaveBadge()}
                className="inline-flex h-9 items-center rounded-full bg-primary px-4 text-xs font-semibold text-primary-foreground transition kd-hover-primary disabled:opacity-50 md:h-8"
              >
                {savingBadge ? t('saving') : t('save')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
