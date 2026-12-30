import { useEffect, useState } from 'react'
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  Factory,
  GitBranch,
  Link2,
  Lock,
  MessageSquareCheck,
  PackageCheck,
  Trash2,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { DrawerShell } from '@/components/DrawerShell'
import { StatusPill, useStatusMeta } from '@/components/StatusBadge'
import { samplesApi } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useT } from '@/lib/i18n'
import type {
  SampleLocation,
  SampleRequestDetail,
  SampleSpecVersion,
} from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

export interface RequestDrawerProps {
  open: boolean
  requestId: string | null
  initialSpecId?: string | null
  locations: SampleLocation[]
  onClose: () => void
  onMutated: () => void
}

export default function RequestDrawer({
  open,
  requestId,
  initialSpecId,
  locations,
  onClose,
  onMutated,
}: RequestDrawerProps) {
  const t = useT()
  const meta = useStatusMeta()
  const [detail, setDetail] = useState<SampleRequestDetail | null>(null)
  const [loading, setLoading] = useState(false)
  const [activeSpecId, setActiveSpecId] = useState('')

  // Inline collapsible sub-forms (flat layout inside drawer, no card-in-card)
  const [mode, setMode] = useState<
    'none' | 'revision' | 'build' | 'receive' | 'feedback' | 'grant'
  >('none')
  const [activeBuildId, setActiveBuildId] = useState('')

  // New Revision state
  const [revDims, setRevDims] = useState('')
  const [revMat, setRevMat] = useState('')
  const [revColor, setRevColor] = useState('')
  const [revTol, setRevTol] = useState('±2mm')
  const [revDiff, setRevDiff] = useState('')
  const [revReason, setRevReason] = useState('')

  // New Build state
  const [bldSource, setBldSource] = useState('external_factory')
  const [bldFactory, setBldFactory] = useState('鄞州箱包演示打样厂')
  const [bldQty, setBldQty] = useState('3')
  const [bldExp, setBldExp] = useState('2027-04-08')

  // Receive state
  const [rcRecv, setRcRecv] = useState('3')
  const [rcAcc, setRcAcc] = useState('3')
  const [rcRej, setRcRej] = useState('0')
  const [rcRejNote, setRcRejNote] = useState('')
  const [rcLoc, setRcLoc] = useState('loc_cab_b2')

  // Feedback state
  const [fbResult, setFbResult] = useState('accepted')
  const [fbBy, setFbBy] = useState('')
  const [fbEv, setFbEv] = useState('')
  const [fbCond, setFbCond] = useState('')
  const [fbComments, setFbComments] = useState('')

  // Grant state
  const [grantHours, setGrantHours] = useState('72')
  const [createdGrant, setCreatedGrant] = useState<{
    id: string
    token: string
    public_page_path: string
    expires_at: string
  } | null>(null)
  const [grantTab, setGrantTab] = useState<'link' | 'embed'>('link')

  const [busy, setBusy] = useState(false)

  const displayDetail = useFrozenSnapshot(detail, open)

  async function load(id: string, preferredSpecId?: string | null) {
    setLoading(true)
    try {
      const res = await samplesApi.getRequest(id)
      setDetail(res)
      if (res.spec_versions.length > 0) {
        if (
          preferredSpecId &&
          res.spec_versions.some((v) => v.id === preferredSpecId)
        ) {
          setActiveSpecId(preferredSpecId)
        } else {
          setActiveSpecId((prev) =>
            res.spec_versions.some((v) => v.id === prev)
              ? prev
              : res.spec_versions[0].id,
          )
        }
      }
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (open && requestId) {
      setMode('none')
      setCreatedGrant(null)
      void load(requestId, initialSpecId)
    }
  }, [open, requestId, initialSpecId])

  const activeSpec: SampleSpecVersion | undefined =
    displayDetail?.spec_versions.find((v) => v.id === activeSpecId) ??
    displayDetail?.spec_versions[0]

  async function handleFreeze(spec: SampleSpecVersion) {
    const ok = await confirmAction({
      title: t('冻结技术规格版次', 'Freeze Spec Revision'),
      content: t(
        `冻结 ${spec.rev_label} 版后其参数不可原位修改，并自动替代此前冻结版本。确认冻结？`,
        `Freezing Rev ${spec.rev_label} makes it immutable and supersedes any prior frozen revision. Continue?`,
      ),
    })
    if (!ok || !displayDetail) return
    setBusy(true)
    try {
      await samplesApi.approveSpec(spec.id, spec.version)
      void showToast('success', t(`已冻结 ${spec.rev_label} 版技术规格`, `Rev ${spec.rev_label} frozen`))
      await load(displayDetail.id)
      onMutated()
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleCreateRevision(e: React.FormEvent) {
    e.preventDefault()
    if (!displayDetail) return
    setBusy(true)
    try {
      await samplesApi.createRevision(displayDetail.id, {
        dimensions: revDims.trim(),
        material: revMat.trim(),
        color: revColor.trim(),
        tolerance: revTol.trim(),
        diff_summary: revDiff.trim(),
        change_reason: revReason.trim(),
      })
      void showToast('success', t('已创建新修订版草稿', 'New revision draft created'))
      setMode('none')
      setRevDiff('')
      setRevReason('')
      await load(displayDetail.id)
      onMutated()
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleCreateBuild(e: React.FormEvent) {
    e.preventDefault()
    if (!displayDetail || !activeSpec) return
    setBusy(true)
    try {
      await samplesApi.createBuild(activeSpec.id, {
        source_type: bldSource,
        factory_name: bldFactory.trim(),
        planned_qty: Math.max(1, Number(bldQty) || 1),
        expected_on: bldExp,
      })
      void showToast('success', t('已下达制样轮次', 'Sample build round created'))
      setMode('none')
      await load(displayDetail.id)
      onMutated()
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleReceiveBuild(e: React.FormEvent) {
    e.preventDefault()
    if (!displayDetail || !activeBuildId) return
    setBusy(true)
    try {
      const res = await samplesApi.receiveBuild(activeBuildId, {
        received_qty: Number(rcRecv) || 0,
        accepted_qty: Number(rcAcc) || 0,
        rejected_qty: Number(rcRej) || 0,
        rejected_note: rcRejNote.trim(),
        location_id: rcLoc,
      })
      const cnt = Array.isArray(res.created_units) ? res.created_units.length : 0
      void showToast(
        'success',
        t(`验收完成，已生成 ${cnt} 件唯一实物码`, `Received; generated ${cnt} unique unit codes`),
      )
      setMode('none')
      await load(displayDetail.id)
      onMutated()
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleRecordFeedback(e: React.FormEvent) {
    e.preventDefault()
    if (!displayDetail || !activeSpec) return
    setBusy(true)
    try {
      await samplesApi.recordFeedback(activeSpec.id, {
        result: fbResult,
        confirmed_by: fbBy.trim(),
        evidence_ref: fbEv.trim(),
        conditions: fbCond.trim(),
        comments: fbComments.trim(),
      })
      void showToast('success', t('已记录客户技术确认反馈', 'Customer feedback recorded'))
      setMode('none')
      setFbBy('')
      setFbEv('')
      setFbCond('')
      setFbComments('')
      await load(displayDetail.id)
      onMutated()
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleCreateGrant(e: React.FormEvent) {
    e.preventDefault()
    if (!displayDetail || !activeSpec) return
    setBusy(true)
    try {
      const res = await samplesApi.createConfirmationGrant(activeSpec.id, {
        expires_in_hours: Math.max(1, Number(grantHours) || 72),
      })
      setCreatedGrant(res)
      void showToast('success', t('已显式开启一次性客户确认外链（令牌仅显示一次）', 'One-time confirmation link created'))
      await load(displayDetail.id)
      onMutated()
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleRevokeGrant(grantId: string) {
    const ok = await confirmAction({
      title: t('即时撤销确认外链', 'Revoke Confirmation Link'),
      content: t(
        '撤销后，客户已打开的确认页面将立即无法查看或提交。确认撤销？',
        'Revoking immediately blocks any already-opened confirmation page from viewing or submitting. Continue?',
      ),
      okType: 'danger',
    })
    if (!ok || !displayDetail) return
    setBusy(true)
    try {
      await samplesApi.revokeConfirmationGrant(grantId)
      if (createdGrant?.id === grantId) setCreatedGrant(null)
      void showToast('success', t('外链已即时撤销', 'Link revoked immediately'))
      await load(displayDetail.id)
      onMutated()
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const fullPublicUrl = createdGrant
    ? `${origin}${createdGrant.public_page_path}`
    : ''
  const embedIframeSnippet = createdGrant
    ? `<iframe src="${fullPublicUrl}&embed=1&theme=light&lang=zh" style="width:100%;min-height:560px;border:0;color-scheme:light" referrerpolicy="no-referrer"></iframe>`
    : ''

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      widthClass="md:w-[680px]"
      title={
        displayDetail
          ? `${displayDetail.code} · ${displayDetail.title}`
          : t('打样需求详情', 'Sample Request Detail')
      }
      subtitle={
        displayDetail
          ? `${displayDetail.customer_name} · ${t('负责人', 'Owner')}: ${displayDetail.owner_name} · ${t('交期', 'Target')}: ${displayDetail.target_on}`
          : undefined
      }
    >
      {loading && !displayDetail ? (
        <div className="py-12 text-center text-xs text-[var(--text-3)]">
          {t('正在加载技术版次与实物履历...', 'Loading spec versions & units...')}
        </div>
      ) : displayDetail ? (
        <div className="space-y-5">
          {/* Request Meta Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3.5 py-2.5">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
              <StatusPill {...meta.requestStatus(displayDetail.status)} />
              <span className="text-[var(--text-2)]">
                SKU: <strong className="text-[var(--text)]">{displayDetail.product_ref}</strong>
              </span>
              <span className="text-[var(--text-2)] tabular-nums">
                {t('计划件数', 'Target Qty')}: <strong className="text-[var(--text)]">{displayDetail.target_qty}</strong>
              </span>
              {typeof displayDetail.internal_cost_minor === 'number' ? (
                <span className="text-[var(--text-2)] tabular-nums">
                  {t('内部打样参考费', 'Internal Ref Cost')}:{' '}
                  <strong className="text-[var(--text)]">
                    {(displayDetail.internal_cost_minor / 100).toFixed(2)} {displayDetail.currency}
                  </strong>
                </span>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => {
                if (activeSpec) {
                  setRevDims(activeSpec.dimensions)
                  setRevMat(activeSpec.material)
                  setRevColor(activeSpec.color)
                  setRevTol(activeSpec.tolerance)
                }
                setMode(mode === 'revision' ? 'none' : 'revision')
              }}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] sp-hover-fill transition-colors"
            >
              <GitBranch className="h-3.5 w-3.5" />
              {t('新建修订版', 'New Revision')}
            </button>
          </div>

          {/* New Revision Form */}
          {mode === 'revision' ? (
            <form
              onSubmit={handleCreateRevision}
              className="space-y-3 border-y border-[var(--separator)] py-4"
            >
              <div className="text-xs font-semibold text-[var(--text)]">
                {t('新增不可变技术修订版（不覆盖历史版次）', 'Create New Technical Spec Revision')}
              </div>
              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                <input
                  className="sp-input"
                  value={revDims}
                  onChange={(e) => setRevDims(e.target.value)}
                  placeholder={t('尺寸（如 30×20×16cm）', 'Dimensions')}
                />
                <input
                  className="sp-input"
                  value={revColor}
                  onChange={(e) => setRevColor(e.target.value)}
                  placeholder={t('颜色/外观', 'Color')}
                />
                <input
                  className="sp-input"
                  value={revMat}
                  onChange={(e) => setRevMat(e.target.value)}
                  placeholder={t('材质结构', 'Material')}
                />
                <input
                  className="sp-input"
                  value={revTol}
                  onChange={(e) => setRevTol(e.target.value)}
                  placeholder={t('公差', 'Tolerance')}
                />
              </div>
              <input
                className="sp-input"
                value={revDiff}
                onChange={(e) => setRevDiff(e.target.value)}
                placeholder={t('变更差异摘要（对比上一版）', 'Diff summary vs previous revision')}
              />
              <input
                className="sp-input"
                required
                value={revReason}
                onChange={(e) => setRevReason(e.target.value)}
                placeholder={t('改样原因 *（必填）', 'Change reason * (required)')}
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setMode('none')}
                  className="h-8 rounded-lg bg-[var(--fill-button)] px-3 text-xs text-[var(--text)]"
                >
                  {t('取消', 'Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="h-8 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white"
                >
                  {t('保存修订版草稿', 'Save Revision Draft')}
                </button>
              </div>
            </form>
          ) : null}

          {/* Revision Selector Pills */}
          <div className="flex flex-wrap items-center gap-2">
            {displayDetail.spec_versions.map((v) => {
              const selected = activeSpec?.id === v.id
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => {
                    setActiveSpecId(v.id)
                    setMode('none')
                  }}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors ${
                    selected
                      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                      : 'bg-[var(--fill)] text-[var(--text-2)] sp-hover-fill'
                  }`}
                >
                  <span>Rev {v.rev_label}</span>
                  <StatusPill {...meta.specStatus(v.status)} />
                </button>
              )
            })}
          </div>

          {activeSpec ? (
            <div className="space-y-5">
              {/* Spec Technical Parameters */}
              <div className="space-y-2.5 border-t border-[var(--separator)] pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-[var(--text)]">
                      {t(`技术版次 Rev ${activeSpec.rev_label}`, `Technical Spec Rev ${activeSpec.rev_label}`)}
                    </span>
                    <StatusPill {...meta.specStatus(activeSpec.status)} />
                    {activeSpec.has_unconditional_confirmation ? (
                      <StatusPill label={t('已无条件确认 · 可封金样', 'Unconditionally Confirmed')} tone="primary" />
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {activeSpec.status === 'draft' ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleFreeze(activeSpec)}
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white sp-hover-primary"
                      >
                        <Lock className="h-3.5 w-3.5" />
                        {t('冻结版次', 'Freeze Spec')}
                      </button>
                    ) : null}
                    {activeSpec.status === 'frozen' ? (
                      <>
                        <button
                          type="button"
                          onClick={() => setMode(mode === 'build' ? 'none' : 'build')}
                          className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] sp-hover-fill"
                        >
                          <Factory className="h-3.5 w-3.5" />
                          {t('下达制样', 'New Build')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setMode(mode === 'feedback' ? 'none' : 'feedback')}
                          className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] sp-hover-fill"
                        >
                          <MessageSquareCheck className="h-3.5 w-3.5" />
                          {t('代录确认', 'Record Feedback')}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setCreatedGrant(null)
                            setMode(mode === 'grant' ? 'none' : 'grant')
                          }}
                          className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)]"
                        >
                          <Link2 className="h-3.5 w-3.5" />
                          {t('客户确认外链', 'Public Link')}
                        </button>
                      </>
                    ) : null}
                  </div>
                </div>

                <dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-xl bg-[var(--block-2)] p-3 text-xs md:grid-cols-4">
                  <div>
                    <dt className="text-[var(--text-3)]">{t('尺寸', 'Dimensions')}</dt>
                    <dd className="mt-0.5 font-medium text-[var(--text)]">{activeSpec.dimensions || '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-[var(--text-3)]">{t('颜色', 'Color')}</dt>
                    <dd className="mt-0.5 font-medium text-[var(--text)]">{activeSpec.color || '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-[var(--text-3)]">{t('材质', 'Material')}</dt>
                    <dd className="mt-0.5 font-medium text-[var(--text)]">{activeSpec.material || '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-[var(--text-3)]">{t('公差', 'Tolerance')}</dt>
                    <dd className="mt-0.5 font-medium text-[var(--text)]">{activeSpec.tolerance || '—'}</dd>
                  </div>
                </dl>

                {activeSpec.diff_summary ? (
                  <p className="text-xs text-[var(--text-2)]">
                    <span className="font-medium text-[var(--text)]">{t('变更差异：', 'Diff: ')}</span>
                    {activeSpec.diff_summary}
                  </p>
                ) : null}
                <p className="truncate font-mono text-[11px] text-[var(--text-3)]">
                  SHA-256: {activeSpec.digest_sha256}
                </p>
              </div>

              {/* Inline Build Form */}
              {mode === 'build' ? (
                <form onSubmit={handleCreateBuild} className="space-y-3 border-y border-[var(--separator)] py-3.5">
                  <div className="text-xs font-semibold text-[var(--text)]">
                    {t(`为 Rev ${activeSpec.rev_label} 下达制样轮次`, `Create Build Round for Rev ${activeSpec.rev_label}`)}
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                    <AppSelect
                      value={bldSource}
                      onValueChange={setBldSource}
                      options={[
                        { value: 'external_factory', label: t('外部打样工厂', 'External Factory') },
                        { value: 'in_house', label: t('内部研发自制', 'In-House R&D') },
                      ]}
                    />
                    <input
                      className="sp-input"
                      value={bldFactory}
                      onChange={(e) => setBldFactory(e.target.value)}
                      placeholder={t('打样工厂/部门名称', 'Factory / Lab Name')}
                    />
                    <input
                      type="number"
                      min={1}
                      className="sp-input tabular-nums"
                      value={bldQty}
                      onChange={(e) => setBldQty(e.target.value)}
                      placeholder={t('计划打样件数', 'Planned Qty')}
                    />
                    <div className="min-w-0">
                      <input
                        type="date"
                        className="sp-input"
                        value={bldExp}
                        onChange={(e) => setBldExp(e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => setMode('none')} className="h-8 rounded-lg bg-[var(--fill-button)] px-3 text-xs">
                      {t('取消', 'Cancel')}
                    </button>
                    <button type="submit" disabled={busy} className="h-8 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white">
                      {t('下达制样', 'Create Build')}
                    </button>
                  </div>
                </form>
              ) : null}

              {/* Inline Receive Inspection Form */}
              {mode === 'receive' ? (
                <form onSubmit={handleReceiveBuild} className="space-y-3 border-y border-[var(--separator)] py-3.5">
                  <div className="text-xs font-semibold text-[var(--text)]">
                    {t('收样验收与实物码建档（收件 = 验收通过 + 拒收，拒收不生可借实物）', 'Receive & Inspect (Received = Accepted + Rejected)')}
                  </div>
                  <div className="grid grid-cols-3 gap-2.5">
                    <div>
                      <label className="mb-1 block text-[11px] text-[var(--text-3)]">{t('实收件数', 'Received')}</label>
                      <input type="number" min={1} className="sp-input tabular-nums" value={rcRecv} onChange={(e) => setRcRecv(e.target.value)} />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-[var(--text-3)]">{t('验收通过', 'Accepted')}</label>
                      <input type="number" min={0} className="sp-input tabular-nums" value={rcAcc} onChange={(e) => setRcAcc(e.target.value)} />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-[var(--text-3)]">{t('拒收隔离', 'Rejected')}</label>
                      <input type="number" min={0} className="sp-input tabular-nums" value={rcRej} onChange={(e) => setRcRej(e.target.value)} />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                    <AppSelect
                      value={rcLoc}
                      onValueChange={setRcLoc}
                      options={locations.map((l) => ({
                        value: l.id,
                        label: `${l.code} · ${l.cabinet}/${l.shelf}`,
                      }))}
                    />
                    <input
                      className="sp-input"
                      value={rcRejNote}
                      onChange={(e) => setRcRejNote(e.target.value)}
                      placeholder={t('拒收隔离原因/证据号（有拒收时必填）', 'Rejection reason/evidence (if rejected > 0)')}
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => setMode('none')} className="h-8 rounded-lg bg-[var(--fill-button)] px-3 text-xs">
                      {t('取消', 'Cancel')}
                    </button>
                    <button type="submit" disabled={busy} className="h-8 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white">
                      {t('确认验收并生码', 'Confirm Inspection')}
                    </button>
                  </div>
                </form>
              ) : null}

              {/* Inline Manual Customer Feedback Form */}
              {mode === 'feedback' ? (
                <form onSubmit={handleRecordFeedback} className="space-y-3 border-y border-[var(--separator)] py-3.5">
                  <div className="text-xs font-semibold text-[var(--text)]">
                    {t('人工代录客户技术反馈（必须附来源证据编号）', 'Record Manual Customer Feedback (Evidence Required)')}
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                    <AppSelect
                      value={fbResult}
                      onValueChange={setFbResult}
                      options={[
                        { value: 'accepted', label: t('无条件接受（具备封金样资格）', 'Accepted (Golden Eligible)') },
                        { value: 'accepted_with_conditions', label: t('有条件接受（不可封金样）', 'Accepted with Conditions') },
                        { value: 'rejected', label: t('拒绝（需新建修订版）', 'Rejected') },
                      ]}
                    />
                    <input
                      className="sp-input"
                      required
                      value={fbBy}
                      onChange={(e) => setFbBy(e.target.value)}
                      placeholder={t('客户确认人 *', 'Confirmed By *')}
                    />
                  </div>
                  <input
                    className="sp-input"
                    required
                    value={fbEv}
                    onChange={(e) => setFbEv(e.target.value)}
                    placeholder={t('来源证据编号 *（如邮件编号、截图文件号）', 'Evidence Ref * (email ID, attachment ref)')}
                  />
                  {fbResult === 'accepted_with_conditions' ? (
                    <input
                      className="sp-input"
                      required
                      value={fbCond}
                      onChange={(e) => setFbCond(e.target.value)}
                      placeholder={t('附加修改条件 *', 'Conditions *')}
                    />
                  ) : null}
                  <textarea
                    className="sp-textarea"
                    value={fbComments}
                    onChange={(e) => setFbComments(e.target.value)}
                    placeholder={t('客户意见说明', 'Customer comments')}
                  />
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => setMode('none')} className="h-8 rounded-lg bg-[var(--fill-button)] px-3 text-xs">
                      {t('取消', 'Cancel')}
                    </button>
                    <button type="submit" disabled={busy} className="h-8 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white">
                      {t('保存确认记录', 'Save Confirmation')}
                    </button>
                  </div>
                </form>
              ) : null}

              {/* Inline Public Confirmation Grant Form & Dual-Tab Share Panel */}
              {mode === 'grant' ? (
                <div className="space-y-3 border-y border-[var(--separator)] py-3.5">
                  <div className="text-xs font-semibold text-[var(--text)]">
                    {t('显式开启一次性客户确认外链（默认关闭 · 仅存摘要 · 隐藏内部成本）', 'Explicit One-Time Customer Confirmation Link')}
                  </div>
                  {!createdGrant ? (
                    <form onSubmit={handleCreateGrant} className="flex flex-wrap items-center gap-2.5">
                      <div className="w-40">
                        <AppSelect
                          value={grantHours}
                          onValueChange={setGrantHours}
                          options={[
                            { value: '24', label: t('有效期 24 小时', 'Valid 24 hours') },
                            { value: '72', label: t('有效期 72 小时', 'Valid 72 hours') },
                            { value: '168', label: t('有效期 7 天', 'Valid 7 days') },
                          ]}
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={busy}
                        className="h-8 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white"
                      >
                        {t('生成一次性确认链接', 'Generate Link')}
                      </button>
                    </form>
                  ) : (
                    <div className="space-y-2.5 rounded-xl bg-[var(--block-2)] p-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
                          <button
                            type="button"
                            onClick={() => setGrantTab('link')}
                            className={`h-[28px] rounded-[10px] px-3 text-xs font-medium transition-colors ${
                              grantTab === 'link'
                                ? 'bg-[var(--segment)] text-[var(--text)]'
                                : 'text-[var(--text-2)]'
                            }`}
                          >
                            {t('直达链接', 'Direct Link')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setGrantTab('embed')}
                            className={`h-[28px] rounded-[10px] px-3 text-xs font-medium transition-colors ${
                              grantTab === 'embed'
                                ? 'bg-[var(--segment)] text-[var(--text)]'
                                : 'text-[var(--text-2)]'
                            }`}
                          >
                            {t('网页嵌入代码', 'Embed Code')}
                          </button>
                        </div>
                        <span className="text-[11px] text-[var(--warning-text)]">
                          {t('令牌仅本次展示', 'Token shown once')}
                        </span>
                      </div>
                      <textarea
                        readOnly
                        className="sp-textarea font-mono text-[11px]"
                        value={grantTab === 'link' ? fullPublicUrl : embedIframeSnippet}
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard?.writeText(
                              grantTab === 'link' ? fullPublicUrl : embedIframeSnippet,
                            )
                            void showToast('success', t('已复制到剪贴板', 'Copied to clipboard'))
                          }}
                          className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white"
                        >
                          <Copy className="h-3.5 w-3.5" />
                          {t('复制', 'Copy')}
                        </button>
                        <a
                          href={createdGrant.public_page_path}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)]"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          {t('新窗口预览外部确认页', 'Preview External Page')}
                        </a>
                      </div>
                    </div>
                  )}

                  {activeSpec.confirmation_grants.length > 0 ? (
                    <div className="space-y-1.5 pt-1">
                      <div className="text-[11px] font-medium text-[var(--text-3)]">
                        {t('本版次已签发外链记录（服务端仅保存摘要）', 'Issued Grants (Digest Only)')}
                      </div>
                      {activeSpec.confirmation_grants.map((g) => (
                        <div
                          key={g.id}
                          className="flex items-center justify-between gap-2 rounded-lg bg-[var(--block-2)] px-3 py-2 text-xs"
                        >
                          <div className="min-w-0">
                            <span className="font-mono text-[11px] text-[var(--text)]">{g.id}</span>
                            <span className="ml-2 text-[11px] text-[var(--text-3)]">
                              {t('到期', 'Expires')}: {g.expires_at.slice(0, 16).replace('T', ' ')}
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <StatusPill
                              label={
                                g.status === 'revoked'
                                  ? t('已撤销', 'Revoked')
                                  : g.status === 'used'
                                    ? t('已使用', 'Used')
                                    : t('生效中', 'Active')
                              }
                              tone={
                                g.status === 'revoked'
                                  ? 'danger'
                                  : g.status === 'used'
                                    ? 'primary'
                                    : 'info'
                              }
                            />
                            {g.status === 'active' ? (
                              <button
                                type="button"
                                onClick={() => handleRevokeGrant(g.id)}
                                className="inline-flex h-7 items-center gap-1 rounded-md bg-[var(--danger-soft)] px-2 text-[11px] font-medium text-[var(--danger-text)]"
                              >
                                <Trash2 className="h-3 w-3" />
                                {t('撤销', 'Revoke')}
                              </button>
                            ) : null}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {/* Builds & Receipts List */}
              <div className="space-y-2 border-t border-[var(--separator)] pt-4">
                <div className="text-xs font-semibold text-[var(--text)]">
                  {t('制样轮次与收样验收', 'Build Rounds & Receipts')} ({activeSpec.builds.length})
                </div>
                {activeSpec.builds.length === 0 ? (
                  <p className="text-xs text-[var(--text-3)]">
                    {t('暂无制样记录，冻结版次后可下达制样。', 'No builds yet. Freeze spec to start a build round.')}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {activeSpec.builds.map((b) => (
                      <div
                        key={b.id}
                        className="rounded-xl bg-[var(--block-2)] p-3 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-[var(--text)]">
                              #{b.round_no} {b.factory_name}
                            </span>
                            <StatusPill
                              label={b.status}
                              tone={
                                b.status === 'accepted'
                                  ? 'primary'
                                  : b.status === 'returned_for_rework'
                                    ? 'danger'
                                    : 'info'
                              }
                            />
                          </div>
                          {b.status === 'planned' || b.status === 'working' ? (
                            <button
                              type="button"
                              onClick={() => {
                                setActiveBuildId(b.id)
                                setRcRecv(String(b.planned_qty))
                                setRcAcc(String(b.planned_qty))
                                setRcRej('0')
                                setMode('receive')
                              }}
                              className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--brand)] px-2.5 text-[11px] font-medium text-white"
                            >
                              <PackageCheck className="h-3.5 w-3.5" />
                              {t('收样验收', 'Receive')}
                            </button>
                          ) : null}
                        </div>
                        <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[var(--text-2)] tabular-nums">
                          <span>{t('计划件数', 'Planned')}: {b.planned_qty}</span>
                          <span>{t('预计交期', 'Expected')}: {b.expected_on}</span>
                          <span>{t('进度', 'Progress')}: {b.progress_pct}%</span>
                        </div>
                        {b.receipts.map((rc) => (
                          <div
                            key={rc.id}
                            className="mt-2 border-t border-[var(--separator)] pt-2 text-[11px] text-[var(--text-2)]"
                          >
                            {t('实收', 'Recv')} <strong>{rc.received_qty}</strong> ={' '}
                            <span className="text-[var(--primary-text)]">
                              {t('通过', 'Acc')} {rc.accepted_qty}
                            </span>{' '}
                            +{' '}
                            <span className="text-[var(--danger-text)]">
                              {t('拒收', 'Rej')} {rc.rejected_qty}
                            </span>{' '}
                            · {rc.inspected_by_name}
                            {rc.rejected_note ? ` · ${rc.rejected_note}` : ''}
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Physical Units for this spec */}
              <div className="space-y-2 border-t border-[var(--separator)] pt-4">
                <div className="text-xs font-semibold text-[var(--text)]">
                  {t('本版次唯一实物码', 'Physical Units')} ({activeSpec.units.length})
                </div>
                {activeSpec.units.length === 0 ? (
                  <p className="text-xs text-[var(--text-3)]">
                    {t('验收通过后自动按件生成唯一实物码。', 'Unique unit codes are generated on receipt inspection.')}
                  </p>
                ) : (
                  <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
                    {activeSpec.units.map((u) => (
                      <div
                        key={u.id}
                        className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                      >
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-semibold text-[var(--text)]">
                            {u.unit_code}
                          </span>
                          <StatusPill {...meta.custodyStatus(u.custody_status)} />
                        </div>
                        <div className="text-[11px] text-[var(--text-2)]">
                          {u.location_code} · {u.current_holder_name || '—'}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Customer Confirmations */}
              <div className="space-y-2 border-t border-[var(--separator)] pt-4">
                <div className="text-xs font-semibold text-[var(--text)]">
                  {t('客户确认结论（绑定本版次摘要）', 'Customer Confirmations')} ({activeSpec.confirmations.length})
                </div>
                {activeSpec.confirmations.length === 0 ? (
                  <p className="text-xs text-[var(--text-3)]">
                    {t('暂无客户技术确认，可人工代录（须附证据）或开启一次性确认外链。', 'No confirmations yet.')}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {activeSpec.confirmations.map((c) => (
                      <div key={c.id} className="rounded-xl bg-[var(--block-2)] p-3 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <CheckCircle2 className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                            <StatusPill {...meta.confirmResult(c.result)} />
                            <span className="font-medium text-[var(--text)]">{c.confirmed_by}</span>
                          </div>
                          <span className="text-[11px] text-[var(--text-3)]">
                            {c.source === 'public_link' ? t('外链确认', 'Public Link') : t('人工代录', 'Manual')} · {c.confirmed_at.slice(0, 10)}
                          </span>
                        </div>
                        {c.conditions ? (
                          <p className="mt-1.5 text-[var(--warning-text)]">
                            {t('附加条件：', 'Conditions: ')}{c.conditions}
                          </p>
                        ) : null}
                        {c.comments ? (
                          <p className="mt-1 text-[var(--text-2)]">{c.comments}</p>
                        ) : null}
                        <p className="mt-1 text-[11px] text-[var(--text-3)]">
                          {t('证据索引', 'Evidence')}: {c.evidence_ref}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </DrawerShell>
  )
}
