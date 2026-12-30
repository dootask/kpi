import { useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import {
  AlarmClock,
  Briefcase,
  ChevronRight,
  Clock,
  Target,
  Trophy,
  Users,
  Wallet,
} from 'lucide-react'
import { useActivate } from '#/components/keep-alive'
import { useAppShell } from '#/components/app-shell'
import { ToneBadge } from '#/components/ui/badge.tsx'
import {
  Bone,
  ErrorBar,
  Loading,
} from '#/components/ui/misc.tsx'
import { ApiError, api } from '#/lib/api'
import { useDooTask } from '#/lib/dootask'
import { useUsers } from '#/lib/use-users'
import { formatDate, formatMoney } from '#/lib/format'
import { UserChip } from '#/components/ui/user-chip'
import { cn } from '#/lib/utils'

interface FollowUpItem {
  kind: 'customer' | 'opportunity'
  id: number
  title: string
  subtitle: string | null
  owner_id: number
  status: string
  next_follow_at: string
  overdue: number
  customer_id: number
}

interface DashboardStats {
  customers: number
  open_opportunities: number
  won: number
  open_amount: number
  overdue_follow: number
}

interface FollowUpsResponse {
  items: Array<FollowUpItem>
  overdue: number
  stats: DashboardStats
}

/** 加载骨架：五格统计 + 待跟进列表 */
function DashboardSkeleton() {
  return (
    <Loading className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="space-y-2.5 rounded-2xl bg-[var(--block)] p-4">
            <Bone className="h-3.5 w-16 rounded-md" />
            <Bone className="h-7 w-20 rounded-md" />
          </div>
        ))}
      </div>
      <div className="space-y-3 rounded-2xl bg-[var(--block)] p-5">
        <Bone className="h-5 w-24 rounded-md" />
        <div className="divide-y divide-[var(--separator)]">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="flex items-center gap-3 py-3">
              <Bone className="size-8 shrink-0 rounded-xl" />
              <div className="flex-1 space-y-1.5">
                <Bone className="h-4 w-40 max-w-2/3 rounded-md" />
                <Bone className="h-3 w-56 max-w-full rounded-md" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </Loading>
  )
}

type StatTone = 'info' | 'violet' | 'amber' | 'green' | 'danger' | 'neutral'

const statIconTone: Record<StatTone, string> = {
  info: 'bg-[var(--info-soft)] text-[var(--info-text)]',
  violet: 'bg-[var(--violet-soft)] text-[var(--violet-text)]',
  amber: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
  green: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
  danger: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
  neutral: 'bg-[var(--fill)] text-[var(--text-3)]',
}

function StatCard({
  label,
  value,
  icon: Icon,
  tone,
  emphasize = false,
  className,
}: {
  label: string
  value: React.ReactNode
  icon: React.ComponentType<{ className?: string }>
  tone: StatTone
  emphasize?: boolean
  className?: string
}) {
  return (
    <div
      className={cn(
        'flex items-start justify-between gap-2.5 rounded-2xl bg-[var(--block)] p-4',
        className,
      )}
    >
      <div className="min-w-0">
        <p className="truncate text-xs font-medium text-[var(--text-3)]">
          {label}
        </p>
        <p
          className={cn(
            'mt-1.5 truncate text-xl leading-tight font-bold tracking-tight tabular-nums sm:text-[22px]',
            emphasize ? 'text-[var(--danger-text)]' : 'text-foreground',
          )}
        >
          {value}
        </p>
      </div>
      <span
        className={cn(
          'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl',
          statIconTone[tone],
        )}
      >
        <Icon className="h-4 w-4" />
      </span>
    </div>
  )
}

