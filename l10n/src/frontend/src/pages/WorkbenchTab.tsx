import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import {
  AlertOctagon,
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Info,
  Search,
  Sparkles,
  UserCheck,
  XCircle,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { StatusBadge } from '@/components/StatusBadge'
import { BadgeCount } from '@/components/BadgeCount'
import { UnitDetailDrawer } from '@/components/UnitDetailDrawer'
import { api, ApiError } from '@/lib/api'
import { pickUsersFromHost, setBeforeCloseDirty, showToast } from '@/lib/host'
import { t, type Lang } from '@/lib/i18n'
import type {
  ComponentItem,
  ConflictDiff,
  GlossaryTerm,
  Project,
  QAResult,
  TMSuggestion,
  Unit,
  User,
} from '@/lib/types'

interface WorkbenchTabProps {
  user: User | null
  project: Project
  components: ComponentItem[]
  locale: string
  onLocaleChange: (loc: string) => void
  initialUnitId?: string | null
  autoOpenDetail?: boolean
  onInitialUnitConsumed?: () => void
  lang: Lang
  onDataChanged: () => void
}

const PLURAL_KEYS_BY_LOCALE = (loc: string): string[] => {
  const base = loc.toLowerCase().split(/[-_]/)[0]
  if (['zh', 'ja', 'ko', 'vi', 'th'].includes(base)) return ['other']
  if (base === 'ar') return ['zero', 'one', 'two', 'few', 'many', 'other']
  if (['ru', 'uk', 'pl'].includes(base)) return ['one', 'few', 'many', 'other']
  return ['one', 'other']
}

export function WorkbenchTab({
  user,
  project,
  components,
  locale,
  onLocaleChange,
  initialUnitId,
  autoOpenDetail,
  onInitialUnitConsumed,
  lang,
  onDataChanged,
}: WorkbenchTabProps) {
  const authorizedLocales = useMemo(() => {
    if (project.myLocales && project.myLocales.length > 0) return project.myLocales
    return project.targetLocales
  }, [project])

  const [componentFilter, setComponentFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [search, setSearch] = useState('')
  const [units, setUnits] = useState<Unit[]>([])
  const [loading, setLoading] = useState(false)
  const [hasLoaded, setHasLoaded] = useState(false)

  const [selectedId, setSelectedId] = useState<string | null>(initialUnitId || null)
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set())

  // Editor state
  const [draftText, setDraftText] = useState('')
  const [draftPlurals, setDraftPlurals] = useState<Record<string, string>>({})
  const [waiverReason, setWaiverReason] = useState('')
  const [reviewComment, setReviewComment] = useState('')
  const [saving, setSaving] = useState(false)
  const [liveQA, setLiveQA] = useState<QAResult | null>(null)
  const [conflict, setConflict] = useState<ConflictDiff | null>(null)

  // Suggestions & glossary
  const [glossary, setGlossary] = useState<GlossaryTerm[]>([])
  const [tmSuggestions, setTmSuggestions] = useState<TMSuggestion[]>([])
  const [detailOpen, setDetailOpen] = useState(false)

  const listParentRef = useRef<HTMLDivElement>(null)

  const canEdit =
    project.myRole === 'admin' ||
    project.myRole === 'developer' ||
    project.myRole === 'translator' ||
    project.myRole === 'reviewer'
  const canReview = project.myRole === 'admin' || project.myRole === 'reviewer'
  const canEditMeta = project.myRole === 'admin' || project.myRole === 'developer'

  const loadUnits = useCallback(async () => {
    if (!project.id || !locale) return
    setLoading(true)
    try {
      const res = await api.listUnits(project.id, {
        componentId: componentFilter,
        locale,
        status: statusFilter,
        q: search.trim(),
        limit: 500,
      })
      const list = Array.isArray(res.units) ? res.units : []
      setUnits(list)
      setHasLoaded(true)
      setSelectedId((prev) => {
        if (initialUnitId && list.some((u) => u.id === initialUnitId)) return initialUnitId
        if (prev && list.some((u) => u.id === prev)) return prev
        return list[0]?.id ?? null
      })
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to load units')
    } finally {
      setLoading(false)
    }
  }, [project.id, locale, componentFilter, statusFilter, search, initialUnitId])

  useEffect(() => {
    void loadUnits()
  }, [loadUnits])

  useEffect(() => {
    if (!project.id || !locale) return
    api
      .listGlossary(project.id, locale)
      .then((r) => setGlossary(Array.isArray(r.terms) ? r.terms : []))
      .catch(() => setGlossary([]))
  }, [project.id, locale])

  const selectedIndex = useMemo(
    () => units.findIndex((u) => u.id === selectedId),
    [units, selectedId],
  )
  const activeUnit = selectedIndex >= 0 ? units[selectedIndex] : null

  // Sync editor when active unit changes
  useEffect(() => {
    if (!activeUnit) return
    const tr = activeUnit.translation
    setDraftText(tr?.text || '')
    setDraftPlurals(tr?.pluralForms ? { ...tr.pluralForms } : {})
    setWaiverReason(tr?.waiverReason || '')
    setReviewComment('')
    setConflict(null)
    setLiveQA(
      tr
        ? {
            issues: tr.qaIssues || [],
            hardErrors: tr.hardErrorCount,
            softWarnings: tr.softWarningCount,
            passed: tr.hardErrorCount === 0,
          }
        : null,
    )

    api
      .suggestMemory(project.id, {
        locale,
        sourceText: activeUnit.sourceText,
        limit: 5,
      })
      .then((r) => setTmSuggestions(Array.isArray(r.suggestions) ? r.suggestions : []))
      .catch(() => setTmSuggestions([]))
  }, [activeUnit?.id, activeUnit?.translation?.version, locale, project.id])

  const isDirty = useMemo(() => {
    if (!activeUnit) return false
    const origText = activeUnit.translation?.text || ''
    if (draftText !== origText) return true
    if (activeUnit.pluralSource) {
      const origP = activeUnit.translation?.pluralForms || {}
      return JSON.stringify(draftPlurals) !== JSON.stringify(origP)
    }
    return false
  }, [activeUnit, draftText, draftPlurals])

  useEffect(() => {
    return setBeforeCloseDirty(
      isDirty,
      lang === 'zh' ? '当前译文尚未保存，确认离开？' : 'You have unsaved translation changes. Leave?',
    )
  }, [isDirty, lang])

  // Debounced live QA evaluation
  useEffect(() => {
    if (!activeUnit) return
    if (!draftText && !activeUnit.pluralSource) {
      setLiveQA({ issues: [], hardErrors: 0, softWarnings: 0, passed: true })
      return
    }
    const timer = window.setTimeout(() => {
      api
        .checkQA({
          projectId: project.id,
          source: activeUnit.sourceText,
          pluralSource: activeUnit.pluralSource,
          target: draftText,
          pluralTargets: activeUnit.pluralSource ? draftPlurals : undefined,
          locale,
          maxLength: activeUnit.maxLength,
        })
        .then(setLiveQA)
        .catch(() => {})
    }, 220)
    return () => window.clearTimeout(timer)
  }, [activeUnit, draftText, draftPlurals, locale, project.id])

  const matchedGlossary = useMemo(() => {
    if (!activeUnit) return []
    const srcLow = activeUnit.sourceText.toLowerCase()
    const tgtLow = draftText.toLowerCase()
    return glossary.filter(
      (g) =>
        srcLow.includes(g.term.toLowerCase()) ||
        (g.forbidden && tgtLow.includes(g.term.toLowerCase())),
    )
  }, [activeUnit, draftText, glossary])

  const handleAction = useCallback(
    async (
      action: 'save_draft' | 'submit_review' | 'approve' | 'reject',
      opts?: { moveNext?: boolean; forceServerVersion?: number; forceSourceRev?: number },
    ) => {
      if (!activeUnit) return
      setSaving(true)
      try {
        const res = await api.saveTranslation(activeUnit.id, locale, {
          text: draftText,
          pluralForms: activeUnit.pluralSource ? draftPlurals : undefined,
          action,
          expectedVersion: opts?.forceServerVersion ?? activeUnit.translation?.version ?? 0,
          expectedSourceRev: opts?.forceSourceRev ?? activeUnit.sourceRev,
          waiverReason: waiverReason.trim(),
          reviewComment: reviewComment.trim(),
        })
        setConflict(null)
        setUnits((prev) =>
          prev.map((u) => (u.id === activeUnit.id ? { ...u, translation: res.translation } : u)),
        )
        if (action === 'approve') showToast('success', t(lang, 'reviewApproved'))
        else if (action === 'reject') showToast('info', t(lang, 'reviewRejected'))
        else showToast('success', t(lang, 'saveSuccess'))
        onDataChanged()

        if (opts?.moveNext && selectedIndex >= 0 && selectedIndex < units.length - 1) {
          setSelectedId(units[selectedIndex + 1].id)
        }
      } catch (err) {
        if (err instanceof ApiError && err.status === 409 && err.conflict) {
          setConflict(err.conflict)
          showToast('warning', t(lang, 'conflictTitle'))
        } else {
          showToast('error', err instanceof Error ? err.message : 'Save failed')
        }
      } finally {
        setSaving(false)
      }
    },
    [
      activeUnit,
      locale,
      draftText,
      draftPlurals,
      waiverReason,
      reviewComment,
      lang,
      onDataChanged,
      selectedIndex,
      units,
    ],
  )

  // Keyboard shortcuts: Cmd/Ctrl+S save draft, Cmd/Ctrl+Enter save & next, Alt+Up/Down navigate
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        if (canEdit && activeUnit) void handleAction('save_draft')
      } else if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault()
        if (canEdit && activeUnit) void handleAction('submit_review', { moveNext: true })
      } else if (e.altKey && e.key === 'ArrowDown') {
        e.preventDefault()
        if (selectedIndex >= 0 && selectedIndex < units.length - 1) {
          setSelectedId(units[selectedIndex + 1].id)
        }
      } else if (e.altKey && e.key === 'ArrowUp') {
        e.preventDefault()
        if (selectedIndex > 0) {
          setSelectedId(units[selectedIndex - 1].id)
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [activeUnit, canEdit, handleAction, selectedIndex, units])

  const handleBatchClaim = async () => {
    if (checkedIds.size === 0) return
    let assigneeId = user?.id || 0
    let assigneeName = user?.nickname || 'Me'
    const picked = await pickUsersFromHost([], 1)
    if (picked && picked[0]) {
      assigneeId = picked[0].userid
      assigneeName = picked[0].nickname
    }
    try {
      const res = await api.batchClaim(project.id, {
        locale,
        unitIds: Array.from(checkedIds),
        assigneeId,
        assigneeName,
      })
      showToast(
        'success',
        lang === 'zh'
          ? `已分配 ${res.claimed} 条词条给 ${assigneeName}`
          : `Assigned ${res.claimed} keys to ${assigneeName}`,
      )
      setCheckedIds(new Set())
      void loadUnits()
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Batch claim failed')
    }
  }

  const rowVirtualizer = useVirtualizer({
    count: units.length,
    getScrollElement: () => listParentRef.current,
    estimateSize: () => 68,
    overscan: 8,
  })

  useEffect(() => {
    if (!initialUnitId || !hasLoaded) return
    const idx = units.findIndex((u) => u.id === initialUnitId)
    if (idx < 0) return
    setSelectedId(initialUnitId)
    rowVirtualizer.scrollToIndex(idx, { align: 'center' })
    if (autoOpenDetail) {
      setDetailOpen(true)
    }
    onInitialUnitConsumed?.()
  }, [initialUnitId, autoOpenDetail, hasLoaded, units, rowVirtualizer, onInitialUnitConsumed])

  const copyKeyPath = async (k: string) => {
    try {
      await navigator.clipboard.writeText(k)
      showToast('success', t(lang, 'copied'))
    } catch {
      // ignore
    }
  }

  const pluralKeys = useMemo(() => PLURAL_KEYS_BY_LOCALE(locale), [locale])

  return (
    <div className="space-y-3">
      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t(lang, 'searchPlaceholder')}
            className="l10n-input l10n-input-surface pl-9"
          />
        </div>

        <AppSelect
          variant="pill"
          value={locale}
          onValueChange={onLocaleChange}
          options={authorizedLocales.map((l) => ({ value: l, label: l }))}
          active
        />

        <AppSelect
          variant="pill"
          value={componentFilter}
          onValueChange={setComponentFilter}
          options={[
            { value: 'all', label: t(lang, 'allComponents') },
            ...components.map((c) => ({ value: c.id, label: c.name })),
          ]}
        />

        <AppSelect
          variant="pill"
          value={statusFilter}
          onValueChange={setStatusFilter}
          options={[
            { value: 'all', label: t(lang, 'allStatuses') },
            { value: 'untranslated', label: t(lang, 'statusUntranslated') },
            { value: 'needs_update', label: t(lang, 'statusNeedsUpdate') },
            { value: 'pending_review', label: t(lang, 'statusPendingReview') },
            { value: 'qa_error', label: t(lang, 'statusQaError') },
            { value: 'blocking', label: t(lang, 'statusBlocking') },
            { value: 'draft', label: t(lang, 'statusDraft') },
            { value: 'approved', label: t(lang, 'statusApproved') },
            { value: 'rejected', label: t(lang, 'statusRejected') },
            { value: 'deprecated', label: t(lang, 'statusDeprecated') },
          ]}
        />

        {checkedIds.size > 0 && canEdit && (
          <button
            type="button"
            onClick={handleBatchClaim}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
          >
            <UserCheck className="h-3.5 w-3.5" />
            {t(lang, 'claimSelected')}
            <BadgeCount count={checkedIds.size} tone="primary" />
          </button>
        )}
      </div>

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
        {/* Left: Virtualized Keys List */}
        <div className="flex flex-col overflow-hidden rounded-2xl bg-[var(--block)] lg:col-span-4 xl:col-span-3">
          <div className="flex items-center justify-between border-b border-[var(--separator)] px-3.5 py-2.5 text-xs text-[var(--text-2)]">
            <span className="font-medium tabular-nums">
              {units.length} {lang === 'zh' ? '条词条' : 'keys'}
            </span>
            <span className="font-mono text-[11px] text-[var(--text-3)]">{locale}</span>
          </div>

          <div
            ref={listParentRef}
            className="max-h-[260px] min-h-[200px] overflow-y-auto overscroll-contain lg:max-h-[calc(100vh-240px)] lg:min-h-[480px]"
          >
            {!hasLoaded && loading ? (
              <div className="p-4 text-center text-xs text-[var(--text-3)]">
                {t(lang, 'loading')}
              </div>
            ) : units.length === 0 ? (
              <div className="p-8 text-center text-xs text-[var(--text-3)]">
                {t(lang, 'noData')}
              </div>
            ) : (
              <div
                style={{
                  height: `${rowVirtualizer.getTotalSize()}px`,
                  width: '100%',
                  position: 'relative',
                }}
              >
                {rowVirtualizer.getVirtualItems().map((vRow) => {
                  const u = units[vRow.index]
                  const selected = u.id === selectedId
                  const tr = u.translation
                  const isChecked = checkedIds.has(u.id)
                  return (
                    <div
                      key={u.id}
                      style={{
                        position: 'absolute',
                        top: 0,
                        left: 0,
                        width: '100%',
                        height: `${vRow.size}px`,
                        transform: `translateY(${vRow.start}px)`,
                      }}
                      onClick={() => setSelectedId(u.id)}
                      className={`flex cursor-pointer items-start gap-2 border-b border-[var(--separator)] px-3 py-2.5 transition-colors ${
                        selected
                          ? 'bg-[var(--primary-soft)]'
                          : 'l10n-row-hover'
                      }`}
                    >
                      <span
                        className="flex h-5 shrink-0 items-center"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={(e) => {
                            setCheckedIds((prev) => {
                              const next = new Set(prev)
                              if (e.target.checked) next.add(u.id)
                              else next.delete(u.id)
                              return next
                            })
                          }}
                          className="h-3.5 w-3.5 accent-[var(--brand)]"
                        />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="truncate font-mono text-xs font-medium text-[var(--text)]">
                            {u.keyPath}
                          </span>
                          <div className="flex shrink-0 items-center gap-1">
                            {(tr?.hardErrorCount ?? 0) > 0 && (
                              <span
                                className="h-2 w-2 rounded-full bg-[var(--danger)]"
                                title="Hard QA Error"
                              />
                            )}
                            <StatusBadge status={u.status === 'deprecated' ? 'deprecated' : (tr?.status || 'untranslated')} lang={lang} />
                          </div>
                        </div>
                        <p className="mt-0.5 truncate text-xs text-[var(--text-2)]">
                          {u.sourceText}
                        </p>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>

        {/* Center: Bilingual Side-by-Side Editor */}
        <div className="flex flex-col rounded-2xl bg-[var(--block)] lg:col-span-8 xl:col-span-6">
          {!activeUnit ? (
            <div className="flex flex-1 items-center justify-center p-12 text-sm text-[var(--text-3)]">
              {t(lang, 'noData')}
            </div>
          ) : (
            <div className="flex flex-1 flex-col">
              {/* Unit Header */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--separator)] px-4 py-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <code className="truncate font-mono text-xs font-semibold text-[var(--text)]">
                      {activeUnit.keyPath}
                    </code>
                    <button
                      type="button"
                      onClick={() => copyKeyPath(activeUnit.keyPath)}
                      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--text-3)] l10n-hover-fill hover:text-[var(--text)]"
                      title={t(lang, 'copyKey')}
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-3)]">
                    <span>{activeUnit.componentName}</span>
                    <span className="tabular-nums">src rev #{activeUnit.sourceRev}</span>
                    {activeUnit.translation?.assigneeName && (
                      <span>
                        {lang === 'zh' ? '负责人：' : 'Assignee: '}
                        {activeUnit.translation.assigneeName}
                      </span>
                    )}
                    {activeUnit.maxLength > 0 && (
                      <span className="tabular-nums">
                        {Array.from(draftText).length}/{activeUnit.maxLength}
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <StatusBadge
                    status={activeUnit.status === 'deprecated' ? 'deprecated' : (activeUnit.translation?.status || 'untranslated')}
                    lang={lang}
                  />
                  <button
                    type="button"
                    onClick={() => setDetailOpen(true)}
                    className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)] l10n-hover-fill"
                  >
                    <Info className="h-3.5 w-3.5" />
                    {t(lang, 'unitDetails')}
                    {(activeUnit.commentCount ?? 0) > 0 && (
                      <BadgeCount count={activeUnit.commentCount ?? 0} tone="info" />
                    )}
                  </button>
                </div>
              </div>

              {/* Body */}
              <div className="flex-1 space-y-4 p-4">
                {/* 409 Three-Way Conflict Banner */}
                {conflict && (
                  <div className="space-y-2.5 rounded-xl bg-[var(--danger-soft)] p-3.5 text-xs">
                    <div className="flex items-center gap-1.5 font-semibold text-[var(--danger-text)]">
                      <AlertOctagon className="h-4 w-4 shrink-0" />
                      {t(lang, 'conflictTitle')}
                    </div>
                    <p className="text-[var(--text)]">{conflict.message}</p>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <div className="rounded-lg bg-[var(--block)] p-2">
                        <div className="text-[11px] text-[var(--text-3)]">{t(lang, 'conflictBase')}</div>
                        <div className="mt-0.5 font-mono text-[var(--text-2)]">{conflict.baseSource}</div>
                      </div>
                      <div className="rounded-lg bg-[var(--block)] p-2">
                        <div className="text-[11px] text-[var(--text-3)]">{t(lang, 'conflictCurrentSrc')}</div>
                        <div className="mt-0.5 font-mono text-[var(--primary-text)]">{conflict.currentSource}</div>
                      </div>
                      <div className="rounded-lg bg-[var(--block)] p-2">
                        <div className="text-[11px] text-[var(--text-3)]">{t(lang, 'conflictServerTr')}</div>
                        <div className="mt-0.5 font-mono text-[var(--text)]">{conflict.currentTranslation || '—'}</div>
                      </div>
                      <div className="rounded-lg bg-[var(--block)] p-2">
                        <div className="text-[11px] text-[var(--text-3)]">{t(lang, 'conflictMine')}</div>
                        <div className="mt-0.5 font-mono text-[var(--info-text)]">{conflict.yourTranslation || '—'}</div>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setDraftText(conflict.currentTranslation)
                          setConflict(null)
                          void loadUnits()
                        }}
                        className="inline-flex h-7 items-center rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)]"
                      >
                        {t(lang, 'acceptServer')}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void handleAction('save_draft', {
                            forceServerVersion: conflict.serverVersion,
                            forceSourceRev: conflict.currentSourceRev,
                          })
                        }
                        className="inline-flex h-7 items-center rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white"
                      >
                        {t(lang, 'overwriteMine')}
                      </button>
                    </div>
                  </div>
                )}

                {/* Source Copy */}
                <div>
                  <div className="mb-1 flex items-center justify-between text-xs text-[var(--text-3)]">
                    <span className="font-medium text-[var(--text-2)]">
                      {t(lang, 'sourceText')} ({project.sourceLocale})
                    </span>
                    {activeUnit.context && (
                      <span className="truncate text-[11px] text-[var(--info-text)]">
                        {activeUnit.context}
                      </span>
                    )}
                  </div>
                  <div className="rounded-xl bg-[var(--block-2)] p-3 text-sm leading-relaxed whitespace-pre-wrap text-[var(--text)]">
                    {activeUnit.sourceText}
                  </div>
                  {activeUnit.pluralSource && (
                    <div className="mt-1.5 rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs text-[var(--text-2)]">
                      <span className="mr-1.5 font-medium text-[var(--text-3)]">Plural:</span>
                      {activeUnit.pluralSource}
                    </div>
                  )}
                </div>

                {/* Target Editor (Regular or Plural forms) */}
                {activeUnit.pluralSource ? (
                  <div className="space-y-2.5">
                    <div className="text-xs font-medium text-[var(--text-2)]">
                      {t(lang, 'pluralForms')} ({locale})
                    </div>
                    {pluralKeys.map((pk) => (
                      <div key={pk}>
                        <label className="mb-1 block font-mono text-[11px] text-[var(--text-3)]">
                          [{pk}]
                        </label>
                        <textarea
                          rows={2}
                          value={draftPlurals[pk] || ''}
                          onChange={(e) =>
                            setDraftPlurals((prev) => ({ ...prev, [pk]: e.target.value }))
                          }
                          disabled={!canEdit}
                          className="l10n-textarea"
                        />
                      </div>
                    ))}
                  </div>
                ) : (
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                      {t(lang, 'targetText')} ({locale})
                    </label>
                    <textarea
                      rows={4}
                      value={draftText}
                      onChange={(e) => setDraftText(e.target.value)}
                      disabled={!canEdit}
                      placeholder={lang === 'zh' ? '输入目标语言译文...' : 'Enter target translation...'}
                      className="l10n-textarea"
                    />
                  </div>
                )}

                {/* Live QA Panel */}
                {liveQA && (
                  <div
                    className={`rounded-xl p-3 text-xs ${
                      liveQA.hardErrors > 0
                        ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                        : liveQA.softWarnings > 0
                          ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                          : 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-semibold">
                      {liveQA.hardErrors > 0 ? (
                        <>
                          <AlertOctagon className="h-4 w-4 shrink-0" />
                          {t(lang, 'qaHardBlocked')} ({liveQA.hardErrors})
                        </>
                      ) : liveQA.softWarnings > 0 ? (
                        <>
                          <AlertTriangle className="h-4 w-4 shrink-0" />
                          {t(lang, 'qaSoftWarning')} ({liveQA.softWarnings})
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="h-4 w-4 shrink-0" />
                          {t(lang, 'qaPassed')}
                        </>
                      )}
                    </div>
                    {(liveQA.issues?.length ?? 0) > 0 && (
                      <ul className="mt-1.5 space-y-1">
                        {(liveQA.issues || []).map((iss, idx) => (
                          <li key={`${iss.code}-${idx}`} className="flex items-start gap-1.5">
                            <span className="shrink-0 rounded bg-black/10 px-1.5 py-0.5 font-mono text-[10px] uppercase dark:bg-white/10">
                              {iss.severity}
                            </span>
                            <span>{iss.message}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}

                {/* Waiver reason input when soft warnings present */}
                {liveQA && liveQA.softWarnings > 0 && liveQA.hardErrors === 0 && (
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[var(--warning-text)]">
                      {t(lang, 'waiverReason')}
                    </label>
                    <input
                      type="text"
                      value={waiverReason}
                      onChange={(e) => setWaiverReason(e.target.value)}
                      placeholder={t(lang, 'waiverPlaceholder')}
                      className="l10n-input"
                    />
                  </div>
                )}
              </div>

              {/* Sticky Action Bar */}
              <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--separator)] bg-[var(--block)] px-4 py-3">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={selectedIndex <= 0}
                    onClick={() => setSelectedId(units[selectedIndex - 1].id)}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)] l10n-hover-fill disabled:opacity-40"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">{t(lang, 'prevUnit')}</span>
                  </button>
                  <button
                    type="button"
                    disabled={selectedIndex < 0 || selectedIndex >= units.length - 1}
                    onClick={() => setSelectedId(units[selectedIndex + 1].id)}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)] l10n-hover-fill disabled:opacity-40"
                  >
                    <span className="hidden sm:inline">{t(lang, 'nextUnit')}</span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                  <span className="ml-2 hidden text-[11px] text-[var(--text-3)] xl:inline">
                    {t(lang, 'shortcutsHint')}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {canEdit && (
                    <>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleAction('save_draft')}
                        className="inline-flex h-8 items-center rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] l10n-hover-button disabled:opacity-50"
                      >
                        {t(lang, 'saveDraft')}
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleAction('submit_review', { moveNext: true })}
                        className="inline-flex h-8 items-center rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white l10n-hover-primary disabled:opacity-50"
                      >
                        {t(lang, 'saveAndNext')}
                      </button>
                    </>
                  )}
                  {canReview && (
                    <>
                      <button
                        type="button"
                        disabled={saving || (liveQA?.hardErrors ?? 0) > 0}
                        onClick={() => void handleAction('approve', { moveNext: true })}
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)] disabled:opacity-40"
                      >
                        <Check className="h-3.5 w-3.5" />
                        {t(lang, 'approve')}
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleAction('reject')}
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--danger-soft)] px-2.5 text-xs font-medium text-[var(--danger-text)] disabled:opacity-40"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        {t(lang, 'reject')}
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Right: Glossary Hints & Project-Isolated TM Suggestions */}
        <div className="space-y-3 lg:col-span-12 xl:col-span-3">
          {/* Glossary */}
          <div className="rounded-2xl bg-[var(--block)] p-3.5">
            <h4 className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
              <BookOpen className="h-3.5 w-3.5 text-[var(--primary-text)]" />
              {t(lang, 'glossaryMatch')}
            </h4>
            {matchedGlossary.length === 0 ? (
              <p className="text-xs text-[var(--text-3)]">{t(lang, 'noGlossaryMatch')}</p>
            ) : (
              <div className="space-y-2">
                {matchedGlossary.map((g) => (
                  <div key={g.id} className="rounded-xl bg-[var(--block-2)] p-2.5 text-xs">
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-semibold text-[var(--text)]">{g.term}</span>
                      {g.doNotTranslate ? (
                        <span className="rounded bg-[var(--warning-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--warning-text)]">
                          DNT
                        </span>
                      ) : g.forbidden ? (
                        <span className="rounded bg-[var(--danger-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--danger-text)]">
                          FORBIDDEN
                        </span>
                      ) : (
                        <span className="font-medium text-[var(--primary-text)]">
                          {g.translation}
                        </span>
                      )}
                    </div>
                    {g.description && (
                      <p className="mt-1 text-[11px] text-[var(--text-3)]">{g.description}</p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Translation Memory */}
          <div className="rounded-2xl bg-[var(--block)] p-3.5">
            <div className="mb-2 flex items-center justify-between gap-1">
              <h4 className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                <Sparkles className="h-3.5 w-3.5 text-[var(--info-text)]" />
                {t(lang, 'tmSuggestions')}
              </h4>
            </div>
            <p className="mb-2.5 text-[11px] text-[var(--text-3)]">
              {t(lang, 'tmNoAutoApprove')}
            </p>
            {tmSuggestions.length === 0 ? (
              <p className="text-xs text-[var(--text-3)]">{t(lang, 'noSuggestions')}</p>
            ) : (
              <div className="space-y-2">
                {tmSuggestions.map((s) => (
                  <div key={s.id} className="rounded-xl bg-[var(--block-2)] p-2.5 text-xs">
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold tabular-nums ${
                          s.matchType === 'exact'
                            ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                            : 'bg-[var(--info-soft)] text-[var(--info-text)]'
                        }`}
                      >
                        {s.matchType === 'exact' ? t(lang, 'tmExact') : t(lang, 'tmFuzzy')}{' '}
                        {Math.round(s.score * 100)}%
                      </span>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => setDraftText(s.targetText)}
                          className="rounded-md bg-[var(--fill-button)] px-2 py-0.5 text-[11px] font-medium text-[var(--text)] l10n-hover-button"
                        >
                          {t(lang, 'applySuggestion')}
                        </button>
                      )}
                    </div>
                    <div className="mt-1.5 text-[var(--text)]">{s.targetText}</div>
                    <div className="mt-1 truncate font-mono text-[10px] text-[var(--text-3)]">
                      {s.originComponent} · {s.originKeyPath}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <UnitDetailDrawer
        open={detailOpen}
        onOpenChange={setDetailOpen}
        unit={activeUnit}
        locale={locale}
        canEditMeta={canEditMeta}
        lang={lang}
        onUpdated={() => {
          void loadUnits()
          onDataChanged()
        }}
      />
    </div>
  )
}
