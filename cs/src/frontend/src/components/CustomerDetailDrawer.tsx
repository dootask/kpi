import { useEffect, useState } from 'react'
import {
  Activity,
  AlertTriangle,
  ArrowRightLeft,
  CalendarClock,
  CheckCircle2,
  GitMerge,
  Lock,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import {
  HealthBadge,
  SegmentBadge,
  StatusPill,
  UserAvatar,
  formatMoneyMinor,
} from '@/components/CsBadges'
import { DrawerShell } from '@/components/DrawerShell'
import { UserPicker } from '@/components/UserPicker'
import { csApi } from '@/lib/api'
import { confirmAction, createHostTaskSafe, showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type {
  AuthMe,
  CustomerDetailResponse,
  CustomerSummary,
  HandoffPreviewResult,
  HealthPreviewResult,
} from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

export type CustomerDetailTab = 'health' | 'contacts' | 'plans' | 'governance'

export default function CustomerDetailDrawer({
  open,
  customerId,
  initialTab = 'health',
  allCustomers,
  me,
  onClose,
  onChanged,
}: {
  open: boolean
  customerId: string | null
  initialTab?: CustomerDetailTab
  allCustomers: Array<CustomerSummary>
  me: AuthMe | null
  onClose: () => void
  onChanged: () => void
}) {
  const { t } = useLocale()
  const [tab, setTab] = useState<CustomerDetailTab>(initialTab)
  const [detail, setDetail] = useState<CustomerDetailResponse | null>(null)
  const [preview, setPreview] = useState<HealthPreviewResult | null>(null)
  const [loading, setLoading] = useState(false)

  // Metric recording form
  const [obsMetric, setObsMetric] = useState('activity')
  const [obsPeriod, setObsPeriod] = useState('2027-01')
  const [obsScore, setObsScore] = useState('82')
  const [obsSource, setObsSource] = useState('')
  const [obsNote, setObsNote] = useState('')

  // Contact form
  const [ctName, setCtName] = useState('')
  const [ctRole, setCtRole] = useState('')
  const [ctPhone, setCtPhone] = useState('')
  const [ctEmail, setCtEmail] = useState('')
  const [ctKey, setCtKey] = useState(true)

  // Touchpoint form
  const [tpKind, setTpKind] = useState('meeting')
  const [tpSummary, setTpSummary] = useState('')
  const [tpNextOn, setTpNextOn] = useState('2027-01-20')
  const [tpAction, setTpAction] = useState('')

  // Plan draft form
  const [planGoal, setPlanGoal] = useState('')
  const [msTitle, setMsTitle] = useState('')
  const [msTarget, setMsTarget] = useState('')
  const [msDue, setMsDue] = useState('2027-03-31')

  // Handoff & Merge
  const [toCsmId, setToCsmId] = useState(101)
  const [toCsmName, setToCsmName] = useState('梁雪')
  const [handoffReason, setHandoffReason] = useState('')
  const [handoffPrev, setHandoffPrev] = useState<HandoffPreviewResult | null>(null)
  const [mergeTargetId, setMergeTargetId] = useState('')
  const [mergeReason, setMergeReason] = useState('')

  const displayDetail = useFrozenSnapshot(detail, open)

  async function loadDetail(id: string) {
    setLoading(true)
    try {
      const res = await csApi.getCustomer(id)
      setDetail(res)
      const firstSvc = res.service_instances[0]
      if (firstSvc) {
        const hp = await csApi.previewHealth(firstSvc.id, {
          as_of: res.health_history[0]?.as_of || undefined,
        })
        setPreview(hp)
      } else {
        setPreview(null)
      }
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (open && customerId) {
      setTab(initialTab)
      setHandoffPrev(null)
      void loadDetail(customerId)
    }
  }, [open, customerId, initialTab])

  const cust = displayDetail?.customer
  const firstService = displayDetail?.service_instances[0]

  async function handleRecordMetric(e: React.FormEvent) {
    e.preventDefault()
    if (!firstService || !cust) return
    try {
      const res = await csApi.recordMetricObservation({
        service_id: firstService.id,
        metric_key: obsMetric,
        period: obsPeriod,
        value_scaled: parseFloat(obsScore) || 0,
        source_key: obsSource.trim() || `${cust.code}_${obsMetric}_${obsPeriod}`,
        note: obsNote.trim(),
      })
      setPreview(res.health_preview)
      setObsNote('')
      void showToast('success', t('指标观察值已追加修订并重新演算健康度', 'Observation recorded'))
      await loadDetail(cust.id)
      onChanged()
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  async function handleCommitSnapshot() {
    if (!firstService || !cust) return
    try {
      const res = await csApi.previewHealth(firstService.id, {
        commit_snapshot: true,
      })
      setPreview(res)
      void showToast('success', t('已冻结新健康度快照（历史快照保持不变）', 'Health snapshot frozen'))
      await loadDetail(cust.id)
      onChanged()
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  async function handleAddContact(e: React.FormEvent) {
    e.preventDefault()
    if (!cust || !ctName.trim()) return
    try {
      await csApi.createContact(cust.id, {
        name: ctName.trim(),
        role: ctRole.trim(),
        phone: ctPhone.trim(),
        email: ctEmail.trim(),
        is_key: ctKey,
        visibility: 'restricted',
      })
      setCtName('')
      setCtRole('')
      setCtPhone('')
      setCtEmail('')
      void showToast('success', t('联系人已添加', 'Contact added'))
      await loadDetail(cust.id)
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  async function handleCreatePlan(e: React.FormEvent) {
    e.preventDefault()
    if (!cust || !planGoal.trim()) return
    try {
      await csApi.createSuccessPlanDraft(cust.id, {
        goal: planGoal.trim(),
        template_version: 'onboarding-v1',
        milestones: msTitle.trim()
          ? [
              {
                key: `ms_${Date.now()}`,
                title: msTitle.trim(),
                baseline: t('当前基线待确认', 'Baseline pending'),
                target: msTarget.trim() || t('达成既定业务采用目标', 'Meet adoption target'),
                due_on: msDue,
              },
            ]
          : [],
      })
      setPlanGoal('')
      setMsTitle('')
      setMsTarget('')
      void showToast('success', t('成功计划草稿已创建', 'Success plan draft created'))
      await loadDetail(cust.id)
      onChanged()
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  async function handleRecordTouchpoint(e: React.FormEvent) {
    e.preventDefault()
    if (!cust || !tpSummary.trim()) return
    try {
      await csApi.recordTouchpoint(cust.id, {
        kind: tpKind,
        summary: tpSummary.trim(),
        next_on: tpNextOn,
        action_title: tpAction.trim(),
      })
      setTpSummary('')
      setTpAction('')
      void showToast('success', t('客户跟进纪要已保存', 'Touchpoint recorded'))
      await loadDetail(cust.id)
      onChanged()
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  async function handleActivateCustomer() {
    if (!cust) return
    const ok = await confirmAction({
      title: t('激活客户档案', 'Activate Customer'),
      content: t(
        `确认激活「${cust.name}」并进入上线交付阶段？`,
        `Activate "${cust.name}" into onboarding stage?`,
      ),
    })
    if (!ok) return
    try {
      await csApi.activateCustomer(cust.id, { expected_version: cust.version })
      void showToast('success', t('客户已激活进入上线阶段', 'Customer activated'))
      await loadDetail(cust.id)
      onChanged()
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  async function handleDeleteDraft() {
    if (!cust) return
    const ok = await confirmAction({
      title: t('删除草稿客户', 'Delete Draft Customer'),
      content: t(
        `确认删除未引用草稿「${cust.name}」？此操作不可撤销。`,
        `Delete unreferenced draft "${cust.name}"? This cannot be undone.`,
      ),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await csApi.deleteDraft('customer', cust.id)
      void showToast('success', t('草稿已删除', 'Draft deleted'))
      onChanged()
      onClose()
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  async function handleHandoff(previewOnly: boolean) {
    if (!cust) return
    if (!previewOnly) {
      const ok = await confirmAction({
        title: t('确认转交 CSM', 'Confirm CSM Handoff'),
        content: t(
          `确认将「${cust.name}」及未完成计划、行动项与续约待办转交给 ${toCsmName}？历史快照与已完成记录的原负责人不会改变。`,
          `Transfer "${cust.name}" and open work items to ${toCsmName}? Historical snapshots remain untouched.`,
        ),
      })
      if (!ok) return
    }
    try {
      const res = await csApi.handoffCustomer(cust.id, {
        to_csm_id: toCsmId,
        to_csm_name: toCsmName,
        reason: handoffReason.trim() || t('CSM 职责交接', 'CSM handoff'),
        preview: previewOnly,
        expected_version: cust.version,
      })
      setHandoffPrev(res)
      if (!previewOnly) {
        void showToast('success', t(`已转交至 ${toCsmName}，历史绩效快照已保留`, `Handed off to ${toCsmName}`))
        await loadDetail(cust.id)
        onChanged()
      }
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  async function handleMerge() {
    if (!cust || !mergeTargetId) return
    const ok = await confirmAction({
      title: t('确认合并客户档案', 'Confirm Customer Merge'),
      content: t(
        `确认将「${cust.name}」合并至目标客户？原客户将保留别名记录，所有服务实例与历史数据将归并至目标客户且不可逆。`,
        `Merge "${cust.name}" into target customer? Aliases and all service instances will be preserved.`,
      ),
      okType: 'warning',
    })
    if (!ok) return
    try {
      await csApi.mergeCustomer(cust.id, {
        target_customer_id: mergeTargetId,
        reason: mergeReason.trim() || t('重复客户归并', 'Account deduplication'),
        expected_version: cust.version,
      })
      void showToast('success', t('客户合并已完成，服务实例与别名已保留', 'Customer merged'))
      onChanged()
      onClose()
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  const mergeCandidates = allCustomers
    .filter((c) => c.id !== cust?.id && c.status !== 'merged')
    .map((c) => ({ value: c.id, label: `${c.name} (${c.code})` }))

  const tabs: Array<{ key: CustomerDetailTab; label: string }> = [
    { key: 'health', label: t('健康核算', 'Health') },
    { key: 'contacts', label: t('联系人与服务', 'Contacts & Services') },
    { key: 'plans', label: t('计划与里程碑', 'Plans') },
    { key: 'governance', label: t('跟进与治理', 'Timeline & Ops') },
  ]

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      title={cust ? cust.name : t('客户详情', 'Customer Detail')}
      subtitle={
        cust
          ? `${cust.code} · ${cust.source}:${cust.external_key} · CSM ${cust.csm_name || '-'}`
          : undefined
      }
      widthClass="md:w-[680px]"
    >
      {loading && !displayDetail ? (
        <div className="space-y-3 py-4">
          <div className="h-16 rounded-xl bg-[var(--fill)] animate-pulse" />
          <div className="h-40 rounded-xl bg-[var(--fill)] animate-pulse" />
        </div>
      ) : !displayDetail || !cust ? (
        <div className="py-10 text-center text-sm text-[var(--text-3)]">
          {t('暂无客户详情', 'No customer selected')}
        </div>
      ) : (
        <div className="space-y-5">
          {/* Header status summary strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] p-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <SegmentBadge segment={cust.segment} />
              <StatusPill status={cust.status} />
              {preview ? (
                <HealthBadge
                  band={preview.band}
                  score={preview.score_scaled}
                  coverage={preview.coverage_scaled}
                  estimated={preview.estimated}
                />
              ) : null}
            </div>
            <div className="flex items-center gap-2">
              {cust.status === 'draft' && me?.can_operate_cs ? (
                <>
                  <button
                    type="button"
                    onClick={() => void handleActivateCustomer()}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white cs-hover-primary"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {t('激活上线', 'Activate')}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteDraft()}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--danger-soft)] px-2.5 text-xs font-medium text-[var(--danger-text)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {t('删除草稿', 'Delete')}
                  </button>
                </>
              ) : null}
            </div>
          </div>

          {cust.success_goal ? (
            <p className="text-xs leading-relaxed text-[var(--text-2)]">
              <span className="font-medium text-[var(--text)]">{t('成功目标：', 'Goal: ')}</span>
              {cust.success_goal}
            </p>
          ) : null}

          {/* Concentric segmented sub-tabs */}
          <div className="inline-flex max-w-full overflow-x-auto cs-no-scrollbar rounded-[12px] bg-[var(--fill)] p-0.5">
            {tabs.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className={`h-[28px] shrink-0 rounded-[10px] px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                  tab === item.key
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
                style={tab === item.key ? { boxShadow: 'var(--segment-shadow)' } : undefined}
              >
                {item.label}
              </button>
            ))}
          </div>

          {/* TAB: HEALTH */}
          {tab === 'health' ? (
            <div className="space-y-5">
              {preview ? (
                <div className="space-y-3 rounded-xl bg-[var(--block-2)] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Activity className="h-4 w-4 text-[var(--primary-text)]" />
                      <span className="text-sm font-semibold text-[var(--text)]">
                        {t('健康度可解释核算', 'Explainable Health Calculation')}
                      </span>
                      <span className="text-[11px] text-[var(--text-3)]">
                        v{preview.scorecard_version_no}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCommitSnapshot()}
                      className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      {t('冻结当前快照', 'Freeze Snapshot')}
                    </button>
                  </div>

                  <p className="text-xs text-[var(--text-2)]">{preview.explanation_summary}</p>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {preview.dimensions.map((d) => (
                      <div
                        key={d.metric_key}
                        className="flex items-center justify-between rounded-lg bg-[var(--block)] px-3 py-2"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--text)]">
                            <span>
                              {d.metric_key === 'activity'
                                ? t('活跃度', 'Activity')
                                : d.metric_key === 'adoption'
                                  ? t('关键采用', 'Adoption')
                                  : d.metric_key === 'support'
                                    ? t('支持负担', 'Support')
                                    : t('客户反馈', 'Feedback')}
                            </span>
                            <span className="text-[11px] text-[var(--text-3)]">
                              ({d.weight}%)
                            </span>
                          </div>
                          <div className="text-[11px] text-[var(--text-3)]">
                            {d.status === 'fresh'
                              ? `${d.period || '-'} · ${t('有效期内', 'Fresh')}`
                              : d.status === 'stale'
                                ? t(`已超 ${d.freshness_days} 天窗口（按缺数计）`, `Expired >${d.freshness_days}d`)
                                : t('缺数（不补 0/满分）', 'Missing (not imputed)')}
                          </div>
                        </div>
                        <span
                          className={`text-sm font-semibold tabular-nums ${
                            d.status === 'fresh'
                              ? 'text-[var(--text)]'
                              : 'text-[var(--warning-text)]'
                          }`}
                        >
                          {d.status === 'fresh' ? d.score : '—'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              {/* Record metric observation */}
              {me?.can_operate_cs && firstService ? (
                <form onSubmit={handleRecordMetric} className="space-y-3 border-t border-[var(--separator)] pt-4">
                  <h3 className="text-xs font-semibold text-[var(--text)]">
                    {t('补录 / 修订指标观察值', 'Record / Revise Metric Observation')}
                  </h3>
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    <AppSelect
                      value={obsMetric}
                      onValueChange={setObsMetric}
                      options={[
                        { value: 'activity', label: t('活跃度', 'Activity') },
                        { value: 'adoption', label: t('关键采用', 'Adoption') },
                        { value: 'support', label: t('支持负担', 'Support') },
                        { value: 'feedback', label: t('客户反馈', 'Feedback') },
                      ]}
                    />
                    <input
                      className="cs-input"
                      value={obsPeriod}
                      onChange={(e) => setObsPeriod(e.target.value)}
                      placeholder="2027-01"
                    />
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.1"
                      className="cs-input"
                      value={obsScore}
                      onChange={(e) => setObsScore(e.target.value)}
                      placeholder="0-100"
                    />
                    <button
                      type="submit"
                      className="h-10 md:h-8 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white cs-hover-primary"
                    >
                      {t('录入观察值', 'Record')}
                    </button>
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <input
                      className="cs-input"
                      value={obsSource}
                      onChange={(e) => setObsSource(e.target.value)}
                      placeholder={t('来源键（留空自动生成，同键追加修订号）', 'Source key (auto revision)')}
                    />
                    <input
                      className="cs-input"
                      value={obsNote}
                      onChange={(e) => setObsNote(e.target.value)}
                      placeholder={t('备注说明', 'Note')}
                    />
                  </div>
                </form>
              ) : null}

              {/* Immutable Historical Snapshots */}
              <div className="space-y-2 border-t border-[var(--separator)] pt-4">
                <h3 className="text-xs font-semibold text-[var(--text)]">
                  {t('历史健康快照（不可覆盖）', 'Immutable Health Snapshots')}
                </h3>
                {displayDetail.health_history.length === 0 ? (
                  <p className="text-xs text-[var(--text-3)]">{t('暂无历史快照', 'No snapshots yet')}</p>
                ) : (
                  <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
                    {displayDetail.health_history.map((snap) => (
                      <div key={snap.id} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs">
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <HealthBadge
                              band={snap.band}
                              score={snap.score_scaled}
                              coverage={snap.coverage_scaled}
                              estimated={snap.estimated}
                            />
                            <span className="text-[11px] text-[var(--text-3)] tabular-nums">
                              {snap.as_of.slice(0, 16).replace('T', ' ')}
                            </span>
                            <span className="text-[11px] text-[var(--text-3)]">
                              v{snap.scorecard_version_no}
                            </span>
                          </div>
                          <p className="text-[11px] text-[var(--text-2)]">
                            {typeof snap.explanation === 'string'
                              ? snap.explanation
                              : snap.explanation?.summary || ''}
                          </p>
                        </div>
                        <span className="text-[11px] text-[var(--text-3)] whitespace-nowrap">
                          {t('归属快照：', 'Owner: ')}
                          {snap.owner_snapshot_name || '-'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : null}

          {/* TAB: CONTACTS & SERVICES */}
          {tab === 'contacts' ? (
            <div className="space-y-5">
              {!me?.can_view_sensitive ? (
                <div className="flex items-start gap-2 rounded-xl bg-[var(--warning-soft)] px-3.5 py-2.5 text-xs text-[var(--warning-text)]">
                  <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>
                    {t(
                      '当前账号未获列级敏感权限：联系人手机/邮箱与合同参考金额已脱敏展示。如需明文访问，请由管理员在应用配置中显式授权。',
                      'Column-level masking active: contact phone/email and reference contract amounts are masked unless explicitly authorized.',
                    )}
                  </span>
                </div>
              ) : null}

              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-[var(--text)]">
                  {t('服务实例与合同参考', 'Service Instances')}
                </h3>
                <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
                  {displayDetail.service_instances.map((svc) => (
                    <div key={svc.id} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-3 text-xs">
                      <div className="space-y-0.5">
                        <div className="font-medium text-[var(--text)]">
                          {svc.product_name || svc.product_key}
                        </div>
                        <div className="text-[11px] text-[var(--text-3)] tabular-nums">
                          {svc.start_on} ~ {svc.end_on} · {t('合同引用：', 'Ref: ')}{svc.contract_ref || '-'}
                        </div>
                      </div>
                      <span className="font-semibold text-[var(--text)] tabular-nums">
                        {formatMoneyMinor(svc.reference_amount_minor, svc.currency, svc.reference_amount_masked)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-[var(--text)]">
                  {t('关键联系人', 'Key Contacts')}
                </h3>
                <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
                  {displayDetail.contacts.map((ct) => (
                    <div key={ct.id} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs">
                      <div>
                        <span className="font-medium text-[var(--text)]">{ct.name}</span>
                        <span className="ml-2 text-[var(--text-3)]">{ct.role}</span>
                        {ct.is_key ? (
                          <span className="ml-2 rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[10px] font-medium text-[var(--primary-text)]">
                            {t('关键人', 'Key')}
                          </span>
                        ) : null}
                      </div>
                      <div className="text-[11px] text-[var(--text-2)] tabular-nums">
                        {ct.phone || '-'} · {ct.email || '-'}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {me?.can_operate_cs ? (
                <form onSubmit={handleAddContact} className="space-y-3 border-t border-[var(--separator)] pt-4">
                  <h3 className="text-xs font-semibold text-[var(--text)]">
                    {t('新增客户联系人', 'Add Contact')}
                  </h3>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <input className="cs-input" value={ctName} onChange={(e) => setCtName(e.target.value)} placeholder={t('姓名 *', 'Name *')} />
                    <input className="cs-input" value={ctRole} onChange={(e) => setCtRole(e.target.value)} placeholder={t('职务/角色', 'Role')} />
                    <input className="cs-input" value={ctPhone} onChange={(e) => setCtPhone(e.target.value)} placeholder={t('手机号（受列级脱敏保护）', 'Phone (masked)')} />
                    <input className="cs-input" value={ctEmail} onChange={(e) => setCtEmail(e.target.value)} placeholder={t('邮箱', 'Email')} />
                  </div>
                  <div className="flex items-center justify-between">
                    <label className="inline-flex items-center gap-2 text-xs text-[var(--text-2)]">
                      <input type="checkbox" checked={ctKey} onChange={(e) => setCtKey(e.target.checked)} className="accent-[var(--brand)]" />
                      {t('设为关键决策/接口联系人', 'Mark as key contact')}
                    </label>
                    <button type="submit" className="h-8 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white cs-hover-primary">
                      {t('添加联系人', 'Add')}
                    </button>
                  </div>
                </form>
              ) : null}

              {displayDetail.aliases.length > 0 ? (
                <div className="space-y-1.5 border-t border-[var(--separator)] pt-4">
                  <h3 className="text-xs font-semibold text-[var(--text)]">
                    {t('历史合并别名', 'Merged Aliases')}
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    {displayDetail.aliases.map((al) => (
                      <span key={al.id} className="rounded-full bg-[var(--fill)] px-2.5 py-1 text-xs text-[var(--text-2)]">
                        {al.alias_name} ({al.alias_code})
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {/* TAB: PLANS */}
          {tab === 'plans' ? (
            <div className="space-y-5">
              {displayDetail.plans.map((plan) => (
                <div key={plan.id} className="space-y-2.5 rounded-xl bg-[var(--block-2)] p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-[var(--text)]">{plan.goal}</span>
                      <StatusPill status={plan.status} kind="plan" />
                    </div>
                    {plan.status === 'draft' && me?.can_operate_cs ? (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await csApi.activateSuccessPlan(plan.id)
                            void showToast('success', t('成功计划已激活', 'Plan activated'))
                            await loadDetail(cust.id)
                            onChanged()
                          } catch (err) {
                            void showToast('error', (err as Error).message)
                          }
                        }}
                        className="h-7 rounded-lg bg-[var(--brand)] px-2.5 text-xs font-medium text-white cs-hover-primary"
                      >
                        {t('激活计划', 'Activate')}
                      </button>
                    ) : null}
                  </div>
                  <div className="divide-y divide-[var(--separator)] rounded-lg bg-[var(--block)]">
                    {plan.milestones.map((ms) => (
                      <div key={ms.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs">
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium text-[var(--text)]">{ms.title}</span>
                            <StatusPill status={ms.status} kind="milestone" />
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[var(--text-3)]">
                            <span className="tabular-nums">
                              {t('截止：', 'Due: ')}{ms.due_on}
                              {ms.extension_count > 0 ? ` (${t('原：', 'Orig: ')}${ms.original_due_on})` : ''}
                            </span>
                            {ms.evidence_ref ? (
                              <span className="text-[var(--primary-text)]">
                                {t('证据：', 'Evidence: ')}{ms.evidence_ref}
                              </span>
                            ) : null}
                            {ms.verified_by_name ? (
                              <span>{t('复核：', 'Verified by: ')}{ms.verified_by_name}</span>
                            ) : null}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            const created = await createHostTaskSafe({
                              title: `[${cust.name}] ${ms.title}`,
                              lines: [
                                `${t('目标：', 'Target: ')}${ms.target}`,
                                `${t('截止日期：', 'Due: ')}${ms.due_on}`,
                              ],
                              owners: ms.internal_owner_id > 0 ? [ms.internal_owner_id] : undefined,
                            })
                            void showToast(
                              created ? 'success' : 'info',
                              created
                                ? t('已唤起工作台任务创建弹窗', 'Task dialog opened')
                                : t('当前为独立预览模式，请在工作台内使用转任务能力', 'Open inside workspace to create host task'),
                            )
                          }}
                          className="h-7 rounded-lg bg-[var(--fill)] px-2.5 text-[11px] font-medium text-[var(--text-2)] cs-hover-fill"
                        >
                          {t('转任务', 'To Task')}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              ))}

              {me?.can_operate_cs ? (
                <form onSubmit={handleCreatePlan} className="space-y-3 border-t border-[var(--separator)] pt-4">
                  <h3 className="text-xs font-semibold text-[var(--text)]">
                    {t('新建成功计划草稿', 'New Success Plan Draft')}
                  </h3>
                  <input className="cs-input" value={planGoal} onChange={(e) => setPlanGoal(e.target.value)} placeholder={t('计划核心目标 *', 'Success Plan Goal *')} />
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                    <input className="cs-input" value={msTitle} onChange={(e) => setMsTitle(e.target.value)} placeholder={t('首个里程碑名称', 'First milestone')} />
                    <input className="cs-input" value={msTarget} onChange={(e) => setMsTarget(e.target.value)} placeholder={t('验收目标', 'Target metric')} />
                    <input type="date" className="cs-input" value={msDue} onChange={(e) => setMsDue(e.target.value)} />
                  </div>
                  <div className="flex justify-end">
                    <button type="submit" className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white cs-hover-primary">
                      <Plus className="h-3.5 w-3.5" />
                      {t('保存计划草稿', 'Save Plan Draft')}
                    </button>
                  </div>
                </form>
              ) : null}
            </div>
          ) : null}

          {/* TAB: GOVERNANCE & TIMELINE */}
          {tab === 'governance' ? (
            <div className="space-y-5">
              {/* Record touchpoint */}
              {me?.can_operate_cs ? (
                <form onSubmit={handleRecordTouchpoint} className="space-y-3">
                  <h3 className="text-xs font-semibold text-[var(--text)]">
                    {t('记录客户沟通纪要与下一行动', 'Record Touchpoint & Next Action')}
                  </h3>
                  <div className="grid grid-cols-2 gap-2.5">
                    <AppSelect
                      value={tpKind}
                      onValueChange={setTpKind}
                      options={[
                        { value: 'meeting', label: t('常规会议', 'Meeting') },
                        { value: 'qbr', label: t('价值复盘 (QBR)', 'Value Review') },
                        { value: 'call', label: t('电话回访', 'Call') },
                        { value: 'escalation', label: t('风险升级沟通', 'Escalation') },
                      ]}
                    />
                    <input type="date" className="cs-input" value={tpNextOn} onChange={(e) => setTpNextOn(e.target.value)} />
                  </div>
                  <textarea className="cs-textarea" value={tpSummary} onChange={(e) => setTpSummary(e.target.value)} placeholder={t('输入沟通纪要与客户承诺...', 'Meeting notes & commitments...')} />
                  <div className="flex flex-wrap items-center gap-2">
                    <input className="cs-input flex-1" value={tpAction} onChange={(e) => setTpAction(e.target.value)} placeholder={t('可选：同步生成待办行动项标题', 'Optional follow-up action item')} />
                    <button type="submit" className="h-10 md:h-8 shrink-0 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white cs-hover-primary">
                      {t('保存纪要', 'Save Note')}
                    </button>
                  </div>
                </form>
              ) : null}

              {/* Touchpoint timeline */}
              <div className="space-y-2 border-t border-[var(--separator)] pt-4">
                <h3 className="text-xs font-semibold text-[var(--text)]">
                  {t('沟通时间线', 'Touchpoint Timeline')}
                </h3>
                <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
                  {displayDetail.touchpoints.map((tp) => (
                    <div key={tp.id} className="space-y-1 px-3.5 py-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-3)]">
                        <span className="inline-flex items-center gap-1.5">
                          <UserAvatar userid={tp.author_id} name={tp.author_name} size={18} clickable />
                          <span className="font-medium text-[var(--text-2)]">{tp.author_name}</span>
                          <span>· {tp.kind.toUpperCase()}</span>
                        </span>
                        <span className="tabular-nums">{tp.occurred_at.slice(0, 10)}</span>
                      </div>
                      <p className="text-[var(--text)]">{tp.summary}</p>
                      {tp.next_on ? (
                        <p className="inline-flex items-center gap-1 text-[11px] text-[var(--info-text)]">
                          <CalendarClock className="h-3 w-3" />
                          {t('下次跟进：', 'Next: ')}{tp.next_on}
                        </p>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>

              {/* CSM Handoff */}
              {me?.can_manage ? (
                <div className="space-y-3 border-t border-[var(--separator)] pt-4">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text)]">
                    <ArrowRightLeft className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                    <span>{t('CSM 交接预览与转交', 'CSM Handoff Preview & Transfer')}</span>
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <UserPicker
                      userid={toCsmId}
                      name={toCsmName}
                      onChange={(u) => {
                        setToCsmId(u.userid)
                        setToCsmName(u.name)
                      }}
                    />
                    <input className="cs-input" value={handoffReason} onChange={(e) => setHandoffReason(e.target.value)} placeholder={t('转交原因', 'Handoff reason')} />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleHandoff(true)}
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] cs-hover-fill"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      {t('预览影响待办', 'Preview Impact')}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleHandoff(false)}
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white cs-hover-primary"
                    >
                      <ShieldCheck className="h-3.5 w-3.5" />
                      {t('执行转交', 'Execute Handoff')}
                    </button>
                  </div>
                  {handoffPrev ? (
                    <div className="rounded-xl bg-[var(--block-2)] p-3 text-xs text-[var(--text-2)] space-y-1">
                      <p className="font-medium text-[var(--text)]">
                        {handoffPrev.from_csm_name} → {handoffPrev.to_csm_name}
                      </p>
                      <p>
                        {t(
                          `待转交成功计划 ${handoffPrev.pending_plan_count} 项 · 未完成行动项 ${handoffPrev.open_action_count} 项 · 待续约周期 ${handoffPrev.open_renewal_count} 项（历史绩效快照原主体不变）`,
                          `Plans: ${handoffPrev.pending_plan_count} · Open Actions: ${handoffPrev.open_action_count} · Open Renewals: ${handoffPrev.open_renewal_count} (historical snapshots preserved)`,
                        )}
                      </p>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {/* Account Merge */}
              {me?.can_manage && mergeCandidates.length > 0 ? (
                <div className="space-y-3 border-t border-[var(--separator)] pt-4">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text)]">
                    <GitMerge className="h-3.5 w-3.5 text-[var(--warning-text)]" />
                    <span>{t('合并至主客户（禁止环、保留别名与服务）', 'Merge Account (Non-Cyclic)')}</span>
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <AppSelect
                      value={mergeTargetId}
                      onValueChange={setMergeTargetId}
                      placeholder={t('选择合并目标主客户', 'Select target customer')}
                      options={mergeCandidates}
                    />
                    <input className="cs-input" value={mergeReason} onChange={(e) => setMergeReason(e.target.value)} placeholder={t('合并原因', 'Merge reason')} />
                  </div>
                  <button
                    type="button"
                    disabled={!mergeTargetId}
                    onClick={() => void handleMerge()}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--warning-soft)] px-3 text-xs font-medium text-[var(--warning-text)] disabled:opacity-50"
                  >
                    <AlertTriangle className="h-3.5 w-3.5" />
                    {t('执行客户合并', 'Merge Customer')}
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      )}
    </DrawerShell>
  )
}
