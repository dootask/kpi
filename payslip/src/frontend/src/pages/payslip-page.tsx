import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  BarChart3,
  BellRing,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  DatabaseBackup,
  Eye,
  EyeOff,
  FileBadge,
  FileSignature,
  FileText,
  History,
  KeyRound,
  LayoutTemplate,
  MessageSquarePlus,
  MessageSquareWarning,
  MoreVertical,
  PenLine,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  ScrollText,
  Search,
  Send,
  Settings2,
  ShieldCheck,
  Trash2,
  Undo2,
  UploadCloud,
  X,
} from 'lucide-react'
import { api, ApiError, getNeedConfirm, setViewPassword } from '#/lib/api'
import { useAppHeader, useDooTaskState } from '#/components/app-shell'
import { alertError, confirm, toastSuccess } from '#/lib/dootask'
import { formatDateTime, formatMoney, formatPeriod } from '#/lib/format'
import type {
  AuthUser,
  Payslip,
  PayslipDispute,
  PayslipPage,
  PayslipStatus,
} from '#/lib/types'
import { evaluateAllBreaches } from '#/lib/stats'
import type { CostBreach } from '#/lib/stats'
import type { CostConfig } from '#/lib/cost'
import { exportPayslipPdf, printPayslip } from '#/lib/exporters'
import { t as tt, useT } from '#/lib/i18n'
import { PayslipFormModal } from '#/components/payslip-form'
import { TemplateManagerModal } from '#/components/template-manager'
import { BatchIssueModal } from '#/components/batch-modal'
import { BatchListModal } from '#/components/batch-list'
import { NotifyTemplateModal } from '#/components/notify-template'
import { RemarkNoteModal } from '#/components/note-modal'
import { UnviewedModal } from '#/components/unviewed-list'
import { NotifyFailedModal } from '#/components/notify-failed'
import { DisputeListModal } from '#/components/dispute-list'
import { DisputeModal } from '#/components/dispute-modal'
import { AuditLogModal } from '#/components/audit-log'
import { BackupModal } from '#/components/backup'
import { HelpModal } from '#/components/help-modal'
import { ScheduledModal } from '#/components/scheduled-list'
import { AckModal } from '#/components/ack-modal'
import { SignatureViewModal } from '#/components/signature-view'
import { ViewPasswordModal } from '#/components/view-password-modal'
import { ViewPasswordGate } from '#/components/view-password-gate'
import { StatsDashboardModal } from '#/components/stats-dashboard'
import { CostSettingsModal } from '#/components/cost-settings'
import { SalaryCertModal } from '#/components/salary-cert'
import { Watermark } from '#/components/watermark'
import { Alert, AlertDescription, AlertTitle } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { Badge } from '#/components/ui/badge'
import { MonthPicker } from '#/components/ui/date-picker'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { EmptyState } from '#/components/ui/misc'
import { MoreActions } from '#/components/more-actions'
import { cn } from '#/lib/utils'

// 列表分页每页条数（B2）。
const PAGE_SIZE = 10

// 状态 → 徽章变体（展示文案在渲染时用 t('status.*') 取，避免模块加载期固定语言）。
const STATUS_VARIANT: Record<
  PayslipStatus,
  'success' | 'muted' | 'outline' | 'secondary'
> = {
  draft: 'outline',
  scheduled: 'secondary',
  issued: 'success',
  revoked: 'muted',
}

// 状态展示文案：复用公共词条 status.*（客户端运行，安全直接用 t）。
function statusLabel(status: PayslipStatus): string {
  return tt(`status.${status}`)
}

function ListSkeleton() {
  return (
    <div className="space-y-3">
      <div className="h-14 animate-pulse rounded-2xl bg-[var(--block)]" />
      {[1, 2, 3].map((i) => (
        <div
          key={i}
          className="h-24 animate-pulse rounded-2xl bg-[var(--block)]"
        />
      ))}
    </div>
  )
}

