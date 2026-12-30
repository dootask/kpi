import { CheckCircle2, FileCode2, ShieldAlert, Upload } from 'lucide-react'
import { useI18n } from '@/lib/i18n'
import type { ScanRun, TemplateItem, UserProfile } from '@/lib/types'

interface ImportsTabProps {
  user: UserProfile | null
  scans: Array<ScanRun>
  templates: Array<TemplateItem>
  onOpenImport: (templateId?: string) => void
}

export function ImportsTab({
  user,
  scans,
  templates,
  onOpenImport,
}: ImportsTabProps) {
  const { locale, t } = useI18n()

  return (
    <div className="space-y-4">
      {/* Defensive notice + quick import CTA */}
      <div className="flex flex-col justify-between gap-3 rounded-2xl bg-[var(--block)] p-4 sm:flex-row sm:items-center">
        <div className="min-w-0">
          <div className="text-sm font-semibold text-[var(--text)]">
            {locale === 'zh' ? '离线扫描结果导入中心' : 'Offline Scan Import Center'}
          </div>
          <p className="mt-1 text-xs text-[var(--text-2)]">{t('defensiveNotice')}</p>
        </div>
        {user?.permissions.can_import_scans && (
          <button
            type="button"
            onClick={() => onOpenImport()}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white vn-hover-primary"
          >
            <Upload className="h-3.5 w-3.5" />
            {t('importScan')}
          </button>
        )}
      </div>

      {/* Versioned Templates */}
      {templates.length > 0 && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {templates.map((tpl) => (
            <div key={tpl.id} className="vn-card-hover flex items-center justify-between gap-3 rounded-2xl bg-[var(--block)] p-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <FileCode2 className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
                  <span className="truncate text-sm font-medium text-[var(--text)]">{tpl.name}</span>
                </div>
                <div className="mt-1 text-xs text-[var(--text-3)]">
                  {tpl.code} · {tpl.format.toUpperCase()} · v{tpl.latest_version}
                </div>
              </div>
              {user?.permissions.can_import_scans && (
                <button
                  type="button"
                  onClick={() => onOpenImport(tpl.id)}
                  className="h-8 shrink-0 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] vn-hover-fill"
                >
                  {locale === 'zh' ? '使用模板导入' : 'Use Template'}
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Scan Runs History */}
      <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
        <div className="border-b border-[var(--separator)] px-4 py-3 text-sm font-semibold text-[var(--text)]">
          {locale === 'zh' ? '扫描入库批次历史' : 'Committed Scan Runs'} ({scans.length})
        </div>

        {scans.length === 0 ? (
          <div className="px-4 py-10 text-center text-xs text-[var(--text-3)]">{t('noData')}</div>
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--separator)] text-[11px] font-medium text-[var(--text-3)]">
                    <th className="whitespace-nowrap py-3 pl-4 pr-3">{locale === 'zh' ? '批次号 / 来源' : 'Run Key / Source'}</th>
                    <th className="whitespace-nowrap px-3 py-3">{locale === 'zh' ? '系统与范围声明' : 'System & Scope'}</th>
                    <th className="whitespace-nowrap px-3 py-3">{locale === 'zh' ? '覆盖口径' : 'Coverage'}</th>
                    <th className="whitespace-nowrap px-3 py-3">{locale === 'zh' ? '导入 / 归并 / 新增' : 'Imported / Merged / New'}</th>
                    <th className="whitespace-nowrap px-3 py-3">{locale === 'zh' ? '安全脱敏 / 拦 URL' : 'Redacted / Blocked'}</th>
                    <th className="whitespace-nowrap py-3 pl-3 pr-4 text-right">{locale === 'zh' ? '提交人' : 'Submitted By'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--separator)]">
                  {scans.map((sr) => (
                    <tr key={sr.id} className="vn-hover-block">
                      <td className="whitespace-nowrap py-3 pl-4 pr-3">
                        <div className="font-mono font-medium text-[var(--text)]">{sr.external_run_key}</div>
                        <div className="text-[11px] text-[var(--text-3)]">
                          {sr.source} · {sr.format.toUpperCase()}
                        </div>
                      </td>
                      <td className="max-w-[280px] px-3 py-3">
                        <div className="font-medium text-[var(--text)]">{sr.system_code || 'Multi'} {sr.system_name}</div>
                        <div className="truncate text-[11px] text-[var(--text-3)]">{sr.scope_manifest || '—'}</div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        {sr.is_complete_scope ? (
                          <span className="inline-flex items-center gap-1 rounded-md bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--primary-text)]">
                            <CheckCircle2 className="h-3 w-3" />
                            {t('completeScope')}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-md bg-[var(--warning-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--warning-text)]">
                            <ShieldAlert className="h-3 w-3" />
                            {t('partialScope')}
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 tabular-nums text-[var(--text-2)]">
                        {sr.imported_rows} / {sr.merged_count} / {sr.new_instances}
                        {sr.suggested_retest_count > 0 && (
                          <div className="text-[10px] text-[var(--primary-text)]">
                            {locale === 'zh' ? `建议复测 ${sr.suggested_retest_count}` : `${sr.suggested_retest_count} retest suggested`}
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 tabular-nums text-[var(--text-2)]">
                        {sr.redacted_count} / {sr.remote_url_blocked}
                      </td>
                      <td className="whitespace-nowrap py-3 pl-3 pr-4 text-right text-[var(--text-2)]">
                        <div>{sr.created_by_name}</div>
                        <div className="text-[11px] tabular-nums text-[var(--text-3)]">{sr.created_at.slice(0, 10)}</div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="divide-y divide-[var(--separator)] md:hidden">
              {scans.map((sr) => (
                <div key={sr.id} className="space-y-1.5 p-3.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-mono font-semibold text-[var(--text)]">{sr.external_run_key}</span>
                    <span
                      className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-medium ${
                        sr.is_complete_scope
                          ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                          : 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                      }`}
                    >
                      {sr.is_complete_scope ? t('completeScope') : t('partialScope')}
                    </span>
                  </div>
                  <div className="text-[var(--text-2)]">{sr.scope_manifest || sr.source}</div>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] tabular-nums text-[var(--text-3)]">
                    <span>{sr.system_code}</span>
                    <span>导入 {sr.imported_rows}</span>
                    <span>归并 {sr.merged_count}</span>
                    <span>新增 {sr.new_instances}</span>
                    <span>{sr.created_at.slice(0, 10)}</span>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
