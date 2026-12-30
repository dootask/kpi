import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { Search, Target, X } from 'lucide-react'
import { api, ApiError } from '#/lib/api'
import { OPPORTUNITY_STATUS } from '#/lib/types'
import type {
  Customer,
  Opportunity,
  OpportunityStage,
  OpportunityStatus,
} from '#/lib/types'
import { useOpportunityStageOptions } from '#/lib/use-options'
import { formatDate, formatMoney, isOverdue, plainExcerpt } from '#/lib/format'
import { useUsers } from '#/lib/use-users'
import { useDraft } from '#/lib/draft'
import { messageError } from '#/lib/message'
import { linkPendingTasks } from '#/components/detail/task-picker-dialog.tsx'
import type { TaskSelection } from '#/components/detail/task-picker-dialog.tsx'
import { PendingTaskLinks } from '#/components/detail/pending-task-links.tsx'
import { useActivate } from '#/components/keep-alive'
import { useAppShell } from '#/components/app-shell'
import {
  DraftNotice,
  EmptyState,
  ErrorBar,
  ListSkeleton,
} from '#/components/ui/misc'
import { UserChip } from '#/components/ui/user-chip'
import { Pager, DEFAULT_PAGE_SIZE } from '#/components/ui/pager.tsx'
import { ViewToggle } from '#/components/ui/view-toggle.tsx'
import type { ListView } from '#/components/ui/view-toggle.tsx'
import { usePersistentState } from '#/lib/use-persistent'
import { Button } from '#/components/ui/button.tsx'
import { Input } from '#/components/ui/input.tsx'
import { Field } from '#/components/ui/form-field.tsx'
import { DatePicker } from '#/components/ui/date-picker.tsx'
import { Drawer } from '#/components/ui/drawer.tsx'
import { OwnerPicker } from '#/components/ui/owner-picker.tsx'
import { OppStatusBadge, StageBadge, ToneDot } from '#/components/ui/badge.tsx'
import type { Tone } from '#/components/ui/badge.tsx'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#/components/ui/select.tsx'
import { cn } from '#/lib/utils'

