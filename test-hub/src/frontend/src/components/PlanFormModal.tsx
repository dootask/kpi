import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, CheckSquare, Square, UserPlus, X } from 'lucide-react'
import { PriorityBadge, UserChip } from '#/components/TestBadges'
import { AppSelect } from '#/components/ui/AppSelect'
import { createPlanApi, fetchCases } from '#/lib/api'
import { useBackLayer } from '#/lib/back-intercept'
import { CASE_PRIORITIES, addDaysToIsoDate, todayIsoDate } from '#/lib/domain'
import {
  fetchUserProfileCached,
  pickDooTaskUsers,
  registerBeforeClose,
  showToast,
} from '#/lib/dootask'
import { holdDrawerCapsule } from '#/lib/host-layout'
import { useLocale } from '#/lib/i18n'
import { useAnimatedPresence } from '#/lib/use-animated-presence'
import type {
  AuthUser,
  CasePriority,
  DooTaskProjectLite,
  TestCase,
  TestModule,
  TestPlan,
} from '#/lib/types'

interface PlanFormModalProps {
  open: boolean
  projects: Array<DooTaskProjectLite>
  defaultProjectId: number
  currentUser: AuthUser | null
  onClose: () => void
  onCreated: (plan: TestPlan) => void
}

type SelectionMode = 'all' | 'modules' | 'priorities' | 'cases'

