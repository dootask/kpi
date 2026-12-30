import { useEffect, useState } from 'react'
import {
  CheckCircle2,
  DatabaseBackup,
  FileCheck2,
  ShieldAlert,
  UserPlus,
} from 'lucide-react'
import {
  FieldLabel,
  PrimaryButton,
  RightDrawer,
  SecondaryButton,
  StatusPill,
} from './CommonUI'
import { AppSelect } from './AppSelect'
import { api } from '@/lib/api'
import { hostConfirm, hostToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { AuditTemplate, BackupManifest, RoleBinding } from '@/lib/types'

export default function ReportSettingsDrawer({
  open,
  mode,
  projectId,
  projectCode,
  onClose,
  onChanged,
}: {
  open: boolean
  mode: 'report' | 'settings'
  projectId: string
  projectCode: string
  onClose: () => void
  onChanged: () => void
}) {
  const { lang } = useI18n()
  const [title, setTitle] = useState('')
  const [scopeLimitations, setScopeLimitations] = useState(
    '本次内部审计结论限于已冻结抽样总体与核验底稿，不构成法定财务报表审计意见。',
  )
  const [managementResponse, setManagementResponse] = useState('')
  const [preview, setPreview] = useState<Record<string, unknown> | null>(null)

  const [roles, setRoles] = useState<RoleBinding[]>([])
  const [templates, setTemplates] = useState<AuditTemplate[]>([])
  const [manifest, setManifest] = useState<BackupManifest | null>(null)
  const [newUid, setNewUid] = useState('')
  const [newNick, setNewNick] = useState('')
  const [newRole, setNewRole] = useState('reviewer')
  const [newDomain, setNewDomain] = useState('internal_audit')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    if (mode === 'report' && projectId) {
      setTitle(`${projectCode} 内审报告`)
      api
        .previewReport(projectId, { scopeLimitations, managementResponse })
        .then(setPreview)
        .catch(() => setPreview(null))
    } else if (mode === 'settings') {
      Promise.all([
        api.getSettings().catch(() => null),
        api.listTemplates().catch(() => ({ items: [] })),
      ]).then(([st, tpl]) => {
        if (st) setRoles(st.roles)
        setTemplates(tpl.items)
      })
      setManifest(null)
    }
  }, [open, mode, projectId, projectCode])

  const handleReleaseReport = async () => {
    if (!projectId) return
    const ok = await hostConfirm({
      title: lang === 'zh' ? '冻结发布审计报告' : 'Release Audit Report',
      content:
        lang === 'zh'
          ? '报告一经发布将永久冻结发现清单与证据摘要，后续修改仅通过发布新版本进行，确认发布？'
          : 'Releasing freezes findings and evidence digests permanently. Continue?',
    })
    if (!ok) return
    setBusy(true)
    try {
      const rep = await api.releaseReport(projectId, {
        title: title.trim(),
        scopeLimitations: scopeLimitations.trim(),
        managementResponse: managementResponse.trim(),
      })
      await hostToast(
        'success',
        lang === 'zh' ? `正式报告 v${rep.versionNo} 已冻结发布` : `Report v${rep.versionNo} released`,
      )
      onChanged()
      onClose()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleAddRole = async () => {
    if (!Number(newUid)) {
      await hostToast('error', lang === 'zh' ? '请填写成员 ID' : 'User ID required')
      return
    }
    setBusy(true)
    try {
      await api.upsertRole({
        userid: Number(newUid),
        nickname: newNick.trim() || `#${newUid}`,
        role: newRole,
        domainId: newDomain,
        active: true,
      })
      const st = await api.getSettings()
      setRoles(st.roles)
      setNewUid('')
      setNewNick('')
      await hostToast('success', lang === 'zh' ? '角色授权已更新' : 'Role saved')
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleCheckBackup = async () => {
    setBusy(true)
    try {
      const m = await api.getBackupManifest()
      setManifest(m)
      await hostToast('success', lang === 'zh' ? '数据库与附件完整性核验完成' : 'Integrity verified')
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const unaccepted = Array.isArray(preview?.unacceptedWorkpapers)
    ? (preview?.unacceptedWorkpapers as string[])
    : []

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      widthClass="md:w-[620px]"
      title={
        mode === 'report'
          ? lang === 'zh'
            ? '审计报告预览与冻结发布'
            : 'Report Preview & Release'
          : lang === 'zh'
            ? '内审配置、角色隔离与备份核验'
            : 'Settings, Role Isolation & Backup Check'
      }
      subtitle={
        mode === 'report'
          ? lang === 'zh'
            ? '须由独立复核人签署，全部底稿复核通过后方可冻结'
            : 'Requires all workpapers accepted and independent reviewer sign-off'
          : lang === 'zh'
            ? '配置独立复核角色、审计程序模板与证据完整性核验'
            : 'Manage role bindings, templates & integrity verification'
      }
      footer={
        <>
          <SecondaryButton onClick={onClose}>
            {lang === 'zh' ? '关闭' : 'Close'}
          </SecondaryButton>
          {mode === 'report' ? (
            <PrimaryButton
              onClick={handleReleaseReport}
              disabled={busy || unaccepted.length > 0}
            >
              <FileCheck2 className="h-3.5 w-3.5" />
              {lang === 'zh' ? '冻结发布正式版本' : 'Release Frozen Version'}
            </PrimaryButton>
          ) : null}
        </>
      }
    >
      {mode === 'report' ? (
        <div className="space-y-4">
          {unaccepted.length > 0 ? (
            <div className="rounded-xl bg-[var(--danger-soft)] p-3 text-xs text-[var(--danger-text)]">
              <div className="mb-1 flex items-center gap-1.5 font-semibold">
                <ShieldAlert className="h-4 w-4" />
                {lang === 'zh' ? '存在未复核通过的底稿，禁止发布报告' : 'Unaccepted workpapers block release'}
              </div>
              <div>{unaccepted.join('、')}</div>
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-xl bg-[var(--primary-soft)] p-3 text-xs text-[var(--primary-text)]">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              {lang === 'zh'
                ? '全部底稿已独立复核通过，满足冻结发布门禁。'
                : 'All workpapers accepted. Ready to release.'}
            </div>
          )}

          <div>
            <FieldLabel required>{lang === 'zh' ? '报告标题' : 'Report Title'}</FieldLabel>
            <input className="au-input" value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div>
            <FieldLabel>{lang === 'zh' ? '审计范围限制声明' : 'Scope Limitations'}</FieldLabel>
            <textarea
              className="au-textarea"
              value={scopeLimitations}
              onChange={(e) => setScopeLimitations(e.target.value)}
            />
          </div>
          <div>
            <FieldLabel>{lang === 'zh' ? '管理层综合回应' : 'Management Response'}</FieldLabel>
            <textarea
              className="au-textarea"
              value={managementResponse}
              onChange={(e) => setManagementResponse(e.target.value)}
              placeholder={lang === 'zh' ? '汇总被审部门管理层对全部发现的回应承诺' : 'Summary of management response'}
            />
          </div>
          {preview ? (
            <div className="rounded-xl bg-[var(--block-2)] p-3 text-xs space-y-1.5">
              <div className="font-semibold text-[var(--text)]">
                {lang === 'zh' ? '报告冻结清单摘要' : 'Report Manifest Summary'}
              </div>
              <div className="text-[var(--text-2)]">
                {lang === 'zh' ? '纳入底稿数' : 'Workpapers'}: {String(preview.workpaperCount ?? 0)} ·{' '}
                {lang === 'zh' ? '纳入发现数' : 'Findings'}:{' '}
                {Array.isArray(preview.findings) ? preview.findings.length : 0} ·{' '}
                {lang === 'zh' ? '证据哈希条数' : 'Evidence Digests'}:{' '}
                {Array.isArray(preview.evidenceDigests) ? preview.evidenceDigests.length : 0}
              </div>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="space-y-5">
          <div className="space-y-2.5">
            <div className="text-xs font-semibold text-[var(--text)]">
              {lang === 'zh' ? '角色授权与隔离域配置' : 'Role Bindings & Domain Isolation'}
            </div>
            <div className="space-y-1.5">
              {roles.map((r) => (
                <div
                  key={r.id}
                  className="flex items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs"
                >
                  <div>
                    <span className="font-medium text-[var(--text)]">{r.nickname}</span>
                    <span className="ml-2 text-[var(--text-3)]">#{r.userid}</span>
                    <span className="ml-2 text-[var(--text-2)]">{r.domainId}</span>
                  </div>
                  <StatusPill label={r.role} tone={r.active ? 'info' : 'neutral'} />
                </div>
              ))}
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 pt-1">
              <input
                className="au-input"
                value={newUid}
                onChange={(e) => setNewUid(e.target.value)}
                placeholder={lang === 'zh' ? '成员 ID' : 'User ID'}
              />
              <input
                className="au-input"
                value={newNick}
                onChange={(e) => setNewNick(e.target.value)}
                placeholder={lang === 'zh' ? '成员姓名' : 'Name'}
              />
              <AppSelect
                value={newRole}
                onValueChange={setNewRole}
                options={[
                  { value: 'audit_head', label: 'audit_head (内审负责人)' },
                  { value: 'lead_auditor', label: 'lead_auditor (项目主审)' },
                  { value: 'auditor', label: 'auditor (审计员)' },
                  { value: 'reviewer', label: 'reviewer (独立复核人)' },
                  { value: 'risk_acceptor', label: 'risk_acceptor (风险接受授权人)' },
                  { value: 'auditee', label: 'auditee (被审部门责任人)' },
                  { value: 'audit_admin', label: 'audit_admin (仅系统配置)' },
                ]}
              />
              <AppSelect
                value={newDomain}
                onValueChange={setNewDomain}
                options={[
                  { value: 'internal_audit', label: 'internal_audit' },
                  { value: 'procurement', label: 'procurement' },
                  { value: 'rnd', label: 'rnd' },
                  { value: '*', label: '* (全局)' },
                ]}
              />
            </div>
            <SecondaryButton size="sm" onClick={handleAddRole} disabled={busy}>
              <UserPlus className="h-3.5 w-3.5" />
              {lang === 'zh' ? '添加/更新角色绑定' : 'Upsert Role Binding'}
            </SecondaryButton>
          </div>

          <div className="border-t border-[var(--separator)] pt-4 space-y-2">
            <div className="text-xs font-semibold text-[var(--text)]">
              {lang === 'zh' ? `审计程序模板（${templates.length}）` : `Program Templates (${templates.length})`}
            </div>
            {templates.map((tpl) => (
              <div
                key={tpl.id}
                className="flex items-center justify-between rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs"
              >
                <span className="font-medium">
                  {tpl.code} · {tpl.name}
                </span>
                <StatusPill label={`v${tpl.latestVersionNo}`} tone="success" />
              </div>
            ))}
          </div>

          <div className="border-t border-[var(--separator)] pt-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="text-xs font-semibold text-[var(--text)]">
                {lang === 'zh' ? '备份水位与附件哈希核验' : 'Backup & Attachment Integrity'}
              </div>
              <SecondaryButton size="sm" onClick={handleCheckBackup} disabled={busy}>
                <DatabaseBackup className="h-3.5 w-3.5" />
                {lang === 'zh' ? '执行完整性核验' : 'Verify Integrity'}
              </SecondaryButton>
            </div>
            {manifest ? (
              <div className="rounded-xl bg-[var(--block-2)] p-3 text-xs space-y-1">
                <div>
                  SQLite: <span className="font-semibold text-[var(--primary-text)]">{manifest.dbIntegrity}</span> ·{' '}
                  {lang === 'zh' ? '附件核验' : 'Files'}: {manifest.verifiedFiles}/{manifest.totalFiles}
                  {manifest.missingOrCorruptFiles > 0 ? (
                    <span className="ml-2 text-[var(--danger-text)]">
                      ({manifest.missingOrCorruptFiles} {lang === 'zh' ? '缺失/异常' : 'missing'})
                    </span>
                  ) : null}
                </div>
                <div className="text-[11px] text-[var(--text-3)]">{manifest.generatedAt}</div>
              </div>
            ) : null}
          </div>
        </div>
      )}
    </RightDrawer>
  )
}
