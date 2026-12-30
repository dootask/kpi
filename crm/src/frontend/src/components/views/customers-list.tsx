import { useEffect, useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { Search, Users, X } from 'lucide-react'
import { api, ApiError } from '#/lib/api'
import type { Customer, CustomerStatus } from '#/lib/types'
import { useCustomerStatusOptions } from '#/lib/use-options'
import { formatDate, isOverdue, plainExcerpt } from '#/lib/format'
import { useUsers } from '#/lib/use-users'
import { useDraft } from '#/lib/draft'
import { messageError } from '#/lib/message'
import { linkPendingTasks } from '#/components/detail/task-picker-dialog.tsx'
import type { TaskSelection } from '#/components/detail/task-picker-dialog.tsx'
import { PendingTaskLinks } from '#/components/detail/pending-task-links.tsx'
import { useActivate } from '#/components/keep-alive'
import { useAppShell } from '#/components/app-shell'
import { Button } from '#/components/ui/button.tsx'
import { Input } from '#/components/ui/input.tsx'
import { Textarea } from '#/components/ui/textarea.tsx'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#/components/ui/select.tsx'
import { DatePicker } from '#/components/ui/date-picker.tsx'
import { Drawer } from '#/components/ui/drawer.tsx'
import { OwnerPicker } from '#/components/ui/owner-picker.tsx'
import { Field } from '#/components/ui/form-field.tsx'
import {
  CustomerStatusBadge,
  ToneBadge,
  ToneDot,
} from '#/components/ui/badge.tsx'
import type { Tone } from '#/components/ui/badge.tsx'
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
import { cn } from '#/lib/utils'

function splitTags(tags: string | null): Array<string> {
  if (!tags) return []
  return tags
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean)
}