export function PlanFormModal({
  open,
  projects,
  defaultProjectId,
  currentUser,
  onClose,
  onCreated,
}: PlanFormModalProps) {
  const { t } = useLocale()
  const { rendered, state: animState } = useAnimatedPresence(open, 200)
  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  const [projectId, setProjectId] = useState<number>(defaultProjectId)
  const [title, setTitle] = useState('')
  const [version, setVersion] = useState('v2.6.0')
  const [dueDate, setDueDate] = useState(() => addDaysToIsoDate(todayIsoDate(), 5))
  const [description, setDescription] = useState('')
  const [ownerId, setOwnerId] = useState<number>(currentUser?.userid ?? 1)
  const [ownerName, setOwnerName] = useState<string>(currentUser?.nickname ?? '')
  const [ownerAvatar, setOwnerAvatar] = useState<string>(currentUser?.avatar ?? '')

  const [selectionMode, setSelectionMode] = useState<SelectionMode>('all')
  const [modules, setModules] = useState<Array<TestModule>>([])
  const [cases, setCases] = useState<Array<TestCase>>([])
  const [loadingCases, setLoadingCases] = useState(false)

  const [selectedModuleIds, setSelectedModuleIds] = useState<Array<string>>([])
  const [selectedPriorities, setSelectedPriorities] = useState<Array<CasePriority>>([
    'P0',
    'P1',
  ])
  const [selectedCaseIds, setSelectedCaseIds] = useState<Array<string>>([])
  const [submitting, setSubmitting] = useState(false)
  const [dirty, setDirty] = useState(false)

  useEffect(() => {
    if (!open || !dirty) return
    let disposed = false
    let cleanup: (() => void) | undefined
    void registerBeforeClose('当前测试计划有未保存的修改，确定离开吗？').then(
      (fn) => {
        if (disposed) fn()
        else cleanup = fn
      },
    )
    return () => {
      disposed = true
      cleanup?.()
    }
  }, [open, dirty])

  useEffect(() => {
    if (!open) return
    setDirty(false)
    setProjectId(defaultProjectId)
    setTitle('')
    setVersion('v2.6.0')
    setDueDate(addDaysToIsoDate(todayIsoDate(), 5))
    setDescription('')
    setOwnerId(currentUser?.userid ?? 1)
    setOwnerName(currentUser?.nickname ?? '')
    setOwnerAvatar(currentUser?.avatar ?? '')
    setSelectionMode('all')
    setSelectedModuleIds([])
    setSelectedPriorities(['P0', 'P1'])
    setSelectedCaseIds([])
  }, [open, defaultProjectId, currentUser])

  useEffect(() => {
    if (!open || !ownerId || ownerId <= 0 || ownerAvatar) return
    let cancelled = false
    void fetchUserProfileCached(ownerId).then((profile) => {
      if (!cancelled && profile?.avatar) {
        setOwnerAvatar(profile.avatar)
      }
    })
    return () => {
      cancelled = true
    }
  }, [open, ownerId, ownerAvatar])

  useEffect(() => {
    if (!open || !projectId) return
    let cancelled = false
    setLoadingCases(true)
    void fetchCases({ projectId })
      .then((res) => {
        if (cancelled) return
        setModules(res.modules ?? [])
        setCases(res.items ?? [])
        setSelectedCaseIds((res.items ?? []).map((c) => c.id))
      })
      .catch(() => {
        if (!cancelled) {
          setModules([])
          setCases([])
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingCases(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, projectId])

  const matchedCount = useMemo(() => {
    if (selectionMode === 'all') return cases.length
    if (selectionMode === 'priorities') {
      const set = new Set(selectedPriorities)
      return cases.filter((c) => set.has(c.priority)).length
    }
    if (selectionMode === 'modules') {
      const set = new Set(selectedModuleIds)
      return cases.filter((c) => c.moduleId && set.has(c.moduleId)).length
    }
    const set = new Set(selectedCaseIds)
    return cases.filter((c) => set.has(c.id)).length
  }, [
    selectionMode,
    cases,
    selectedPriorities,
    selectedModuleIds,
    selectedCaseIds,
  ])

  if (!rendered) return null

  const projectOptions = projects.map((p) => ({
    value: String(p.id),
    label: p.name,
  }))

  const modeOptions: Array<{ value: SelectionMode; label: string }> = [
    { value: 'all', label: `全部项目用例（${cases.length} 条）` },
    { value: 'priorities', label: '按优先级圈选（如 P0/P1 冒烟）' },
    { value: 'modules', label: '按模块圈选' },
    { value: 'cases', label: '手动勾选指定用例' },
  ]

  async function handlePickOwner() {
    const picked = await pickDooTaskUsers({
      selected: ownerId > 0 ? [ownerId] : [],
      max: 1,
    })
    if (picked && picked.length > 0) {
      setOwnerId(picked[0].userid)
      setOwnerName(picked[0].nickname)
      setOwnerAvatar(picked[0].avatar ?? '')
      setDirty(true)
    }
  }

  function togglePriority(p: CasePriority) {
    setDirty(true)
    setSelectedPriorities((prev) =>
      prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p],
    )
  }

  function toggleModule(id: string) {
    setDirty(true)
    setSelectedModuleIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    )
  }

  function toggleCase(id: string) {
    setDirty(true)
    setSelectedCaseIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    )
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!title.trim()) {
      await showToast('warning', '请填写测试计划名称')
      return
    }
    if (matchedCount === 0) {
      await showToast('warning', '所选范围内暂无测试用例，请先添加或调整圈选范围')
      return
    }
    setSubmitting(true)
    try {
      const proj = projects.find((p) => p.id === projectId)
      const res = await createPlanApi({
        projectId,
        projectName: proj?.name || `项目 #${projectId}`,
        title: title.trim(),
        version: version.trim() || 'v1.0.0',
        description: description.trim(),
        ownerId,
        ownerName,
        ownerAvatar,
        dueDate: dueDate || null,
        selectionMode,
        moduleIds: selectedModuleIds,
        priorities: selectedPriorities,
        caseIds: selectedCaseIds,
      })
      await showToast(
        'success',
        `已创建测试计划「${res.plan.title}」，冻结 ${res.plan.stats.total} 条用例快照`,
      )
      setDirty(false)
      onCreated(res.plan)
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        data-state={animState}
        onClick={onClose}
        className="th-backdrop fixed inset-0 bg-[var(--mask)]"
      />
      <aside
        role="dialog"
        aria-modal="true"
        data-state={animState}
        className="th-drawer-panel relative z-10 flex h-full w-full max-w-xl flex-col bg-[var(--block)]"
        style={{ boxShadow: 'var(--drawer-shadow)' }}
      >
        <div className="th-drawer-header border-b border-[var(--separator)]">
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] transition th-hover-fill"
          >
            <ArrowLeft className="h-4 w-4 md:hidden" />
            <X className="hidden h-4 w-4 md:block" />
          </button>
          <h3 className="truncate text-[15px] font-semibold text-[var(--text)]">
            新建发版测试计划
          </h3>
        </div>

        <form
          noValidate
          onInput={() => setDirty(true)}
          onSubmit={handleSubmit}
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
        >
          <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto overscroll-contain px-4 py-4 md:px-5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="min-w-0 sm:col-span-2">
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  计划名称 <span className="text-[var(--danger)]">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="例如：v2.6.0 发版全量回归测试"
                  className="th-input"
                />
              </div>
              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  版本号 <span className="text-[var(--danger)]">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={version}
                  onChange={(e) => setVersion(e.target.value)}
                  placeholder="v2.6.0"
                  className="th-input"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  关联工作区项目
                </label>
                <AppSelect
                  value={String(projectId)}
                  onValueChange={(v) => setProjectId(Number(v))}
                  options={projectOptions}
                />
              </div>
              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  截止日期
                </label>
                <input
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="th-input"
                />
              </div>
            </div>

            <div className="min-w-0">
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                计划负责人
              </label>
              <div className="flex h-10 md:h-8 pointer-coarse:h-10 w-full min-w-0 items-center justify-between gap-1.5 rounded-[10px] md:rounded-lg pointer-coarse:rounded-[10px] border-[1.5px] border-transparent bg-[var(--fill)] pl-[10px] pr-3">
                <UserChip
                  userid={ownerId}
                  name={ownerName || `用户#${ownerId}`}
                  avatar={ownerAvatar}
                />
                <button
                  type="button"
                  onClick={handlePickOwner}
                  className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium text-[var(--primary-text)] transition hover:bg-[var(--primary-soft)]"
                >
                  <UserPlus className="h-3.5 w-3.5 shrink-0" />
                  <span>{t('pickUser')}</span>
                </button>
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                发版说明 / 验收标准
              </label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="例如：本次发版重点验证支付对账与权限安全，P0 失败必须清零..."
                className="th-textarea min-h-[60px]"
              />
            </div>

            {/* 用例快照圈选区 */}
            <div className="space-y-2.5 rounded-2xl bg-[var(--block-2)] p-3.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--text)]">
                  冻结用例快照范围
                </span>
                <span className="rounded-full bg-[var(--primary-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--primary-text)]">
                  将纳入 {matchedCount} 条用例
                </span>
              </div>

              <AppSelect
                value={selectionMode}
                onValueChange={(v) => setSelectionMode(v as SelectionMode)}
                options={modeOptions}
              />

              {loadingCases ? (
                <div className="py-3 text-center text-xs text-[var(--text-3)]">
                  正在加载项目用例...
                </div>
              ) : selectionMode === 'priorities' ? (
                <div className="flex flex-wrap gap-2 pt-1">
                  {CASE_PRIORITIES.map((p) => {
                    const on = selectedPriorities.includes(p)
                    return (
                      <button
                        key={p}
                        type="button"
                        onClick={() => togglePriority(p)}
                        className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition ${
                          on
                            ? 'bg-[var(--primary-soft)] text-[var(--primary-text)] ring-1 ring-inset ring-[var(--brand)]'
                            : 'bg-[var(--block)] text-[var(--text-2)]'
                        }`}
                      >
                        <PriorityBadge priority={p} />
                        <span>
                          {cases.filter((c) => c.priority === p).length} 条
                        </span>
                      </button>
                    )
                  })}
                </div>
              ) : selectionMode === 'modules' ? (
                <div className="max-h-40 space-y-1 overflow-y-auto pt-1">
                  {modules.length === 0 ? (
                    <div className="text-xs text-[var(--text-3)]">
                      该项目暂无模块分组
                    </div>
                  ) : (
                    modules.map((m) => {
                      const on = selectedModuleIds.includes(m.id)
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => toggleModule(m.id)}
                          className="flex w-full items-center justify-between rounded-xl bg-[var(--block)] px-3 py-2 text-left text-xs transition th-hover-block"
                        >
                          <span className="flex items-center gap-2">
                            {on ? (
                              <CheckSquare className="h-4 w-4 text-[var(--primary-text)]" />
                            ) : (
                              <Square className="h-4 w-4 text-[var(--text-4)]" />
                            )}
                            <span className="font-medium text-[var(--text)]">
                              {m.name}
                            </span>
                          </span>
                          <span className="tabular-nums text-[var(--text-3)]">
                            {m.caseCount} 条
                          </span>
                        </button>
                      )
                    })
                  )}
                </div>
              ) : selectionMode === 'cases' ? (
                <div className="max-h-44 space-y-1 overflow-y-auto pt-1">
                  {cases.map((c) => {
                    const on = selectedCaseIds.includes(c.id)
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => toggleCase(c.id)}
                        className="flex w-full items-center gap-2 rounded-xl bg-[var(--block)] px-3 py-1.5 text-left text-xs transition th-hover-block"
                      >
                        {on ? (
                          <CheckSquare className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
                        ) : (
                          <Square className="h-4 w-4 shrink-0 text-[var(--text-4)]" />
                        )}
                        <span className="font-mono text-[11px] text-[var(--text-3)]">
                          {c.caseCode}
                        </span>
                        <PriorityBadge priority={c.priority} />
                        <span className="truncate text-[var(--text)]">
                          {c.title}
                        </span>
                      </button>
                    )
                  })}
                </div>
              ) : (
                <div className="text-[11px] text-[var(--text-3)]">
                  创建后将生成独立执行快照，后续修改用例库不会影响本轮测试记录。
                </div>
              )}
            </div>
          </div>

          <div
            className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--separator)] px-4 pt-3 md:px-5"
            style={{
              paddingBottom: 'calc(20px + var(--safe-area-bottom, 0px))',
            }}
          >
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-10 pointer-coarse:h-10 items-center justify-center whitespace-nowrap rounded-[10px] md:rounded-lg pointer-coarse:rounded-[10px] bg-[var(--fill-button)] px-4 text-sm font-medium text-[var(--text)] transition hover:bg-[var(--fill-button-hover)] md:h-8 md:text-[13px]"
            >
              {t('cancel')}
            </button>
            <button
              type="submit"
              disabled={submitting || matchedCount === 0}
              className="inline-flex h-10 pointer-coarse:h-10 items-center justify-center whitespace-nowrap rounded-[10px] md:rounded-lg pointer-coarse:rounded-[10px] bg-primary px-4 text-sm font-semibold text-primary-foreground transition th-hover-primary disabled:opacity-50 md:h-8 md:text-[13px]"
            >
              {submitting ? '创建中...' : `创建计划并冻结 ${matchedCount} 条用例`}
            </button>
          </div>
        </form>
      </aside>
    </div>,
    document.body,
  )
}