export function OpportunitiesView({ active }: { active: boolean }) {
  const { createOpportunityTick } = useAppShell()
  const lastCreateTickRef = useRef(createOpportunityTick)

  const [list, setList] = useState<Array<Opportunity> | null>(null)
  const [customerMap, setCustomerMap] = useState<Map<number, string>>(new Map())
  const [error, setError] = useState<string | null>(null)

  const [total, setTotal] = useState(0)
  const [stage, setStage] = useState<'all' | OpportunityStage>('all')
  const [status, setStatus] = useState<'all' | OpportunityStatus>('all')
  const [search, setSearch] = useState('')
  const [debounced, setDebounced] = useState('')
  const [page, setPage] = usePersistentState('crm.opportunities.page', 1)
  const [pageSize, setPageSize] = usePersistentState(
    'crm.opportunities.pageSize',
    DEFAULT_PAGE_SIZE,
  )
  const [view, setView] = usePersistentState<ListView>(
    'crm.opportunities.view',
    'simple',
  )
  const [createOpen, setCreateOpen] = useState(false)
  const stageOptions = useOpportunityStageOptions()

  // 响应顶栏主 CTA 打开新建商机抽屉
  useEffect(() => {
    if (createOpportunityTick !== lastCreateTickRef.current) {
      lastCreateTickRef.current = createOpportunityTick
      setCreateOpen(true)
    }
  }, [createOpportunityTick])

  // 搜索防抖
  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 300)
    return () => clearTimeout(t)
  }, [search])

  async function reload() {
    setError(null)
    try {
      const params = new URLSearchParams()
      if (stage !== 'all') params.set('stage', stage)
      if (status !== 'all') params.set('status', status)
      if (debounced) params.set('search', debounced)
      params.set('page', String(page))
      params.set('pageSize', String(pageSize))
      // 始终带回最近一条跟进，「详细」视图直接渲染，切换无需重新请求。
      params.set('detail', '1')
      const res = await api<{ items: Array<Opportunity>; total: number }>(
        `/opportunities?${params.toString()}`,
      )
      setList(res.items)
      setTotal(res.total)
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '加载失败')
      setList([])
      setTotal(0)
    }
  }

  async function loadCustomers() {
    try {
      const cs = await api<{ items: Array<Customer>; total: number }>(
        '/customers',
      )
      setCustomerMap(new Map(cs.items.map((c) => [c.id, c.name])))
    } catch {
      /* 客户名解析失败时回退占位 */
    }
  }

  // 初次挂载 + 筛选 / 页码变化时加载
  useEffect(() => {
    reload()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, status, debounced, page, pageSize])

  // 客户列表只需拉一次
  useEffect(() => {
    loadCustomers()
  }, [])

  // 切回本视图时后台刷新
  useActivate(active, () => {
    reload()
    loadCustomers()
  })

  // 筛选 / 每页条数变化回到第 1 页（在事件里重置，避免与查询 effect 级联）。
  function changeStage(v: 'all' | OpportunityStage) {
    setStage(v)
    setPage(1)
  }
  function changeStatus(v: 'all' | OpportunityStatus) {
    setStatus(v)
    setPage(1)
  }
  function changeSearch(v: string) {
    setSearch(v)
    setPage(1)
  }
  function changePageSize(n: number) {
    setPageSize(n)
    setPage(1)
  }

  const ownerIds = useMemo(
    () => (list ? list.map((o) => o.owner_id) : []),
    [list],
  )
  const userOf = useUsers(ownerIds)

  function customerName(id: number): string {
    return customerMap.get(id) ?? `客户#${id}`
  }

  const hasFilters = stage !== 'all' || status !== 'all' || Boolean(search)

  return (
    <div className="space-y-3">
      {/* 筛选与搜索栏 */}
      <div className="flex flex-col gap-2.5 rounded-2xl bg-[var(--block)] p-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { value: 'all', label: '全部状态' },
              ...(
                Object.keys(OPPORTUNITY_STATUS) as Array<OpportunityStatus>
              ).map((k) => ({ value: k, label: OPPORTUNITY_STATUS[k] })),
            ] as const
          ).map((item) => {
            const activePill = status === item.value
            return (
              <button
                key={item.value}
                type="button"
                onClick={() => changeStatus(item.value)}
                className={cn(
                  'inline-flex h-8 shrink-0 items-center justify-center rounded-full px-3 text-xs font-medium whitespace-nowrap transition-colors',
                  activePill
                    ? 'bg-[var(--brand)] text-white'
                    : 'bg-[var(--fill)] text-[var(--text-2)] hover:bg-[var(--fill-hover)]',
                )}
              >
                {item.label}
              </button>
            )
          })}

          <Select value={stage} onValueChange={(v) => changeStage(v)}>
            <SelectTrigger size="sm" className="h-8 w-36 rounded-full text-xs">
              <SelectValue placeholder="阶段" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部阶段</SelectItem>
              {stageOptions.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  <ToneDot tone={o.tone as Tone} />
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
          <div className="relative min-w-0 flex-1 sm:w-56 sm:flex-none">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-3)]" />
            <Input
              value={search}
              onChange={(e) => changeSearch(e.target.value)}
              placeholder="搜索商机标题…"
              className="h-8 rounded-full pl-8 pr-7 text-xs"
            />
            {search && (
              <button
                type="button"
                aria-label="清除搜索"
                onClick={() => changeSearch('')}
                className="absolute top-1/2 right-2 inline-flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full text-[var(--text-3)] hover:bg-[var(--fill-hover)] hover:text-foreground"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
          <ViewToggle value={view} onChange={setView} />
        </div>
      </div>

      {error && <ErrorBar message={error} />}

      {list === null ? (
        <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
          <ListSkeleton divided />
        </div>
      ) : list.length === 0 ? (
        <EmptyState
          icon={<Target className="h-10 w-10 text-[var(--text-4)]" />}
          title="暂无商机"
          hint={
            hasFilters
              ? '调整筛选条件或清空搜索关键词'
              : '点击右上角「新建商机」开始跟进'
          }
          action={
            hasFilters ? (
              <Button
                variant="outline"
                size="sm"
                className="rounded-full"
                onClick={() => {
                  setStage('all')
                  setStatus('all')
                  setSearch('')
                  setPage(1)
                }}
              >
                重置筛选
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          {/* 桌面端无边框表格卡片：外层 overflow-hidden，内部行无多余 rounded-* */}
          <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
            <div className="overflow-x-auto">
              <div className="min-w-[740px]">
                <div className="grid grid-cols-[minmax(190px,2fr)_104px_86px_112px_120px_116px] items-center gap-3 border-b border-[var(--separator)] px-5 py-2.5 text-xs font-medium text-[var(--text-3)] whitespace-nowrap">
                  <span>商机 / 客户</span>
                  <span>阶段</span>
                  <span>状态</span>
                  <span className="text-right">金额</span>
                  <span>负责人</span>
                  <span>下次跟进</span>
                </div>
                <ul className="divide-y divide-[var(--separator)]">
                  {list.map((o) => {
                    const overdue = isOverdue(o.next_follow_at)
                    return (
                      <li key={o.id}>
                        <Link
                          to="/opportunities/$id"
                          params={{ id: String(o.id) }}
                          className="block px-5 py-3.5 transition-colors outline-none hover:bg-[var(--fill-subtle)] focus-visible:bg-[var(--fill)]"
                        >
                          <div className="grid grid-cols-[minmax(190px,2fr)_104px_86px_112px_120px_116px] items-center gap-3">
                            <div className="min-w-0">
                              <p className="truncate text-[14px] font-semibold text-foreground">
                                {o.title}
                              </p>
                              <p className="mt-0.5 truncate text-xs text-[var(--text-3)]">
                                {customerName(o.customer_id)}
                              </p>
                            </div>
                            <div>
                              <StageBadge stage={o.stage} />
                            </div>
                            <div>
                              <OppStatusBadge status={o.status} />
                            </div>
                            <div className="text-right text-sm font-medium whitespace-nowrap tabular-nums text-foreground">
                              {formatMoney(o.amount)}
                            </div>
                            <div className="min-w-0">
                              <UserChip
                                user={userOf(o.owner_id)}
                                className="text-xs text-[var(--text-2)]"
                              />
                            </div>
                            <div
                              className={cn(
                                'text-xs whitespace-nowrap tabular-nums',
                                overdue
                                  ? 'font-medium text-[var(--danger-text)]'
                                  : 'text-[var(--text-2)]',
                              )}
                            >
                              {formatDate(o.next_follow_at)}
                            </div>
                          </div>
                          {view === 'detailed' && (
                            <p className="mt-2 truncate rounded-lg bg-[var(--fill-subtle)] px-2.5 py-1.5 text-xs text-[var(--text-2)]">
                              {o.last_follow_content
                                ? `最近跟进：${plainExcerpt(o.last_follow_content)}（${formatDate(o.last_follow_at ?? null)}）`
                                : '最近跟进：暂无'}
                            </p>
                          )}
                        </Link>
                      </li>
                    )
                  })}
                </ul>
              </div>
            </div>
          </div>

          {/* 移动端色块卡片列表（<768px，零横向溢出） */}
          <div className="space-y-2.5 md:hidden">
            {list.map((o) => {
              const overdue = isOverdue(o.next_follow_at)
              return (
                <Link
                  key={o.id}
                  to="/opportunities/$id"
                  params={{ id: String(o.id) }}
                  className="block space-y-2 rounded-2xl bg-[var(--block)] p-4 transition-opacity active:opacity-90"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[15px] font-semibold text-foreground">
                        {o.title}
                      </p>
                      <p className="mt-0.5 truncate text-xs text-[var(--text-3)]">
                        {customerName(o.customer_id)}
                      </p>
                    </div>
                    <span className="shrink-0 text-sm font-semibold tabular-nums text-foreground">
                      {formatMoney(o.amount)}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <StageBadge stage={o.stage} />
                    <OppStatusBadge status={o.status} />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-xs text-[var(--text-3)]">
                    <UserChip
                      user={userOf(o.owner_id)}
                      className="text-xs text-[var(--text-2)]"
                    />
                    <span
                      className={cn(
                        'tabular-nums',
                        overdue
                          ? 'font-medium text-[var(--danger-text)]'
                          : 'text-[var(--text-3)]',
                      )}
                    >
                      下次跟进：{formatDate(o.next_follow_at)}
                    </span>
                  </div>

                  {view === 'detailed' && (
                    <p className="truncate rounded-xl bg-[var(--fill-subtle)] px-2.5 py-1.5 text-xs text-[var(--text-2)]">
                      {o.last_follow_content
                        ? `最近跟进：${plainExcerpt(o.last_follow_content)}（${formatDate(o.last_follow_at ?? null)}）`
                        : '最近跟进：暂无'}
                    </p>
                  )}
                </Link>
              )
            })}
          </div>

          <Pager
            total={total}
            page={page}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={changePageSize}
          />
        </>
      )}

      <NewOpportunityDrawer
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={() => {
          setCreateOpen(false)
          reload()
        }}
      />
    </div>
  )
}

/* ---------- 新建商机右侧抽屉 ---------- */

interface OpportunityForm {
  customerId: string
  title: string
  stage: OpportunityStage
  amount: string
  expectedCloseAt?: string
  nextFollowAt?: string
  /** null = 默认当前用户 */
  ownerId: number | null
  pendingTasks: Array<TaskSelection>
}

function NewOpportunityDrawer({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  onCreated: () => void
}) {
  const stageOptions = useOpportunityStageOptions()
  const pristine: OpportunityForm = {
    customerId: '',
    title: '',
    stage: stageOptions[0]?.value ?? 'initial',
    amount: '',
    ownerId: null,
    pendingTasks: [],
  }
  const [customers, setCustomers] = useState<Array<Customer>>([])
  const [form, setForm] = useState(pristine)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const patch = (part: Partial<OpportunityForm>) =>
    setForm((f) => ({ ...f, ...part }))
  const { customerId, title, stage, amount, ownerId } = form

  // 仅在打开时重置并拉取客户列表，关闭退场动画期间绝不清空状态
  useEffect(() => {
    if (!open) return
    setForm(pristine)
    setError(null)
    setBusy(false)
    api<{ items: Array<Customer>; total: number }>('/customers')
      .then((res) => setCustomers(res.items))
      .catch(() => setCustomers([]))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const draft = useDraft(
    open ? 'opportunity:new' : null,
    form,
    pristine,
    (saved) => setForm({ ...pristine, ...saved }),
  )

  async function submit() {
    if (!customerId) {
      setError('请选择所属客户')
      return
    }
    if (!title.trim()) {
      setError('请填写商机标题')
      return
    }
    const amountNum = amount.trim() === '' ? undefined : Number(amount)
    if (amountNum !== undefined && !Number.isFinite(amountNum)) {
      setError('金额必须是数字')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const opp = await api<Opportunity>('/opportunities', {
        method: 'POST',
        json: {
          customer_id: Number(customerId),
          title: title.trim(),
          stage,
          amount: amountNum,
          expected_close_at: form.expectedCloseAt,
          next_follow_at: form.nextFollowAt,
          owner_id: ownerId && ownerId > 0 ? ownerId : undefined,
        },
      })
      draft.discard()
      const failed = await linkPendingTasks(
        'opportunity',
        opp.id,
        form.pendingTasks,
      )
      if (failed.length)
        messageError(
          `商机已创建，但 ${failed.length} 个任务关联失败：${failed[0]}`,
        )
      onCreated()
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '创建失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title="新建商机"
      sizeClassName="md:max-w-lg"
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            className="rounded-full px-4"
            disabled={busy}
            onClick={() => onOpenChange(false)}
          >
            取消
          </Button>
          <Button
            type="button"
            className="rounded-full px-5"
            onClick={submit}
            disabled={busy}
          >
            {busy ? '创建中…' : '创建商机'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {draft.restored && <DraftNotice onClear={() => setForm(pristine)} />}

        <Field label="所属客户 *">
          <Select
            value={customerId}
            onValueChange={(v) => patch({ customerId: v })}
          >
            <SelectTrigger className="w-full">
              <SelectValue placeholder="请选择客户" />
            </SelectTrigger>
            <SelectContent>
              {customers.map((c) => (
                <SelectItem key={c.id} value={String(c.id)}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>

        <Field label="标题 *">
          <Input
            value={title}
            onChange={(e) => patch({ title: e.target.value })}
            placeholder="请输入商机标题"
          />
        </Field>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="阶段">
            <Select value={stage} onValueChange={(v) => patch({ stage: v })}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {stageOptions.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    <ToneDot tone={o.tone as Tone} />
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="金额">
            <Input
              type="number"
              value={amount}
              onChange={(e) => patch({ amount: e.target.value })}
              placeholder="0"
            />
          </Field>
        </div>

        <Field label="负责人">
          <OwnerPicker
            value={ownerId}
            onChange={(next) => patch({ ownerId: next })}
            allowDefault
          />
        </Field>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="预计成交时间">
            <DatePicker
              value={form.expectedCloseAt}
              onChange={(v) => patch({ expectedCloseAt: v })}
              placeholder="预计成交时间"
            />
          </Field>
          <Field label="下次跟进时间">
            <DatePicker
              value={form.nextFollowAt}
              onChange={(v) => patch({ nextFollowAt: v })}
              placeholder="下次跟进时间"
            />
          </Field>
        </div>

        <Field label="关联任务（可选）">
          <PendingTaskLinks
            value={form.pendingTasks}
            onChange={(v) => patch({ pendingTasks: v })}
            defaultName={title.trim() || undefined}
          />
        </Field>

        {error && (
          <p className="text-sm text-[var(--danger-text)]">{error}</p>
        )}
      </div>
    </Drawer>
  )
}