export function CustomersView({ active }: { active: boolean }) {
  const { createCustomerTick } = useAppShell()
  const lastCreateTickRef = useRef(createCustomerTick)

  const [list, setList] = useState<Array<Customer>>([])
  const [total, setTotal] = useState(0)
  const [statusCounts, setStatusCounts] = useState<Record<string, number>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [debounced, setDebounced] = useState('')
  const [status, setStatus] = useState<string>('all')
  const [page, setPage] = usePersistentState('crm.customers.page', 1)
  const [pageSize, setPageSize] = usePersistentState(
    'crm.customers.pageSize',
    DEFAULT_PAGE_SIZE,
  )
  const [view, setView] = usePersistentState<ListView>(
    'crm.customers.view',
    'simple',
  )
  const [createOpen, setCreateOpen] = useState(false)
  const statusOptions = useCustomerStatusOptions()

  // 响应顶栏主 CTA 按钮打开新建客户抽屉
  useEffect(() => {
    if (createCustomerTick !== lastCreateTickRef.current) {
      lastCreateTickRef.current = createCustomerTick
      setCreateOpen(true)
    }
  }, [createCustomerTick])

  // 最新查询条件 ref，供 reloadList / 保活刷新读取，避免闭包过期。
  const debouncedRef = useRef(debounced)
  debouncedRef.current = debounced
  const statusRef = useRef(status)
  statusRef.current = status
  const pageRef = useRef(page)
  pageRef.current = page
  const pageSizeRef = useRef(pageSize)
  pageSizeRef.current = pageSize

  async function reloadList() {
    setError(null)
    try {
      const params = new URLSearchParams()
      if (debouncedRef.current) params.set('search', debouncedRef.current)
      if (statusRef.current !== 'all') params.set('status', statusRef.current)
      params.set('page', String(pageRef.current))
      params.set('pageSize', String(pageSizeRef.current))
      // 始终带回最近一条跟进，「详细」视图直接渲染，切换无需重新请求。
      params.set('detail', '1')
      // 带回按状态分组的数量，供筛选胶囊显示。
      params.set('counts', '1')
      const res = await api<{
        items: Array<Customer>
        total: number
        statusCounts?: Record<string, number>
      }>(`/customers?${params.toString()}`)
      setList(res.items)
      setTotal(res.total)
      setStatusCounts(res.statusCounts ?? {})
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '加载失败')
    } finally {
      setLoading(false)
    }
  }

  // 搜索输入防抖 250ms。
  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 250)
    return () => clearTimeout(t)
  }, [search])

  // 查询条件或页码变化时加载（含首次挂载）。
  useEffect(() => {
    reloadList()
  }, [debounced, status, page, pageSize])

  // 切回本视图时后台刷新当前页。
  useActivate(active, reloadList)

  // 筛选 / 每页条数变化回到第 1 页（在事件里重置，避免与查询 effect 级联）。
  function changeSearch(v: string) {
    setSearch(v)
    setPage(1)
  }
  function changeStatus(v: string) {
    setStatus(v)
    setPage(1)
  }
  function changePageSize(n: number) {
    setPageSize(n)
    setPage(1)
  }

  const userOf = useUsers(list.map((c) => c.owner_id))
  const allCount = Object.values(statusCounts).reduce((a, b) => a + b, 0)

  return (
    <div className="space-y-3">
      {/* 筛选与搜索栏 */}
      <div className="flex flex-col gap-2.5 rounded-2xl bg-[var(--block)] p-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => changeStatus('all')}
            className={cn(
              'inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-full px-3 text-xs font-medium whitespace-nowrap transition-colors',
              status === 'all'
                ? 'bg-[var(--brand)] text-white'
                : 'bg-[var(--fill)] text-[var(--text-2)] hover:bg-[var(--fill-hover)]',
            )}
          >
            <span>全部</span>
            {allCount > 0 && (
              <span
                className={cn(
                  'inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-none tabular-nums',
                  status === 'all'
                    ? 'bg-white/25 text-white'
                    : 'bg-[var(--block)] text-[var(--text-2)]',
                )}
              >
                <span>{allCount}</span>
              </span>
            )}
          </button>
          {statusOptions.map((o) => {
            const activePill = status === o.value
            const count = statusCounts[o.value] ?? 0
            return (
              <button
                key={o.value}
                type="button"
                onClick={() => changeStatus(o.value)}
                className={cn(
                  'inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-full px-3 text-xs font-medium whitespace-nowrap transition-colors',
                  activePill
                    ? 'bg-[var(--brand)] text-white'
                    : 'bg-[var(--fill)] text-[var(--text-2)] hover:bg-[var(--fill-hover)]',
                )}
              >
                {!activePill && <ToneDot tone={o.tone as Tone} />}
                <span>{o.label}</span>
                {count > 0 && (
                  <span
                    className={cn(
                      'inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-none tabular-nums',
                      activePill
                        ? 'bg-white/25 text-white'
                        : 'bg-[var(--block)] text-[var(--text-2)]',
                    )}
                  >
                    <span>{count}</span>
                  </span>
                )}
              </button>
            )
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
          <div className="relative min-w-0 flex-1 sm:w-56 sm:flex-none">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-3)]" />
            <Input
              value={search}
              onChange={(e) => changeSearch(e.target.value)}
              placeholder="搜索客户名称 / 公司…"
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

      {loading ? (
        <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
          <ListSkeleton divided />
        </div>
      ) : list.length === 0 ? (
        <EmptyState
          icon={<Users className="h-10 w-10 text-[var(--text-4)]" />}
          title="暂无客户"
          hint={
            search || status !== 'all'
              ? '尝试调整筛选条件或清空搜索关键词'
              : '点击右上角「新建客户」开始录入'
          }
          action={
            search || status !== 'all' ? (
              <Button
                variant="outline"
                size="sm"
                className="rounded-full"
                onClick={() => {
                  setSearch('')
                  setStatus('all')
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
              <div className="min-w-[680px]">
                <div className="grid grid-cols-[minmax(180px,2fr)_104px_124px_124px_minmax(100px,1.2fr)] items-center gap-3 border-b border-[var(--separator)] px-5 py-2.5 text-xs font-medium text-[var(--text-3)] whitespace-nowrap">
                  <span>客户 / 公司</span>
                  <span>状态</span>
                  <span>负责人</span>
                  <span>下次跟进</span>
                  <span>标签</span>
                </div>
                <ul className="divide-y divide-[var(--separator)]">
                  {list.map((c) => {
                    const overdue = isOverdue(c.next_follow_at)
                    const tags = splitTags(c.tags)
                    return (
                      <li key={c.id}>
                        <Link
                          to="/customers/$id"
                          params={{ id: String(c.id) }}
                          className="block px-5 py-3.5 transition-colors outline-none hover:bg-[var(--fill-subtle)] focus-visible:bg-[var(--fill)]"
                        >
                          <div className="grid grid-cols-[minmax(180px,2fr)_104px_124px_124px_minmax(100px,1.2fr)] items-center gap-3">
                            <div className="min-w-0">
                              <p className="truncate text-[14px] font-semibold text-foreground">
                                {c.name}
                              </p>
                              {c.company && (
                                <p className="mt-0.5 truncate text-xs text-[var(--text-3)]">
                                  {c.company}
                                </p>
                              )}
                            </div>
                            <div>
                              <CustomerStatusBadge status={c.status} />
                            </div>
                            <div className="min-w-0">
                              <UserChip
                                user={userOf(c.owner_id)}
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
                              {formatDate(c.next_follow_at)}
                            </div>
                            <div className="flex flex-wrap gap-1">
                              {tags.length > 0 ? (
                                tags.map((t) => (
                                  <ToneBadge key={t} tone="violet">
                                    {t}
                                  </ToneBadge>
                                ))
                              ) : (
                                <span className="text-xs text-[var(--text-4)]">
                                  —
                                </span>
                              )}
                            </div>
                          </div>
                          {view === 'detailed' && (
                            <p className="mt-2 truncate rounded-lg bg-[var(--fill-subtle)] px-2.5 py-1.5 text-xs text-[var(--text-2)]">
                              {c.last_follow_content
                                ? `最近跟进：${plainExcerpt(c.last_follow_content)}（${formatDate(c.last_follow_at ?? null)}）`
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
            {list.map((c) => {
              const overdue = isOverdue(c.next_follow_at)
              const tags = splitTags(c.tags)
              return (
                <Link
                  key={c.id}
                  to="/customers/$id"
                  params={{ id: String(c.id) }}
                  className="block space-y-2 rounded-2xl bg-[var(--block)] p-4 transition-opacity active:opacity-90"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[15px] font-semibold text-foreground">
                        {c.name}
                      </p>
                      {c.company && (
                        <p className="mt-0.5 truncate text-xs text-[var(--text-3)]">
                          {c.company}
                        </p>
                      )}
                    </div>
                    <CustomerStatusBadge status={c.status} />
                  </div>

                  {tags.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {tags.map((t) => (
                        <ToneBadge key={t} tone="violet">
                          {t}
                        </ToneBadge>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-xs text-[var(--text-3)]">
                    <UserChip
                      user={userOf(c.owner_id)}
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
                      下次跟进：{formatDate(c.next_follow_at)}
                    </span>
                  </div>

                  {view === 'detailed' && (
                    <p className="truncate rounded-xl bg-[var(--fill-subtle)] px-2.5 py-1.5 text-xs text-[var(--text-2)]">
                      {c.last_follow_content
                        ? `最近跟进：${plainExcerpt(c.last_follow_content)}（${formatDate(c.last_follow_at ?? null)}）`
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

      <CreateCustomerDrawer
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={() => {
          setCreateOpen(false)
          reloadList()
        }}
      />
    </div>
  )
}

interface CustomerForm {
  name: string
  company: string
  status: CustomerStatus
  source: string
  tags: string
  note: string
  /** null = 默认当前用户 */
  ownerId: number | null
  nextFollowAt?: string
  pendingTasks: Array<TaskSelection>
}

function CreateCustomerDrawer({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  onCreated: () => void
}) {
  const statusOptions = useCustomerStatusOptions()
  const pristine: CustomerForm = {
    name: '',
    company: '',
    status: statusOptions[0]?.value ?? 'lead',
    source: '',
    tags: '',
    note: '',
    ownerId: null,
    pendingTasks: [],
  }
  const [form, setForm] = useState(pristine)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const patch = (part: Partial<CustomerForm>) =>
    setForm((f) => ({ ...f, ...part }))
  const { name, company, status, source, tags, note, ownerId } = form

  // 仅在打开时重置，绝不在关闭退场动画期间清空表单导致抖动
  useEffect(() => {
    if (!open) return
    setForm(pristine)
    setError(null)
    setSubmitting(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const draft = useDraft(
    open ? 'customer:new' : null,
    form,
    pristine,
    (saved) => setForm({ ...pristine, ...saved }),
  )

  async function submit() {
    if (!name.trim()) {
      setError('请填写客户名')
      return
    }
    setSubmitting(true)
    setError(null)
    try {
      const customer = await api<Customer>('/customers', {
        method: 'POST',
        json: {
          name: name.trim(),
          company: company.trim() || null,
          status,
          source: source.trim() || null,
          tags: tags.trim() || null,
          note: note.trim() || null,
          // 默认不选 = 不传 owner_id（后端回退当前用户）。
          owner_id: ownerId && ownerId > 0 ? ownerId : undefined,
          next_follow_at: form.nextFollowAt || undefined,
        },
      })
      draft.discard()
      // 客户已建好，逐条补关联任务；个别失败不回滚客户，仅提示。
      const failed = await linkPendingTasks(
        'customer',
        customer.id,
        form.pendingTasks,
      )
      if (failed.length)
        messageError(
          `客户已创建，但 ${failed.length} 个任务关联失败：${failed[0]}`,
        )
      onCreated()
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '创建失败')
      setSubmitting(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title="新建客户"
      sizeClassName="md:max-w-lg"
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            className="rounded-full px-4"
            disabled={submitting}
            onClick={() => onOpenChange(false)}
          >
            取消
          </Button>
          <Button
            type="button"
            className="rounded-full px-5"
            onClick={submit}
            disabled={submitting}
          >
            {submitting ? '提交中…' : '创建客户'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {draft.restored && <DraftNotice onClear={() => setForm(pristine)} />}

        <Field label="客户名 *">
          <Input
            value={name}
            onChange={(e) => patch({ name: e.target.value })}
            placeholder="请输入客户名称"
            autoFocus
          />
        </Field>

        <Field label="公司">
          <Input
            value={company}
            onChange={(e) => patch({ company: e.target.value })}
            placeholder="所属公司或机构"
          />
        </Field>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="状态">
            <Select
              value={status}
              onValueChange={(v) => patch({ status: v })}
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {statusOptions.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    <ToneDot tone={o.tone as Tone} />
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="来源">
            <Input
              value={source}
              onChange={(e) => patch({ source: e.target.value })}
              placeholder="如：官网咨询 / 转介绍"
            />
          </Field>
        </div>

        <Field label="标签（逗号分隔）">
          <Input
            value={tags}
            onChange={(e) => patch({ tags: e.target.value })}
            placeholder="如：VIP, 重点客户"
          />
        </Field>

        <Field label="负责人">
          <OwnerPicker
            value={ownerId}
            onChange={(next) => patch({ ownerId: next })}
            allowDefault
          />
        </Field>

        <Field label="下次跟进时间">
          <DatePicker
            value={form.nextFollowAt}
            onChange={(v) => patch({ nextFollowAt: v })}
            placeholder="选择下次跟进日期"
          />
        </Field>

        <Field label="备注">
          <Textarea
            value={note}
            onChange={(e) => patch({ note: e.target.value })}
            placeholder="补充客户背景、需求或跟进要点…"
          />
        </Field>

        <Field label="关联任务（可选）">
          <PendingTaskLinks
            value={form.pendingTasks}
            onChange={(v) => patch({ pendingTasks: v })}
            defaultName={name.trim() || undefined}
          />
        </Field>

        {error && (
          <p className="text-sm text-[var(--danger-text)]">{error}</p>
        )}
      </div>
    </Drawer>
  )
}