export function PayslipPage() {
  const { t } = useT()
  const { status, user } = useDooTaskState()
  const setAppHeader = useAppHeader()
  const [me, setMe] = useState<AuthUser | null>(null)
  // allRows：全量数据，喂给「依赖全量」的聚合功能（成本预警横幅 / 看板 / 薪资证明 / 查看密码门）。
  // list：当前筛选 + 分页后的页数据，仅用于卡片列表渲染（B2，避免 50×12 全量平铺）。
  const [allRows, setAllRows] = useState<Array<Payslip> | null>(null)
  const [list, setList] = useState<PayslipPage | null>(null)
  // 列表筛选/分页状态。
  const [filterPeriod, setFilterPeriod] = useState('')
  const [filterStatus, setFilterStatus] = useState<'' | PayslipStatus>('')
  const [searchInput, setSearchInput] = useState('') // 输入框即时值
  const [searchQuery, setSearchQuery] = useState('') // 防抖后真正用于请求的值
  const [page, setPage] = useState(1)
  const [error, setError] = useState<string | null>(null)
  const [showForm, setShowForm] = useState(false)
  const [editing, setEditing] = useState<Payslip | null>(null)
  const [showTemplates, setShowTemplates] = useState(false)
  const [showBatch, setShowBatch] = useState(false)
  const [showBatchList, setShowBatchList] = useState(false)
  const [showNotifyTpl, setShowNotifyTpl] = useState(false)
  const [showUnviewed, setShowUnviewed] = useState(false)
  const [showNotifyFailed, setShowNotifyFailed] = useState(false)
  const [showDisputeList, setShowDisputeList] = useState(false)
  const [showAudit, setShowAudit] = useState(false)
  const [showBackup, setShowBackup] = useState(false)
  const [showHelp, setShowHelp] = useState(false)
  const [showScheduled, setShowScheduled] = useState(false)
  const [showViewPw, setShowViewPw] = useState(false)
  const [showStats, setShowStats] = useState(false)
  const [showCostSettings, setShowCostSettings] = useState(false)
  const [showCert, setShowCert] = useState(false)
  const [showNote, setShowNote] = useState(false)
  const [noteTarget, setNoteTarget] = useState<Payslip | null>(null)
  const [showAck, setShowAck] = useState(false)
  const [ackTarget, setAckTarget] = useState<Payslip | null>(null)
  const [showDispute, setShowDispute] = useState(false)
  const [disputeTarget, setDisputeTarget] = useState<Payslip | null>(null)
  const [showSig, setShowSig] = useState(false)
  const [sigTarget, setSigTarget] = useState<number | null>(null)
  const [breaches, setBreaches] = useState<Array<CostBreach>>([])
  // 未处理(open)异议数，供「异议」按钮角标；非管理员接口 403 → 计 0。
  const [openDisputeCount, setOpenDisputeCount] = useState(0)
  // 全局「员工视角」开关：仅管理员可切；开启后管理员入口与全量数据全部按员工渲染。
  // 仅前端展示层，会话级（刷新即恢复管理员）；后端鉴权与菜单角标推送均不受影响。
  const [asEmployeeGlobal, setAsEmployeeGlobal] = useState(false)
  // 记录上一轮已提示过的超阈值月份，发放后只对「新出现」的超阈值弹一次 modalError。
  const prevBreachKeys = useRef<Set<string>>(new Set())

  // 聚合全量：身份 + 全量工资条（不分页，管理员=全部 / 员工=本人 issued）+ 成本阈值，
  // 供成本预警横幅、看板、薪资证明、查看密码门使用（这些功能本就需要全量数据）。
  const loadAll = useCallback(async () => {
    setError(null)
    try {
      // 先拉身份，再决定是否请求业务接口（无 Token 时 /api/me 返回 userId=0，其余业务接口严格 401）。
      const meRes = await api<AuthUser>('/me')
      setMe(meRes)
      if (meRes.userId <= 0) {
        setAllRows([])
        setList({ items: [], total: 0, page: 1, pageSize: PAGE_SIZE })
        setOpenDisputeCount(0)
        setBreaches([])
        return
      }
      const [full, cost, disputes] = await Promise.all([
        api<PayslipPage>('/payslips'),
        api<CostConfig>('/settings/cost').catch(() => null),
        // 异议角标用：仅管理员有权；非管理员直接跳过，避免控制台 403 噪声。catch 保留作为权限/网络兜底。
        meRes.isAdmin
          ? api<Array<PayslipDispute>>('/disputes?status=open').catch(() => null)
          : Promise.resolve(null),
      ])
      setAllRows(full.items)
      setOpenDisputeCount(disputes?.length ?? 0)
      // 人力成本预警：管理员侧据阈值即时评估（员工拿到的阈值为 null，结果恒为空）。
      const bs = cost ? evaluateAllBreaches(full.items, cost) : []
      setBreaches(bs)
      const keys = new Set(bs.map((b) => b.period))
      const fresh = bs.filter((b) => !prevBreachKeys.current.has(b.period))
      if (meRes.isAdmin && prevBreachKeys.current.size > 0 && fresh.length > 0) {
        // 本次发放/变更后新增的超阈值月份 → 强提示。
        void alertError({
          title: t('index.costBreachTitle'),
          content: fresh
            .map((b) =>
              t('index.costBreachTriggered', { period: formatPeriod(b.period) }),
            )
            .join('；'),
        })
      }
      prevBreachKeys.current = keys
    } catch (e) {
      if (e instanceof ApiError && e.status === 429) {
        setViewPassword(null)
      }
      setError(e instanceof ApiError ? e.message : t('index.loadFailed'))
      setAllRows([])
    }
  }, [t])

  // 列表页：按当前筛选 + 分页拉取一页（DB LIMIT/OFFSET），仅用于卡片渲染。
  const loadList = useCallback(async () => {
    try {
      const params = new URLSearchParams()
      if (filterPeriod) params.set('period', filterPeriod)
      if (filterStatus) params.set('status', filterStatus)
      if (searchQuery) params.set('search', searchQuery)
      params.set('page', String(page))
      params.set('pageSize', String(PAGE_SIZE))
      const res = await api<PayslipPage>(`/payslips?${params.toString()}`)
      setList(res)
    } catch (e) {
      if (e instanceof ApiError && e.status === 429) {
        setViewPassword(null)
      }
      setError(e instanceof ApiError ? e.message : t('index.loadFailed'))
      setList({ items: [], total: 0, page: 1, pageSize: PAGE_SIZE })
    }
  }, [filterPeriod, filterStatus, searchQuery, page, t])

  // 发放/撤回/删除等改动后整体刷新（聚合 + 当前列表页）。
  const reload = useCallback(() => {
    void loadAll()
    void loadList()
  }, [loadAll, loadList])

  // 管理员按钮角标计数（基于全量 allRows，仅统计已发放）：未查看 / 通知失败。
  const unviewedCount = useMemo(
    () =>
      (allRows ?? []).filter((p) => p.status === 'issued' && !p.viewedAt).length,
    [allRows],
  )
  const notifyFailedCount = useMemo(
    () =>
      (allRows ?? []).filter(
        (p) => p.status === 'issued' && p.notifyStatus === 'failed',
      ).length,
    [allRows],
  )
  // 「员工视角」切换按钮上的角标 = 当前用户本人未查看的已发放（与后端 countUnviewedForUser 同口径）。
  const myUnviewedCount = useMemo(
    () =>
      (allRows ?? []).filter(
        (p) =>
          p.userId === me?.userId &&
          p.status === 'issued' &&
          !p.viewedAt,
      ).length,
    [allRows, me?.userId],
  )

  useEffect(() => {
    // 握手完成（微前端 ready 或独立模式）后才带得上身份头，再拉聚合数据。
    if (status === 'ready' || status === 'standalone') void loadAll()
  }, [status, loadAll])

  useEffect(() => {
    // 筛选/分页变化时重拉列表页（首次握手完成且已登录时才请求，避免未登录 401 噪声）。
    if ((status === 'ready' || status === 'standalone') && me && me.userId > 0)
      void loadList()
  }, [status, me, loadList])

  // 搜索输入防抖：停止输入 300ms 后应用，并回到第 1 页。
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearchQuery(searchInput.trim())
      setPage(1)
    }, 300)
    return () => clearTimeout(timer)
  }, [searchInput])

  // 当前页超出范围（如删除后总数减少）→ 收敛到最后一页。
  useEffect(() => {
    if (!list) return
    const totalPages = Math.max(
      1,
      Math.ceil(list.total / (list.pageSize || PAGE_SIZE)),
    )
    if (page > totalPages) setPage(totalPages)
  }, [list, page])

  const openCreate = useCallback(() => {
    setEditing(null)
    setShowForm(true)
  }, [])

  const openEdit = useCallback((p: Payslip) => {
    setEditing(p)
    setShowForm(true)
  }, [])

  // 切换「管理 / 员工」视角：重置分页与管理员独有筛选。
  const switchViewMode = useCallback((nextTab: string) => {
    const nextAsEmp = nextTab === 'employee'
    setPage(1)
    setFilterStatus('')
    setSearchInput('')
    setSearchQuery('')
    setAsEmployeeGlobal(nextAsEmp)
  }, [])

  // 有已发放记录才能开薪资证明
  const hasIssued = useMemo(
    () => (allRows ?? []).some((p) => p.status === 'issued'),
    [allRows],
  )
  const isLocked = useMemo(
    () => (allRows ?? []).some((p) => p.locked),
    [allRows],
  )
  const effectiveAdmin = Boolean(me?.isAdmin && !asEmployeeGlobal)
  const adminAlertCount = notifyFailedCount + openDisputeCount

  // 同步通透顶栏的分段胶囊导航 + 桌面搜索框 + 右侧主操作胶囊按钮
  useEffect(() => {
    if (!me) {
      setAppHeader({})
      return
    }
    const tabs = me.isAdmin
      ? [
          {
            id: 'admin',
            label: t('index.viewAdmin'),
            badge: adminAlertCount > 0 ? adminAlertCount : undefined,
            alert: adminAlertCount > 0,
          },
          {
            id: 'employee',
            label: t('index.viewEmployee'),
            badge: myUnviewedCount > 0 ? myUnviewedCount : undefined,
          },
        ]
      : []

    const rightSlot = effectiveAdmin ? (
      <>
        {!isLocked && (
          <div className="relative hidden w-56 lg:block">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-3)]" />
            <input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={t('index.searchPlaceholder')}
              className="block h-8 w-full min-w-0 rounded-full border-[1.5px] border-transparent bg-[var(--fill)] pr-8 pl-8 text-xs text-[var(--text)] outline-none transition-[border-color,background-color] duration-150 placeholder:text-[var(--text-3)] hover:border-[var(--input-border-hover)] focus:border-[var(--input-border-focus)] focus:bg-[var(--block)]"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => setSearchInput('')}
                aria-label={t('common.close')}
                className="absolute top-1/2 right-2.5 flex h-4 w-4 -translate-y-1/2 items-center justify-center rounded-full text-[var(--text-3)] hover:text-[var(--text)]"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        )}
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-primary px-3.5 text-[13px] font-medium text-primary-foreground transition ps-hover-primary md:h-8"
        >
          <Plus className="h-3.5 w-3.5 shrink-0" />
          <span className="hidden sm:inline">{t('index.issuePayslip')}</span>
          <span className="sm:hidden">{t('index.issue')}</span>
        </button>
      </>
    ) : hasIssued && !isLocked ? (
      <button
        type="button"
        onClick={() => setShowCert(true)}
        className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-primary px-3.5 text-[13px] font-medium text-primary-foreground transition ps-hover-primary md:h-8"
      >
        <FileBadge className="h-3.5 w-3.5 shrink-0" />
        <span>{t('index.cert')}</span>
      </button>
    ) : null

    setAppHeader({
      tabs,
      activeTab: effectiveAdmin ? 'admin' : 'employee',
      onTabChange: switchViewMode,
      rightSlot,
    })
  }, [
    me,
    effectiveAdmin,
    adminAlertCount,
    myUnviewedCount,
    hasIssued,
    isLocked,
    searchInput,
    t,
    openCreate,
    switchViewMode,
    setAppHeader,
  ])

  if (status === 'loading' || me === null || list === null || allRows === null) {
    return <ListSkeleton />
  }

  const greeting =
    user?.nickname || (user ? `用户#${user.userid}` : t('index.guest'))

  // 员工视角下列表数据：基于 allRows 自筛本人 issued + 月份，本地切片分页（数据量小，不打扰服务端分页）。
  const employeeFiltered = asEmployeeGlobal
    ? allRows.filter(
        (p) =>
          p.userId === me.userId &&
          p.status === 'issued' &&
          (!filterPeriod || p.period === filterPeriod),
      )
    : null
  const displayItems = employeeFiltered
    ? employeeFiltered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
    : list.items
  const displayTotal = employeeFiltered ? employeeFiltered.length : list.total
  const displayPageSize = employeeFiltered
    ? PAGE_SIZE
    : list.pageSize || PAGE_SIZE

  const hasActiveFilter = Boolean(filterPeriod || filterStatus || searchInput.trim())

  return (
    <div className="flex w-full flex-col gap-3">
      {/* 管理员工作台待办汇总 + 次级快捷工具栏 */}
      {effectiveAdmin && (
        <>
          {/* 待处理 KPI 色块：三项全为 0 时隐藏 */}
          {unviewedCount + notifyFailedCount + openDisputeCount > 0 && (
            <div className="grid grid-cols-3 gap-2.5">
              {(
                [
                  [
                    unviewedCount,
                    t('index.unviewed'),
                    'text-[var(--info-text)]',
                    () => setShowUnviewed(true),
                  ],
                  [
                    notifyFailedCount,
                    t('index.notifyFailed'),
                    'text-[var(--danger-text)]',
                    () => setShowNotifyFailed(true),
                  ],
                  [
                    openDisputeCount,
                    t('index.disputes'),
                    'text-[var(--warning-text)]',
                    () => setShowDisputeList(true),
                  ],
                ] as const
              ).map(([count, label, tone, open]) => (
                <button
                  key={label}
                  type="button"
                  onClick={open}
                  className="rounded-2xl bg-[var(--block)] px-4 py-3 text-left transition-colors outline-none ps-hover-block focus-visible:ring-2 focus-visible:ring-ring/50"
                >
                  <div
                    className={cn(
                      'text-xl leading-tight font-semibold tabular-nums',
                      count > 0 ? tone : 'text-text-4',
                    )}
                  >
                    {count}
                  </div>
                  <div className="mt-0.5 truncate text-xs text-text-2">
                    {label}
                  </div>
                </button>
              ))}
            </div>
          )}

          {/* 管理快捷工具条：次级高频入口 + 更多 */}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              className="rounded-full bg-[var(--block)] hover:bg-[var(--block-hover)]"
              onClick={() => setShowBatch(true)}
            >
              <UploadCloud className="size-4" />
              <span>{t('index.batchIssue')}</span>
            </Button>
            <Button
              variant="outline"
              className="rounded-full bg-[var(--block)] hover:bg-[var(--block-hover)] max-md:hidden"
              onClick={() => setShowStats(true)}
            >
              <BarChart3 className="size-4" />
              <span>{t('index.dashboard')}</span>
            </Button>
            <Button
              variant="outline"
              className="hidden rounded-full bg-[var(--block)] hover:bg-[var(--block-hover)] md:inline-flex"
              onClick={() => setShowBatchList(true)}
            >
              <History className="size-4" />
              <span>{t('index.batches')}</span>
            </Button>
            <Button
              variant="outline"
              className="hidden rounded-full bg-[var(--block)] hover:bg-[var(--block-hover)] lg:inline-flex"
              onClick={() => setShowScheduled(true)}
            >
              <CalendarClock className="size-4" />
              <span>{t('index.scheduled')}</span>
            </Button>
            <MoreActions
              className="bg-[var(--block)] hover:bg-[var(--block-hover)]"
              groups={[
                [
                  t('index.groupRecords'),
                  [
                    [History, t('index.batches'), () => setShowBatchList(true)],
                    [
                      CalendarClock,
                      t('index.scheduled'),
                      () => setShowScheduled(true),
                    ],
                    [ScrollText, t('index.auditLog'), () => setShowAudit(true)],
                  ],
                ],
                [
                  t('index.groupSettings'),
                  [
                    [
                      LayoutTemplate,
                      t('index.templates'),
                      () => setShowTemplates(true),
                    ],
                    [
                      Send,
                      t('index.notifyTemplate'),
                      () => setShowNotifyTpl(true),
                    ],
                    [
                      KeyRound,
                      t('index.viewPassword'),
                      () => setShowViewPw(true),
                    ],
                    [
                      Settings2,
                      t('index.dashboardSettings'),
                      () => setShowCostSettings(true),
                    ],
                    [
                      DatabaseBackup,
                      t('index.backup'),
                      () => setShowBackup(true),
                    ],
                  ],
                ],
                [
                  t('index.groupOther'),
                  [
                    ...(hasIssued
                      ? ([[FileBadge, t('index.cert'), () => setShowCert(true)]] as const)
                      : []),
                    [CircleHelp, t('index.help'), () => setShowHelp(true)],
                  ],
                ],
              ]}
              mobileExtra={[
                BarChart3,
                t('index.dashboard'),
                () => setShowStats(true),
              ]}
            />
          </div>
        </>
      )}

      {/* 人力成本预警横幅（管理员，超阈值时常驻提示） */}
      {effectiveAdmin && breaches.length > 0 && (
        <Alert variant="destructive">
          <AlertTriangle />
          <AlertTitle>
            {t('index.costAlertTitle', { n: breaches.length })}
          </AlertTitle>
          <AlertDescription>
            <ul className="list-disc pl-4">
              {breaches.map((b) => (
                <li key={b.period}>
                  {formatPeriod(b.period)}：
                  {b.totalBreach
                    ? t('index.costGrossBreach', {
                        amount: formatMoney(b.totalCents),
                      })
                    : ''}
                  {b.totalBreach && b.perPerson.length > 0 ? '；' : ''}
                  {b.perPerson.length > 0
                    ? t('index.costPerPersonBreach', { n: b.perPerson.length })
                    : ''}
                </li>
              ))}
            </ul>
            <Button
              variant="link"
              className="h-auto justify-start p-0 text-xs text-danger-text"
              onClick={() => setShowStats(true)}
            >
              {t('index.openDashboardDetail')}
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {error && (
        <Alert variant="destructive">
          <AlertTriangle />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {effectiveAdmin && (
        <>
          <PayslipFormModal
            open={showForm}
            onOpenChange={setShowForm}
            payslip={editing}
            onSaved={reload}
          />
          <TemplateManagerModal
            open={showTemplates}
            onOpenChange={setShowTemplates}
          />
          <BatchIssueModal
            open={showBatch}
            onOpenChange={setShowBatch}
            onSaved={reload}
          />
          <BatchListModal
            open={showBatchList}
            onOpenChange={setShowBatchList}
            onChanged={reload}
          />
          <NotifyTemplateModal
            open={showNotifyTpl}
            onOpenChange={setShowNotifyTpl}
          />
          <UnviewedModal open={showUnviewed} onOpenChange={setShowUnviewed} />
          <NotifyFailedModal
            open={showNotifyFailed}
            onOpenChange={(v) => {
              setShowNotifyFailed(v)
              if (!v) reload()
            }}
          />
          <DisputeListModal
            open={showDisputeList}
            onOpenChange={(v) => {
              setShowDisputeList(v)
              if (!v) reload()
            }}
          />
          <AuditLogModal open={showAudit} onOpenChange={setShowAudit} />
          <BackupModal open={showBackup} onOpenChange={setShowBackup} />
          <HelpModal open={showHelp} onOpenChange={setShowHelp} />
          <ScheduledModal
            open={showScheduled}
            onOpenChange={setShowScheduled}
            onChanged={reload}
          />
          <RemarkNoteModal
            open={showNote}
            payslip={noteTarget}
            onOpenChange={setShowNote}
            onSaved={reload}
          />
          <ViewPasswordModal open={showViewPw} onOpenChange={setShowViewPw} />
          <StatsDashboardModal
            open={showStats}
            onOpenChange={setShowStats}
            rows={allRows}
            watermarkName={greeting}
          />
          <CostSettingsModal
            open={showCostSettings}
            onOpenChange={setShowCostSettings}
            onSaved={reload}
          />
        </>
      )}

      {/* 签收弹层（员工）/ 签名查看弹层（本人或管理员），两侧通用 */}
      <AckModal
        open={showAck}
        payslip={ackTarget}
        onOpenChange={setShowAck}
        onAcked={reload}
      />
      <SignatureViewModal
        open={showSig}
        payslipId={sigTarget}
        onOpenChange={setShowSig}
      />
      {/* 异议弹层 */}
      <DisputeModal
        open={showDispute}
        payslip={disputeTarget}
        onOpenChange={setShowDispute}
      />
      {/* 薪资证明弹层 */}
      <SalaryCertModal
        open={showCert}
        onOpenChange={setShowCert}
        rows={allRows}
        isAdmin={effectiveAdmin}
        selfName={greeting}
      />

      {isLocked ? (
        <ViewPasswordGate onUnlocked={reload} />
      ) : (
        <>
          {/* 统一胶囊筛选条：圆角无边框白卡承载状态胶囊 + 月份选择 + 移动端搜索胶囊 */}
          <ListFilters
            isAdmin={effectiveAdmin}
            greeting={greeting}
            period={filterPeriod}
            statusFilter={filterStatus}
            search={searchInput}
            hasActiveFilter={hasActiveFilter}
            onPeriod={(v) => {
              setFilterPeriod(v)
              setPage(1)
            }}
            onStatus={(v) => {
              setFilterStatus(v)
              setPage(1)
            }}
            onSearch={setSearchInput}
            onReset={() => {
              setFilterPeriod('')
              setFilterStatus('')
              setSearchInput('')
              setSearchQuery('')
              setPage(1)
            }}
          />

          {displayItems.length === 0 ? (
            <EmptyState
              title={
                filterPeriod || filterStatus || searchQuery
                  ? t('index.emptyFilteredTitle')
                  : t('index.emptyTitle')
              }
              hint={
                filterPeriod || filterStatus || searchQuery
                  ? t('index.emptyFilteredHint')
                  : effectiveAdmin
                    ? t('index.emptyAdminHint')
                    : t('index.emptyEmployeeHint')
              }
            />
          ) : (
            <div className="space-y-2.5">
              {displayItems.map((p) => (
                <PayslipCard
                  key={p.id}
                  payslip={p}
                  isAdmin={effectiveAdmin}
                  currentUserId={me.userId}
                  watermarkName={greeting}
                  onEdit={() => openEdit(p)}
                  onNote={() => {
                    setNoteTarget(p)
                    setShowNote(true)
                  }}
                  onAck={() => {
                    setAckTarget(p)
                    setShowAck(true)
                  }}
                  onDispute={() => {
                    setDisputeTarget(p)
                    setShowDispute(true)
                  }}
                  onViewSignature={() => {
                    setSigTarget(p.id)
                    setShowSig(true)
                  }}
                  onChanged={reload}
                />
              ))}
            </div>
          )}

          <Pagination
            total={displayTotal}
            page={page}
            pageSize={displayPageSize}
            onPage={setPage}
          />
        </>
      )}
    </div>
  )
}

// 旗舰胶囊筛选条：状态胶囊 + 月份选择 + 窄屏/平板搜索胶囊
function ListFilters({
  isAdmin,
  greeting,
  period,
  statusFilter,
  search,
  hasActiveFilter,
  onPeriod,
  onStatus,
  onSearch,
  onReset,
}: {
  isAdmin: boolean
  greeting: string
  period: string
  statusFilter: '' | PayslipStatus
  search: string
  hasActiveFilter: boolean
  onPeriod: (v: string) => void
  onStatus: (v: '' | PayslipStatus) => void
  onSearch: (v: string) => void
  onReset: () => void
}) {
  const { t } = useT()

  const statusPills: Array<{ id: '' | PayslipStatus; label: string }> = [
    { id: '', label: t('index.allStatus') },
    { id: 'issued', label: t('status.issued') },
    { id: 'scheduled', label: t('status.scheduled') },
    { id: 'draft', label: t('status.draft') },
    { id: 'revoked', label: t('status.revoked') },
  ]

  if (!isAdmin) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl bg-[var(--block)] px-4 py-3">
        <div className="min-w-0 truncate text-sm font-medium text-foreground">
          {t('index.greeting', { name: greeting })}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <MonthPicker
            value={period}
            onChange={onPeriod}
            placeholder={t('index.allPeriods')}
            className="w-36 rounded-full"
          />
          {period && (
            <Button
              variant="ghost"
              size="icon-sm"
              className="rounded-full"
              onClick={() => onPeriod('')}
              aria-label={t('index.clearPeriod')}
            >
              <X className="size-4" />
            </Button>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-2.5 rounded-2xl bg-[var(--block)] p-3">
      {/* 移动端与平板端搜索胶囊（桌面 >=lg 已置顶栏右侧） */}
      <div className="relative w-full lg:hidden">
        <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
        <input
          value={search}
          onChange={(e) => onSearch(e.target.value)}
          placeholder={t('index.searchPlaceholder')}
          className="block h-9 w-full min-w-0 rounded-full border-[1.5px] border-transparent bg-[var(--fill)] pr-9 pl-9 text-sm text-[var(--text)] outline-none transition-[border-color,background-color] duration-150 placeholder:text-[var(--text-3)] hover:border-[var(--input-border-hover)] focus:border-[var(--input-border-focus)] focus:bg-[var(--block)]"
        />
        {search && (
          <button
            type="button"
            onClick={() => onSearch('')}
            aria-label={t('common.close')}
            className="absolute top-1/2 right-3 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full text-[var(--text-3)] hover:text-[var(--text)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* 状态胶囊 + 月份选择 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="ps-no-scrollbar flex max-w-full items-center gap-1.5 overflow-x-auto">
          {statusPills.map((pill) => {
            const active = statusFilter === pill.id
            return (
              <button
                key={pill.id || 'all'}
                type="button"
                onClick={() => onStatus(pill.id)}
                className={cn(
                  'inline-flex h-8 shrink-0 items-center justify-center whitespace-nowrap rounded-full px-3 text-xs font-medium transition-colors',
                  active
                    ? 'bg-[var(--brand)] text-white'
                    : 'bg-[var(--fill)] text-[var(--text-2)] ps-hover-fill',
                )}
              >
                {pill.label}
              </button>
            )
          })}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <MonthPicker
            value={period}
            onChange={onPeriod}
            placeholder={t('index.allPeriods')}
            className="w-36 rounded-full"
          />
          {hasActiveFilter && (
            <button
              type="button"
              onClick={onReset}
              aria-label={t('index.clearPeriod')}
              className="inline-flex h-8 shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-full bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--primary-text)] transition-colors ps-hover-fill"
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

// 分页控件：仅在总数超过一页时显示。
function Pagination({
  total,
  page,
  pageSize,
  onPage,
}: {
  total: number
  page: number
  pageSize: number
  onPage: (p: number) => void
}) {
  const { t } = useT()
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  if (totalPages <= 1) return null
  return (
    <div className="mt-1 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[var(--block)] px-4 py-2.5 text-xs text-text-2">
      <span className="tabular-nums">
        {t('index.pageSummary', { total, page, totalPages })}
      </span>
      <div className="flex items-center gap-1.5">
        <Button
          variant="outline"
          size="sm"
          className="rounded-full"
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
        >
          <ChevronLeft className="size-3.5" /> {t('index.prevPage')}
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="rounded-full"
          disabled={page >= totalPages}
          onClick={() => onPage(page + 1)}
        >
          {t('index.nextPage')} <ChevronRight className="size-3.5" />
        </Button>
      </div>
    </div>
  )
}

function PayslipCard({
  payslip,
  isAdmin,
  currentUserId,
  watermarkName,
  onEdit,
  onNote,
  onAck,
  onDispute,
  onViewSignature,
  onChanged,
}: {
  payslip: Payslip
  isAdmin: boolean
  currentUserId?: number
  watermarkName: string
  onEdit: () => void
  onNote: () => void
  onAck: () => void
  onDispute: () => void
  onViewSignature: () => void
  onChanged: () => void
}) {
  const { t } = useT()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [exporting, setExporting] = useState<'pdf' | 'print' | null>(null)
  // 员工首次展开（查看）→ 回写 viewed_at，每条仅触发一次。
  const [viewReported, setViewReported] = useState(false)
  // 管理员查看「自己的」工资条时，可切换到员工视角（看水印 / 签收，与员工所见一致）。
  const isOwn = currentUserId != null && payslip.userId === currentUserId
  const [asEmployee, setAsEmployee] = useState(false)
  // 生效视角：管理员开启「员工视角」查看本人工资条时按员工渲染。
  const viewAdmin = isAdmin && !(isOwn && asEmployee)

  // 导出/打印单条工资条（纯客户端，复用当前已取回的数据；管理员导出他人则水印用其姓名）。
  async function exportOne(kind: 'pdf' | 'print') {
    const wmName = payslip.employeeName || watermarkName
    setExporting(kind)
    try {
      if (kind === 'pdf') await exportPayslipPdf(payslip, wmName)
      else await printPayslip(payslip, wmName)
    } catch (e) {
      await alertError({
        title: kind === 'pdf' ? t('index.exportFailed') : t('index.printFailed'),
        content: e instanceof Error ? e.message : t('index.tryAgainLater'),
      })
    } finally {
      setExporting(null)
    }
  }

  function toggleOpen() {
    setOpen((v) => !v)
  }

  // 员工查看（含管理员对本人工资条切到「员工视角」）→ 首次满足即回写 viewed_at，每条仅一次，
  // 并刷新列表让「已查看」徽章/未查看清单即时更新。
  useEffect(() => {
    if (
      open &&
      !viewAdmin &&
      !viewReported &&
      payslip.status === 'issued' &&
      !payslip.viewedAt
    ) {
      setViewReported(true)
      api(`/payslips/${payslip.id}/view`, { method: 'POST' })
        .then(() => onChanged())
        .catch(() => {})
    }
  }, [
    open,
    viewAdmin,
    viewReported,
    payslip.status,
    payslip.viewedAt,
    payslip.id,
    onChanged,
  ])

  async function handleRemind() {
    setBusy(true)
    try {
      const res = await api<{ sent: boolean }>(
        `/payslips/${payslip.id}/remind`,
        { method: 'POST' },
      )
      await toastSuccess(
        res.sent ? t('index.remindSent') : t('index.remindNotDelivered'),
      )
      onChanged()
    } catch (e) {
      await alertError({
        title: t('index.remindFailed'),
        content: e instanceof ApiError ? e.message : t('index.tryAgainLater'),
      })
    } finally {
      setBusy(false)
    }
  }

  const employeeLabel = payslip.employeeName || `用户#${payslip.userId}`

  async function changeStatus(status: PayslipStatus, successText: string) {
    // 破坏性/回退状态变更：撤回、从已发放转为草稿、取消定时发送均先二次确认再调接口。
    if (status === 'revoked') {
      const yes = await confirm({
        title: t('index.revokeTitle'),
        content: t(
          payslip.acknowledgedAt
            ? 'index.revokeConfirmAcked'
            : 'index.revokeConfirm',
          {
            employee: employeeLabel,
            period: formatPeriod(payslip.period),
          },
        ),
        confirmText: t('index.revoke'),
        destructive: true,
      })
      if (!yes) return
    } else if (status === 'draft' && payslip.status === 'issued') {
      const yes = await confirm({
        title: t('index.toDraftTitle'),
        content: t('index.toDraftConfirm', {
          employee: employeeLabel,
          period: formatPeriod(payslip.period),
        }),
        confirmText: t('index.toDraft'),
        destructive: true,
      })
      if (!yes) return
    } else if (status === 'draft' && payslip.status === 'scheduled') {
      const yes = await confirm({
        title: t('index.cancelScheduleTitle'),
        content: t('index.cancelScheduleConfirm', {
          employee: employeeLabel,
          period: formatPeriod(payslip.period),
        }),
        confirmText: t('index.cancelSchedule'),
        destructive: true,
      })
      if (!yes) return
    }

    const patchOnce = (force: boolean) =>
      api(`/payslips/${payslip.id}`, {
        method: 'PATCH',
        json: { status, force },
      })
    setBusy(true)
    try {
      try {
        await patchOnce(false)
      } catch (e) {
        const nc = getNeedConfirm(e)
        if (!nc) throw e
        const yes = await confirm({
          title: t('index.needConfirm'),
          content: nc.error,
          destructive: status === 'revoked' || status === 'draft',
        })
        if (!yes) return
        await patchOnce(true)
      }
      await toastSuccess(successText)
      onChanged()
    } catch (e) {
      await alertError({
        title: t('index.opFailed'),
        content: e instanceof ApiError ? e.message : t('index.tryAgainLater'),
      })
    } finally {
      setBusy(false)
    }
  }

  async function handleDelete() {
    const yes = await confirm({
      title: t('index.deleteTitle'),
      content: t('index.deleteConfirm', {
        employee: employeeLabel,
        period: formatPeriod(payslip.period),
      }),
      confirmText: t('common.delete'),
      destructive: true,
    })
    if (!yes) return
    setBusy(true)
    try {
      await api(`/payslips/${payslip.id}`, { method: 'DELETE' })
      await toastSuccess(t('index.deleted'))
      onChanged()
    } catch (e) {
      await alertError({
        title: t('index.deleteFailed'),
        content: e instanceof ApiError ? e.message : t('index.tryAgainLater'),
      })
    } finally {
      setBusy(false)
    }
  }

  const statusVariant = STATUS_VARIANT[payslip.status]

  return (
    <article className="overflow-hidden rounded-2xl bg-[var(--block)] ps-card-hover">
      {/* 卡片头部：左侧月份+语义徽章，右侧实发金额（等宽右对齐）+ 管理菜单 */}
      <div
        role="button"
        tabIndex={0}
        onClick={toggleOpen}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            toggleOpen()
          }
        }}
        className="flex cursor-pointer items-start gap-2.5 px-4 py-3.5 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50 md:px-5 md:py-4"
      >
        <span className="mt-1 shrink-0 text-text-3">
          {open ? (
            <ChevronDown className="size-4" />
          ) : (
            <ChevronRight className="size-4" />
          )}
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[15px] leading-snug font-semibold text-foreground">
              {formatPeriod(payslip.period)}
            </span>
            {viewAdmin && payslip.employeeName && (
              <Badge variant="secondary">{payslip.employeeName}</Badge>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {viewAdmin && (
              <Badge variant={statusVariant}>{statusLabel(payslip.status)}</Badge>
            )}
            {viewAdmin &&
              payslip.status === 'scheduled' &&
              payslip.scheduledAt && (
                <Badge variant="outline" className="gap-1 font-normal tabular-nums">
                  <CalendarClock className="size-3" />
                  {formatDateTime(payslip.scheduledAt)}
                </Badge>
              )}
            {payslip.status === 'issued' && (
              <Badge
                variant={payslip.viewedAt ? 'success' : 'outline'}
                className="gap-1"
              >
                {payslip.viewedAt ? (
                  <Eye className="size-3" />
                ) : (
                  <EyeOff className="size-3" />
                )}
                {payslip.viewedAt ? t('index.viewed') : t('index.notViewed')}
              </Badge>
            )}
            {payslip.status === 'issued' && payslip.acknowledgedAt && (
              <Badge variant="success" className="gap-1">
                <CheckCircle2 className="size-3" /> {t('index.acked')}
              </Badge>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <div className="text-right">
            <div className="text-[11px] leading-none text-text-3">
              {t('common.net')}
            </div>
            <div className="mt-1 text-base leading-none font-semibold whitespace-nowrap text-primary-text tabular-nums">
              {formatMoney(payslip.net)}
            </div>
          </div>
          {viewAdmin && (
            <AdminMenu
              payslip={payslip}
              busy={busy}
              onEdit={onEdit}
              onNote={onNote}
              onRemind={handleRemind}
              onChangeStatus={changeStatus}
              onDelete={handleDelete}
            />
          )}
        </div>
      </div>

      {/* 展开详情区 */}
      {open && (
        <div className="relative border-t border-[var(--separator)] px-4 py-4 text-sm md:px-5">
          {/* 员工查看详情叠加防截屏水印（机密 · 姓名 · 日期）；管理员视图不加 */}
          {!viewAdmin && <Watermark name={watermarkName} />}

          {/* 管理员查看本人工资条：切换「管理 / 员工」视角 */}
          {isAdmin && isOwn && (
            <div className="relative z-20 mb-3 flex justify-end">
              <Button
                variant="outline"
                size="sm"
                className="rounded-full"
                onClick={() => setAsEmployee((v) => !v)}
              >
                {asEmployee ? (
                  <>
                    <ShieldCheck className="size-3.5" />{' '}
                    {t('index.backToAdminView')}
                  </>
                ) : (
                  <>
                    <Eye className="size-3.5" /> {t('index.viewAsEmployee')}
                  </>
                )}
              </Button>
            </div>
          )}

          {/* 金额汇总色块（应发 / 扣除 / 实发，等宽数字） */}
          <div className="relative z-0 mb-3 grid grid-cols-3 gap-2 rounded-xl bg-[var(--fill-subtle)] p-3">
            <div className="min-w-0">
              <div className="text-[11px] text-text-3">{t('common.gross')}</div>
              <div className="mt-1 truncate text-sm font-semibold text-foreground tabular-nums">
                {formatMoney(payslip.gross)}
              </div>
            </div>
            <div className="min-w-0">
              <div className="text-[11px] text-text-3">
                {t('common.deduction')}
              </div>
              <div className="mt-1 truncate text-sm font-semibold text-text-2 tabular-nums">
                {formatMoney(payslip.deduction)}
              </div>
            </div>
            <div className="min-w-0 text-right">
              <div className="text-[11px] text-text-3">{t('common.net')}</div>
              <div className="mt-1 truncate text-sm font-semibold text-primary-text tabular-nums">
                {formatMoney(payslip.net)}
              </div>
            </div>
          </div>

          {/* 工资明细项 */}
          {payslip.items.length > 0 && (
            <ul className="relative z-0 divide-y divide-[var(--separator)] rounded-xl bg-[var(--fill-subtle)]">
              {payslip.items.map((it, i) => (
                <li
                  key={i}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <Badge
                      variant={it.type === 'earning' ? 'success' : 'muted'}
                    >
                      {it.type === 'earning'
                        ? t('index.itemEarning')
                        : t('index.itemDeduction')}
                    </Badge>
                    <span className="truncate text-[13px] text-foreground">
                      {it.label}
                    </span>
                  </span>
                  <span
                    className={cn(
                      'shrink-0 text-right text-[13px] font-medium tabular-nums',
                      it.type === 'earning' ? 'text-foreground' : 'text-text-2',
                    )}
                  >
                    {it.type === 'earning' ? '+' : '-'}
                    {formatMoney(it.amount)}
                  </span>
                </li>
              ))}
            </ul>
          )}

          {payslip.remark && (
            <p className="relative z-0 mt-3 rounded-xl bg-[var(--fill-subtle)] px-3.5 py-2.5 text-xs leading-relaxed text-text-2">
              {t('index.remarkLabel', { text: payslip.remark })}
            </p>
          )}

          {payslip.status === 'issued' && (
            <AckSection
              payslip={payslip}
              isAdmin={viewAdmin}
              busy={busy}
              onAck={onAck}
              onDispute={onDispute}
              onViewSignature={onViewSignature}
            />
          )}

          {/* 导出：单条工资条 PDF / 打印 */}
          {(payslip.status === 'issued' || viewAdmin) && (
            <div className="relative z-20 mt-3 flex flex-wrap gap-2 border-t border-[var(--separator)] pt-3">
              <Button
                size="sm"
                variant="outline"
                className="rounded-full"
                disabled={exporting !== null}
                onClick={() => exportOne('pdf')}
              >
                <FileText className="size-3.5" />
                {exporting === 'pdf'
                  ? t('index.exportGenerating')
                  : t('index.exportPdf')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="rounded-full"
                disabled={exporting !== null}
                onClick={() => exportOne('print')}
              >
                <Printer className="size-3.5" />
                {exporting === 'print'
                  ? t('index.printPreparing')
                  : t('common.print')}
              </Button>
            </div>
          )}
        </div>
      )}
    </article>
  )
}

// 签收/反馈区：员工侧给「确认签收」入口或展示自己的签收回执；管理员侧展示员工签收状态/时间/反馈。
function AckSection({
  payslip,
  isAdmin,
  busy,
  onAck,
  onDispute,
  onViewSignature,
}: {
  payslip: Payslip
  isAdmin: boolean
  busy: boolean
  onAck: () => void
  onDispute: () => void
  onViewSignature: () => void
}) {
  const { t } = useT()
  const acked = !!payslip.acknowledgedAt

  if (isAdmin) {
    return (
      <div className="relative z-20 mt-3 border-t border-[var(--separator)] pt-3">
        {acked ? (
          <div className="space-y-1">
            <p className="flex flex-wrap items-center gap-2 text-[13px] text-primary-text">
              <CheckCircle2 className="size-4 shrink-0" />
              <span>
                {t('index.ackedByEmployeeAt', {
                  time: formatDateTime(payslip.acknowledgedAt),
                })}
              </span>
              {payslip.hasSignature && (
                <Button
                  variant="outline"
                  size="xs"
                  className="rounded-full"
                  onClick={onViewSignature}
                >
                  <FileSignature className="size-3.5" />{' '}
                  {t('index.viewSignature')}
                </Button>
              )}
            </p>
            {payslip.feedback && (
              <p className="text-xs text-text-2">
                {t('index.feedbackLabel', { text: payslip.feedback })}
              </p>
            )}
          </div>
        ) : (
          <p className="text-xs text-text-3">{t('index.notAckedYet')}</p>
        )}
      </div>
    )
  }

  return (
    <div className="relative z-20 mt-3 space-y-2.5 border-t border-[var(--separator)] pt-3">
      {acked ? (
        <div className="space-y-1">
          <p className="flex flex-wrap items-center gap-2 text-[13px] text-primary-text">
            <CheckCircle2 className="size-4 shrink-0" />
            <span>
              {t('index.ackedBySelfAt', {
                time: formatDateTime(payslip.acknowledgedAt),
              })}
            </span>
            {payslip.hasSignature && (
              <Button
                variant="outline"
                size="xs"
                className="rounded-full"
                onClick={onViewSignature}
              >
                <FileSignature className="size-3.5" />{' '}
                {t('index.viewSignature')}
              </Button>
            )}
          </p>
          {payslip.feedback && (
            <p className="text-xs text-text-2">
              {t('index.yourFeedbackLabel', { text: payslip.feedback })}
            </p>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--primary-soft)] px-3.5 py-2.5">
          <span className="text-xs text-[var(--primary-text)]">
            {t('index.ackPrompt')}
          </span>
          <Button
            size="sm"
            className="rounded-full"
            onClick={onAck}
            disabled={busy}
          >
            <PenLine className="size-3.5" /> {t('index.ackButton')}
          </Button>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-text-3">{t('index.disputePrompt')}</span>
        <Button
          variant="ghost"
          size="xs"
          className="rounded-full text-text-2"
          onClick={onDispute}
        >
          <MessageSquareWarning className="size-3.5" />{' '}
          {t('index.disputeButton')}
        </Button>
      </div>
    </div>
  )
}

// 管理员操作菜单：按状态给出可用动作（发放/撤回/重发/编辑/删除）。
function AdminMenu({
  payslip,
  busy,
  onEdit,
  onNote,
  onRemind,
  onChangeStatus,
  onDelete,
}: {
  payslip: Payslip
  busy: boolean
  onEdit: () => void
  onNote: () => void
  onRemind: () => void
  onChangeStatus: (status: PayslipStatus, successText: string) => void
  onDelete: () => void
}) {
  const { t } = useT()
  const stop = (e: Event | React.SyntheticEvent) => e.stopPropagation()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          className="rounded-full"
          disabled={busy}
          aria-label={t('index.moreActions')}
          onClick={(e) => e.stopPropagation()}
        >
          <MoreVertical className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
        {payslip.status !== 'issued' && (
          <DropdownMenuItem
            onSelect={(e) => {
              stop(e)
              onChangeStatus(
                'issued',
                payslip.status === 'scheduled'
                  ? t('index.issuedNow')
                  : t('index.issuedOk'),
              )
            }}
          >
            <Send className="size-4" />
            {payslip.status === 'revoked'
              ? t('index.reissue')
              : payslip.status === 'scheduled'
                ? t('index.issueNow')
                : t('index.issue')}
          </DropdownMenuItem>
        )}
        {payslip.status === 'scheduled' && (
          <DropdownMenuItem
            onSelect={(e) => {
              stop(e)
              onChangeStatus('draft', t('index.scheduledCanceled'))
            }}
          >
            <X className="size-4" /> {t('index.cancelSchedule')}
          </DropdownMenuItem>
        )}
        {payslip.status === 'issued' && (
          <DropdownMenuItem
            onSelect={(e) => {
              stop(e)
              onChangeStatus('revoked', t('index.revokedOk'))
            }}
          >
            <Undo2 className="size-4" /> {t('index.revoke')}
          </DropdownMenuItem>
        )}
        {payslip.status === 'issued' && (
          <DropdownMenuItem
            onSelect={(e) => {
              stop(e)
              onChangeStatus('draft', t('index.toDraftOk'))
            }}
          >
            <RotateCcw className="size-4" /> {t('index.toDraft')}
          </DropdownMenuItem>
        )}
        {payslip.status === 'issued' && !payslip.viewedAt && (
          <DropdownMenuItem
            onSelect={(e) => {
              stop(e)
              onRemind()
            }}
          >
            <BellRing className="size-4" /> {t('index.remindUnviewed')}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          onSelect={(e) => {
            stop(e)
            onNote()
          }}
        >
          <MessageSquarePlus className="size-4" /> {t('index.noteNotify')}
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={(e) => {
            stop(e)
            onEdit()
          }}
        >
          <Pencil className="size-4" /> {t('common.edit')}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          onSelect={(e) => {
            stop(e)
            onDelete()
          }}
        >
          <Trash2 className="size-4" /> {t('common.delete')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
