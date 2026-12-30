import { useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, Play, ShieldAlert } from 'lucide-react'
import { api, ApiError } from '@/lib/api'
import { hostToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { CampaignItem, ReviewSystem, SnapshotSummary } from '@/lib/types'
import { AppSelect } from './AppSelect'
import {
  FieldLabel,
  PrimaryButton,
  RightDrawer,
  SecondaryButton,
  StatusPill,
} from './CommonUI'

export type CampaignDrawerMode = 'create' | 'start' | 'system'

export default function CampaignFormDrawer({
  open,
  mode,
  campaign,
  systems,
  snapshots,
  onClose,
  onSuccess,
}: {
  open: boolean
  mode: CampaignDrawerMode
  campaign: CampaignItem | null
  systems: ReviewSystem[]
  snapshots: SnapshotSummary[]
  onClose: () => void
  onSuccess: () => void
}) {
  const { t, lang } = useI18n()
  const displayMode = useFrozenSnapshot(mode, open) ?? 'create'
  const displayCampaign = useFrozenSnapshot(campaign, open)

  // Create campaign draft state
  const [code, setCode] = useState('')
  const [title, setTitle] = useState('')
  const [periodLabel, setPeriodLabel] = useState('2027-Q2')
  const [systemId, setSystemId] = useState('')
  const [snapshotId, setSnapshotId] = useState('')
  const [twoStage, setTwoStage] = useState(true)
  const [dueAt, setDueAt] = useState('2027-06-30')

  // Register system state
  const [sysCode, setSysCode] = useState('')
  const [sysName, setSysName] = useState('')
  const [sysDesc, setSysDesc] = useState('')
  const [sourcePolicy, setSourcePolicy] = useState('full_export_required')

  // Start / routing preview state
  const [previewData, setPreviewData] = useState<Record<string, unknown> | null>(
    null,
  )
  const [subInputs, setSubInputs] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open) return
    if (mode === 'create') {
      const defSys = systems[0]?.id ?? ''
      setSystemId(defSys)
      const defSnap =
        snapshots.find((s) => s.systemId === defSys)?.id ?? snapshots[0]?.id ?? ''
      setSnapshotId(defSnap)
      setCode(`AR-2027-${Math.floor(100 + Math.random() * 900)}`)
      setTitle(
        lang === 'zh'
          ? '远航贸易核心系统季度权限复核'
          : 'Quarterly Core System Access Review',
      )
    } else if (mode === 'system') {
      setSysCode('')
      setSysName('')
      setSysDesc('')
      setSourcePolicy('full_export_required')
    } else if (mode === 'start' && campaign) {
      setLoading(true)
      setPreviewData(null)
      api
        .previewCampaign(campaign.id, {})
        .then((res) => {
          setPreviewData(res)
          const conflicts = Array.isArray(res.selfReviewConflicts)
            ? (res.selfReviewConflicts as Array<{ externalAccountId?: string }>)
            : []
          const nextSubs: Record<string, string> = {}
          for (const c of conflicts) {
            if (c.externalAccountId) nextSubs[c.externalAccountId] = '1001'
          }
          setSubInputs(nextSubs)
        })
        .catch((err) => {
          hostToast('error', err instanceof Error ? err.message : String(err))
        })
        .finally(() => setLoading(false))
    }
  }, [open, mode, campaign, systems, snapshots, lang])

  const filteredSnaps = snapshots.filter(
    (s) => !systemId || s.systemId === systemId,
  )

  async function handleSubmit() {
    setSubmitting(true)
    try {
      if (displayMode === 'create') {
        if (!code.trim() || !title.trim() || !systemId || !snapshotId) {
          hostToast(
            'warning',
            lang === 'zh'
              ? '请填写活动编号、名称、受控系统与基准快照'
              : 'Please complete required campaign fields',
          )
          return
        }
        await api.createCampaignDraft({
          code: code.trim(),
          title: title.trim(),
          periodLabel: periodLabel.trim() || '2027-Q2',
          systemId,
          baselineSnapshotId: snapshotId,
          twoStage,
          dueAt,
        })
        hostToast(
          'success',
          lang === 'zh' ? '已创建复核活动草稿' : 'Campaign draft created',
        )
        onSuccess()
        onClose()
      } else if (displayMode === 'system') {
        if (!sysCode.trim() || !sysName.trim()) {
          hostToast(
            'warning',
            lang === 'zh' ? '请填写系统编号与名称' : 'System code and name required',
          )
          return
        }
        await api.createSystem({
          code: sysCode.trim(),
          name: sysName.trim(),
          description: sysDesc.trim(),
          sourcePolicy,
        })
        hostToast(
          'success',
          lang === 'zh' ? '已登记受控系统' : 'Controlled system registered',
        )
        onSuccess()
        onClose()
      } else if (displayMode === 'start' && displayCampaign) {
        const substitutes: Record<string, number> = {}
        const substituteNames: Record<string, string> = {}
        for (const [acc, uidStr] of Object.entries(subInputs)) {
          const uid = Number(uidStr)
          if (uid > 0) {
            substitutes[acc] = uid
            substituteNames[acc] =
              uid === 1001 ? '卢燕' : uid === 1004 ? '叶乔' : `替补复核人#${uid}`
          }
        }
        await api.startCampaign(displayCampaign.id, {
          substitutes,
          substituteNames,
          expectedVersion: displayCampaign.version,
        })
        hostToast(
          'success',
          lang === 'zh'
            ? '复核活动已启动并冻结基准快照'
            : 'Campaign started and snapshot frozen',
        )
        onSuccess()
        onClose()
      }
    } catch (err) {
      hostToast(
        'error',
        err instanceof ApiError ? err.message : String(err),
      )
    } finally {
      setSubmitting(false)
    }
  }

  const drawerTitle =
    displayMode === 'system'
      ? t('registerSystem')
      : displayMode === 'start'
        ? `${t('startCampaign')} · ${displayCampaign?.code ?? ''}`
        : t('newCampaign')

  const selfConflicts = Array.isArray(previewData?.selfReviewConflicts)
    ? (previewData?.selfReviewConflicts as Array<{
        externalAccountId: string
        displayName: string
        entitlementTitle: string
        blockedReviewerName: string
      }>)
    : []
  const missingOwners = Array.isArray(previewData?.missingOwnerItems)
    ? (previewData?.missingOwnerItems as Array<{
        externalAccountId: string
        displayName: string
        entitlementTitle: string
        reason: string
      }>)
    : []

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title={drawerTitle}
      subtitle={
        displayMode === 'start'
          ? displayCampaign?.title
          : displayMode === 'system'
            ? lang === 'zh'
              ? '登记需定期复核的系统与导出完整性策略'
              : 'Register a system and snapshot completeness policy'
            : lang === 'zh'
              ? '创建复核活动草稿，启动前可预览路由冲突'
              : 'Create a draft review campaign and preview routing conflicts'
      }
      footer={
        <>
          <SecondaryButton onClick={onClose} disabled={submitting}>
            {t('cancel')}
          </SecondaryButton>
          <PrimaryButton onClick={handleSubmit} disabled={submitting || loading}>
            {displayMode === 'start' ? (
              <>
                <Play className="h-3.5 w-3.5" />
                <span>{t('startCampaign')}</span>
              </>
            ) : (
              <span>{t('submit')}</span>
            )}
          </PrimaryButton>
        </>
      }
    >
      {displayMode === 'create' ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <FieldLabel required>
                {lang === 'zh' ? '活动编号' : 'Campaign Code'}
              </FieldLabel>
              <input
                className="ar-input"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="AR-2027-Q2"
              />
            </div>
            <div>
              <FieldLabel>{lang === 'zh' ? '复核周期' : 'Period'}</FieldLabel>
              <input
                className="ar-input"
                value={periodLabel}
                onChange={(e) => setPeriodLabel(e.target.value)}
                placeholder="2027-Q2"
              />
            </div>
          </div>
          <div>
            <FieldLabel required>
              {lang === 'zh' ? '活动名称' : 'Campaign Title'}
            </FieldLabel>
            <input
              className="ar-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <FieldLabel required>
                {lang === 'zh' ? '受控系统' : 'Controlled System'}
              </FieldLabel>
              <AppSelect
                value={systemId}
                onValueChange={(v) => {
                  setSystemId(v)
                  const first = snapshots.find((s) => s.systemId === v)
                  setSnapshotId(first?.id ?? '')
                }}
                options={systems.map((s) => ({
                  value: s.id,
                  label: `${s.code} · ${s.name}`,
                }))}
              />
            </div>
            <div>
              <FieldLabel required>
                {lang === 'zh' ? '冻结基准快照' : 'Baseline Snapshot'}
              </FieldLabel>
              <AppSelect
                value={snapshotId}
                onValueChange={setSnapshotId}
                options={filteredSnaps.map((s) => ({
                  value: s.id,
                  label: `${s.externalKey} (${s.grantCount})`,
                }))}
              />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="min-w-0">
              <FieldLabel required>
                {lang === 'zh' ? '复核截止日期' : 'Due Date'}
              </FieldLabel>
              <input
                type="date"
                className="ar-input"
                value={dueAt}
                onChange={(e) => setDueAt(e.target.value)}
              />
            </div>
            <div className="flex items-end">
              <label className="flex h-10 md:h-8 items-center gap-2 text-[13px] text-[var(--text)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-[var(--brand)] rounded"
                  checked={twoStage}
                  onChange={(e) => setTwoStage(e.target.checked)}
                />
                <span>
                  {lang === 'zh'
                    ? '高敏启用经理 + 资源负责人双阶段复核'
                    : 'Two-stage review for high-risk'}
                </span>
              </label>
            </div>
          </div>
        </div>
      ) : null}

      {displayMode === 'system' ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <FieldLabel required>
                {lang === 'zh' ? '系统编号' : 'System Code'}
              </FieldLabel>
              <input
                className="ar-input"
                value={sysCode}
                onChange={(e) => setSysCode(e.target.value)}
                placeholder="CRM-CORE"
              />
            </div>
            <div>
              <FieldLabel required>
                {lang === 'zh' ? '来源完整性策略' : 'Completeness Policy'}
              </FieldLabel>
              <AppSelect
                value={sourcePolicy}
                onValueChange={setSourcePolicy}
                options={[
                  {
                    value: 'full_export_required',
                    label:
                      lang === 'zh'
                        ? '复验须提供全量系统快照'
                        : 'Full snapshot required',
                  },
                  {
                    value: 'departmental_allowed',
                    label:
                      lang === 'zh'
                        ? '允许按部门分批导出（缺项标 unknown）'
                        : 'Departmental export allowed',
                  },
                ]}
              />
            </div>
          </div>
          <div>
            <FieldLabel required>
              {lang === 'zh' ? '系统名称' : 'System Name'}
            </FieldLabel>
            <input
              className="ar-input"
              value={sysName}
              onChange={(e) => setSysName(e.target.value)}
              placeholder={lang === 'zh' ? '客户主数据管理系统' : 'Customer Master System'}
            />
          </div>
          <div>
            <FieldLabel>{lang === 'zh' ? '系统说明' : 'Description'}</FieldLabel>
            <textarea
              className="ar-textarea"
              value={sysDesc}
              onChange={(e) => setSysDesc(e.target.value)}
              placeholder={
                lang === 'zh'
                  ? '仅保存权限快照与核验记录，严禁存储账号密码或凭据'
                  : 'Stores permission snapshots only; no passwords or tokens'
              }
            />
          </div>
        </div>
      ) : null}

      {displayMode === 'start' ? (
        <div className="space-y-4">
          {loading ? (
            <div className="py-8 text-center text-xs text-[var(--text-3)]">
              {lang === 'zh' ? '正在计算复核路由与冲突预检...' : 'Computing routing preview...'}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-3 gap-3 rounded-xl bg-[var(--fill-subtle)] p-3">
                <div>
                  <div className="text-[11px] text-[var(--text-3)]">
                    {lang === 'zh' ? '冻结复核项' : 'Estimated Items'}
                  </div>
                  <div className="mt-1 text-lg font-semibold tabular-nums">
                    {Number(previewData?.estimatedReviewItems ?? 0)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[var(--text-3)]">
                    {lang === 'zh' ? '高敏权限' : 'High Risk'}
                  </div>
                  <div className="mt-1 text-lg font-semibold text-[var(--danger-text)] tabular-nums">
                    {Number(previewData?.highRiskCount ?? 0)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[var(--text-3)]">
                    {lang === 'zh' ? '异常/自审冲突' : 'Routing Alerts'}
                  </div>
                  <div className="mt-1 text-lg font-semibold text-[var(--warning-text)] tabular-nums">
                    {selfConflicts.length + missingOwners.length}
                  </div>
                </div>
              </div>

              {selfConflicts.length > 0 ? (
                <div className="space-y-2.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--danger-text)]">
                    <ShieldAlert className="h-4 w-4 shrink-0" />
                    <span>
                      {lang === 'zh'
                        ? '自审回避清单（未选替补将保持阻断，绝不自动保留）'
                        : 'Self-Review Conflicts (Blocked until substitute assigned)'}
                    </span>
                  </div>
                  {selfConflicts.map((c) => (
                    <div
                      key={c.externalAccountId}
                      className="space-y-2 rounded-xl bg-[var(--danger-soft)] p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-[var(--text)]">
                          {c.displayName} ({c.externalAccountId}) · {c.entitlementTitle}
                        </span>
                        <StatusPill
                          tone="danger"
                          label={lang === 'zh' ? '禁止自审' : 'Self-Review'}
                        />
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 items-center">
                        <span className="text-[11px] text-[var(--text-2)]">
                          {lang === 'zh'
                            ? `原路由 ${c.blockedReviewerName} 不能审本人，指定替补：`
                            : `Assign substitute instead of ${c.blockedReviewerName}:`}
                        </span>
                        <AppSelect
                          value={subInputs[c.externalAccountId] ?? ''}
                          onValueChange={(v) =>
                            setSubInputs((prev) => ({
                              ...prev,
                              [c.externalAccountId]: v,
                            }))
                          }
                          options={[
                            {
                              value: '',
                              label:
                                lang === 'zh'
                                  ? '暂不指定（保持阻断）'
                                  : 'Leave blocked',
                            },
                            { value: '1001', label: '卢燕 (UID 1001 · 复核负责人)' },
                            { value: '1004', label: '叶乔 (UID 1004 · 独立复验人)' },
                          ]}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex items-center gap-2 rounded-xl bg-[var(--primary-soft)] p-3 text-xs text-[var(--primary-text)]">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>
                    {lang === 'zh'
                      ? '未检测到自审路由冲突'
                      : 'No self-review conflicts detected'}
                  </span>
                </div>
              )}

              {missingOwners.length > 0 ? (
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--warning-text)]">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>
                      {lang === 'zh'
                        ? '无主服务/孤儿账号（启动后将进入异常待认领队列）'
                        : 'Ownerless Accounts (Routed to Unclaimed Queue)'}
                    </span>
                  </div>
                  {missingOwners.map((m) => (
                    <div
                      key={m.externalAccountId}
                      className="rounded-xl bg-[var(--warning-soft)] p-3 text-xs"
                    >
                      <div className="font-medium text-[var(--text)]">
                        {m.displayName} ({m.externalAccountId}) · {m.entitlementTitle}
                      </div>
                      <div className="mt-0.5 text-[11px] text-[var(--warning-text)]">
                        {m.reason}
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}
            </>
          )}
        </div>
      ) : null}
    </RightDrawer>
  )
}