export function DashboardView({ active }: { active: boolean }) {
  const dootask = useDooTask()
  const { setOverdueCount } = useAppShell()
  const [data, setData] = useState<FollowUpsResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  async function reload() {
    setLoading(true)
    setError(null)
    try {
      const res = await api<FollowUpsResponse>('/my/follow-ups')
      setData(res)
      setOverdueCount(res.overdue ?? 0)
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '加载失败')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    reload()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useActivate(active, reload)

  const nickname =
    dootask.status === 'ready' ? dootask.user?.nickname : undefined
  const greeting = nickname ? `你好，${nickname}` : '客户跟进概览'

  const stats = data?.stats
  const items = data?.items ?? []
  const userOf = useUsers(items.map((item) => item.owner_id))

  return (
    <div className="space-y-4">
      {error ? (
        <ErrorBar message={error} />
      ) : loading && !data ? (
        <DashboardSkeleton />
      ) : (
        <>
          {stats && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              <StatCard
                label="客户数"
                value={stats.customers}
                icon={Users}
                tone="info"
              />
              <StatCard
                label="进行中商机"
                value={stats.open_opportunities}
                icon={Briefcase}
                tone="violet"
              />
              <StatCard
                label="进行中金额"
                value={formatMoney(stats.open_amount)}
                icon={Wallet}
                tone="amber"
                className="col-span-2 sm:col-span-1"
              />
              <StatCard
                label="赢单数"
                value={stats.won}
                icon={Trophy}
                tone="green"
              />
              <StatCard
                label="过期待跟进"
                value={stats.overdue_follow}
                icon={AlarmClock}
                tone={stats.overdue_follow > 0 ? 'danger' : 'neutral'}
                emphasize={stats.overdue_follow > 0}
              />
            </div>
          )}

          <section className="overflow-hidden rounded-2xl bg-[var(--block)]">
            <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4">
              <div className="flex items-center gap-2">
                <h2 className="text-[15px] font-semibold text-foreground">
                  待跟进
                </h2>
                <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--fill)] px-1.5 text-[11px] font-semibold leading-none tabular-nums text-[var(--text-2)]">
                  <span>{items.length}</span>
                </span>
                {data && data.overdue > 0 && (
                  <span className="inline-flex h-5 items-center gap-1 rounded-full bg-[var(--danger-soft)] px-2 text-[11px] font-semibold text-[var(--danger-text)]">
                    <span>已过期</span>
                    <span className="tabular-nums">{data.overdue}</span>
                  </span>
                )}
              </div>
              <span className="text-xs text-[var(--text-3)]">{greeting}</span>
            </div>

            {items.length === 0 ? (
              <div className="border-t border-[var(--separator)] px-5 py-12 text-center">
                <Clock className="mx-auto h-9 w-9 text-[var(--text-4)]" />
                <p className="mt-2.5 text-sm font-medium text-[var(--text-2)]">
                  暂无待跟进
                </p>
                <p className="mt-1 text-xs text-[var(--text-3)]">
                  去客户或商机里记录下次跟进时间
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-[var(--separator)] border-t border-[var(--separator)]">
                {items.map((item) => {
                  const isCustomer = item.kind === 'customer'
                  const Icon = isCustomer ? Users : Target
                  const overdue = item.overdue === 1
                  return (
                    <li key={`${item.kind}-${item.id}`}>
                      <Link
                        to={
                          isCustomer ? '/customers/$id' : '/opportunities/$id'
                        }
                        params={{ id: String(item.id) }}
                        className="flex items-center gap-3 px-5 py-3.5 transition-colors outline-none hover:bg-[var(--fill-subtle)] focus-visible:bg-[var(--fill)]"
                      >
                        <span
                          className={cn(
                            'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl',
                            isCustomer
                              ? 'bg-[var(--info-soft)] text-[var(--info-text)]'
                              : 'bg-[var(--violet-soft)] text-[var(--violet-text)]',
                          )}
                        >
                          <Icon className="h-4 w-4" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <p className="truncate text-sm font-medium text-foreground">
                              {item.title}
                            </p>
                            <span className="hidden shrink-0 rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] text-[var(--text-3)] sm:inline-flex">
                              {isCustomer ? '客户' : '商机'}
                            </span>
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-[var(--text-3)]">
                            {item.subtitle && (
                              <span className="truncate">{item.subtitle}</span>
                            )}
                            <UserChip
                              user={userOf(item.owner_id)}
                              className="text-xs text-[var(--text-2)]"
                            />
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <span
                            className={cn(
                              'text-xs tabular-nums',
                              overdue
                                ? 'font-medium text-[var(--danger-text)]'
                                : 'text-[var(--text-3)]',
                            )}
                          >
                            {formatDate(item.next_follow_at)}
                          </span>
                          {overdue && <ToneBadge tone="red">已过期</ToneBadge>}
                          <ChevronRight className="hidden h-4 w-4 text-[var(--text-4)] sm:block" />
                        </div>
                      </Link>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  )
}
