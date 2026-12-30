import { useMemo, useState } from 'react'
import {
  ArrowRight,
  Ban,
  CalendarClock,
  FileText,
  Filter,
  Kanban,
  List,
  RotateCcw,
  Search,
  Star,
  X,
} from 'lucide-react'
import {
  RecommendationBadge,
  SourceBadge,
  StageBadge,
  UserChip,
} from '@/components/RecruitingBadges'
import { AppSelect } from '@/components/ui/AppSelect'
import { updateCandidateApi } from '@/lib/api'
import { ACTIVE_STAGES, getNextStage } from '@/lib/domain'
import { confirmAction, showToast } from '@/lib/dootask'
import { type MessageKey, useLocale } from '@/lib/i18n'
import type {
  Candidate,
  CandidateSource,
  CandidateStage,
  Job,
  StageCountMap,
} from '@/lib/types'

interface CandidatesViewProps {
  candidates: Array<Candidate>
  stageCounts: StageCountMap
  jobs: Array<Job>
  loading: boolean
  jobFilter: string
  stageFilter: CandidateStage | 'all'
  sourceFilter: CandidateSource | 'all'
  keyword: string
  onJobFilterChange: (v: string) => void
  onStageFilterChange: (v: CandidateStage | 'all') => void
  onSourceFilterChange: (v: CandidateSource | 'all') => void
  onKeywordChange: (v: string) => void
  onResetFilters: () => void
  onSelectCandidate: (id: string) => void
  onRefresh: () => void
}

const STAGE_ACCENT: Record<CandidateStage, string> = {
  new: 'bg-[var(--info)]',
  screening: 'bg-[var(--purple-text)]',
  interview_1: 'bg-[var(--warning)]',
  interview_2: 'bg-[var(--warning)]',
  offer: 'bg-[var(--brand)]',
  hired: 'bg-[var(--primary-text)]',
  rejected: 'bg-[var(--danger)]',
}

