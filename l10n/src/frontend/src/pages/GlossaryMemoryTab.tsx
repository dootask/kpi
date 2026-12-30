import { useCallback, useEffect, useState } from 'react'
import { Download, Edit3, Plus, Search, Trash2 } from 'lucide-react'
import { GlossaryDrawer } from '@/components/GlossaryDrawer'
import { api, downloadAuthorizedFile } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/host'
import { t, type Lang } from '@/lib/i18n'
import { formatDateTime } from '@/lib/utils'
import type { GlossaryTerm, Project, TMEntry } from '@/lib/types'

interface GlossaryMemoryTabProps {
  project: Project
  lang: Lang
}

export function GlossaryMemoryTab({ project, lang }: GlossaryMemoryTabProps) {
  const [subTab, setSubTab] = useState<'glossary' | 'memory'>('glossary')
  const [search, setSearch] = useState('')
  const [terms, setTerms] = useState<GlossaryTerm[]>([])
  const [entries, setEntries] = useState<TMEntry[]>([])
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [editingTerm, setEditingTerm] = useState<GlossaryTerm | null>(null)

  const canDelete = project.myRole === 'admin' || project.myRole === 'reviewer'

  const loadData = useCallback(async () => {
    try {
      const [gRes, mRes] = await Promise.all([
        api.listGlossary(project.id, 'all', search.trim()),
        api.listMemory(project.id, 'all', search.trim()),
      ])
      setTerms(gRes.terms)
      setEntries(mRes.entries)
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Load failed')
    }
  }, [project.id, search])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const handleDelete = async (term: GlossaryTerm) => {
    const ok = await confirmAction({
      title: t(lang, 'confirmDeleteTermTitle'),
      content: `${term.term} — ${t(lang, 'confirmDeleteTermMsg')}`,
      danger: true,
    })
    if (!ok) return
    try {
      await api.deleteGlossary(project.id, term.id)
      showToast('success', t(lang, 'saveSuccess'))
      void loadData()
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Delete failed')
    }
  }

  const handleExportCsv = async () => {
    try {
      await downloadAuthorizedFile(
        `/projects/${encodeURIComponent(project.id)}/glossary/export.csv`,
        `${project.slug}-glossary.csv`,
      )
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Export failed')
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
          <button
            type="button"
            onClick={() => setSubTab('glossary')}
            className={`h-[28px] rounded-[10px] px-3 text-xs font-medium transition-colors ${
              subTab === 'glossary'
                ? 'bg-[var(--segment)] text-[var(--text)]'
                : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
            style={subTab === 'glossary' ? { boxShadow: 'var(--segment-shadow)' } : undefined}
          >
            {t(lang, 'glossaryTab')} ({terms.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('memory')}
            className={`h-[28px] rounded-[10px] px-3 text-xs font-medium transition-colors ${
              subTab === 'memory'
                ? 'bg-[var(--segment)] text-[var(--text)]'
                : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
            style={subTab === 'memory' ? { boxShadow: 'var(--segment-shadow)' } : undefined}
          >
            {t(lang, 'memoryTab')} ({entries.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-56">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t(lang, 'searchPlaceholder')}
              className="l10n-input l10n-input-surface pl-9"
            />
          </div>
          {subTab === 'glossary' && (
            <>
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] l10n-hover-button"
              >
                <Download className="h-3.5 w-3.5" />
                {t(lang, 'exportGlossaryCsv')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingTerm(null)
                  setDrawerOpen(true)
                }}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white l10n-hover-primary"
              >
                <Plus className="h-3.5 w-3.5" />
                {t(lang, 'addTerm')}
              </button>
            </>
          )}
        </div>
      </div>

      {subTab === 'glossary' ? (
        <>
          {/* Desktop Glossary Table */}
          <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
            <table className="w-full text-left text-[13px]">
              <thead>
                <tr className="border-b border-[var(--separator)] text-xs text-[var(--text-3)]">
                  <th className="py-3 pl-4 pr-3 font-medium whitespace-nowrap">{t(lang, 'termSource')}</th>
                  <th className="px-3 py-3 font-medium whitespace-nowrap">{lang === 'zh' ? '类型' : 'Rule'}</th>
                  <th className="px-3 py-3 font-medium whitespace-nowrap">{lang === 'zh' ? '目标语言' : 'Locale'}</th>
                  <th className="px-3 py-3 font-medium whitespace-nowrap">{t(lang, 'termTarget')}</th>
                  <th className="px-3 py-3 font-medium">{t(lang, 'termDesc')}</th>
                  <th className="py-3 pl-3 pr-4 text-right font-medium whitespace-nowrap">
                    {lang === 'zh' ? '操作' : 'Actions'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--separator)]">
                {terms.map((g) => (
                  <tr key={g.id} className="l10n-row-hover transition-colors">
                    <td className="py-3 pl-4 pr-3 font-semibold text-[var(--text)]">{g.term}</td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      {g.doNotTranslate ? (
                        <span className="rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--warning-text)]">
                          DNT
                        </span>
                      ) : g.forbidden ? (
                        <span className="rounded-full bg-[var(--danger-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--danger-text)]">
                          {lang === 'zh' ? '禁用词' : 'Forbidden'}
                        </span>
                      ) : (
                        <span className="rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--primary-text)]">
                          {lang === 'zh' ? '推荐术语' : 'Preferred'}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3 font-mono text-xs text-[var(--text-2)] whitespace-nowrap">
                      {g.targetLocale}
                    </td>
                    <td className="px-3 py-3 text-[var(--text)]">
                      {g.forbidden ? '—' : g.translation || g.term}
                    </td>
                    <td className="px-3 py-3 text-xs text-[var(--text-2)]">{g.description || '—'}</td>
                    <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingTerm(g)
                            setDrawerOpen(true)
                          }}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-2)] l10n-hover-fill"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => void handleDelete(g)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {terms.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-xs text-[var(--text-3)]">
                      {t(lang, 'noData')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Mobile Glossary Cards */}
          <div className="space-y-2.5 md:hidden">
            {terms.map((g) => (
              <div key={g.id} className="rounded-2xl bg-[var(--block)] p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="font-semibold text-[var(--text)]">{g.term}</span>
                    {!g.forbidden && (
                      <span className="ml-2 text-xs text-[var(--primary-text)]">
                        → {g.translation || g.term}
                      </span>
                    )}
                  </div>
                  <span className="font-mono text-[11px] text-[var(--text-3)]">{g.targetLocale}</span>
                </div>
                {g.description && (
                  <p className="mt-1 text-xs text-[var(--text-2)]">{g.description}</p>
                )}
                <div className="mt-2.5 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingTerm(g)
                      setDrawerOpen(true)
                    }}
                    className="rounded-lg bg-[var(--fill)] px-2.5 py-1 text-xs text-[var(--text)]"
                  >
                    {t(lang, 'editTerm')}
                  </button>
                  {canDelete && (
                    <button
                      type="button"
                      onClick={() => void handleDelete(g)}
                      className="rounded-lg bg-[var(--danger-soft)] px-2.5 py-1 text-xs text-[var(--danger-text)]"
                    >
                      {t(lang, 'delete')}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </>
      ) : (
        /* Project-Isolated Translation Memory */
        <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
          <div className="border-b border-[var(--separator)] px-4 py-2.5 text-xs text-[var(--text-3)]">
            {lang === 'zh'
              ? `仅显示当前项目「${project.name}」的已审核翻译记忆（严格项目隔离，不跨项目共享）`
              : `Approved translation memory strictly isolated to "${project.name}" (never shared across projects)`}
          </div>
          <div className="divide-y divide-[var(--separator)]">
            {entries.map((e) => (
              <div key={e.id} className="l10n-row-hover grid grid-cols-1 gap-2 px-4 py-3 md:grid-cols-12">
                <div className="md:col-span-5">
                  <div className="text-[13px] text-[var(--text)]">{e.sourceText}</div>
                  <div className="mt-0.5 font-mono text-[11px] text-[var(--text-3)]">
                    {e.originComponent} · {e.originKeyPath}
                  </div>
                </div>
                <div className="md:col-span-5">
                  <div className="text-[13px] font-medium text-[var(--primary-text)]">{e.targetText}</div>
                </div>
                <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-3)] md:col-span-2 md:justify-end">
                  <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-2)]">
                    {e.targetLocale}
                  </span>
                  <span className="tabular-nums">{formatDateTime(e.updatedAt)}</span>
                </div>
              </div>
            ))}
            {entries.length === 0 && (
              <div className="py-10 text-center text-xs text-[var(--text-3)]">
                {t(lang, 'noData')}
              </div>
            )}
          </div>
        </div>
      )}

      <GlossaryDrawer
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
        projectId={project.id}
        targetLocales={project.targetLocales}
        term={editingTerm}
        lang={lang}
        onSaved={() => void loadData()}
      />
    </div>
  )
}
