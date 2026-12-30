import { useEffect, useMemo, useRef, useState } from 'react'
import {
  CalendarCheck2,
  Flame,
  GanttChartSquare,
  Loader2,
  Lock,
  ShieldAlert,
  Users,
} from 'lucide-react'
import {
  GanttTimeline,
  type GanttTimelineHandle,
} from '#/components/GanttTimeline'
import { TaskScheduleDrawer } from '#/components/TaskScheduleDrawer'
import { ApiError, fetchPublicShare, unlockPublicShare } from '#/lib/api'
import { useI18n } from '#/lib/i18n'
import type {
  PublicSharePayload,
  TaskItem,
  ViewTab,
  ZoomScale,
} from '#/lib/types'

export interface PublicSharePageProps {
  token: string
  embed: boolean
  hideHeader: boolean
}

export function PublicSharePage({
  token,
  embed,
  hideHeader,
}: PublicSharePageProps) {
  const { t } = useI18n()
  const timelineRef = useRef<GanttTimelineHandle | null>(null)
  const [loading, setLoading] = useState(true)
  const [payload, setPayload] = useState<PublicSharePayload | null>(null)
  const [lockedTitle, setLockedTitle] = useState<string | null>(null)
  const [password, setPassword] = useState('')
  const [unlockError, setUnlockError] = useState('')
  const [fatalError, setFatalError] = useState('')
  const [unlocking, setUnlocking] = useState(false)

  const [tab, setTab] = useState<ViewTab>('gantt')
  const [scale, setScale] = useState<ZoomScale>('week')
  const [highlightCpm, setHighlightCpm] = useState(false)
  const [activeTask, setActiveTask] = useState<TaskItem | null>(null)

  useEffect(() => {
    let alive = true
    setLoading(true)
    setFatalError('')
    setLockedTitle(null)
    void fetchPublicShare(token)
      .then((res) => {
        if (!alive) return
        setPayload(res)
      })
      .catch((err) => {
        if (!alive) return
        if (err instanceof ApiError && err.code === 'PASSWORD_REQUIRED') {
          setLockedTitle(String(err.data.title || t('shareLockedTitle')))
        } else {
          setFatalError(
            err instanceof Error ? err.message : t('shareInvalidOrExpired'),
          )
        }
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [token, t])

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!password.trim()) return
    setUnlocking(true)
    setUnlockError('')
    try {
      const res = await unlockPublicShare(token, password.trim())
      setPayload(res)
      setLockedTitle(null)
    } catch (err) {
      setUnlockError(
        err instanceof Error ? err.message : 'Invalid password',
      )
    } finally {
      setUnlocking(false)
    }
  }

  const emptyPendingSet = useMemo(() => new Set<number>(), [])

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-[var(--brand)]" />
      </div>
    )
  }

  if (lockedTitle !== null && !payload) {
    return (
      <div className="flex h-full items-center justify-center p-4">
        <form
          onSubmit={handleUnlock}
          className="gt-card-hover w-full max-w-sm space-y-4 rounded-2xl border border-[var(--separator)] p-6 shadow-sm"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--primary-soft)] text-[var(--primary-text)]">
              <Lock className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold text-[var(--text)]">
                {lockedTitle}
              </div>
              <div className="text-xs text-[var(--text-3)]">
                {t('shareLockedHint')}
              </div>
            </div>
          </div>

          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={t('sharePasswordPlaceholder')}
            className="gt-input"
            autoFocus
          />

          {unlockError && (
            <div className="text-xs text-[var(--danger-text)]">
              {unlockError}
            </div>
          )}

          <button
            type="submit"
            disabled={unlocking || !password.trim()}
            className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-[var(--brand)] text-xs font-semibold text-white gt-hover-primary disabled:opacity-50"
          >
            {unlocking && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{t('shareUnlock')}</span>
          </button>
        </form>
      </div>
    )
  }

  if (fatalError || !payload) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <ShieldAlert className="h-10 w-10 text-[var(--danger)]" />
        <div className="text-sm font-semibold text-[var(--text)]">
          {fatalError || t('shareInvalidOrExpired')}
        </div>
      </div>
    )
  }

  const { share, data } = payload
  const showTopHeader = !hideHeader

  return (
    <div
      className={`flex h-full flex-col overflow-hidden ${
        embed ? 'bg-transparent' : 'bg-[var(--canvas)]'
      }`}
    >
      {showTopHeader && (
        <header className="gt-header flex shrink-0 items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-white" style={{ backgroundColor: '#4B7BF5' }}>
              <GanttChartSquare className="h-4 w-4" />
            </div>
            <h1 className="truncate text-sm font-semibold text-[var(--text)]">
              {share.title}
            </h1>
            <span className="hidden rounded-full bg-[var(--primary-soft)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--primary-text)] sm:inline-flex">
              {t('sharePublicBadge')}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {share.allowMemberView && (
              <div className="inline-flex items-center rounded-[12px] bg-[var(--fill)] p-0.5">
                <button
                  type="button"
                  onClick={() => setTab('gantt')}
                  className={`inline-flex h-[28px] items-center gap-1 rounded-[10px] px-2.5 text-xs font-medium transition-all ${
                    tab === 'gantt'
                      ? 'bg-[var(--segment)] text-[var(--text)] shadow-xs'
                      : 'text-[var(--text-2)]'
                  }`}
                >
                  <GanttChartSquare className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{t('tabGantt')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTab('members')}
                  className={`inline-flex h-[28px] items-center gap-1 rounded-[10px] px-2.5 text-xs font-medium transition-all ${
                    tab === 'members'
                      ? 'bg-[var(--segment)] text-[var(--text)] shadow-xs'
                      : 'text-[var(--text-2)]'
                  }`}
                >
                  <Users className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{t('tabMembers')}</span>
                </button>
              </div>
            )}

            <div className="inline-flex items-center rounded-[12px] bg-[var(--fill)] p-0.5">
              {(['day', 'week', 'month', 'quarter'] as const).map((sc) => (
                <button
                  key={sc}
                  type="button"
                  onClick={() => setScale(sc)}
                  className={`inline-flex h-[28px] items-center rounded-[10px] px-2 text-xs font-medium transition-all ${
                    scale === sc
                      ? 'bg-[var(--segment)] text-[var(--text)] shadow-xs'
                      : 'text-[var(--text-2)]'
                  }`}
                >
                  {sc === 'day'
                    ? t('scaleDay')
                    : sc === 'week'
                      ? t('scaleWeek')
                      : sc === 'month'
                        ? t('scaleMonth')
                        : t('scaleQuarter')}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => timelineRef.current?.scrollToToday()}
              className="hidden h-8 items-center gap-1 rounded-full bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] gt-hover-block hover:text-[var(--text)] sm:inline-flex"
            >
              <CalendarCheck2 className="h-3.5 w-3.5" />
              <span>{t('today')}</span>
            </button>

            <button
              type="button"
              onClick={() => setHighlightCpm((v) => !v)}
              className={`hidden h-8 items-center gap-1 rounded-full px-3 text-xs font-medium transition-colors sm:inline-flex ${
                highlightCpm
                  ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                  : 'bg-[var(--block)] text-[var(--text-2)] gt-hover-block'
              }`}
            >
              <Flame className="h-3.5 w-3.5" />
              <span>{t('criticalPathShort')}</span>
            </button>
          </div>
        </header>
      )}

      <main
        className={`flex min-h-0 flex-1 flex-col gap-3 ${
          hideHeader ? 'p-2' : 'px-4 pt-1 pb-4 md:px-6 md:pt-4'
        }`}
      >
        <GanttTimeline
          ref={timelineRef}
          mode={share.allowMemberView ? tab : 'gantt'}
          scale={scale}
          projects={data.projects}
          columns={data.columns}
          tasks={data.tasks}
          dependencies={data.dependencies}
          milestones={data.milestones}
          memberSchedules={data.memberSchedules}
          highlightCriticalPath={highlightCpm}
          pendingTaskIds={emptyPendingSet}
          readonly
          onBarDateChange={() => {}}
          onSelectTask={setActiveTask}
        />
      </main>

      <TaskScheduleDrawer
        task={activeTask}
        allTasks={data.tasks}
        dependencies={data.dependencies}
        readonly
        onClose={() => setActiveTask(null)}
        onStageDateChange={() => {}}
        onCascadeShift={async () => {}}
        onDependenciesChanged={async () => {}}
      />
    </div>
  )
}