export function CandidatesView({
  candidates,
  stageCounts,
  jobs,
  loading,
  jobFilter,
  stageFilter,
  sourceFilter,
  keyword,
  onJobFilterChange,
  onStageFilterChange,
  onSourceFilterChange,
  onKeywordChange,
  onResetFilters,
  onSelectCandidate,
  onRefresh,
}: CandidatesViewProps) {
  const { t } = useLocale()
  const [viewMode, setViewMode] = useState<'kanban' | 'list'>('kanban')
  const [showRejected, setShowRejected] = useState(false)
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false)
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [dragOverStage, setDragOverStage] = useState<CandidateStage | null>(null)
  const [movingId, setMovingId] = useState<string | null>(null)

  const activeFilterCount =
    (jobFilter !== 'all' ? 1 : 0) +
    (stageFilter !== 'all' ? 1 : 0) +
    (sourceFilter !== 'all' ? 1 : 0)

  const groupedByStage = useMemo(() => {
    const map: Record<CandidateStage, Array<Candidate>> = {
      new: [],
      screening: [],
      interview_1: [],
      interview_2: [],
      offer: [],
      hired: [],
      rejected: [],
    }
    for (const c of candidates) {
      map[c.stage].push(c)
    }
    return map
  }, [candidates])

  const jobOptions = [
    { value: 'all', label: t('allJobs') },
    ...jobs.map((j) => ({ value: j.id, label: j.title })),
  ]

  const stageOptions = [
    { value: 'all', label: t('allStages') },
    { value: 'new', label: t('stage_new') },
    { value: 'screening', label: t('stage_screening') },
    { value: 'interview_1', label: t('stage_interview_1') },
    { value: 'interview_2', label: t('stage_interview_2') },
    { value: 'offer', label: t('stage_offer') },
    { value: 'hired', label: t('stage_hired') },
    { value: 'rejected', label: t('stage_rejected') },
  ]

  const sourceOptions = [
    { value: 'all', label: t('allSources') },
    { value: 'portal', label: t('source_portal') },
    { value: 'referral', label: t('source_referral') },
    { value: 'direct', label: t('source_direct') },
    { value: 'agency', label: t('source_agency') },
    { value: 'campus', label: t('source_campus') },
  ]

  const moveCandidateStage = async (
    candidate: Candidate,
    targetStage: CandidateStage,
  ) => {
    if (candidate.stage === targetStage || movingId) return

    if (targetStage === 'offer') {
      const ok = await confirmAction({
        title: '确认录用发 Offer？',
        content: `将「${candidate.name}」（${candidate.jobTitle}）推进至 Offer 阶段？`,
        okType: 'primary',
      })
      if (!ok) return
    } else if (targetStage === 'rejected') {
      const ok = await confirmAction({
        title: '确认淘汰归档？',
        content: `将「${candidate.name}」移入淘汰归档区？`,
        okType: 'danger',
      })
      if (!ok) return
    }

    setMovingId(candidate.id)
    try {
      await updateCandidateApi(candidate.id, { stage: targetStage })
      await showToast(
        'success',
        `${candidate.name} 已进入「${t(`stage_${targetStage}` as MessageKey)}」`,
      )
      onRefresh()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setMovingId(null)
    }
  }

  const handleCardDragStart = (
    e: React.DragEvent<HTMLDivElement>,
    candidateId: string,
  ) => {
    setDraggingId(candidateId)
    const sourceEl = e.currentTarget
    const rect = sourceEl.getBoundingClientRect()

    const wrapper = document.createElement('div')
    wrapper.style.position = 'fixed'
    wrapper.style.top = '-9999px'
    wrapper.style.left = '-9999px'
    wrapper.style.width = `${rect.width}px`
    wrapper.style.background = 'transparent'
    wrapper.style.padding = '0'
    wrapper.style.margin = '0'
    wrapper.style.pointerEvents = 'none'

    const ghost = sourceEl.cloneNode(true) as HTMLElement
    ghost.style.width = `${rect.width}px`
    ghost.style.boxSizing = 'border-box'
    ghost.style.borderRadius = '12px'
    ghost.style.overflow = 'hidden'
    ghost.style.background = 'var(--block)'
    ghost.style.margin = '0'
    ghost.style.opacity = '1'
    ghost.style.boxShadow = 'none'
    wrapper.appendChild(ghost)
    document.body.appendChild(wrapper)

    const offsetX = Math.max(0, Math.min(rect.width, e.clientX - rect.left))
    const offsetY = Math.max(0, Math.min(rect.height, e.clientY - rect.top))
    try {
      e.dataTransfer.effectAllowed = 'move'
      e.dataTransfer.setData('text/plain', candidateId)
      e.dataTransfer.setDragImage(wrapper, offsetX, offsetY)
    } catch {
      // ignore if drag image API is unavailable
    }
    window.requestAnimationFrame(() => {
      wrapper.remove()
    })
  }

  const handleDropToStage = async (targetStage: CandidateStage) => {
    setDragOverStage(null)
    if (!draggingId) return
    const dragged = candidates.find((c) => c.id === draggingId)
    setDraggingId(null)
    if (!dragged || dragged.stage === targetStage) return
    await moveCandidateStage(dragged, targetStage)
  }

  const rejectedList = groupedByStage.rejected

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* 筛选与视图切换工具栏 */}
      <div className="shrink-0 space-y-2 pb-3">
        <div className="flex flex-wrap items-center gap-2">
          {/* 搜索框：与筛选按钮、视图切换轨统一高度（移动端 h-9 / 桌面 h-8） */}
          <div className="relative min-w-[160px] flex-1 md:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-3)]" />
            <input
              value={keyword}
              onChange={(e) => onKeywordChange(e.target.value)}
              placeholder={t('searchCandidates')}
              className={`rc-input with-icon h-9 md:h-8 ${keyword ? 'pr-8' : ''}`}
            />
            {keyword && (
              <button
                type="button"
                onClick={() => onKeywordChange('')}
                className="absolute top-1/2 right-2.5 -translate-y-1/2 text-[var(--text-3)] hover:text-[var(--text)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* 桌面端下拉筛选胶囊 */}
          <div className="hidden items-center gap-2 md:flex">
            <AppSelect
              variant="pill"
              value={jobFilter}
              onValueChange={onJobFilterChange}
              options={jobOptions}
            />
            <AppSelect
              variant="pill"
              value={stageFilter}
              onValueChange={(v) =>
                onStageFilterChange(v as CandidateStage | 'all')
              }
              options={stageOptions}
            />
            <AppSelect
              variant="pill"
              value={sourceFilter}
              onValueChange={(v) =>
                onSourceFilterChange(v as CandidateSource | 'all')
              }
              options={sourceOptions}
            />
            {(activeFilterCount > 0 || keyword) && (
              <button
                type="button"
                onClick={onResetFilters}
                className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] rc-hover-fill"
              >
                <RotateCcw className="h-3 w-3" />
                <span>{t('reset')}</span>
              </button>
            )}
          </div>

          {/* 移动端筛选按钮：与搜索框、看板/列表切换轨严格等高 h-9 */}
          <button
            type="button"
            onClick={() => setMobileFilterOpen((v) => !v)}
            className={`inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[10px] px-3 text-xs font-medium md:hidden ${
              activeFilterCount > 0
                ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                : 'bg-[var(--block)] text-[var(--text-2)]'
            }`}
          >
            <Filter className="h-3.5 w-3.5 shrink-0" />
            <span>{t('filter')}</span>
            {activeFilterCount > 0 && (
              <span className="inline-flex h-4 min-w-[16px] shrink-0 items-center justify-center rounded-full bg-[var(--brand)] px-1 text-[10px] font-semibold leading-none tabular-nums text-white">
                <span>{activeFilterCount}</span>
              </span>
            )}
          </button>

          {/* 右侧：淘汰区开关 + 看板/列表切换（移动端 h-9 / 桌面 h-8，中心线 0.0px 对齐） */}
          <div className="ml-auto flex shrink-0 items-center gap-2">
            {viewMode === 'kanban' && (
              <button
                type="button"
                onClick={() => setShowRejected((v) => !v)}
                className={`hidden h-9 md:h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-3 text-xs font-medium transition sm:inline-flex ${
                  showRejected
                    ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                    : 'bg-[var(--block)] text-[var(--text-2)] rc-hover-block'
                }`}
              >
                <Ban className="h-3 w-3 shrink-0" />
                <span>
                  {showRejected ? t('hideRejected') : t('showRejected')}
                </span>
                <span className="tabular-nums opacity-80">
                  ({stageCounts.rejected})
                </span>
              </button>
            )}

            <div className="inline-flex shrink-0 items-center gap-0.5 rounded-[12px] bg-[var(--fill)] p-0.5 select-none">
              <button
                type="button"
                onClick={() => setViewMode('kanban')}
                className={`inline-flex h-[28px] items-center gap-1 whitespace-nowrap rounded-[10px] px-2.5 text-xs font-medium transition ${
                  viewMode === 'kanban'
                    ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                    : 'text-[var(--text-2)]'
                }`}
              >
                <Kanban className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden leading-none sm:inline">{t('viewKanban')}</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`inline-flex h-[28px] items-center gap-1 whitespace-nowrap rounded-[10px] px-2.5 text-xs font-medium transition ${
                  viewMode === 'list'
                    ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                    : 'text-[var(--text-2)]'
                }`}
              >
                <List className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden leading-none sm:inline">{t('viewList')}</span>
              </button>
            </div>
          </div>
        </div>

        {/* 移动端折叠筛选面板 */}
        {mobileFilterOpen && (
          <div className="space-y-2.5 rounded-2xl bg-[var(--block)] p-3 md:hidden">
            <div className="grid grid-cols-1 gap-2">
              <AppSelect
                value={jobFilter}
                onValueChange={onJobFilterChange}
                options={jobOptions}
              />
              <AppSelect
                value={stageFilter}
                onValueChange={(v) =>
                  onStageFilterChange(v as CandidateStage | 'all')
                }
                options={stageOptions}
              />
              <AppSelect
                value={sourceFilter}
                onValueChange={(v) =>
                  onSourceFilterChange(v as CandidateSource | 'all')
                }
                options={sourceOptions}
              />
            </div>
            <div className="flex items-center justify-between pt-1">
              {activeFilterCount > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    onResetFilters()
                    setMobileFilterOpen(false)
                  }}
                  className="inline-flex h-10 items-center px-2 text-sm font-medium text-[var(--danger-text)]"
                >
                  {t('reset')}
                </button>
              ) : (
                <span />
              )}
              <button
                type="button"
                onClick={() => setMobileFilterOpen(false)}
                className="inline-flex h-10 items-center justify-center rounded-lg bg-[var(--brand)] px-4 text-sm font-medium text-white transition rc-hover-primary"
              >
                应用筛选
              </button>
            </div>
          </div>
        )}
      </div>

      {/* 主体内容区 */}
      <div className="rc-safe-bottom -mx-4 flex-1 overflow-y-auto px-4 pt-0.5 md:-mx-6 md:px-6">
        {loading && candidates.length === 0 ? (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3 lg:grid-cols-6">
            {ACTIVE_STAGES.map((st) => (
              <div
                key={st}
                className="h-56 animate-pulse rounded-2xl bg-[var(--block)]"
              />
            ))}
          </div>
        ) : viewMode === 'kanban' ? (
          <>
            {/* 桌面端 6 列阶段看板（拖拽 + 快捷推进） */}
            <div className="hidden gap-3 md:grid md:grid-cols-3 xl:grid-cols-6">
              {ACTIVE_STAGES.map((stage) => {
                const list = groupedByStage[stage]
                const isOver = dragOverStage === stage
                return (
                  <div
                    key={stage}
                    onDragOver={(e) => {
                      e.preventDefault()
                      if (dragOverStage !== stage) setDragOverStage(stage)
                    }}
                    onDragLeave={(e) => {
                      if (
                        !e.currentTarget.contains(e.relatedTarget as Node | null) &&
                        dragOverStage === stage
                      ) {
                        setDragOverStage(null)
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault()
                      void handleDropToStage(stage)
                    }}
                    className={`flex min-h-[360px] flex-col rounded-2xl p-2.5 transition-colors ${
                      isOver
                        ? 'bg-[var(--primary-soft)] ring-1 ring-inset ring-[var(--brand)]'
                        : 'bg-[var(--fill-subtle)]'
                    }`}
                  >
                    <div className="mb-2.5 flex items-center justify-between px-1">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`h-2 w-2 rounded-full ${STAGE_ACCENT[stage]}`}
                        />
                        <span className="text-xs font-semibold text-[var(--text)]">
                          {t(`stage_${stage}` as MessageKey)}
                        </span>
                      </div>
                      <span className="inline-flex h-5 min-w-[20px] shrink-0 items-center justify-center rounded-full bg-[var(--block)] px-1.5 text-[11px] font-semibold leading-none tabular-nums text-[var(--text-2)]">
                        <span>{list.length}</span>
                      </span>
                    </div>

                    <div className="flex-1 space-y-2">
                      {list.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-[var(--separator)] py-8 text-center text-[11px] text-[var(--text-4)]">
                          拖拽至此阶段
                        </div>
                      ) : (
                        list.map((c) => {
                          const nextSt = getNextStage(c.stage)
                          return (
                            <div
                              key={c.id}
                              draggable
                              onDragStart={(e) => handleCardDragStart(e, c.id)}
                              onDragEnd={() => {
                                setDraggingId(null)
                                setDragOverStage(null)
                              }}
                              onClick={() => onSelectCandidate(c.id)}
                              className={`group cursor-pointer rounded-xl bg-[var(--block)] p-3 space-y-2 transition rc-card-hover ${
                                draggingId === c.id ? 'opacity-45' : ''
                              }`}
                            >
                              <div className="flex items-start justify-between gap-1.5">
                                <div className="min-w-0">
                                  <div className="truncate text-[13px] font-semibold text-[var(--text)]">
                                    {c.name}
                                  </div>
                                  <div className="truncate text-[11px] text-[var(--text-3)]">
                                    {c.jobTitle}
                                  </div>
                                </div>
                                {c.avgScore !== null && (
                                  <span className="inline-flex shrink-0 items-center gap-0.5 rounded-md bg-[var(--warning-soft)] px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-[var(--warning-text)]">
                                    <Star className="h-2.5 w-2.5 fill-current" />
                                    {c.avgScore}
                                  </span>
                                )}
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5">
                                <SourceBadge source={c.source} />
                                {c.expectedSalary && (
                                  <span className="text-[11px] font-medium text-[var(--text-2)]">
                                    {c.expectedSalary}
                                  </span>
                                )}
                                {c.hasResume && (
                                  <FileText
                                    className="h-3 w-3 text-[var(--primary-text)]"
                                    aria-label="含简历"
                                  />
                                )}
                              </div>

                              {c.nextInterviewAt && (
                                <div className="flex items-center gap-1 rounded-lg bg-[var(--info-soft)] px-2 py-1 text-[11px] text-[var(--info-text)]">
                                  <CalendarClock className="h-3 w-3 shrink-0" />
                                  <span className="truncate tabular-nums">
                                    {c.nextInterviewAt}
                                  </span>
                                </div>
                              )}

                              <div className="flex items-center justify-between pt-0.5">
                                <span className="font-mono text-[10px] text-[var(--text-3)]">
                                  {c.applicationCode}
                                </span>
                                {nextSt && (
                                  <button
                                    type="button"
                                    disabled={movingId === c.id}
                                    title={`${t('advanceStage')}${t(`stage_${nextSt}` as MessageKey)}`}
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      void moveCandidateStage(c, nextSt)
                                    }}
                                    className="inline-flex h-6 shrink-0 items-center gap-0.5 whitespace-nowrap rounded-full bg-[var(--primary-soft)] px-2 text-[11px] font-medium text-[var(--primary-text)] transition hover:bg-[var(--primary-soft-hover)]"
                                  >
                                    <span>
                                      {t(`stage_${nextSt}` as MessageKey)}
                                    </span>
                                    <ArrowRight className="h-3 w-3" />
                                  </button>
                                )}
                              </div>
                            </div>
                          )
                        })
                      )}
                    </div>
                  </div>
                )
              })}
            </div>

            {/* 桌面端可展开的淘汰归档区 */}
            {showRejected && (
              <div className="mt-4 hidden rounded-2xl bg-[var(--block)] p-4 md:block">
                <div className="mb-3 flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[var(--danger-text)]">
                    <Ban className="h-3.5 w-3.5" />
                    <span>
                      {t('stage_rejected')} ({rejectedList.length})
                    </span>
                  </div>
                </div>
                {rejectedList.length === 0 ? (
                  <p className="text-xs text-[var(--text-3)]">
                    暂无淘汰归档候选人。
                  </p>
                ) : (
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                    {rejectedList.map((c) => (
                      <div
                        key={c.id}
                        onClick={() => onSelectCandidate(c.id)}
                        className="flex cursor-pointer items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] p-3 rc-hover-fill"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold text-[var(--text)]">
                            {c.name}{' '}
                            <span className="font-normal text-[var(--text-3)]">
                              · {c.jobTitle}
                            </span>
                          </div>
                          <div className="truncate text-[11px] text-[var(--text-3)]">
                            {c.applicationCode}
                            {c.rejectReason ? ` · ${c.rejectReason}` : ''}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            void moveCandidateStage(c, 'screening')
                          }}
                          className="shrink-0 rounded-lg bg-[var(--fill-button)] px-2 py-1 text-[11px] font-medium text-[var(--text)]"
                        >
                          恢复
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* 移动端 <768px 自动切换为分阶段色块卡片，零横向溢出 */}
            <div className="space-y-4 md:hidden">
              {candidates.length === 0 ? (
                <div className="rounded-2xl bg-[var(--block)] py-12 text-center text-xs text-[var(--text-3)]">
                  {t('emptyCandidates')}
                </div>
              ) : (
                [...ACTIVE_STAGES, 'rejected' as const].map((stage) => {
                  const list = groupedByStage[stage]
                  if (list.length === 0) return null
                  return (
                    <div key={stage} className="space-y-2">
                      <div className="flex items-center justify-between px-1">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`h-2 w-2 rounded-full ${STAGE_ACCENT[stage]}`}
                          />
                          <span className="text-xs font-semibold text-[var(--text)]">
                            {t(`stage_${stage}` as MessageKey)}
                          </span>
                        </div>
                        <span className="text-xs font-semibold tabular-nums text-[var(--text-3)]">
                          {list.length}
                        </span>
                      </div>

                      <div className="space-y-2">
                        {list.map((c) => {
                          const nextSt = getNextStage(c.stage)
                          return (
                            <div
                              key={c.id}
                              onClick={() => onSelectCandidate(c.id)}
                              className="rounded-2xl bg-[var(--block)] p-3.5 space-y-2"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <span className="truncate text-sm font-semibold text-[var(--text)]">
                                      {c.name}
                                    </span>
                                    {c.hasResume && (
                                      <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" />
                                    )}
                                  </div>
                                  <div className="truncate text-xs text-[var(--text-2)]">
                                    {c.jobTitle} · {c.applicationCode}
                                  </div>
                                </div>
                                <StageBadge stage={c.stage} compact />
                              </div>

                              <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-2)]">
                                <SourceBadge source={c.source} />
                                {c.expectedSalary && (
                                  <span>期望 {c.expectedSalary}</span>
                                )}
                                {c.avgScore !== null && (
                                  <span className="inline-flex items-center gap-0.5 font-semibold text-[var(--warning-text)]">
                                    <Star className="h-3 w-3 fill-current" />
                                    {c.avgScore}
                                  </span>
                                )}
                              </div>

                              {nextSt && c.stage !== 'rejected' && (
                                <div className="flex items-center justify-between pt-1 border-t border-[var(--separator)]">
                                  <span className="text-[11px] text-[var(--text-3)]">
                                    {c.nextInterviewAt
                                      ? `待面试 ${c.nextInterviewAt}`
                                      : `负责人 ${c.ownerName}`}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      void moveCandidateStage(c, nextSt)
                                    }}
                                    className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)]"
                                  >
                                    <span>
                                      {t(`stage_${nextSt}` as MessageKey)}
                                    </span>
                                    <ArrowRight className="h-3 w-3" />
                                  </button>
                                </div>
                              )}
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          </>
        ) : (
          /* 列表视图：桌面表格 + 移动端色块卡片 */
          <>
            {candidates.length === 0 ? (
              <div className="rounded-2xl bg-[var(--block)] py-14 text-center text-xs text-[var(--text-3)]">
                {t('emptyCandidates')}
              </div>
            ) : (
              <>
                <div className="hidden overflow-x-auto rounded-2xl bg-[var(--block)] md:block">
                  <table className="w-full min-w-[760px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                        <th className="whitespace-nowrap px-4 py-3 font-medium">
                          候选人
                        </th>
                        <th className="whitespace-nowrap px-3 py-3 font-medium">
                          应聘职位
                        </th>
                        <th className="whitespace-nowrap px-3 py-3 font-medium">
                          阶段
                        </th>
                        <th className="whitespace-nowrap px-3 py-3 font-medium">
                          渠道 / 薪资
                        </th>
                        <th className="whitespace-nowrap px-3 py-3 font-medium">
                          面试与面评
                        </th>
                        <th className="whitespace-nowrap px-3 py-3 font-medium">
                          负责人
                        </th>
                        <th className="whitespace-nowrap px-4 py-3 text-right font-medium">
                          快捷推进
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--separator)]">
                      {candidates.map((c) => {
                        const nextSt = getNextStage(c.stage)
                        return (
                          <tr
                            key={c.id}
                            onClick={() => onSelectCandidate(c.id)}
                            className="cursor-pointer transition rc-hover-block"
                          >
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-1.5 font-semibold text-[var(--text)]">
                                <span>{c.name}</span>
                                {c.hasResume && (
                                  <FileText className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                                )}
                              </div>
                              <div className="font-mono text-[11px] text-[var(--text-3)]">
                                {c.applicationCode}
                                {c.phone ? ` · ${c.phone}` : ''}
                              </div>
                            </td>
                            <td className="px-3 py-3">
                              <div className="font-medium text-[var(--text)]">
                                {c.jobTitle}
                              </div>
                              <div className="text-[11px] text-[var(--text-3)]">
                                {c.jobDepartmentName || '-'}
                              </div>
                            </td>
                            <td className="px-3 py-3">
                              <StageBadge stage={c.stage} />
                            </td>
                            <td className="px-3 py-3">
                              <div className="flex items-center gap-1.5">
                                <SourceBadge source={c.source} />
                                {c.expectedSalary && (
                                  <span className="whitespace-nowrap tabular-nums text-[var(--text-2)]">
                                    {c.expectedSalary}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="px-3 py-3">
                              <div className="flex items-center gap-1.5">
                                {c.avgScore !== null && (
                                  <span className="inline-flex items-center gap-0.5 whitespace-nowrap font-semibold tabular-nums text-[var(--warning-text)]">
                                    <Star className="h-3 w-3 fill-current" />
                                    {c.avgScore}
                                  </span>
                                )}
                                {c.latestRecommendation && (
                                  <RecommendationBadge
                                    recommendation={c.latestRecommendation}
                                  />
                                )}
                                {!c.latestRecommendation && (
                                  <span className="text-[var(--text-3)]">
                                    {c.interviewCount > 0
                                      ? `${c.interviewCount} 场面试`
                                      : '待安排'}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="px-3 py-3">
                              <UserChip
                                userid={c.ownerId}
                                name={c.ownerName}
                                avatar={c.ownerAvatar}
                                size="xs"
                              />
                            </td>
                            <td className="px-4 py-3 text-right">
                              {nextSt && c.stage !== 'rejected' ? (
                                <button
                                  type="button"
                                  disabled={movingId === c.id}
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    void moveCandidateStage(c, nextSt)
                                  }}
                                  className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--primary-soft)] px-2.5 text-[11px] font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                                >
                                  <span>
                                    {t(`stage_${nextSt}` as MessageKey)}
                                  </span>
                                  <ArrowRight className="h-3 w-3" />
                                </button>
                              ) : (
                                <span className="whitespace-nowrap text-[11px] text-[var(--text-3)]">
                                  查看详情
                                </span>
                              )}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>

                {/* 移动端列表色块卡片 */}
                <div className="space-y-2.5 md:hidden">
                  {candidates.map((c) => {
                    const nextSt = getNextStage(c.stage)
                    return (
                      <div
                        key={c.id}
                        onClick={() => onSelectCandidate(c.id)}
                        className="rounded-2xl bg-[var(--block)] p-3.5 space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="truncate text-sm font-semibold text-[var(--text)]">
                              {c.name}
                            </div>
                            <div className="truncate text-xs text-[var(--text-2)]">
                              {c.jobTitle} · {c.applicationCode}
                            </div>
                          </div>
                          <StageBadge stage={c.stage} compact />
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-2)]">
                          <div className="flex items-center gap-1.5">
                            <SourceBadge source={c.source} />
                            {c.expectedSalary && (
                              <span className="tabular-nums">{c.expectedSalary}</span>
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            <UserChip
                              userid={c.ownerId}
                              name={c.ownerName}
                              avatar={c.ownerAvatar}
                              size="xs"
                            />
                            {nextSt && c.stage !== 'rejected' && (
                              <button
                                type="button"
                                disabled={movingId === c.id}
                                onClick={(e) => {
                                  e.stopPropagation()
                                  void moveCandidateStage(c, nextSt)
                                }}
                                className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--primary-soft)] px-2.5 text-[11px] font-medium text-[var(--primary-text)]"
                              >
                                <span>{t(`stage_${nextSt}` as MessageKey)}</span>
                                <ArrowRight className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </>
            )}
          </>
        )}
      </div>
    </div>
  )
}
