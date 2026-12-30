import { useState } from 'react'
import {
  BarChart3,
  Building2,
  ChevronDown,
  ChevronRight,
  GitFork,
  RotateCcw,
  Users,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { EmployeeStatusBadge } from '@/components/StatusBadges'
import { UserAvatar } from '@/components/UserAvatar'
import { useLocale } from '@/lib/i18n'
import type { OrgTreeNode, OrgTreeResponse } from '@/lib/types'

function OrgNodeBranch({
  node,
  collapsedIds,
  onToggleCollapse,
  onSelectEmployee,
}: {
  node: OrgTreeNode
  collapsedIds: Set<string>
  onToggleCollapse: (id: string) => void
  onSelectEmployee: (id: string) => void
}) {
  const { t } = useLocale()
  const hasChildren = node.children.length > 0
  const collapsed = collapsedIds.has(node.id)

  return (
    <div className="flex flex-col items-center">
      {/* Employee Card */}
      <div className="relative flex w-[212px] flex-col rounded-2xl bg-[var(--block)] p-3.5 text-left rs-card-hover">
        <button
          type="button"
          onClick={() => onSelectEmployee(node.id)}
          className="flex w-full items-start gap-2.5 text-left"
        >
          <UserAvatar
            name={node.name}
            avatar={node.avatar}
            userid={node.userid}
            size="md"
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-xs font-semibold text-[var(--text)]">
                {node.name}
              </span>
              {node.jobLevel && (
                <span className="shrink-0 rounded bg-[var(--fill)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-2)]">
                  {node.jobLevel}
                </span>
              )}
            </div>
            <div className="mt-0.5 truncate text-[11px] text-[var(--text-2)]">
              {node.position || '-'}
            </div>
            <div className="mt-1 flex items-center gap-1.5">
              <span className="truncate text-[10px] text-[var(--text-3)]">
                {node.departmentName || '-'}
              </span>
              {node.status !== 'active' && (
                <EmployeeStatusBadge status={node.status} />
              )}
            </div>
          </div>
        </button>

        {hasChildren && (
          <div className="mt-2.5 flex items-center justify-between border-t border-[var(--separator)] pt-2">
            <span className="text-[10px] tabular-nums text-[var(--text-3)]">
              {t('orgDirectReports', { count: node.directReportsCount })} ·{' '}
              {t('orgTotalTeam', { count: node.totalSubordinatesCount })}
            </span>
            <button
              type="button"
              onClick={() => onToggleCollapse(node.id)}
              className="inline-flex h-5 items-center gap-0.5 rounded-full bg-[var(--primary-soft)] px-2 text-[10px] font-semibold text-[var(--primary-text)] transition-colors hover:bg-[var(--primary-soft-hover)]"
              aria-expanded={!collapsed}
            >
              {collapsed ? (
                <ChevronRight className="h-3 w-3" />
              ) : (
                <ChevronDown className="h-3 w-3" />
              )}
              <span className="tabular-nums">{node.children.length}</span>
            </button>
          </div>
        )}
      </div>

      {/* Connector lines + Children */}
      {hasChildren && !collapsed && (
        <div className="flex flex-col items-center">
          <div className="h-5 w-px bg-[var(--fill-strong)]" />
          <div className="relative flex items-start gap-5 pt-5">
            {node.children.length > 1 && (
              <div
                className="pointer-events-none absolute top-0 right-[106px] left-[106px] h-px bg-[var(--fill-strong)]"
              />
            )}
            {node.children.map((child) => (
              <div key={child.id} className="relative flex flex-col items-center">
                <div className="absolute -top-5 h-5 w-px bg-[var(--fill-strong)]" />
                <OrgNodeBranch
                  node={child}
                  collapsedIds={collapsedIds}
                  onToggleCollapse={onToggleCollapse}
                  onSelectEmployee={onSelectEmployee}
                />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function collectAllParentIds(nodes: Array<OrgTreeNode>): Array<string> {
  const out: Array<string> = []
  function walk(list: Array<OrgTreeNode>) {
    for (const n of list) {
      if (n.children.length > 0) {
        out.push(n.id)
        walk(n.children)
      }
    }
  }
  walk(nodes)
  return out
}

export function OrgChartTab({
  data,
  onSelectEmployee,
}: {
  data: OrgTreeResponse | null
  onSelectEmployee: (empId: string) => void
}) {
  const { t } = useLocale()
  const [mode, setMode] = useState<'reporting' | 'department'>('reporting')
  const [zoom, setZoom] = useState(1)
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set())
  const [collapsedDepts, setCollapsedDepts] = useState<Set<string>>(
    () => new Set(),
  )

  if (!data) {
    return (
      <div className="rounded-2xl bg-[var(--block)] p-10 text-center text-xs text-[var(--text-3)]">
        {t('noData')}
      </div>
    )
  }

  const { reportingTree, departmentTree, analytics } = data

  const toggleNode = (id: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const toggleDept = (name: string) => {
    setCollapsedDepts((prev) => {
      const next = new Set(prev)
      if (next.has(name)) next.delete(name)
      else next.add(name)
      return next
    })
  }

  const maxDept = Math.max(
    1,
    ...analytics.departmentBreakdown.map((d) => d.count),
  )
  const maxTenure = Math.max(
    1,
    ...analytics.tenureBreakdown.map((d) => d.count),
  )
  const maxEdu = Math.max(
    1,
    ...analytics.educationBreakdown.map((d) => d.count),
  )
  const maxType = Math.max(
    1,
    ...analytics.employmentTypeBreakdown.map((d) => d.count),
  )

  const tenureLabel = (bucket: string) => {
    const map: Record<string, string> = {
      lt1: t('tenureLt1'),
      '1_3': t('tenure1_3'),
      '3_5': t('tenure3_5'),
      '5plus': t('tenure5Plus'),
    }
    return map[bucket] ?? bucket
  }

  const eduLabel = (edu: string) => {
    const map: Record<string, string> = {
      doctor: t('eduDoctor'),
      master: t('eduMaster'),
      bachelor: t('eduBachelor'),
      college: t('eduCollege'),
      high_school: t('eduHighSchool'),
      other: t('eduOther'),
    }
    return map[edu] ?? edu
  }

  const empTypeLabel = (et: string) => {
    const map: Record<string, string> = {
      full_time: t('empFullTime'),
      probation: t('empProbation'),
      intern: t('empIntern'),
      part_time: t('empPartTime'),
      outsource: t('empOutsource'),
    }
    return map[et] ?? et
  }

  return (
    <div className="space-y-4">
      {/* Toolbar: Mode Switch + Zoom / Collapse Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5 select-none">
            <button
              type="button"
              onClick={() => setMode('reporting')}
              className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium transition-colors ${
                mode === 'reporting'
                  ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
            >
              <GitFork className="h-3.5 w-3.5" />
              <span className="leading-none">{t('orgReportingTree')}</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('department')}
              className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium transition-colors ${
                mode === 'department'
                  ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
            >
              <Building2 className="h-3.5 w-3.5" />
              <span className="leading-none">{t('orgDepartmentTree')}</span>
            </button>
          </div>
          <span className="hidden text-xs text-[var(--text-3)] sm:inline">
            {t('orgClickHint')}
          </span>
        </div>

        {mode === 'reporting' && (
          <div className="flex flex-wrap items-center gap-1.5 select-none">
            <button
              type="button"
              onClick={() => setCollapsedIds(new Set())}
              className="inline-flex h-8 items-center rounded-lg bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--text-2)] rs-hover-block hover:text-[var(--text)]"
            >
              {t('orgExpandAll')}
            </button>
            <button
              type="button"
              onClick={() =>
                setCollapsedIds(new Set(collectAllParentIds(reportingTree)))
              }
              className="inline-flex h-8 items-center rounded-lg bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--text-2)] rs-hover-block hover:text-[var(--text)]"
            >
              {t('orgCollapseAll')}
            </button>
            <div className="inline-flex h-8 items-center gap-0.5 rounded-lg bg-[var(--block)] px-1">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.6, +(z - 0.1).toFixed(2)))}
                className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--text-2)] rs-hover-fill hover:text-[var(--text)]"
                aria-label="Zoom out"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <span className="w-10 text-center text-[11px] font-medium tabular-nums text-[var(--text-2)]">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(1.3, +(z + 0.1).toFixed(2)))}
                className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--text-2)] rs-hover-fill hover:text-[var(--text)]"
                aria-label="Zoom in"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setZoom(1)}
                className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--text-2)] rs-hover-fill hover:text-[var(--text)]"
                title={t('orgZoomReset')}
                aria-label={t('orgZoomReset')}
              >
                <RotateCcw className="h-3 w-3" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Tree Canvas */}
      {mode === 'reporting' ? (
        <div className="min-w-0 overflow-x-auto rounded-2xl bg-[var(--block-2)] p-6">
          <div
            className="inline-flex min-w-full origin-top-left items-start justify-center gap-8 transition-transform duration-150"
            style={{
              transform: `scale(${zoom})`,
              transformOrigin: 'top center',
            }}
          >
            {reportingTree.length === 0 ? (
              <div className="py-10 text-xs text-[var(--text-3)]">
                {t('noData')}
              </div>
            ) : (
              reportingTree.map((root) => (
                <OrgNodeBranch
                  key={root.id}
                  node={root}
                  collapsedIds={collapsedIds}
                  onToggleCollapse={toggleNode}
                  onSelectEmployee={onSelectEmployee}
                />
              ))
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {departmentTree.map((dept) => {
            const isCollapsed = collapsedDepts.has(dept.name)
            return (
              <div
                key={dept.name}
                className="overflow-hidden rounded-2xl bg-[var(--block)]"
              >
                <button
                  type="button"
                  onClick={() => toggleDept(dept.name)}
                  className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left transition-colors rs-hover-block"
                  aria-expanded={!isCollapsed}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    {isCollapsed ? (
                      <ChevronRight className="h-4 w-4 shrink-0 text-[var(--text-3)]" />
                    ) : (
                      <ChevronDown className="h-4 w-4 shrink-0 text-[var(--text-3)]" />
                    )}
                    <span className="truncate text-sm font-semibold text-[var(--text)]">
                      {dept.name}
                    </span>
                  </div>
                  <span className="inline-flex h-[20px] min-w-[20px] shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] px-2 text-[11px] font-semibold leading-none tabular-nums text-[var(--primary-text)]">
                    <span>{t('orgMembersCount', { count: dept.count })}</span>
                  </span>
                </button>
                {!isCollapsed && (
                  <ul className="divide-y divide-[var(--separator)] border-t border-[var(--separator)]">
                    {dept.members.map((m) => (
                      <li key={m.id}>
                        <button
                          type="button"
                          onClick={() => onSelectEmployee(m.id)}
                          className="flex w-full items-center justify-between gap-2.5 px-4 py-2.5 text-left transition-colors rs-hover-block"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <UserAvatar
                              name={m.name}
                              avatar={m.avatar}
                              userid={m.userid}
                              size="sm"
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="truncate text-xs font-semibold text-[var(--text)]">
                                  {m.name}
                                </span>
                                {m.jobLevel && (
                                  <span className="font-mono text-[10px] text-[var(--text-3)]">
                                    {m.jobLevel}
                                  </span>
                                )}
                              </div>
                              <div className="truncate text-[11px] text-[var(--text-3)]">
                                {m.position || '-'}
                              </div>
                            </div>
                          </div>
                          <EmployeeStatusBadge status={m.status} />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )
          })}
        </div>
      )}

      {/* Workforce Structure Analytics Panel */}
      <section className="space-y-3 pt-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-[var(--primary-text)]" />
            <h3 className="text-sm font-semibold text-[var(--text)]">
              {t('analyticsTitle')}
            </h3>
          </div>
          <div className="flex items-center gap-2 text-xs text-[var(--text-2)]">
            <span className="inline-flex h-6 items-center gap-1 rounded-full bg-[var(--block)] px-2.5 font-medium tabular-nums">
              <Users className="h-3.5 w-3.5 text-[var(--primary-text)]" />
              <span>{t('orgMembersCount', { count: analytics.totalActive })}</span>
            </span>
            <span className="inline-flex h-6 items-center rounded-full bg-[var(--primary-soft)] px-2.5 font-medium tabular-nums text-[var(--primary-text)]">
              {t('analyticsAvgTenure', { years: analytics.avgTenureYears })}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {/* Card 1: Department Headcount Distribution */}
          <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
            <h4 className="text-xs font-semibold text-[var(--text)]">
              {t('analyticsDeptDist')}
            </h4>
            <div className="space-y-2.5">
              {analytics.departmentBreakdown.map((item) => {
                const pct = Math.round((item.count / maxDept) * 100)
                return (
                  <div key={item.name} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="truncate text-[var(--text-2)]">
                        {item.name}
                      </span>
                      <span className="font-semibold tabular-nums text-[var(--text)]">
                        {item.count}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                      <div
                        className="h-full rounded-full bg-[var(--brand)] transition-all duration-300"
                        style={{ width: `${Math.max(8, pct)}%` }}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          {/* Card 2: Tenure Tiers (<1y / 1-3y / 3-5y / 5y+) */}
          <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
            <h4 className="text-xs font-semibold text-[var(--text)]">
              {t('analyticsTenureDist')}
            </h4>
            <div className="space-y-2.5">
              {analytics.tenureBreakdown.map((item) => {
                const pct =
                  analytics.totalActive > 0
                    ? Math.round((item.count / maxTenure) * 100)
                    : 0
                return (
                  <div key={item.bucket} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[var(--text-2)]">
                        {tenureLabel(item.bucket)}
                      </span>
                      <span className="font-semibold tabular-nums text-[var(--text)]">
                        {item.count}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                      <div
                        className="h-full rounded-full bg-[var(--info)] transition-all duration-300"
                        style={{ width: `${item.count > 0 ? Math.max(8, pct) : 0}%` }}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          {/* Card 3: Education Distribution */}
          <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
            <h4 className="text-xs font-semibold text-[var(--text)]">
              {t('analyticsEduDist')}
            </h4>
            <div className="space-y-2.5">
              {analytics.educationBreakdown.map((item) => {
                const pct = Math.round((item.count / maxEdu) * 100)
                return (
                  <div key={item.education} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[var(--text-2)]">
                        {eduLabel(item.education)}
                      </span>
                      <span className="font-semibold tabular-nums text-[var(--text)]">
                        {item.count}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                      <div
                        className="h-full rounded-full bg-[var(--brand)] opacity-85 transition-all duration-300"
                        style={{ width: `${Math.max(8, pct)}%` }}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          {/* Card 4: Employment Type Structure */}
          <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
            <h4 className="text-xs font-semibold text-[var(--text)]">
              {t('analyticsTypeDist')}
            </h4>
            <div className="space-y-2.5">
              {analytics.employmentTypeBreakdown.map((item) => {
                const pct = Math.round((item.count / maxType) * 100)
                return (
                  <div key={item.type} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[var(--text-2)]">
                        {empTypeLabel(item.type)}
                      </span>
                      <span className="font-semibold tabular-nums text-[var(--text)]">
                        {item.count}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                      <div
                        className="h-full rounded-full bg-[var(--warning)] transition-all duration-300"
                        style={{ width: `${Math.max(8, pct)}%` }}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}
