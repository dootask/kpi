import { useEffect, useMemo, useState } from 'react'
import { CheckCircle2, Loader2, Search, Sparkles } from 'lucide-react'
import { AppDrawer, AppSelect } from '@/components/common'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type { SuggestedTask, SuggestedTaskReason } from '@/lib/types'

const ALL_PROJECTS = '__all_projects__'
const MAX_IMPORT_BATCH = 100

export function ImportTasksDialog({
  open,
  onOpenChange,
  weekStart,
  onImported,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  weekStart: string
  onImported: () => void
}) {
  const { t } = useLocale()
  const [loading, setLoading] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [items, setItems] = useState<Array<SuggestedTask>>([])
  const [message, setMessage] = useState<string | undefined>(undefined)
  const [projectFilter, setProjectFilter] = useState<string>(ALL_PROJECTS)
  const [keyword, setKeyword] = useState('')
  const [selectedIds, setSelectedIds] = useState<Array<number>>([])
  const [defaultHours, setDefaultHours] = useState<string>('0')
  const [billable, setBillable] = useState(true)

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setLoading(true)
    setSelectedIds([])
    setProjectFilter(ALL_PROJECTS)
    setKeyword('')
    setDefaultHours('0')

    api
      .getSuggestedTasks(weekStart)
      .then((res) => {
        if (cancelled) return
        setItems(res.items)
        setMessage(res.message)
      })
      .catch((err) => {
        if (!cancelled) {
          setItems([])
          setMessage(err instanceof Error ? err.message : '加载任务失败')
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, weekStart])

  const projectOptions = useMemo(() => {
    const map = new Map<number, string>()
    for (const it of items) {
      if (!map.has(it.projectId)) {
        map.set(it.projectId, it.projectName)
      }
    }
    return [
      { value: ALL_PROJECTS, label: t('importTasksAllProjects') },
      ...Array.from(map.entries()).map(([id, name]) => ({
        value: String(id),
        label: name,
      })),
    ]
  }, [items, t])

  const filteredItems = useMemo(() => {
    const kw = keyword.trim().toLowerCase()
    return items.filter((it) => {
      if (
        projectFilter !== ALL_PROJECTS &&
        String(it.projectId) !== projectFilter
      ) {
        return false
      }
      if (kw) {
        const matchTitle = it.taskTitle.toLowerCase().includes(kw)
        const matchProj = it.projectName.toLowerCase().includes(kw)
        if (!matchTitle && !matchProj) return false
      }
      return true
    })
  }, [items, projectFilter, keyword])

  const unimportedVisible = useMemo(
    () => filteredItems.filter((it) => !it.alreadyInWeek),
    [filteredItems],
  )

  const allUnimportedSelected =
    unimportedVisible.length > 0 &&
    unimportedVisible.every((it) => selectedIds.includes(it.taskId))

  function toggleTask(taskId: number) {
    setSelectedIds((prev) => {
      if (prev.includes(taskId)) {
        return prev.filter((id) => id !== taskId)
      }
      if (prev.length >= MAX_IMPORT_BATCH) {
        void showToast('warning', `单次最多选择 ${MAX_IMPORT_BATCH} 条任务`)
        return prev
      }
      return [...prev, taskId]
    })
  }

  function toggleSelectAllUnimported() {
    if (allUnimportedSelected) {
      const visibleIds = new Set(unimportedVisible.map((it) => it.taskId))
      setSelectedIds((prev) => prev.filter((id) => !visibleIds.has(id)))
    } else {
      const merged = new Set(selectedIds)
      for (const it of unimportedVisible) {
        if (merged.size >= MAX_IMPORT_BATCH) break
        merged.add(it.taskId)
      }
      setSelectedIds(Array.from(merged))
    }
  }

  function reasonLabel(tag: SuggestedTaskReason): string {
    switch (tag) {
      case 'updated_this_week':
        return t('importTasksReasonUpdated')
      case 'due_this_week':
        return t('importTasksReasonDue')
      case 'in_progress':
        return t('importTasksReasonProgress')
      case 'assigned_to_me':
        return t('importTasksReasonMine')
    }
  }

  const defaultHoursOptions = [
    { value: '0', label: t('importTasksHours0') },
    { value: '1', label: '1h' },
    { value: '2', label: '2h' },
    { value: '4', label: '4h' },
  ]

  async function handleImport() {
    if (selectedIds.length === 0) return
    const chosen = items.filter((it) => selectedIds.includes(it.taskId))
    if (chosen.length === 0) return

    setSubmitting(true)
    try {
      const res = await api.importTasks({
        weekStart,
        items: chosen.map((it) => ({
          projectId: it.projectId,
          projectName: it.projectName,
          taskId: it.taskId,
          taskTitle: it.taskTitle,
          billable,
          defaultHours: Number.parseFloat(defaultHours) || 0,
        })),
      })
      await showToast(
        'success',
        t('importTasksSuccess', { n: res.importedCount }),
      )
      onOpenChange(false)
      onImported()
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '导入失败')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AppDrawer
      open={open}
      onOpenChange={onOpenChange}
      title={t('importTasksTitle')}
      widthClass="md:w-[560px]"
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="ts-btn-secondary px-4 whitespace-nowrap shrink-0"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            disabled={submitting || selectedIds.length === 0}
            onClick={() => void handleImport()}
            className="ts-btn-primary min-w-[110px] px-4 whitespace-nowrap shrink-0"
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <>
                <Sparkles className="h-3.5 w-3.5 shrink-0" />
                <span>{t('importTasksConfirm', { n: selectedIds.length })}</span>
              </>
            )}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
          <div className="relative min-w-0">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-3" />
            <input
              type="text"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder={t('importTasksSearchPlaceholder')}
              className="ts-input w-full pl-9"
            />
          </div>
          <div className="min-w-0">
            <AppSelect
              value={projectFilter}
              onValueChange={setProjectFilter}
              options={projectOptions}
              placeholder={t('importTasksAllProjects')}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-fill p-2.5">
          <div className="flex items-center gap-2">
            <span className="shrink-0 text-xs text-text-2">
              {t('importTasksDefaultHoursLabel')}
            </span>
            <div className="min-w-[152px] shrink-0">
              <AppSelect
                value={defaultHours}
                onValueChange={setDefaultHours}
                options={defaultHoursOptions}
              />
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs text-text-2">{t('billable')}</span>
            <button
              type="button"
              role="switch"
              aria-checked={billable}
              onClick={() => setBillable((v) => !v)}
              className="ts-switch"
            />
          </div>
        </div>

        {unimportedVisible.length > 0 ? (
          <div className="flex items-center justify-between px-1">
            <label className="inline-flex h-5 cursor-pointer items-center gap-2 text-xs font-medium text-text-2">
              <input
                type="checkbox"
                checked={allUnimportedSelected}
                onChange={toggleSelectAllUnimported}
                className="h-4 w-4 accent-[var(--brand)]"
              />
              <span>
                {t('importTasksSelectAll', { n: unimportedVisible.length })}
              </span>
            </label>
          </div>
        ) : null}

        {loading ? (
          <div className="space-y-2 py-4">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-14 animate-pulse rounded-xl bg-fill" />
            ))}
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="rounded-xl bg-fill px-4 py-8 text-center text-xs leading-relaxed text-text-3">
            {message || t('importTasksEmpty')}
          </div>
        ) : (
          <div className="max-h-[300px] space-y-1.5 overflow-y-auto pr-0.5">
            {filteredItems.map((it) => {
              const checked = selectedIds.includes(it.taskId)
              return (
                <label
                  key={it.taskId}
                  className={`flex cursor-pointer items-start gap-2.5 rounded-xl p-2.5 transition-colors ${
                    checked ? 'bg-primary-soft/50' : 'bg-fill/70 ts-hover-fill'
                  }`}
                >
                  <span className="inline-flex h-5 shrink-0 items-center">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleTask(it.taskId)}
                      className="h-4 w-4 accent-[var(--brand)]"
                    />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="max-w-[140px] truncate rounded-md bg-block px-1.5 py-0.5 text-[11px] font-medium text-primary-text">
                        {it.projectName}
                      </span>
                      {it.alreadyInWeek ? (
                        <span className="inline-flex items-center gap-0.5 rounded-md bg-primary-soft px-1.5 py-0.5 text-[10px] font-medium text-primary-text">
                          <CheckCircle2 className="h-2.5 w-2.5" />
                          {t('importTasksAlreadyInWeek')}
                        </span>
                      ) : null}
                      {it.reasonTags.slice(0, 2).map((tag) => (
                        <span
                          key={tag}
                          className="rounded-md bg-block px-1.5 py-0.5 text-[10px] text-text-3"
                        >
                          {reasonLabel(tag)}
                        </span>
                      ))}
                    </div>
                    <div className="mt-1 truncate text-sm font-medium text-foreground">
                      {it.taskTitle}
                    </div>
                  </div>
                </label>
              )
            })}
          </div>
        )}
      </div>
    </AppDrawer>
  )
}
