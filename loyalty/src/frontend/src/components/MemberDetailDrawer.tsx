import { useCallback, useEffect, useState } from 'react'
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Coins,
  Gift,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Ticket,
} from 'lucide-react'
import { api } from '@/lib/api'
import { hostConfirm, hostToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { MemberDetailPayload } from '@/lib/types'
import {
  PrimaryButton,
  RightDrawer,
  SecondaryButton,
  StatusPill,
  formatPoints,
  memberStatusTone,
  tierTone,
} from './CommonUI'

export interface MemberDetailDrawerProps {
  open: boolean
  memberId: string | null
  onClose: () => void
  onChanged: () => void
  onOpenEarn: (memberNo: string, mode: 'earn' | 'reverse') => void
  onOpenRedeem: (memberNo: string) => void
  onOpenFraud: (memberNo: string) => void
}

export default function MemberDetailDrawer({
  open,
  memberId,
  onClose,
  onChanged,
  onOpenEarn,
  onOpenRedeem,
  onOpenFraud,
}: MemberDetailDrawerProps) {
  const { lang, t } = useI18n()
  const [detail, setDetail] = useState<MemberDetailPayload | null>(null)
  const [loading, setLoading] = useState(false)
  const [subTab, setSubTab] = useState<'ledger' | 'coupons' | 'consents'>(
    'ledger',
  )
  const [busyAction, setBusyAction] = useState(false)

  const load = useCallback(async (id: string) => {
    setLoading(true)
    try {
      const data = await api.getMember(id)
      setDetail(data)
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (open && memberId) {
      void load(memberId)
    }
  }, [open, memberId, load])

  const display = useFrozenSnapshot(detail, open)
  const mem = display?.member
  const bal = display?.balance

  const handleToggleConsent = async (
    consentType: 'loyalty_program' | 'marketing' | 'data_analytics',
    currentGranted: boolean,
  ) => {
    if (!mem) return
    const nextStatus = currentGranted ? 'withdrawn' : 'granted'
    if (nextStatus === 'withdrawn') {
      const ok = await hostConfirm({
        title: lang === 'zh' ? '确认撤回客户同意' : 'Withdraw Customer Consent',
        content:
          lang === 'zh'
            ? `确认记录会员 ${mem.memberNo} 撤回「${consentType}」同意吗？撤回基础积分计划同意将立即脱敏并阻止新增入账与兑换。`
            : `Record withdrawal of ${consentType} consent for ${mem.memberNo}? Withdrawing loyalty program consent immediately masks profile fields and blocks new earn/redemption.`,
      })
      if (!ok) return
    }
    setBusyAction(true)
    try {
      await api.updateConsent(mem.id, {
        consentType,
        status: nextStatus,
        channel: lang === 'zh' ? '工作台隐私治理' : 'Workspace Privacy Center',
        sourceNote:
          nextStatus === 'withdrawn'
            ? '客户要求撤回同意'
            : '客户重新确认授权同意',
      })
      await hostToast(
        'success',
        lang === 'zh' ? '客户同意状态已更新' : 'Consent status updated',
      )
      await load(mem.id)
      onChanged()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setBusyAction(false)
    }
  }

  const handleRecomputeTier = async () => {
    if (!mem) return
    setBusyAction(true)
    try {
      await api.recomputeTier(mem.id)
      await hostToast(
        'success',
        lang === 'zh'
          ? '已按周期快照重新评估等级'
          : 'Tier evaluated from cycle snapshot',
      )
      await load(mem.id)
      onChanged()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setBusyAction(false)
    }
  }

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title={
        mem
          ? `${mem.displayName} · ${mem.memberNo}`
          : lang === 'zh'
            ? '会员账本详情'
            : 'Member Ledger Detail'
      }
      subtitle={
        mem
          ? `${mem.tierName} · ${mem.storeScope} · ${mem.phoneMasked}`
          : undefined
      }
      widthClass="md:w-[740px]"
      footer={
        mem ? (
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <SecondaryButton
                danger
                size="sm"
                onClick={() => onOpenFraud(mem.memberNo)}
              >
                <ShieldAlert className="h-3.5 w-3.5" />
                {t('btnFlagFraud')}
              </SecondaryButton>
            </div>
            <div className="flex items-center gap-2">
              <SecondaryButton
                size="sm"
                onClick={() => onOpenEarn(mem.memberNo, 'reverse')}
              >
                {lang === 'zh' ? '退款冲正' : 'Reverse'}
              </SecondaryButton>
              <SecondaryButton
                size="sm"
                onClick={() => onOpenRedeem(mem.memberNo)}
              >
                <Gift className="h-3.5 w-3.5" />
                {t('btnRedeem')}
              </SecondaryButton>
              <PrimaryButton
                size="sm"
                onClick={() => onOpenEarn(mem.memberNo, 'earn')}
              >
                <Coins className="h-3.5 w-3.5" />
                {lang === 'zh' ? '订单入账' : 'Post Earn'}
              </PrimaryButton>
            </div>
          </div>
        ) : undefined
      }
    >
      {loading && !mem ? (
        <div className="space-y-3 py-6">
          <div className="h-24 animate-pulse rounded-xl bg-[var(--fill)]" />
          <div className="h-40 animate-pulse rounded-xl bg-[var(--fill)]" />
        </div>
      ) : mem && bal ? (
        <div className="space-y-5">
          {mem.status === 'frozen' ? (
            <div className="flex items-start gap-2.5 rounded-xl bg-[var(--danger-soft)] p-3.5 text-xs text-[var(--danger-text)]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="min-w-0">
                <div className="font-semibold">
                  {lang === 'zh'
                    ? '该会员账户处于风控冻结状态（流水完整保留，禁止入账与兑换）'
                    : 'Account Frozen for Anti-Fraud Review (Ledger Preserved)'}
                </div>
                <div className="mt-0.5 opacity-90">{mem.freezeReason}</div>
              </div>
            </div>
          ) : null}

          {/* Summary Hero (flat surface, no nested card) */}
          <div className="rounded-xl bg-[var(--block-2)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <StatusPill label={mem.tierName} tone={tierTone(mem.tierCode)} />
                <StatusPill
                  label={
                    mem.status === 'active'
                      ? t('statusActive')
                      : t('statusFrozen')
                  }
                  tone={memberStatusTone(mem.status)}
                />
                {bal.conserved ? (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--primary-text)]">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {t('balanceConserved')}
                  </span>
                ) : null}
              </div>
              <button
                type="button"
                disabled={busyAction}
                onClick={handleRecomputeTier}
                className="inline-flex items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 py-1 text-xs font-medium text-[var(--text-2)] hover:bg-[var(--fill-hover)] hover:text-[var(--text)]"
              >
                <RefreshCw className="h-3 w-3" />
                {lang === 'zh' ? '重算等级快照' : 'Evaluate Tier'}
              </button>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div>
                <div className="text-xs text-[var(--text-3)]">
                  {lang === 'zh' ? '当前可用积分' : 'Closing Points'}
                </div>
                <div className="mt-0.5 text-xl font-bold tabular-nums text-[var(--text)]">
                  {formatPoints(bal.closingPoints)}
                </div>
              </div>
              <div>
                <div className="text-xs text-[var(--text-3)]">
                  {lang === 'zh' ? '周期快照累计' : 'Cycle Snapshot'}
                </div>
                <div className="mt-0.5 text-base font-semibold tabular-nums">
                  {formatPoints(mem.tierSnapshotPoints)}
                </div>
                <div className="text-[11px] text-[var(--text-3)]">
                  v{mem.tierRuleVersion} · {mem.tierCycleStart}~{mem.tierCycleEnd}
                </div>
              </div>
              <div>
                <div className="text-xs text-[var(--text-3)]">
                  {lang === 'zh' ? '30日内即将过期' : 'Expiring in 30d'}
                </div>
                <div className="mt-0.5 text-base font-semibold tabular-nums text-[var(--warning-text)]">
                  {formatPoints(bal.expiring30dPoints)}
                </div>
              </div>
              <div>
                <div className="text-xs text-[var(--text-3)]">
                  {lang === 'zh' ? '联系方式（脱敏）' : 'Contact'}
                </div>
                <div className="mt-0.5 truncate text-sm font-medium">
                  {mem.phone || mem.phoneMasked || '—'}
                </div>
                <div className="truncate text-[11px] text-[var(--text-3)]">
                  {mem.email || '—'}
                </div>
              </div>
            </div>

            {/* Balance conservation equation */}
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-[var(--separator)] pt-2.5 text-xs text-[var(--text-2)] tabular-nums">
              <span>
                {lang === 'zh' ? '期初' : 'Open'}: {formatPoints(bal.openingPoints)}
              </span>
              <span>
                + {lang === 'zh' ? '入账' : 'Earn'}: {formatPoints(bal.earnedPoints)}
              </span>
              <span>
                + {lang === 'zh' ? '回补' : 'RevIn'}:{' '}
                {formatPoints(bal.reversedInPoints)}
              </span>
              <span>
                - {lang === 'zh' ? '兑换' : 'Spend'}: {formatPoints(bal.spentPoints)}
              </span>
              <span>
                - {lang === 'zh' ? '过期' : 'Exp'}: {formatPoints(bal.expiredPoints)}
              </span>
              <span>
                - {lang === 'zh' ? '冲正' : 'RevOut'}:{' '}
                {formatPoints(bal.reversedOutPoints)}
              </span>
              <span className="font-semibold text-[var(--text)]">
                = {formatPoints(bal.closingPoints)} {t('ptsUnit')}
              </span>
            </div>
          </div>

          {/* Sub tabs */}
          <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
            {(
              [
                ['ledger', lang === 'zh' ? '不可变流水' : 'Point Ledger'],
                ['coupons', lang === 'zh' ? '兑换凭证' : 'Redemptions'],
                ['consents', lang === 'zh' ? '客户同意与隐私' : 'Consents'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setSubTab(k)}
                className={`h-[28px] rounded-[10px] px-3 text-xs font-medium transition-colors ${
                  subTab === k
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
                style={
                  subTab === k
                    ? { boxShadow: 'var(--segment-shadow)' }
                    : undefined
                }
              >
                {label}
              </button>
            ))}
          </div>

          {subTab === 'ledger' ? (
            <div className="space-y-2">
              {display.ledger.length === 0 ? (
                <div className="py-8 text-center text-xs text-[var(--text-3)]">
                  {t('emptyLedger')}
                </div>
              ) : (
                display.ledger.map((row) => (
                  <div
                    key={row.id}
                    className="flex items-start justify-between gap-3 rounded-xl bg-[var(--block-2)] px-3.5 py-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusPill
                          label={row.entryType}
                          tone={
                            row.pointsDelta > 0
                              ? 'success'
                              : row.entryType === 'expire'
                                ? 'warning'
                                : 'info'
                          }
                        />
                        <span className="truncate text-xs font-medium text-[var(--text)]">
                          {row.reason}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[var(--text-3)]">
                        {row.sourceId ? (
                          <span>
                            {row.sourceSystem}:{row.sourceId} (v{row.sourceVersion})
                          </span>
                        ) : null}
                        <span>
                          {lang === 'zh' ? '规则' : 'Rule'} v{row.ruleVersion}
                        </span>
                        {row.expiresAt ? (
                          <span>
                            {lang === 'zh' ? '到期' : 'Exp'}: {row.expiresAt}
                          </span>
                        ) : null}
                        <span>{row.createdAt.slice(0, 16).replace('T', ' ')}</span>
                      </div>
                    </div>
                    <div className="shrink-0 text-right tabular-nums">
                      <div
                        className={`text-sm font-semibold ${
                          row.pointsDelta >= 0
                            ? 'text-[var(--primary-text)]'
                            : 'text-[var(--danger-text)]'
                        }`}
                      >
                        {row.pointsDelta >= 0 ? '+' : ''}
                        {formatPoints(row.pointsDelta)}
                      </div>
                      <div className="text-[11px] text-[var(--text-3)]">
                        {lang === 'zh' ? '余额' : 'Bal'}{' '}
                        {formatPoints(row.balanceAfter)}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          ) : null}

          {subTab === 'coupons' ? (
            <div className="space-y-2">
              {display.redemptions.length === 0 ? (
                <div className="py-8 text-center text-xs text-[var(--text-3)]">
                  {lang === 'zh' ? '暂无兑换记录' : 'No redemptions yet'}
                </div>
              ) : (
                display.redemptions.map((r) => (
                  <div
                    key={r.id}
                    className="flex items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <Ticket className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
                        <span className="truncate text-sm font-medium">
                          {r.couponTitle}
                        </span>
                        <StatusPill
                          label={r.couponInstanceStatus}
                          tone={
                            r.status === 'revoked'
                              ? 'danger'
                              : r.status === 'fulfilled'
                                ? 'success'
                                : 'info'
                          }
                        />
                      </div>
                      <div className="mt-1 flex flex-wrap gap-x-3 text-xs text-[var(--text-3)]">
                        <span>{r.voucherCode}</span>
                        <span>×{r.quantity}</span>
                        <span>
                          {lang === 'zh' ? '有效期至' : 'Expires'}: {r.expiresAt}
                        </span>
                      </div>
                    </div>
                    <div className="shrink-0 text-right text-sm font-semibold tabular-nums text-[var(--danger-text)]">
                      -{formatPoints(r.pointsSpent)} {t('ptsUnit')}
                    </div>
                  </div>
                ))
              )}
            </div>
          ) : null}

          {subTab === 'consents' ? (
            <div className="space-y-3">
              {(
                [
                  [
                    'loyalty_program',
                    lang === 'zh'
                      ? '基础积分计划与会员服务同意'
                      : 'Core Loyalty Program Consent',
                    mem.consentLoyalty,
                  ],
                  [
                    'marketing',
                    lang === 'zh'
                      ? '优惠券与营销活动通知同意'
                      : 'Marketing & Campaign Notifications',
                    mem.consentMarketing,
                  ],
                  [
                    'data_analytics',
                    lang === 'zh'
                      ? '消费偏好与个性化权益分析同意'
                      : 'Analytics & Personalization Consent',
                    mem.consentAnalytics,
                  ],
                ] as const
              ).map(([ctype, label, granted]) => (
                <div
                  key={ctype}
                  className="flex items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-3.5 py-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-sm font-medium">
                      <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
                      <span>{label}</span>
                    </div>
                    <div className="mt-0.5 text-xs text-[var(--text-3)]">
                      {granted
                        ? lang === 'zh'
                          ? '当前状态：已授权'
                          : 'Status: Granted'
                        : lang === 'zh'
                          ? '当前状态：已撤回'
                          : 'Status: Withdrawn'}
                    </div>
                  </div>
                  <SecondaryButton
                    size="sm"
                    danger={granted}
                    disabled={busyAction}
                    onClick={() => handleToggleConsent(ctype, granted)}
                  >
                    {granted
                      ? lang === 'zh'
                        ? '撤回同意'
                        : 'Withdraw'
                      : lang === 'zh'
                        ? '重新授权'
                        : 'Grant'}
                  </SecondaryButton>
                </div>
              ))}

              <div className="pt-2">
                <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[var(--text-2)]">
                  <Award className="h-3.5 w-3.5" />
                  {lang === 'zh' ? '同意变更历史' : 'Consent Audit History'}
                </div>
                <div className="space-y-1.5">
                  {display.consents.map((c) => (
                    <div
                      key={c.id}
                      className="flex items-center justify-between gap-2 rounded-lg bg-[var(--fill-subtle)] px-3 py-2 text-xs"
                    >
                      <span className="truncate text-[var(--text-2)]">
                        {c.consentType} · {c.sourceNote || c.channel}
                      </span>
                      <StatusPill
                        label={c.status}
                        tone={c.status === 'granted' ? 'success' : 'warning'}
                      />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </RightDrawer>
  )
}
