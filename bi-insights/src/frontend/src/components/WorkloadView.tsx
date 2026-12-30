import { Suspense, lazy, useEffect, useMemo, useState } from 'react'
import { Flame, Search, Users } from 'lucide-react'
import { UserAvatarChip } from '#/components/UserAvatarChip'
import {
  buildWorkloadKey,
  fetchWorkload,
  getSwrCached,
} from '#/lib/api'
import { getCachedUserProfile, prefetchUserProfiles } from '#/lib/dootask'
import { useLocale } from '#/lib/i18n'
import type { MemberWorkloadItem, WorkloadResponse } from '#/lib/types'

const MemberTasksDrawer = lazy(() =>
  import('#/components/MemberTasksDrawer').then((m) => ({
    default: m.MemberTasksDrawer,
  })),
)

export interface WorkloadViewProps {
  projectIds: Array<number>
  refreshKey: number
}

export function WorkloadView({ projectIds, refreshKey }: WorkloadViewProps) {
  const { t } = useLocale()
  const [onlyOverloaded, setOnlyOverloaded] = useState(false)
  const [keyword, setKeyword] = useState('')
  const [selectedMember, setSelectedMember] =
    useState<MemberWorkloadItem | null>(null)
  const [, setProfileVersion] = useState(0)

  const swrKey = buildWorkloadKey({ projectIds, onlyOverloaded })
  const [data, setData] = useState<WorkloadResponse | null>(
    () => getSwrCached<WorkloadResponse>(swrKey) ?? null,
  )

  useEffect(() => {
    let alive = true
    const cached = getSwrCached<WorkloadResponse>(swrKey)
    if (cached) setData(cached)
    void fetchWorkload({ projectIds, onlyOverloaded })
      .then(async (res) => {
        if (!alive) return
        setData(res)
        if (res.members.length > 0) {
          await prefetchUserProfiles(res.members.map((m) => m.userid))
          if (alive) setProfileVersion((v) => v + 1)
        }
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [swrKey, projectIds, onlyOverloaded, refreshKey])

  const filteredMembers = useMemo(() => {
    const list = data?.members ?? []
    const kw = keyword.trim().toLowerCase()
    if (!kw) return list
    return list.filter((m) => {
      const p = getCachedUserProfile(m.userid)
      const name = (p?.nickname ?? '').toLowerCase()
      return String(m.userid).includes(kw) || name.includes(kw)
    })
  }, [data, keyword])

  const threshold = data?.overloadThreshold ?? 10

  return (
    <div className="space-y-3.5">
      <div className="rounded-2xl bg-[var(--block)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text)]">
              <Users className="h-4 w-4 text-[var(--primary-text)]" />
              {t('workloadTitle')}
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-3)]">
              {t('workloadSub', { n: threshold })}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-48">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-3)]" />
              <input
                type="text"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder={t('searchMemberPlaceholder')}
                className="bi-input with-icon"
              />
            </div>

            <button
              type="button"
              onClick={() => setOnlyOverloaded((v) => !v)}
              className={`inline-flex h-10 md:h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                onlyOverloaded
                  ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                  : 'bg-[var(--fill)] text-[var(--text-2)] bi-hover-fill'
              }`}
            >
              <Flame className="h-3.5 w-3.5" />
              {onlyOverloaded ? t('onlyOverloaded') : t('allMembers')}
            </button>
          </div>
        </div>

        {filteredMembers.length === 0 ? (
          <div className="py-12 text-center text-xs text-[var(--text-3)]">
            {t('noData')}
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[660px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--separator)] text-[11px] font-medium text-[var(--text-3)]">
                  <th className="py-2.5 pl-3 pr-3 whitespace-nowrap">{t('colMember')}</th>
                  <th className="px-2 py-2.5 whitespace-nowrap">{t('colLoadBar')}</th>
                  <th className="px-2 py-2.5 text-right whitespace-nowrap">{t('colInProgress')}</th>
                  <th className="px-2 py-2.5 text-right whitespace-nowrap">{t('colOverdue')}</th>
                  <th className="px-2 py-2.5 text-right whitespace-nowrap">{t('colHighPrio')}</th>
                  <th className="px-2 py-2.5 text-right whitespace-nowrap">{t('colDone7d')}</th>
                  <th className="py-2.5 pl-2 pr-3 text-right whitespace-nowrap">{t('colProjects')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--separator)]">
                {filteredMembers.map((m) => {
                  const pct = Math.min(100, Math.round(m.loadRatio * 100))
                  const isBusy = !m.isOverloaded && m.loadRatio >= 0.75
                  const barColor = m.isOverloaded
                    ? 'var(--danger)'
                    : isBusy
                      ? 'var(--warning)'
                      : 'var(--brand)'
                  return (
                    <tr
                      key={m.userid}
                      onClick={() => setSelectedMember(m)}
                      className={`cursor-pointer transition-colors ${
                        m.isOverloaded
                          ? 'bg-[var(--danger-soft)]/35 hover:bg-[var(--danger-soft)]/55'
                          : 'hover:bg-[var(--fill-subtle)]'
                      }`}
                    >
                      <td className="py-3 pl-3 pr-3">
                        <div className="flex items-center gap-2">
                          <UserAvatarChip
                            userid={m.userid}
                            size="md"
                            clickable={false}
                          />
                          {m.isOverloaded ? (
                            <span className="rounded-full bg-[var(--danger-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--danger-text)] whitespace-nowrap shrink-0">
                              {t('statusOverloaded')}
                            </span>
                          ) : isBusy ? (
                            <span className="rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--warning-text)] whitespace-nowrap shrink-0">
                              {t('statusBusy')}
                            </span>
                          ) : (
                            <span className="rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--primary-text)] whitespace-nowrap shrink-0">
                              {t('statusNormal')}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-2 py-3">
                        <div className="flex items-center gap-2">
                          <div className="h-2 w-28 overflow-hidden rounded-full bg-[var(--fill)]">
                            <div
                              className="h-full rounded-full transition-all duration-300"
                              style={{
                                width: `${Math.max(6, pct)}%`,
                                backgroundColor: barColor,
                              }}
                            />
                          </div>
                          <span className="text-[11px] font-semibold tabular-nums text-[var(--text-2)]">
                            {Math.round(m.loadRatio * 100)}%
                          </span>
                        </div>
                      </td>
                      <td className="px-2 py-3 text-right font-semibold tabular-nums text-[var(--text)]">
                        {m.inProgressCount}
                      </td>
                      <td className="px-2 py-3 text-right tabular-nums">
                        <span
                          className={
                            m.overdueCount > 0
                              ? 'font-semibold text-[var(--danger-text)]'
                              : 'text-[var(--text-3)]'
                          }
                        >
                          {m.overdueCount}
                        </span>
                      </td>
                      <td className="px-2 py-3 text-right tabular-nums">
                        <span
                          className={
                            m.highPriorityCount > 0
                              ? 'font-semibold text-[var(--warning-text)]'
                              : 'text-[var(--text-3)]'
                          }
                        >
                          {m.highPriorityCount}
                        </span>
                      </td>
                      <td className="px-2 py-3 text-right font-medium tabular-nums text-[var(--primary-text)]">
                        {m.completedLast7dCount}
                      </td>
                      <td className="py-3 pl-2 pr-3 text-right tabular-nums text-[var(--text-2)]">
                        {m.projectCount}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Suspense fallback={null}>
        <MemberTasksDrawer
          member={selectedMember}
          projectIds={projectIds}
          onClose={() => setSelectedMember(null)}
        />
      </Suspense>
    </div>
  )
}
