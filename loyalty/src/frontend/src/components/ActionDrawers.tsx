import { useEffect, useState } from 'react'
import { api } from '@/lib/api'
import { hostConfirm, hostToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type {
  CouponRecord,
  EarnPreviewResult,
  MemberRecord,
  RedemptionPreviewResult,
} from '@/lib/types'
import { AppSelect } from './AppSelect'
import {
  CenterModal,
  PrimaryButton,
  RightDrawer,
  SecondaryButton,
  StatusPill,
  formatPoints,
} from './CommonUI'

export function EarnReverseDrawer({
  open,
  initialMode,
  initialMemberNo,
  members,
  onClose,
  onSuccess,
}: {
  open: boolean
  initialMode: 'earn' | 'reverse'
  initialMemberNo: string
  members: MemberRecord[]
  onClose: () => void
  onSuccess: () => void
}) {
  const { lang, t } = useI18n()
  const [mode, setMode] = useState<'earn' | 'reverse'>(initialMode)
  const [memberId, setMemberId] = useState(initialMemberNo)
  const [sourceSystem, setSourceSystem] = useState('pos')
  const [sourceId, setSourceId] = useState('')
  const [version, setVersion] = useState('1')
  const [amountYuan, setAmountYuan] = useState('256')
  const [pointsToReverse, setPointsToReverse] = useState('')
  const [reason, setReason] = useState('')
  const [preview, setPreview] = useState<EarnPreviewResult | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (open) {
      setMode(initialMode)
      setMemberId(initialMemberNo || members[0]?.memberNo || 'M-TH-000728')
      setSourceId(
        initialMode === 'earn'
          ? `ORD-${new Date().toISOString().slice(2, 10).replace(/-/g, '')}-${Math.floor(1000 + Math.random() * 9000)}`
          : 'ORD-260506-1028',
      )
      setVersion(initialMode === 'earn' ? '1' : 'refund-1')
      setPreview(null)
      setReason('')
    }
  }, [open, initialMode, initialMemberNo, members])

  const handlePreview = async () => {
    setBusy(true)
    try {
      const cents = Math.round((parseFloat(amountYuan) || 0) * 100)
      const res = await api.earnPreview({
        memberId,
        orderAmountCents: cents,
      })
      setPreview(res)
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleSubmit = async () => {
    setBusy(true)
    try {
      if (mode === 'earn') {
        const cents = Math.round((parseFloat(amountYuan) || 0) * 100)
        const res = await api.postEarn({
          memberId,
          sourceSystem,
          sourceId,
          version,
          orderAmountCents: cents,
          reason,
        })
        await hostToast(
          'success',
          res.replayed
            ? lang === 'zh'
              ? '检测到同订单重复提交，已幂等返回原入账结果'
              : 'Idempotent replay: existing earn ledger returned'
            : lang === 'zh'
              ? '订单积分已入账并更新余额'
              : 'Order points posted to ledger',
        )
      } else {
        const res = await api.postReverse({
          memberId,
          sourceSystem,
          sourceId,
          version,
          pointsToReverse: parseInt(pointsToReverse, 10) || 0,
          reason: reason || '售后退款冲正',
        })
        await hostToast(
          'success',
          res.replayed
            ? lang === 'zh'
              ? '已幂等返回原冲正记录'
              : 'Idempotent reversal returned'
            : lang === 'zh'
              ? '退款反向冲正流水已生成'
              : 'Reversal entry posted',
        )
      }
      onSuccess()
      onClose()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title={lang === 'zh' ? '积分入账与退款冲正' : 'Earn & Refund Reversal'}
      subtitle={
        lang === 'zh'
          ? '按 (sourceSystem, sourceId, version) 强幂等写入不可变流水'
          : 'Idempotent posting to append-only point ledger'
      }
      widthClass="md:w-[520px]"
      footer={
        <>
          <SecondaryButton onClick={onClose}>{t('btnCancel')}</SecondaryButton>
          {mode === 'earn' ? (
            <SecondaryButton disabled={busy} onClick={handlePreview}>
              {t('btnPreview')}
            </SecondaryButton>
          ) : null}
          <PrimaryButton disabled={busy} onClick={handleSubmit}>
            {t('btnConfirm')}
          </PrimaryButton>
        </>
      }
    >
      <div className="space-y-4">
        <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
          {(
            [
              ['earn', lang === 'zh' ? '订单消费入账' : 'Order Earn'],
              ['reverse', lang === 'zh' ? '退款反向冲正' : 'Refund Reverse'],
            ] as const
          ).map(([m, lbl]) => (
            <button
              key={m}
              type="button"
              onClick={() => {
                setMode(m)
                setVersion(m === 'earn' ? '1' : 'refund-1')
                setPreview(null)
              }}
              className={`h-[28px] rounded-[10px] px-3 text-xs font-medium ${
                mode === m
                  ? 'bg-[var(--segment)] text-[var(--text)]'
                  : 'text-[var(--text-2)]'
              }`}
              style={
                mode === m ? { boxShadow: 'var(--segment-shadow)' } : undefined
              }
            >
              {lbl}
            </button>
          ))}
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {lang === 'zh' ? '目标会员' : 'Target Member'}
          </label>
          <AppSelect
            value={memberId}
            onValueChange={setMemberId}
            options={members.map((m) => ({
              value: m.memberNo,
              label: `${m.memberNo} · ${m.displayName} (${formatPoints(m.closingPoints)}分)`,
            }))}
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {lang === 'zh' ? '来源系统' : 'Source System'}
            </label>
            <AppSelect
              value={sourceSystem}
              onValueChange={setSourceSystem}
              options={[
                { value: 'pos', label: '门店 POS (pos)' },
                { value: 'miniapp', label: '小程序商城 (miniapp)' },
                { value: 'service', label: '售后服务 (service)' },
              ]}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {lang === 'zh' ? '来源版本' : 'Source Version'}
            </label>
            <input
              className="ly-input"
              value={version}
              onChange={(e) => setVersion(e.target.value)}
            />
          </div>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {lang === 'zh' ? '外部订单/事件号 (sourceId)' : 'External Order ID'}
          </label>
          <input
            className="ly-input"
            value={sourceId}
            onChange={(e) => setSourceId(e.target.value)}
            placeholder="ORD-260506-1028"
          />
        </div>

        {mode === 'earn' ? (
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {lang === 'zh' ? '订单实付金额（元）' : 'Order Amount (CNY)'}
            </label>
            <input
              type="number"
              className="ly-input"
              value={amountYuan}
              onChange={(e) => setAmountYuan(e.target.value)}
            />
          </div>
        ) : (
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {lang === 'zh'
                ? '冲正积分（留空则全额冲正该订单）'
                : 'Points to Reverse (blank = full)'}
            </label>
            <input
              type="number"
              className="ly-input"
              value={pointsToReverse}
              onChange={(e) => setPointsToReverse(e.target.value)}
              placeholder="320"
            />
          </div>
        )}

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {lang === 'zh' ? '业务原因说明' : 'Reason'}
          </label>
          <textarea
            className="ly-textarea"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={
              mode === 'earn'
                ? '如：门店POS消费入账'
                : '如：客户退货全额冲正积分'
            }
          />
        </div>

        {preview ? (
          <div className="rounded-xl bg-[var(--block-2)] p-3.5 text-xs space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold">
                {lang === 'zh' ? '积分试算结果' : 'Earn Simulation'}
              </span>
              <StatusPill
                label={preview.eligible ? '可入账' : '已拦截'}
                tone={preview.eligible ? 'success' : 'danger'}
              />
            </div>
            <div className="text-[var(--text-2)]">
              命中规则：{preview.ruleName} ({preview.ruleCode} v
              {preview.ruleVersion}) · {preview.tierName} (
              {(preview.tierMultiplierBps / 10000).toFixed(2)}x)
            </div>
            <div className="font-semibold tabular-nums text-[var(--primary-text)]">
              预计入账 +{formatPoints(preview.estimatedPoints)} 分 → 余额{' '}
              {formatPoints(preview.projectedBalance)} 分（到期 {preview.expiresAt}）
            </div>
            {preview.blockedReason ? (
              <div className="text-[var(--danger-text)]">
                {preview.blockedReason}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </RightDrawer>
  )
}

export function RedeemCouponDrawer({
  open,
  initialMemberNo,
  initialCouponCode,
  members,
  coupons,
  onClose,
  onSuccess,
}: {
  open: boolean
  initialMemberNo: string
  initialCouponCode: string
  members: MemberRecord[]
  coupons: CouponRecord[]
  onClose: () => void
  onSuccess: () => void
}) {
  const { lang, t } = useI18n()
  const [memberId, setMemberId] = useState(initialMemberNo)
  const [couponId, setCouponId] = useState(initialCouponCode)
  const [quantity, setQuantity] = useState(1)
  const [preview, setPreview] = useState<RedemptionPreviewResult | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (open) {
      setMemberId(initialMemberNo || members[0]?.memberNo || 'M-TH-000728')
      setCouponId(
        initialCouponCode ||
          coupons.find((c) => c.status === 'issued')?.couponCode ||
          'C-50OFF-2606',
      )
      setQuantity(1)
      setPreview(null)
    }
  }, [open, initialMemberNo, initialCouponCode, members, coupons])

  useEffect(() => {
    if (!open || !memberId || !couponId) return
    let alive = true
    api
      .previewRedemption({ memberId, couponId, quantity })
      .then((res) => {
        if (alive) setPreview(res)
      })
      .catch(() => {
        if (alive) setPreview(null)
      })
    return () => {
      alive = false
    }
  }, [open, memberId, couponId, quantity])

  const handleConfirm = async () => {
    if (!preview?.eligible) {
      await hostToast('warning', preview?.blockedReason || '不满足兑换条件')
      return
    }
    const ok = await hostConfirm({
      title: lang === 'zh' ? '确认原子兑换优惠券' : 'Confirm Atomic Redemption',
      content:
        lang === 'zh'
          ? `将为会员 ${preview.memberNo} 扣减 ${formatPoints(preview.pointsRequired)} 积分并扣减 ${preview.couponCode} 库存 ${quantity} 张（到期日 ${preview.expiresAt}），失败自动回滚。`
          : `Deduct ${formatPoints(preview.pointsRequired)} pts and ${quantity} stock of ${preview.couponCode} atomically?`,
    })
    if (!ok) return
    setBusy(true)
    try {
      const res = await api.createRedemption({ memberId, couponId, quantity })
      await hostToast(
        'success',
        lang === 'zh'
          ? `兑换成功，凭证号：${res.redemption.voucherCode}`
          : `Redeemed! Voucher: ${res.redemption.voucherCode}`,
      )
      onSuccess()
      onClose()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title={lang === 'zh' ? '优惠券原子兑换' : 'Atomic Coupon Redemption'}
      subtitle={
        lang === 'zh'
          ? '积分与券库存同事务扣减，任一条件不满足整体回滚'
          : 'Points and coupon stock deducted in one atomic transaction'
      }
      widthClass="md:w-[500px]"
      footer={
        <>
          <SecondaryButton onClick={onClose}>{t('btnCancel')}</SecondaryButton>
          <PrimaryButton
            disabled={busy || !preview?.eligible}
            onClick={handleConfirm}
          >
            {t('btnRedeem')}
          </PrimaryButton>
        </>
      }
    >
      <div className="space-y-4">
        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {lang === 'zh' ? '兑换会员' : 'Member'}
          </label>
          <AppSelect
            value={memberId}
            onValueChange={setMemberId}
            options={members.map((m) => ({
              value: m.memberNo,
              label: `${m.memberNo} · ${m.displayName} (${formatPoints(m.closingPoints)}分)`,
            }))}
          />
        </div>
        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {lang === 'zh' ? '目标优惠券' : 'Coupon'}
          </label>
          <AppSelect
            value={couponId}
            onValueChange={setCouponId}
            options={coupons.map((c) => ({
              value: c.couponCode,
              label: `${c.couponCode} · ${c.title} (${formatPoints(c.pointsCost)}分 · 余${c.remainingStock})`,
            }))}
          />
        </div>
        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {lang === 'zh' ? '兑换数量' : 'Quantity'}
          </label>
          <input
            type="number"
            min={1}
            max={10}
            className="ly-input"
            value={quantity}
            onChange={(e) => setQuantity(Math.max(1, parseInt(e.target.value, 10) || 1))}
          />
        </div>

        {preview ? (
          <div className="rounded-xl bg-[var(--block-2)] p-4 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[var(--text)]">
                {lang === 'zh' ? '兑换前资格与库存核验' : 'Pre-Redemption Check'}
              </span>
              <StatusPill
                label={preview.eligible ? '允许兑换' : '不可兑换'}
                tone={preview.eligible ? 'success' : 'danger'}
              />
            </div>
            <div className="grid grid-cols-2 gap-2 tabular-nums">
              <div className="text-[var(--text-2)]">
                所需积分：
                <strong className="text-[var(--text)]">
                  {formatPoints(preview.pointsRequired)} 分
                </strong>
              </div>
              <div className="text-[var(--text-2)]">
                当前可用：
                <strong className="text-[var(--text)]">
                  {formatPoints(preview.currentBalance)} 分
                </strong>
              </div>
              <div className="text-[var(--text-2)]">
                当前余量：
                <strong className="text-[var(--text)]">
                  {preview.remainingStock} 张
                </strong>
              </div>
              <div className="text-[var(--text-2)]">
                每人限额：{preview.memberAlreadyRedeemed} /{' '}
                {preview.perMemberLimit}
              </div>
              <div className="col-span-2 text-[var(--text-2)]">
                券有效期至：<strong>{preview.expiresAt}</strong> · 扣减后余额{' '}
                <strong>{formatPoints(preview.projectedBalance)} 分</strong>
              </div>
            </div>
            {preview.blockedReason ? (
              <div className="rounded-lg bg-[var(--danger-soft)] px-3 py-2 text-[var(--danger-text)]">
                {preview.blockedReason}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </RightDrawer>
  )
}

export function CreateMemberDrawer({
  open,
  onClose,
  onSuccess,
}: {
  open: boolean
  onClose: () => void
  onSuccess: () => void
}) {
  const { lang, t } = useI18n()
  const [memberNo, setMemberNo] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [phone, setPhone] = useState('')
  const [tierCode, setTierCode] = useState('silver')
  const [storeScope, setStoreScope] = useState('天河万象城旗舰店')
  const [openingPoints, setOpeningPoints] = useState('1000')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (open) {
      setMemberNo('')
      setDisplayName('')
      setPhone('')
      setTierCode('silver')
      setOpeningPoints('1000')
    }
  }, [open])

  const handleSubmit = async () => {
    if (!displayName.trim()) {
      await hostToast('warning', '请填写会员姓名')
      return
    }
    setBusy(true)
    try {
      await api.createMember({
        memberNo: memberNo.trim(),
        displayName: displayName.trim(),
        phone: phone.trim(),
        tierCode,
        storeScope,
        openingPoints: parseInt(openingPoints, 10) || 0,
      })
      await hostToast('success', lang === 'zh' ? '会员已建档' : 'Member created')
      onSuccess()
      onClose()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title={t('btnNewMember')}
      widthClass="md:w-[480px]"
      footer={
        <>
          <SecondaryButton onClick={onClose}>{t('btnCancel')}</SecondaryButton>
          <PrimaryButton disabled={busy} onClick={handleSubmit}>
            {t('btnConfirm')}
          </PrimaryButton>
        </>
      }
    >
      <div className="space-y-4">
        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {lang === 'zh' ? '会员号（留空自动生成）' : 'Member No (optional)'}
          </label>
          <input
            className="ly-input"
            value={memberNo}
            onChange={(e) => setMemberNo(e.target.value)}
            placeholder="M-TH-000901"
          />
        </div>
        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {lang === 'zh' ? '会员姓名 *' : 'Display Name *'}
          </label>
          <input
            className="ly-input"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="如：许知行"
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {lang === 'zh' ? '手机号（系统自动脱敏）' : 'Phone'}
            </label>
            <input
              className="ly-input"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="13800138899"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {lang === 'zh' ? '初始等级' : 'Tier'}
            </label>
            <AppSelect
              value={tierCode}
              onValueChange={setTierCode}
              options={[
                { value: 'bronze', label: t('tierBronze') },
                { value: 'silver', label: t('tierSilver') },
                { value: 'gold', label: t('tierGold') },
                { value: 'platinum', label: t('tierPlatinum') },
              ]}
            />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {lang === 'zh' ? '归属门店' : 'Store Scope'}
            </label>
            <input
              className="ly-input"
              value={storeScope}
              onChange={(e) => setStoreScope(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {lang === 'zh' ? '期初积分' : 'Opening Points'}
            </label>
            <input
              type="number"
              className="ly-input"
              value={openingPoints}
              onChange={(e) => setOpeningPoints(e.target.value)}
            />
          </div>
        </div>
      </div>
    </RightDrawer>
  )
}

export function AdjustmentFraudDrawer({
  open,
  mode,
  initialMemberNo,
  members,
  onClose,
  onSuccess,
}: {
  open: boolean
  mode: 'adjustment' | 'fraud'
  initialMemberNo: string
  members: MemberRecord[]
  onClose: () => void
  onSuccess: () => void
}) {
  const { lang, t } = useI18n()
  const [memberId, setMemberId] = useState(initialMemberNo)
  const [pointsDelta, setPointsDelta] = useState('500')
  const [sourceRef, setSourceRef] = useState('CS-TICKET-260506-99')
  const [approverName, setApproverName] = useState('林审批官')
  const [severity, setSeverity] = useState('high')
  const [ruleTriggered, setRuleTriggered] = useState('RULE_VELOCITY_SPLIT_ORDER')
  const [freezeAccount, setFreezeAccount] = useState(true)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (open) {
      setMemberId(initialMemberNo || members[0]?.memberNo || 'M-TH-000728')
      setReason('')
    }
  }, [open, initialMemberNo, members])

  const handleSubmit = async () => {
    if (!reason.trim()) {
      await hostToast('warning', '请填写原因说明')
      return
    }
    setBusy(true)
    try {
      if (mode === 'adjustment') {
        await api.createAdjustment({
          memberId,
          pointsDelta: parseInt(pointsDelta, 10) || 0,
          reason: reason.trim(),
          sourceRef: sourceRef.trim(),
          approverUserid: 1,
          approverName: approverName.trim(),
        })
        await hostToast(
          'success',
          lang === 'zh'
            ? '人工补偿已提交待审批（审批通过前不影响余额）'
            : 'Adjustment submitted (pending approval)',
        )
      } else {
        await api.createFraudFlag({
          memberId,
          severity,
          ruleTriggered: ruleTriggered.trim(),
          description: reason.trim(),
          freezeAccount,
        })
        await hostToast(
          'success',
          lang === 'zh'
            ? '已标记疑似刷分风险并按规则冻结待审'
            : 'Fraud flag recorded and account frozen for review',
        )
      }
      onSuccess()
      onClose()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title={mode === 'adjustment' ? t('btnSubmitAdj') : t('btnFlagFraud')}
      subtitle={
        mode === 'adjustment'
          ? lang === 'zh'
            ? '提交后进入待审批队列，未经审批官批准不写入流水'
            : 'Requires approval before posting to ledger'
          : lang === 'zh'
            ? '冻结异常账户待人工审核，绝不静默删除历史流水'
            : 'Freezes account for review while preserving full ledger'
      }
      widthClass="md:w-[500px]"
      footer={
        <>
          <SecondaryButton onClick={onClose}>{t('btnCancel')}</SecondaryButton>
          <PrimaryButton disabled={busy} onClick={handleSubmit}>
            {t('btnConfirm')}
          </PrimaryButton>
        </>
      }
    >
      <div className="space-y-4">
        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {lang === 'zh' ? '目标会员' : 'Member'}
          </label>
          <AppSelect
            value={memberId}
            onValueChange={setMemberId}
            options={members.map((m) => ({
              value: m.memberNo,
              label: `${m.memberNo} · ${m.displayName}`,
            }))}
          />
        </div>

        {mode === 'adjustment' ? (
          <>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {lang === 'zh' ? '补偿/扣减分值 *' : 'Points Delta *'}
                </label>
                <input
                  type="number"
                  className="ly-input"
                  value={pointsDelta}
                  onChange={(e) => setPointsDelta(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {lang === 'zh' ? '指定审批人 *' : 'Approver *'}
                </label>
                <input
                  className="ly-input"
                  value={approverName}
                  onChange={(e) => setApproverName(e.target.value)}
                />
              </div>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {lang === 'zh' ? '外部来源凭证/工单号 *' : 'Source Reference *'}
              </label>
              <input
                className="ly-input"
                value={sourceRef}
                onChange={(e) => setSourceRef(e.target.value)}
              />
            </div>
          </>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {lang === 'zh' ? '风险等级' : 'Severity'}
                </label>
                <AppSelect
                  value={severity}
                  onValueChange={setSeverity}
                  options={[
                    { value: 'medium', label: '中风险 (medium)' },
                    { value: 'high', label: '高风险 (high · 自动冻结)' },
                    { value: 'critical', label: '严重 (critical · 自动冻结)' },
                  ]}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {lang === 'zh' ? '命中风控规则' : 'Rule Triggered'}
                </label>
                <input
                  className="ly-input"
                  value={ruleTriggered}
                  onChange={(e) => setRuleTriggered(e.target.value)}
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs text-[var(--text-2)]">
              <input
                type="checkbox"
                checked={freezeAccount}
                onChange={(e) => setFreezeAccount(e.target.checked)}
                className="h-4 w-4 accent-[var(--brand)]"
              />
              {lang === 'zh'
                ? '同步冻结该会员账户（阻止继续入账与兑换，保留完整流水）'
                : 'Freeze account pending manual review (preserve ledger)'}
            </label>
          </>
        )}

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {lang === 'zh' ? '详细原因 / 异常证据 *' : 'Reason / Evidence *'}
          </label>
          <textarea
            className="ly-textarea"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={
              mode === 'adjustment'
                ? '请说明补偿背景、核对依据及工单编号'
                : '请描述异常订单频次、设备/门店聚集特征等'
            }
          />
        </div>
      </div>
    </RightDrawer>
  )
}

export function ImportCsvModal({
  open,
  onClose,
  onSuccess,
}: {
  open: boolean
  onClose: () => void
  onSuccess: () => void
}) {
  const { lang, t } = useI18n()
  const [csv, setCsv] = useState(
    'memberNo,displayName,phone,tierCode,storeScope,openingPoints\nM-TH-000951,陆明泽,13800139951,gold,天河万象城旗舰店,2000\nM-TH-000728,重复示例,13800134728,gold,天河万象城旗舰店,500',
  )
  const [preview, setPreview] = useState<{
    rows: Array<{
      rowNumber: number
      memberNo: string
      displayName: string
      valid: boolean
      error: string
    }>
    validCount: number
    errorCount: number
  } | null>(null)
  const [busy, setBusy] = useState(false)

  const handlePreview = async () => {
    setBusy(true)
    try {
      const res = await api.previewImportCsv(csv)
      setPreview(res)
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleImport = async () => {
    setBusy(true)
    try {
      const res = await api.commitImportCsv(csv)
      await hostToast(
        'success',
        lang === 'zh'
          ? `导入完成：成功 ${res.imported} 条，跳过错误 ${res.skipped} 条`
          : `Imported ${res.imported}, skipped ${res.skipped}`,
      )
      onSuccess()
      onClose()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <CenterModal
      open={open}
      onClose={onClose}
      title={lang === 'zh' ? 'CSV 会员预览导入' : 'CSV Member Preview Import'}
      footer={
        <>
          <SecondaryButton onClick={onClose}>{t('btnCancel')}</SecondaryButton>
          <SecondaryButton disabled={busy} onClick={handlePreview}>
            {t('btnPreview')}
          </SecondaryButton>
          <PrimaryButton
            disabled={busy || !preview || preview.validCount === 0}
            onClick={handleImport}
          >
            {lang === 'zh' ? '导入有效行' : 'Import Valid Rows'}
          </PrimaryButton>
        </>
      }
    >
      <div className="space-y-3">
        <div className="text-xs text-[var(--text-3)]">
          列格式：memberNo, displayName, phone, tierCode, storeScope,
          openingPoints
        </div>
        <textarea
          className="ly-textarea font-mono text-xs"
          rows={5}
          value={csv}
          onChange={(e) => setCsv(e.target.value)}
        />
        {preview ? (
          <div className="space-y-1.5">
            <div className="text-xs font-medium">
              校验结果：有效 {preview.validCount} 行 / 错误 {preview.errorCount}{' '}
              行
            </div>
            <div className="max-h-40 space-y-1 overflow-y-auto">
              {preview.rows.map((r) => (
                <div
                  key={r.rowNumber}
                  className="flex items-center justify-between gap-2 rounded-lg bg-[var(--block-2)] px-2.5 py-1.5 text-xs"
                >
                  <span className="truncate">
                    #{r.rowNumber} {r.memberNo} · {r.displayName}
                  </span>
                  <StatusPill
                    label={r.valid ? '通过' : r.error}
                    tone={r.valid ? 'success' : 'danger'}
                  />
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </CenterModal>
  )
}
