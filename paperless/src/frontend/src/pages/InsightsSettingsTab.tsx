import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  Database,
  Download,
  FileText,
  HardDrive,
  Package,
  Plus,
  Shield,
  Trash2,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { OCRBadge, SecurityBadge } from '@/components/Badges'
import { UserPickerField } from '@/components/UserPickerField'
import { api, downloadBlob } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type {
  AuditEvent,
  BundleRecord,
  DashboardStats,
  Department,
  Fond,
  OCRQueueItem,
  RoleBinding,
  SecurityLevel,
  Template,
  UserLite,
  UserProfile,
} from '@/lib/types'

export interface InsightsSettingsTabProps {
  user: UserProfile | null
  stats: DashboardStats | null
  fonds: Fond[]
  templates: Template[]
  onOpenDetail: (docId: string, tab?: 'overview' | 'pages', pageNo?: number) => void
  onOpenBundle: () => void
  onChanged: () => void
  refreshNonce: number
}

export function InsightsSettingsTab({
  user,
  stats,
  fonds,
  templates,
  onOpenDetail,
  onOpenBundle,
  onChanged,
  refreshNonce,
}: InsightsSettingsTabProps) {
  const { t, locale } = useI18n()
  const [ocrQueue, setOcrQueue] = useState<OCRQueueItem[]>([])
  const [bundles, setBundles] = useState<BundleRecord[]>([])
  const [roles, setRoles] = useState<RoleBinding[]>([])
  const [audits, setAudits] = useState<AuditEvent[]>([])
  const [departments, setDepartments] = useState<Department[]>([])

  // Quick add forms
  const [fondName, setFondName] = useState('')
  const [fondEntity, setFondEntity] = useState('')
  const [fondDept, setFondDept] = useState('')

  const [roleUser, setRoleUser] = useState<UserLite | null>(null)
  const [roleName, setRoleName] = useState('viewer')
  const [roleSec, setRoleSec] = useState<SecurityLevel>('internal')
  const [roleFond, setRoleFond] = useState('')

  const isAdmin = Boolean(user?.is_admin || user?.roles?.includes('admin'))

  useEffect(() => {
    Promise.all([
      api.getOCRQueue().catch(() => ({ items: [] as OCRQueueItem[] })),
      api.listBundles().catch(() => ({ bundles: [] as BundleRecord[] })),
      api.listRoleBindings().catch(() => ({ role_bindings: [] as RoleBinding[] })),
      api.listAudit(40).catch(() => ({ events: [] as AuditEvent[] })),
      api.getDepartments().catch(() => ({ departments: [] as Department[] })),
    ]).then(([ocrRes, bndRes, rbRes, audRes, deptRes]) => {
      setOcrQueue(ocrRes.items ?? [])
      setBundles(bndRes.bundles ?? [])
      setRoles(rbRes.role_bindings ?? [])
      setAudits(audRes.events ?? [])
      setDepartments(deptRes.departments ?? [])
    })
  }, [refreshNonce])

  const handleAddFond = async () => {
    if (!fondName.trim() || !fondEntity.trim()) return
    const deptObj = departments.find((d) => String(d.id) === fondDept)
    try {
      await api.createFond({
        name: fondName.trim(),
        legal_entity: fondEntity.trim(),
        department_id: deptObj?.id ?? 0,
        department_name: deptObj?.name ?? '',
      })
      setFondName('')
      setFondEntity('')
      setFondDept('')
      void showToast('success', locale === 'zh' ? '法人卷宗已创建' : 'Fond created')
      onChanged()
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  const handleAddRole = async () => {
    if (!roleUser?.userid) return
    try {
      await api.upsertRoleBinding({
        user_id: roleUser.userid,
        user_name: roleUser.nickname,
        role: roleName,
        fond_id: roleFond,
        max_security_level: roleSec,
      })
      setRoleUser(null)
      void showToast('success', locale === 'zh' ? '权限已保存' : 'Role saved')
      onChanged()
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  const handleDeleteRole = async (id: string) => {
    const ok = await confirmAction({
      title: t('revoke'),
      content:
        locale === 'zh'
          ? '确认移除该成员的角色与密级绑定？'
          : 'Remove this member role binding?',
      okType: 'danger',
    })
    if (!ok) return
    try {
      await api.deleteRoleBinding(id)
      onChanged()
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  const handleCleanup = async () => {
    try {
      const res = await api.runStorageCleanup()
      void showToast(
        'success',
        locale === 'zh'
          ? `清理完成：回收孤儿文件 ${res.orphans_deleted} 个`
          : `Cleanup finished: ${res.orphans_deleted} orphan(s) removed`,
      )
      onChanged()
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  const formatMB = (bytes: number) => `${(bytes / (1024 * 1024)).toFixed(2)} MB`

  return (
    <div className="space-y-4">
      {/* KPI Overview Grid */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="rounded-2xl bg-[var(--block)] p-4">
          <div className="text-xs text-[var(--text-3)]">{t('kpiActive')}</div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-[var(--text)]">
            {stats?.active_count ?? 0}
          </div>
          <div className="mt-1 text-[11px] text-[var(--text-3)] tabular-nums">
            {locale === 'zh' ? '总卷宗档案' : 'Total'}: {stats?.total_documents ?? 0}
          </div>
        </div>
        <div className="rounded-2xl bg-[var(--block)] p-4">
          <div className="text-xs text-[var(--text-3)]">{t('kpiOcrCoverage')}</div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-[var(--primary-text)]">
            {stats ? `${stats.ocr_coverage_pct}%` : '—'}
          </div>
          <div className="mt-1 text-[11px] text-[var(--text-3)] tabular-nums">
            {stats?.indexed_pages ?? 0}/{stats?.total_pages ?? 0}{' '}
            {locale === 'zh' ? '页已索引' : 'pages indexed'}
          </div>
        </div>
        <div className="rounded-2xl bg-[var(--block)] p-4">
          <div className="text-xs text-[var(--text-3)]">
            {t('kpiExpiring30')} / {t('kpiExpired')}
          </div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-[var(--danger-text)]">
            {stats?.expiring_30_days ?? 0} / {stats?.expired_count ?? 0}
          </div>
          <div className="mt-1 text-[11px] text-[var(--text-3)] tabular-nums">
            {t('kpiCheckedOut')}: {stats?.checked_out_count ?? 0} · {t('kpiHolds')}:{' '}
            {stats?.active_holds ?? 0}
          </div>
        </div>
        <div className="rounded-2xl bg-[var(--block)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-3)]">
            <span>{t('kpiStorage')}</span>
            <HardDrive className="h-3.5 w-3.5" />
          </div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-[var(--text)]">
            {stats ? `${stats.storage.usage_percent}%` : '—'}
          </div>
          <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-[var(--text-3)] tabular-nums">
            <span>
              {stats
                ? `${formatMB(stats.storage.used_bytes)} / ${formatMB(stats.storage.quota_bytes)}`
                : '—'}
            </span>
            {isAdmin && (
              <button
                type="button"
                onClick={() => void handleCleanup()}
                className="font-medium text-[var(--primary-text)] hover:underline"
              >
                {t('storageCleanup')}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* OCR Queue & Qualification Bundles */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* OCR Unindexed Queue */}
        <div className="space-y-3 rounded-2xl bg-[var(--block)] p-4">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text)]">
              <FileText className="h-4 w-4 text-[var(--warning-text)]" />
              <span>
                {t('ocrQueueTitle')} ({ocrQueue.length})
              </span>
            </h3>
          </div>
          {ocrQueue.length === 0 ? (
            <div className="py-8 text-center text-xs text-[var(--text-3)]">
              {locale === 'zh'
                ? '所有可见扫描件均已完成全文索引'
                : 'All authorized documents are 100% indexed'}
            </div>
          ) : (
            <div className="divide-y divide-[var(--separator)]">
              {ocrQueue.map((item) => (
                <div
                  key={item.revision_id}
                  className="flex items-center justify-between gap-3 py-2.5 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] text-[var(--text-3)]">
                        {item.doc_no}
                      </span>
                      <OCRBadge
                        indexed={item.indexed_pages}
                        total={item.total_pages}
                        status={item.ocr_status}
                      />
                    </div>
                    <div className="mt-0.5 truncate font-medium text-[var(--text)]">
                      {item.title}
                    </div>
                    <div className="text-[11px] text-[var(--warning-text)]">
                      {locale === 'zh'
                        ? `缺文本页：第 ${item.missing_pages.join('、')} 页`
                        : `Missing pages: ${item.missing_pages.join(', ')}`}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onOpenDetail(
                        item.document_id,
                        'pages',
                        item.missing_pages[0] ?? 1,
                      )
                    }
                    className="inline-flex h-8 shrink-0 items-center rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                  >
                    {locale === 'zh' ? '去补录' : 'Transcribe'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Qualification Bundles */}
        <div className="space-y-3 rounded-2xl bg-[var(--block)] p-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text)]">
              <Package className="h-4 w-4 text-[var(--primary-text)]" />
              <span>
                {t('bundlesTitle')} ({bundles.length})
              </span>
            </h3>
            <button
              type="button"
              onClick={onOpenBundle}
              className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white pl-hover-primary"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t('bundleBuilder')}</span>
            </button>
          </div>
          {bundles.length === 0 ? (
            <div className="py-8 text-center text-xs text-[var(--text-3)]">
              {t('empty')}
            </div>
          ) : (
            <div className="divide-y divide-[var(--separator)]">
              {bundles.map((b) => (
                <div
                  key={b.id}
                  className="flex items-center justify-between gap-3 py-2.5 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] text-[var(--text-3)]">
                        {b.bundle_no}
                      </span>
                      <span className="truncate font-medium text-[var(--text)]">
                        {b.name}
                      </span>
                    </div>
                    <div className="mt-0.5 flex flex-wrap gap-2 text-[11px] tabular-nums text-[var(--text-3)]">
                      <span>
                        {b.file_count} {locale === 'zh' ? '份文件' : 'files'}
                      </span>
                      {b.missing_count > 0 && (
                        <span className="text-[var(--danger-text)]">
                          {locale === 'zh' ? '缺失' : 'missing'} {b.missing_count}
                        </span>
                      )}
                      {b.expired_count > 0 && (
                        <span className="text-[var(--warning-text)]">
                          {locale === 'zh' ? '过期' : 'expired'} {b.expired_count}
                        </span>
                      )}
                      <span>{b.created_at.slice(0, 10)}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void downloadBlob(
                        `/bundles/${b.id}/download`,
                        `${b.bundle_no}.zip`,
                      ).catch((err) =>
                        void showToast('error', (err as Error).message),
                      )
                    }
                    className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>ZIP</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Fonds & Category Templates */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="space-y-3 rounded-2xl bg-[var(--block)] p-4">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text)]">
            <Database className="h-4 w-4 text-[var(--info-text)]" />
            <span>
              {t('fondsTitle')} ({fonds.length})
            </span>
          </h3>
          <div className="divide-y divide-[var(--separator)]">
            {fonds.map((f) => (
              <div key={f.id} className="py-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-[var(--text)]">
                    {f.name}{' '}
                    <span className="font-mono text-[11px] text-[var(--text-3)]">
                      ({f.code})
                    </span>
                  </span>
                  <span className="text-[11px] text-[var(--text-3)]">
                    {f.department_name || '—'} · {f.default_retention_years}y
                  </span>
                </div>
                <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                  {f.legal_entity}
                </div>
              </div>
            ))}
          </div>
          {isAdmin && (
            <div className="grid grid-cols-1 gap-2 border-t border-[var(--separator)] pt-3 sm:grid-cols-3">
              <input
                type="text"
                value={fondName}
                onChange={(e) => setFondName(e.target.value)}
                placeholder={locale === 'zh' ? '卷宗名称' : 'Fond name'}
                className="pl-input"
              />
              <input
                type="text"
                value={fondEntity}
                onChange={(e) => setFondEntity(e.target.value)}
                placeholder={locale === 'zh' ? '法人主体名称' : 'Legal entity'}
                className="pl-input"
              />
              <div className="flex gap-2">
                <div className="min-w-0 flex-1">
                  <AppSelect
                    value={fondDept}
                    onValueChange={setFondDept}
                    placeholder={locale === 'zh' ? '关联部门' : 'Dept'}
                    options={[
                      { value: '', label: locale === 'zh' ? '不限部门' : 'Any' },
                      ...departments.map((d) => ({
                        value: String(d.id),
                        label: d.name,
                      })),
                    ]}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => void handleAddFond()}
                  className="inline-flex h-10 md:h-8 pointer-coarse:h-10 shrink-0 items-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white"
                >
                  {t('newFond')}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Role & Clearance Bindings */}
        <div className="space-y-3 rounded-2xl bg-[var(--block)] p-4">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text)]">
            <Shield className="h-4 w-4 text-[var(--primary-text)]" />
            <span>
              {t('rolesTitle')} ({roles.length})
            </span>
          </h3>
          {roles.length === 0 ? (
            <div className="py-4 text-xs text-[var(--text-3)]">
              {locale === 'zh'
                ? '默认按组织部门授予「内部」阅览权，管理员可在此追加档案员、导出人、审计员或涉密权限。'
                : 'Members default to department-scoped Internal clearance. Add archivist, exporter, auditor, or classified roles below.'}
            </div>
          ) : (
            <div className="divide-y divide-[var(--separator)]">
              {roles.map((r) => (
                <div
                  key={r.id}
                  className="flex items-center justify-between gap-2 py-2 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 font-medium text-[var(--text)]">
                      <span>{r.user_name}</span>
                      <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 font-mono text-[11px]">
                        {r.role}
                      </span>
                      <SecurityBadge level={r.max_security_level} />
                    </div>
                    <div className="text-[11px] text-[var(--text-3)]">
                      {r.fond_name || (locale === 'zh' ? '全局卷宗' : 'All Fonds')}
                    </div>
                  </div>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => void handleDeleteRole(r.id)}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--danger-text)] hover:bg-[var(--danger-soft)]"
                      aria-label="Remove role"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          {isAdmin && (
            <div className="grid grid-cols-1 gap-2 border-t border-[var(--separator)] pt-3 sm:grid-cols-2">
              <UserPickerField
                value={roleUser}
                onChange={setRoleUser}
                placeholder={locale === 'zh' ? '选择成员' : 'Pick member'}
              />
              <AppSelect
                value={roleName}
                onValueChange={setRoleName}
                options={[
                  { value: 'archivist', label: 'archivist (档案员)' },
                  { value: 'exporter', label: 'exporter (导出人)' },
                  { value: 'viewer', label: 'viewer (查阅人)' },
                  { value: 'auditor', label: 'auditor (独立审计)' },
                  { value: 'admin', label: 'admin (管理员)' },
                ]}
              />
              <AppSelect
                value={roleSec}
                onValueChange={(v) => setRoleSec(v as SecurityLevel)}
                options={[
                  { value: 'public', label: t('sec_public') },
                  { value: 'internal', label: t('sec_internal') },
                  { value: 'confidential', label: t('sec_confidential') },
                  { value: 'secret', label: t('sec_secret') },
                ]}
              />
              <div className="flex gap-2">
                <div className="min-w-0 flex-1">
                  <AppSelect
                    value={roleFond}
                    onValueChange={setRoleFond}
                    options={[
                      { value: '', label: locale === 'zh' ? '全局' : 'Global' },
                      ...fonds.map((f) => ({ value: f.id, label: f.name })),
                    ]}
                  />
                </div>
                <button
                  type="button"
                  disabled={!roleUser}
                  onClick={() => void handleAddRole()}
                  className="inline-flex h-10 md:h-8 pointer-coarse:h-10 shrink-0 items-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white disabled:opacity-50"
                >
                  {t('addRole')}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Category Templates & Audit Trail */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="space-y-2.5 rounded-2xl bg-[var(--block)] p-4">
          <h3 className="text-sm font-semibold text-[var(--text)]">
            {t('templatesTitle')} ({templates.length})
          </h3>
          <div className="divide-y divide-[var(--separator)]">
            {templates.map((tpl) => (
              <div
                key={tpl.id}
                className="flex items-center justify-between gap-2 py-2.5 text-xs"
              >
                <div>
                  <div className="font-medium text-[var(--text)]">
                    {tpl.name}{' '}
                    <span className="font-mono text-[11px] text-[var(--text-3)]">
                      ({tpl.code})
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-[var(--text-3)] tabular-nums">
                    {locale === 'zh' ? '提醒周期' : 'Alerts'}:{' '}
                    {tpl.reminder_days.join('/')}d ·{' '}
                    {locale === 'zh' ? '保管' : 'Retention'}:{' '}
                    {tpl.default_retention_years}y
                  </div>
                </div>
                <SecurityBadge level={tpl.default_security_level} />
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-2.5 rounded-2xl bg-[var(--block)] p-4">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text)]">
            <AlertTriangle className="h-4 w-4 text-[var(--text-3)]" />
            <span>{t('auditTitle')}</span>
          </h3>
          {audits.length === 0 ? (
            <div className="py-6 text-center text-xs text-[var(--text-3)]">—</div>
          ) : (
            <div className="max-h-64 divide-y divide-[var(--separator)] overflow-y-auto">
              {audits.map((ev) => (
                <div key={ev.id} className="py-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-medium text-[var(--text)]">
                      {ev.action}
                    </span>
                    <span className="text-[11px] tabular-nums text-[var(--text-3)]">
                      {ev.created_at.slice(0, 16).replace('T', ' ')}
                    </span>
                  </div>
                  <div className="mt-0.5 truncate text-[11px] text-[var(--text-3)]">
                    {ev.actor_name} · {ev.object_label}
                    {ev.reason ? ` · ${ev.reason}` : ''}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
