import { useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, FileSpreadsheet, GitCompare } from 'lucide-react'
import { api, ApiError } from '@/lib/api'
import { hostToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type {
  CampaignItem,
  ReviewSystem,
  SnapshotDetail,
  SnapshotSummary,
} from '@/lib/types'
import { AppSelect } from './AppSelect'
import {
  FieldLabel,
  PrimaryButton,
  RightDrawer,
  riskI18nKey,
  SecondaryButton,
  StatusPill,
  statusTone,
} from './CommonUI'

export type SnapshotDrawerMode = 'import' | 'detail' | 'drift'

const SAMPLE_CSV = `source_key,external_account_id,display_name,principal_type,host_user_id,owner_id,owner_name,department,employment_status,account_expires_at,resource_key,permission_key,entitlement_title,risk_level,grant_path,last_active_at
Q1-NEW-01,yh-chenlin,陈琳,employee,1006,1002,周明,采购部,active,,erp.purchase_order,read,采购订单只读,low,direct:采购专员岗位,2027-01-20T09:00:00Z
Q1-NEW-02,yh-linhang,林航,employee,1010,1002,周明,物流部,active,,erp.warehouse,admin_write,仓储台账高敏修改,high,direct:临时变更授权,2027-01-21T14:00:00Z`

export default function SnapshotImportDrawer({
  open,
  mode,
  systems,
  snapshots,
  snapshotDetail,
  campaign,
  onClose,
  onSuccess,
}: {
  open: boolean
  mode: SnapshotDrawerMode
  systems: ReviewSystem[]
  snapshots: SnapshotSummary[]
  snapshotDetail: SnapshotDetail | null
  campaign: CampaignItem | null
  onClose: () => void
  onSuccess: () => void
}) {
  const { t, lang } = useI18n()
  const displayMode = useFrozenSnapshot(mode, open) ?? 'import'
  const displayDetail = useFrozenSnapshot(snapshotDetail, open)
  const displayCampaign = useFrozenSnapshot(campaign, open)

  const [systemId, setSystemId] = useState('')
  const [externalKey, setExternalKey] = useState('')
  const [isComplete, setIsComplete] = useState(true)
  const [coverageManifest, setCoverageManifest] = useState('全量系统权限导出')
  const [coveredDepts, setCoveredDepts] = useState('')
  const [csvText, setCsvText] = useState(SAMPLE_CSV)
  const [previewRes, setPreviewRes] = useState<Record<string, unknown> | null>(
    null,
  )

  // Drift state
  const [driftSnapId, setDriftSnapId] = useState('')
  const [driftPreview, setDriftPreview] = useState<Record<
    string,
    unknown
  > | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    if (mode === 'import') {
      setSystemId(systems[0]?.id ?? 'sys-erp-demo')
      setExternalKey(`Q1-FOLLOWUP-${Math.floor(10 + Math.random() * 89)}`)
      setIsComplete(true)
      setCoverageManifest('ERP-DEMO 全量权限导出')
      setCoveredDepts('')
      setPreviewRes(null)
    } else if (mode === 'drift' && campaign) {
      const others = snapshots.filter(
        (s) =>
          s.systemId === campaign.systemId &&
          s.id !== campaign.baselineSnapshotId,
      )
      setDriftSnapId(others[0]?.id ?? '')
      setDriftPreview(null)
    }
  }, [open, mode, systems, snapshots, campaign])

  async function handlePreviewSnapshot() {
    setBusy(true)
    try {
      const res = await api.previewSnapshot({
        systemId,
        externalKey: externalKey.trim(),
        isComplete,
        coverageManifest: coverageManifest.trim(),
        coveredDepartments: coveredDepts
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        csvText,
      })
      setPreviewRes(res)
      hostToast(
        'success',
        lang === 'zh' ? '快照预检完成，请核对异常项' : 'Snapshot preview ready',
      )
    } catch (err) {
      hostToast('error', err instanceof ApiError ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  async function handleCommitSnapshot() {
    setBusy(true)
    try {
      await api.commitSnapshot({
        systemId,
        externalKey: externalKey.trim(),
        isComplete,
        coverageManifest: coverageManifest.trim(),
        coveredDepartments: coveredDepts
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        csvText,
      })
      hostToast(
        'success',
        lang === 'zh' ? '权限快照已冻结入库' : 'Permission snapshot frozen',
      )
      onSuccess()
      onClose()
    } catch (err) {
      hostToast('error', err instanceof ApiError ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  async function handlePreviewDrift() {
    if (!displayCampaign || !driftSnapId) return
    setBusy(true)
    try {
      const res = await api.previewDrift(displayCampaign.id, driftSnapId)
      setDriftPreview(res)
    } catch (err) {
      hostToast('error', err instanceof ApiError ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  async function handleCreateSupplement() {
    if (!displayCampaign || !driftSnapId) return
    setBusy(true)
    try {
      await api.createSupplemental(displayCampaign.id, driftSnapId)
      hostToast(
        'success',
        lang === 'zh'
          ? '已生成漂移补充复核（原活动分母不变）'
          : 'Supplemental drift review created (original denominator preserved)',
      )
      onSuccess()
      onClose()
    } catch (err) {
      hostToast('error', err instanceof ApiError ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const candidateDriftSnaps = snapshots.filter(
    (s) =>
      displayCampaign &&
      s.systemId === displayCampaign.systemId &&
      s.id !== displayCampaign.baselineSnapshotId,
  )

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      widthClass="md:w-[640px]"
      title={
        displayMode === 'detail'
          ? `${t('viewSnapshot')} · ${displayDetail?.externalKey ?? ''}`
          : displayMode === 'drift'
            ? `${t('checkDrift')} · ${displayCampaign?.code ?? ''}`
            : t('importSnapshot')
      }
      subtitle={
        displayMode === 'detail'
          ? displayDetail?.coverageManifest
          : displayMode === 'drift'
            ? lang === 'zh'
              ? '对比基准快照与增量快照，生成独立补充复核且不修改原活动分母'
              : 'Compare baseline vs follow-up snapshot without changing original denominator'
            : lang === 'zh'
              ? '支持多主体与多继承路径 CSV，严禁包含密码/令牌列'
              : 'Multi-principal & multi-path CSV ingestion; password/token columns rejected'
      }
      footer={
        displayMode === 'import' ? (
          <>
            <SecondaryButton onClick={onClose} disabled={busy}>
              {t('cancel')}
            </SecondaryButton>
            <SecondaryButton onClick={handlePreviewSnapshot} disabled={busy}>
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>{lang === 'zh' ? '预检异常' : 'Preview'}</span>
            </SecondaryButton>
            <PrimaryButton onClick={handleCommitSnapshot} disabled={busy}>
              <span>{lang === 'zh' ? '冻结提交快照' : 'Commit Snapshot'}</span>
            </PrimaryButton>
          </>
        ) : displayMode === 'drift' ? (
          <>
            <SecondaryButton onClick={onClose} disabled={busy}>
              {t('cancel')}
            </SecondaryButton>
            <SecondaryButton
              onClick={handlePreviewDrift}
              disabled={busy || !driftSnapId}
            >
              <GitCompare className="h-3.5 w-3.5" />
              <span>{lang === 'zh' ? '比对差异' : 'Preview Drift'}</span>
            </SecondaryButton>
            <PrimaryButton
              onClick={handleCreateSupplement}
              disabled={
                busy || !driftSnapId || Number(driftPreview?.driftCount ?? 0) === 0
              }
            >
              <span>
                {lang === 'zh' ? '发起漂移补充复核' : 'Launch Supplemental'}
              </span>
            </PrimaryButton>
          </>
        ) : (
          <SecondaryButton onClick={onClose}>{t('cancel')}</SecondaryButton>
        )
      }
    >
      {displayMode === 'import' ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <FieldLabel required>
                {lang === 'zh' ? '受控系统' : 'System'}
              </FieldLabel>
              <AppSelect
                value={systemId}
                onValueChange={setSystemId}
                options={systems.map((s) => ({
                  value: s.id,
                  label: `${s.code} · ${s.name}`,
                }))}
              />
            </div>
            <div>
              <FieldLabel required>
                {lang === 'zh' ? '快照编号（不可覆盖）' : 'Snapshot Key'}
              </FieldLabel>
              <input
                className="ar-input"
                value={externalKey}
                onChange={(e) => setExternalKey(e.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 items-end">
            <div>
              <FieldLabel>
                {lang === 'zh' ? '导出覆盖声明' : 'Coverage Manifest'}
              </FieldLabel>
              <input
                className="ar-input"
                value={coverageManifest}
                onChange={(e) => setCoverageManifest(e.target.value)}
              />
            </div>
            <label className="flex h-10 md:h-8 items-center gap-2 text-xs text-[var(--text)] cursor-pointer select-none">
              <input
                type="checkbox"
                className="h-4 w-4 accent-[var(--brand)] rounded"
                checked={isComplete}
                onChange={(e) => setIsComplete(e.target.checked)}
              />
              <span>
                {lang === 'zh'
                  ? '完整系统导出（取消勾选则缺失项标 unknown）'
                  : 'Complete system export (unchecked -> missing = unknown)'}
              </span>
            </label>
          </div>

          {!isComplete ? (
            <div>
              <FieldLabel>
                {lang === 'zh'
                  ? '本次仅覆盖部门（逗号分隔）'
                  : 'Covered Departments (comma-separated)'}
              </FieldLabel>
              <input
                className="ar-input"
                value={coveredDepts}
                onChange={(e) => setCoveredDepts(e.target.value)}
                placeholder="物流部"
              />
            </div>
          ) : null}

          <div>
            <FieldLabel required>
              {lang === 'zh'
                ? '权限快照 CSV 内容（无密码列）'
                : 'Permission Snapshot CSV (no password columns)'}
            </FieldLabel>
            <textarea
              className="ar-textarea min-h-[160px] font-mono text-xs"
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
            />
          </div>

          {previewRes ? (
            <div className="rounded-xl bg-[var(--fill-subtle)] p-3 space-y-2 text-xs">
              <div className="flex flex-wrap items-center gap-3 font-medium">
                <span>
                  {lang === 'zh' ? '有效行' : 'Valid'}:{' '}
                  {Number(previewRes.validRows ?? 0)}
                </span>
                <span className="text-[var(--danger-text)]">
                  {lang === 'zh' ? '错误行' : 'Errors'}:{' '}
                  {Number(previewRes.errorRows ?? 0)}
                </span>
                <span className="text-[var(--warning-text)]">
                  {lang === 'zh' ? '离职' : 'Terminated'}:{' '}
                  {Number(previewRes.terminatedCount ?? 0)}
                </span>
                <span className="text-[var(--warning-text)]">
                  {lang === 'zh' ? '无主' : 'Ownerless'}:{' '}
                  {Number(previewRes.orphanCount ?? 0)}
                </span>
                <span>
                  {lang === 'zh' ? '临期外部' : 'Expiring'}:{' '}
                  {Number(previewRes.expiringCount ?? 0)}
                </span>
              </div>
              {Array.isArray(previewRes.anomalies) &&
              previewRes.anomalies.length > 0 ? (
                <div className="space-y-1">
                  {(previewRes.anomalies as Array<{ displayName?: string; message?: string }>).map(
                    (a, idx) => (
                      <div
                        key={idx}
                        className="flex items-start gap-1.5 text-[11px] text-[var(--warning-text)]"
                      >
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>
                          {a.displayName}: {a.message}
                        </span>
                      </div>
                    ),
                  )}
                </div>
              ) : (
                <div className="flex items-center gap-1.5 text-[var(--primary-text)]">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>
                    {lang === 'zh'
                      ? '预检通过，无坏行与异常阻断'
                      : 'Preview passed with zero errors'}
                  </span>
                </div>
              )}
            </div>
          ) : null}
        </div>
      ) : null}

      {displayMode === 'detail' && displayDetail ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <StatusPill
              tone={displayDetail.isComplete ? 'success' : 'warning'}
              label={
                displayDetail.isComplete
                  ? lang === 'zh'
                    ? '完整系统快照'
                    : 'Complete Snapshot'
                  : lang === 'zh'
                    ? '部分快照（缺项 unknown）'
                    : 'Partial Snapshot'
              }
            />
            {displayDetail.redacted ? (
              <StatusPill
                tone="info"
                label={lang === 'zh' ? '审计脱敏视图' : 'Redacted View'}
              />
            ) : null}
            <span className="text-[var(--text-3)]">
              {displayDetail.capturedAt}
            </span>
          </div>

          <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--fill-subtle)]">
            {displayDetail.grants.map((g) => (
              <div key={g.id} className="p-3 text-xs space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-[var(--text)]">
                    {g.displayName} ({g.externalAccountId}) · {g.entitlementTitle}
                  </span>
                  <StatusPill
                    tone={statusTone(g.riskLevel)}
                    label={t(riskI18nKey(g.riskLevel))}
                  />
                </div>
                <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[var(--text-2)]">
                  <span className="font-mono">{g.grantPath}</span>
                  <span>
                    {g.resourceKey}:{g.permissionKey}
                  </span>
                  {g.department ? <span>{g.department}</span> : null}
                  {g.missingFields.length > 0 ? (
                    <span className="text-[var(--warning-text)]">
                      {lang === 'zh' ? '缺字段' : 'Missing'}:{' '}
                      {g.missingFields.join(', ')}
                    </span>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {displayMode === 'drift' && displayCampaign ? (
        <div className="space-y-4">
          {candidateDriftSnaps.length === 0 ? (
            <div className="rounded-xl bg-[var(--fill-subtle)] p-4 text-xs text-[var(--text-2)]">
              {lang === 'zh'
                ? '当前系统尚无基准快照之外的新快照。请先在「账号与漂移」中导入一份新的权限快照，再执行漂移比对。'
                : 'No follow-up snapshot found for this system yet. Import a new snapshot first to compare drift.'}
            </div>
          ) : (
            <>
              <div>
                <FieldLabel required>
                  {lang === 'zh' ? '选择用于比对的新快照' : 'Follow-up Snapshot'}
                </FieldLabel>
                <AppSelect
                  value={driftSnapId}
                  onValueChange={setDriftSnapId}
                  options={candidateDriftSnaps.map((s) => ({
                    value: s.id,
                    label: `${s.externalKey} · ${
                      s.isComplete
                        ? lang === 'zh'
                          ? '完整'
                          : 'Complete'
                        : lang === 'zh'
                          ? '部分'
                          : 'Partial'
                    } (${s.grantCount})`,
                  }))}
                />
              </div>

              {driftPreview ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-3 gap-3 rounded-xl bg-[var(--fill-subtle)] p-3 text-xs">
                    <div>
                      <div className="text-[var(--text-3)]">
                        {lang === 'zh' ? '原活动分母（不变）' : 'Original Denom'}
                      </div>
                      <div className="mt-1 text-base font-semibold tabular-nums">
                        {Number(driftPreview.originalCampaignDenominator ?? 0)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[var(--text-3)]">
                        {lang === 'zh' ? '新增/变更漂移' : 'Detected Drifts'}
                      </div>
                      <div className="mt-1 text-base font-semibold text-[var(--warning-text)] tabular-nums">
                        {Number(driftPreview.driftCount ?? 0)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[var(--text-3)]">
                        {lang === 'zh' ? '缺项标 unknown' : 'Unknown Missing'}
                      </div>
                      <div className="mt-1 text-base font-semibold tabular-nums">
                        {Number(driftPreview.unknownMissingCount ?? 0)}
                      </div>
                    </div>
                  </div>
                  {Array.isArray(driftPreview.drifts) &&
                  driftPreview.drifts.length > 0 ? (
                    <div className="space-y-1.5">
                      {(driftPreview.drifts as Array<{
                        newGrantId: string
                        displayName: string
                        entitlementTitle: string
                        grantPath: string
                        kind: string
                      }>).map((d) => (
                        <div
                          key={d.newGrantId}
                          className="rounded-lg bg-[var(--warning-soft)] p-2.5 text-xs"
                        >
                          <div className="font-medium text-[var(--text)]">
                            {d.displayName} · {d.entitlementTitle} ({d.kind})
                          </div>
                          <div className="font-mono text-[11px] text-[var(--text-2)]">
                            {d.grantPath}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </>
          )}
        </div>
      ) : null}
    </RightDrawer>
  )
}
