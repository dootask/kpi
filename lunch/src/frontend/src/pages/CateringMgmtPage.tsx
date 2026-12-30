import { useEffect, useState } from 'react'
import {
  AlertOctagon,
  Bell,
  CheckCircle2,
  ClipboardList,
  Copy,
  Download,
  Lock,
  Plus,
  Printer,
  Share2,
  Upload,
  Utensils,
} from 'lucide-react'
import { Drawer } from '@/components/Drawer'
import { AppSelect } from '@/components/AppSelect'
import { VendorShareModal } from '@/components/VendorShareModal'
import { useI18n, categoryText, mealTypeText, slotStatusText } from '@/lib/i18n'
import type {
  MealSlotRecord,
  OrderRecord,
  SiteRecord,
  VendorBatchRecord,
  VendorRecord,
} from '@/lib/types'
import { api, downloadCsvWithAuth } from '@/lib/api'
import {
  confirmAction,
  openHostAddTask,
  pickHostGroup,
  showToast,
} from '@/lib/dootask'
import { formatYuan } from '@/lib/utils'

export interface CateringMgmtPageProps {
  sites: SiteRecord[]
  selectedSiteId: string
  onSelectSite: (siteId: string) => void
  today: string
}

function addDays(ymd: string, delta: number): string {
  const [y, m, d] = ymd.split('-').map(Number)
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + delta))
  const pad = (n: number) => (n < 10 ? `0${n}` : String(n))
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`
}

export function CateringMgmtPage({
  sites,
  selectedSiteId,
  onSelectSite,
  today,
}: CateringMgmtPageProps) {
  const { isZh } = useI18n()
  const [subTab, setSubTab] = useState<'slots' | 'batches'>('slots')
  const [slots, setSlots] = useState<MealSlotRecord[]>([])
  const [vendors, setVendors] = useState<VendorRecord[]>([])
  const [batches, setBatches] = useState<VendorBatchRecord[]>([])
  const [loading, setLoading] = useState(true)

  // Print preview state
  const [printHideNames, setPrintHideNames] = useState(true)
  const [printOrders, setPrintOrders] = useState<OrderRecord[]>([])
  const [printSlot, setPrintSlot] = useState<MealSlotRecord | null>(null)
  const [printDrawerOpen, setPrintDrawerOpen] = useState(false)

  // Create Slot / Menu Item drawers
  const [slotDrawerOpen, setSlotDrawerOpen] = useState(false)
  const [slotForm, setSlotForm] = useState({
    serviceDate: today,
    mealType: 'lunch',
    title: '工作日午餐',
    cutoffTime: '10:30',
    pickupStart: '11:45',
    pickupEnd: '13:15',
    crossDay: false,
  })

  const [itemDrawerOpen, setItemDrawerOpen] = useState(false)
  const [itemTargetSlot, setItemTargetSlot] = useState<MealSlotRecord | null>(null)
  const [itemForm, setItemForm] = useState({
    vendorId: '',
    name: '',
    category: 'set_meal',
    description: '',
    priceYuan: '22.00',
    stockLimit: '30',
    allergens: '',
    options: '正常饭|少饭|加饭',
  })

  // Copy week drawer
  const [copyOpen, setCopyOpen] = useState(false)
  const [copySource, setCopySource] = useState(today)
  const [copyTarget, setCopyTarget] = useState(addDays(today, 7))

  // CSV Import drawer
  const [csvOpen, setCsvOpen] = useState(false)
  const [csvText, setCsvText] = useState(
    'service_date,meal_type,cutoff_time,vendor_id,item_name,category,price_yuan,stock_limit,allergens,options,description\n' +
      `${addDays(today, 2)},lunch,10:30,vnd_bento,台式卤肉饭套餐,set_meal,22.00,30,大豆,正常饭|少饭,慢炖五花肉配卤蛋时蔬`,
  )
  const [csvResult, setCsvResult] = useState<{
    dryRun: boolean
    validCount: number
    importedCount: number
    errorCount: number
    errors: Array<{ row: number; error: string }>
  } | null>(null)

  // Supplement drawer
  const [suppOpen, setSuppOpen] = useState(false)
  const [suppSlot, setSuppSlot] = useState<MealSlotRecord | null>(null)
  const [suppForm, setSuppForm] = useState({
    vendorId: '',
    batchType: 'supplement',
    pickupPointName: '默认取餐点',
    itemName: '',
    optionSelected: '',
    qtyDelta: '2',
    unitPriceYuan: '22.00',
    note: '',
  })

  // Vendor share modal
  const [shareModal, setShareModal] = useState<{
    open: boolean
    batchId: string
    batchNo: string
    vendorName: string
    token: string
    expiresAt: number
  }>({ open: false, batchId: '', batchNo: '', vendorName: '', token: '', expiresAt: 0 })

  const loadAll = async () => {
    try {
      const [menuRes, batchRes] = await Promise.all([
        api.listMenus({
          siteId: selectedSiteId,
          fromDate: addDays(today, -2),
          toDate: addDays(today, 10),
        }),
        api.listBatches({ fromDate: addDays(today, -7), toDate: addDays(today, 10) }).catch(() => ({ batches: [] })),
      ])
      setSlots(menuRes.slots)
      setVendors(menuRes.vendors)
      setBatches(batchRes.batches)
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '加载供餐数据失败')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadAll()
  }, [selectedSiteId])

  const handleLockSlot = async (slot: MealSlotRecord) => {
    const ok = await confirmAction({
      title: isZh ? '确认锁单并生成备餐快照？' : 'Lock slot & freeze prep snapshot?',
      content: isZh
        ? `锁定 ${slot.serviceDate} ${mealTypeText(slot.mealType, true)} 后，普通员工将不能再下单或退单，系统按供应商/取餐点/规格冻结初始备餐批次。`
        : `Locking ${slot.serviceDate} freezes initial vendor prep batches and closes employee ordering.`,
    })
    if (!ok) return
    try {
      const res = await api.lockSlot(slot.id)
      await showToast(
        'success',
        isZh
          ? `已锁单并生成 ${res.batches.length} 个供应商备餐快照`
          : `Locked with ${res.batches.length} vendor batch(es)`,
      )
      await loadAll()
      setSubTab('batches')
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '锁单失败')
    }
  }

  const handleHaltSlot = async (slot: MealSlotRecord) => {
    const ok = await confirmAction({
      title: isZh ? '紧急停餐并批量冲回全部餐补？' : 'Emergency halt & refund all subsidies?',
      content: isZh
        ? `停餐「${slot.serviceDate} ${mealTypeText(slot.mealType, true)}」将终止该餐次全部订单、释放库存，并按原分摊自动退回所有已扣餐补。此操作不可撤销。`
        : `Halting ${slot.serviceDate} cancels all orders and refunds all reserved subsidies.`,
      okType: 'danger',
    })
    if (!ok) return
    try {
      const res = await api.haltSlot(slot.id, isZh ? '临时停餐应急处理' : 'Emergency meal halt')
      await showToast(
        'success',
        isZh
          ? `已停餐：冲回 ${res.refundedOrders} 单，合计退回餐补 ${formatYuan(res.refundedSubsidyCents)}`
          : `Halted: ${res.refundedOrders} orders refunded (${formatYuan(res.refundedSubsidyCents)})`,
      )
      await loadAll()
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '停餐失败')
    }
  }

  const handleMarkReady = async (slot: MealSlotRecord) => {
    try {
      await api.markSlotReady(slot.id)
      await showToast('success', isZh ? '已标记餐品送达可取' : 'Marked ready for pickup')
      await loadAll()
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '操作失败')
    }
  }

  const handleSendGroupReminder = async (slot: MealSlotRecord) => {
    const picked = await pickHostGroup({
      title: isZh ? '选择接收开餐/催订卡片的群组' : 'Select group for reminder',
    })
    const dialogId = picked.status === 'picked' ? picked.group.dialogId : 0
    try {
      const res = await api.sendSlotReminder(slot.id, {
        kind: slot.status === 'ready' ? 'ready' : 'open',
        dialogId,
      })
      await showToast(
        'success',
        res.status === 'sent'
          ? isZh
            ? '已发送群提醒卡片'
            : 'Group reminder sent'
          : isZh
            ? '已记录提醒日志'
            : 'Reminder logged',
      )
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '发送提醒失败')
    }
  }

  const handleShortageTask = async (slot: MealSlotRecord) => {
    const result = await openHostAddTask({
      name: `[供餐异常] ${slot.serviceDate} ${mealTypeText(slot.mealType, true)} 缺餐/补餐跟进`,
      plainContent: `园区：${slot.siteName}\n餐次：${slot.serviceDate} ${mealTypeText(slot.mealType, true)}\n原因：餐品售罄或配送缺餐，请供应负责人尽快协调增补批次并通知取餐点。`,
    })
    if (result === 'opened') {
      await showToast('info', isZh ? '已打开任务创建窗口，请确认提交' : 'Task modal opened')
    } else if (result === 'standalone') {
      await showToast('warning', isZh ? '请在工作台宿主环境内使用转任务功能' : 'Requires host workspace')
    }
  }

  const openPrintPreview = async (slot: MealSlotRecord) => {
    try {
      const res = await api.listOrders({ scope: 'all', slotId: slot.id })
      setPrintOrders(
        res.orders.filter((o) => o.status !== 'cancelled' && o.status !== 'halted_refunded'),
      )
      setPrintSlot(slot)
      setPrintDrawerOpen(true)
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '加载打印明细失败')
    }
  }

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
            <button
              type="button"
              onClick={() => setSubTab('slots')}
              className={`inline-flex h-[28px] items-center rounded-[10px] px-3 text-xs font-medium transition-colors ${
                subTab === 'slots'
                  ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
            >
              {isZh ? '餐次与周菜单' : 'Slots & Menus'}
            </button>
            <button
              type="button"
              onClick={() => setSubTab('batches')}
              className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium transition-colors ${
                subTab === 'batches'
                  ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
            >
              <span>{isZh ? '备餐快照与增补' : 'Prep Batches'}</span>
              <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--fill)] px-1 text-[11px] font-semibold leading-none tabular-nums">
                <span>{batches.length}</span>
              </span>
            </button>
          </div>
          <AppSelect
            variant="pill"
            value={selectedSiteId}
            onValueChange={onSelectSite}
            options={sites.map((s) => ({ value: s.id, label: s.name }))}
            className="max-w-[180px]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setCopyOpen(true)}
            className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] ln-card-hover"
          >
            <Copy className="h-3.5 w-3.5 text-[var(--text-2)]" />
            <span>{isZh ? '复制周菜单' : 'Copy Week'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setCsvResult(null)
              setCsvOpen(true)
            }}
            className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] ln-card-hover"
          >
            <Upload className="h-3.5 w-3.5 text-[var(--text-2)]" />
            <span>{isZh ? 'CSV 导入' : 'CSV Import'}</span>
          </button>
          <button
            type="button"
            onClick={() =>
              void downloadCsvWithAuth(
                `/api/menus/export-csv?siteId=${encodeURIComponent(selectedSiteId)}&fromDate=${today}&toDate=${addDays(today, 6)}`,
                `lunch-menus-${today}.csv`,
              )
            }
            className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] ln-card-hover"
          >
            <Download className="h-3.5 w-3.5 text-[var(--text-2)]" />
            <span>{isZh ? '导出菜单' : 'Export'}</span>
          </button>
          <button
            type="button"
            onClick={() => setSlotDrawerOpen(true)}
            className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white ln-hover-primary"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{isZh ? '新建餐次' : 'New Slot'}</span>
          </button>
        </div>
      </div>

      {loading ? (
        <div className="h-56 animate-pulse rounded-2xl bg-[var(--block)]" />
      ) : subTab === 'slots' ? (
        <div className="space-y-3">
          {slots.map((slot) => (
            <div key={slot.id} className="space-y-3 rounded-2xl bg-[var(--block)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-[var(--text)] tabular-nums">
                    {slot.serviceDate} · {mealTypeText(slot.mealType, isZh)}
                  </span>
                  <span className="text-xs text-[var(--text-3)]">
                    {slot.pickupStart}–{slot.pickupEnd}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                      slot.status === 'open'
                        ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                        : slot.status === 'halted'
                          ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                          : 'bg-[var(--info-soft)] text-[var(--info-text)]'
                    }`}
                  >
                    {slotStatusText(slot.status, isZh)}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {slot.status === 'open' && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setItemTargetSlot(slot)
                          setItemForm((f) => ({
                            ...f,
                            vendorId: f.vendorId || vendors[0]?.id || '',
                          }))
                          setItemDrawerOpen(true)
                        }}
                        className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] ln-hover-fill"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>{isZh ? '添菜品' : 'Add Dish'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleLockSlot(slot)}
                        className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)]"
                      >
                        <Lock className="h-3.5 w-3.5" />
                        <span>{isZh ? '立即锁单' : 'Lock'}</span>
                      </button>
                    </>
                  )}
                  {(slot.status === 'locked' || slot.status === 'preparing') && (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleMarkReady(slot)}
                        className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)]"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>{isZh ? '标记可取' : 'Mark Ready'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSuppSlot(slot)
                          setSuppForm((f) => ({
                            ...f,
                            vendorId: f.vendorId || vendors[0]?.id || '',
                            itemName: slot.items[0]?.name || '',
                          }))
                          setSuppOpen(true)
                        }}
                        className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] ln-hover-fill"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>{isZh ? '增补/减单' : 'Adjust'}</span>
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleSendGroupReminder(slot)}
                    className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs text-[var(--text-2)] ln-hover-fill"
                    title={isZh ? '发群提醒卡' : 'Send Group Reminder'}
                  >
                    <Bell className="h-3.5 w-3.5" />
                    <span>{isZh ? '发群卡' : 'Notify'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void openPrintPreview(slot)}
                    className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs text-[var(--text-2)] ln-hover-fill"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    <span>{isZh ? '打印餐贴' : 'Print'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleShortageTask(slot)}
                    className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs text-[var(--text-2)] ln-hover-fill"
                  >
                    <ClipboardList className="h-3.5 w-3.5" />
                    <span>{isZh ? '缺餐转任务' : 'Task'}</span>
                  </button>
                  {slot.status !== 'halted' && slot.status !== 'completed' && (
                    <button
                      type="button"
                      onClick={() => void handleHaltSlot(slot)}
                      className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--danger-soft)] px-2.5 text-xs font-medium text-[var(--danger-text)]"
                    >
                      <AlertOctagon className="h-3.5 w-3.5" />
                      <span>{isZh ? '停餐退补' : 'Halt'}</span>
                    </button>
                  )}
                </div>
              </div>

              {slot.items.length === 0 ? (
                <p className="text-xs text-[var(--text-3)]">{isZh ? '暂无菜品' : 'No menu items'}</p>
              ) : (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                  {slot.items.map((mi) => (
                    <div
                      key={mi.id}
                      className="flex items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium text-[var(--text)]">{mi.name}</div>
                        <div className="text-[11px] text-[var(--text-3)]">
                          {mi.vendorName} · {formatYuan(mi.priceCents)}
                        </div>
                      </div>
                      <span className="shrink-0 font-mono text-[11px] text-[var(--text-2)] tabular-nums">
                        {mi.reservedQty}/{mi.stockLimit === 0 ? '∞' : mi.stockLimit}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-3">
          {batches.length === 0 ? (
            <div className="rounded-2xl bg-[var(--block)] py-14 text-center text-sm text-[var(--text-3)]">
              {isZh ? '尚无锁单备餐快照，请先对已截止餐次执行「立即锁单」' : 'No vendor prep batches yet'}
            </div>
          ) : (
            batches.map((b) => (
              <div key={b.id} className="space-y-3 rounded-2xl bg-[var(--block)] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Utensils className="h-4 w-4 text-[var(--primary-text)]" />
                      <span className="text-sm font-semibold text-[var(--text)]">{b.vendorName}</span>
                      <span className="font-mono text-xs text-[var(--text-3)]">{b.batchNo}</span>
                      <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] text-[var(--text-2)]">
                        {b.batchType === 'initial'
                          ? isZh
                            ? '初始快照'
                            : 'Initial'
                          : b.batchType === 'supplement'
                            ? isZh
                              ? '锁后增补'
                              : 'Supplement'
                            : isZh
                              ? '核准减单'
                              : 'Reduction'}
                      </span>
                      <span className="rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--primary-text)]">
                        {b.status}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-[var(--text-3)] tabular-nums">
                      {b.serviceDate} · {mealTypeText(b.mealType, isZh)} · {b.siteName} · 共{' '}
                      <strong className="text-[var(--text)]">{b.totalPortions}</strong> 份 ·{' '}
                      <strong className="text-[var(--text)]">{formatYuan(b.totalAmountCents)}</strong>
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    {b.status === 'snapshot' && (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await api.confirmBatch(b.id)
                            await showToast('success', isZh ? '供应商已确认备餐' : 'Batch confirmed')
                            await loadAll()
                          } catch (err) {
                            await showToast('error', err instanceof Error ? err.message : '确认失败')
                          }
                        }}
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)]"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>{isZh ? '餐厅确认接单' : 'Confirm Prep'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const res = await api.shareBatch(b.id, 24)
                          setShareModal({
                            open: true,
                            batchId: b.id,
                            batchNo: b.batchNo,
                            vendorName: b.vendorName,
                            token: res.token,
                            expiresAt: res.expiresAt,
                          })
                        } catch (err) {
                          await showToast('error', err instanceof Error ? err.message : '签发投影链接失败')
                        }
                      }}
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] ln-hover-button"
                    >
                      <Share2 className="h-3.5 w-3.5" />
                      <span>{isZh ? '供应商投影链接' : 'Vendor Link'}</span>
                    </button>
                  </div>
                </div>

                {/* Snapshot grouped breakdown */}
                <div className="overflow-x-auto rounded-xl bg-[var(--block-2)] p-3">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="text-[var(--text-3)]">
                        <th className="pb-2 pr-3 font-medium whitespace-nowrap">{isZh ? '取餐点' : 'Pickup Point'}</th>
                        <th className="pb-2 pr-3 font-medium whitespace-nowrap">{isZh ? '餐品' : 'Item'}</th>
                        <th className="pb-2 pr-3 font-medium whitespace-nowrap">{isZh ? '规格' : 'Option'}</th>
                        <th className="pb-2 text-right font-medium whitespace-nowrap">{isZh ? '份数' : 'Qty'}</th>
                        <th className="pb-2 pl-3 text-right font-medium whitespace-nowrap">{isZh ? '金额' : 'Amount'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--separator)]">
                      {b.snapshot.map((row, idx) => (
                        <tr key={idx}>
                          <td className="py-1.5 pr-3 text-[var(--text-2)]">{row.pickupPointName}</td>
                          <td className="py-1.5 pr-3 font-medium text-[var(--text)]">{row.itemName}</td>
                          <td className="py-1.5 pr-3 text-[var(--text-3)]">{row.optionSelected || '—'}</td>
                          <td className="py-1.5 text-right font-semibold tabular-nums">{row.qty}</td>
                          <td className="py-1.5 pl-3 text-right tabular-nums">{formatYuan(row.amountCents)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* New Slot Drawer */}
      <Drawer
        open={slotDrawerOpen}
        onOpenChange={setSlotDrawerOpen}
        title={isZh ? '新建供餐餐次' : 'Create Meal Slot'}
        footer={
          <button
            type="button"
            onClick={async () => {
              try {
                await api.createSlot({ siteId: selectedSiteId, ...slotForm })
                await showToast('success', isZh ? '餐次已创建' : 'Slot created')
                setSlotDrawerOpen(false)
                await loadAll()
              } catch (err) {
                await showToast('error', err instanceof Error ? err.message : '创建失败')
              }
            }}
            className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white ln-hover-primary"
          >
            {isZh ? '保存餐次' : 'Save Slot'}
          </button>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="min-w-0">
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">{isZh ? '供餐日期' : 'Service Date'}</label>
              <input
                type="date"
                value={slotForm.serviceDate}
                onChange={(e) => setSlotForm({ ...slotForm, serviceDate: e.target.value })}
                className="ln-input"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">{isZh ? '餐次类型' : 'Meal Type'}</label>
              <AppSelect
                value={slotForm.mealType}
                onValueChange={(v) =>
                  setSlotForm({
                    ...slotForm,
                    mealType: v,
                    crossDay: v === 'supper',
                    title: mealTypeText(v, true),
                  })
                }
                options={[
                  { value: 'breakfast', label: isZh ? '早餐' : 'Breakfast' },
                  { value: 'lunch', label: isZh ? '午餐' : 'Lunch' },
                  { value: 'dinner', label: isZh ? '晚餐' : 'Dinner' },
                  { value: 'supper', label: isZh ? '夜宵（跨日归属）' : 'Supper (Cross-day)' },
                ]}
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">{isZh ? '餐次标题' : 'Title'}</label>
            <input
              type="text"
              value={slotForm.title}
              onChange={(e) => setSlotForm({ ...slotForm, title: e.target.value })}
              className="ln-input"
            />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div className="min-w-0">
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">{isZh ? '截单时间' : 'Cutoff'}</label>
              <input
                type="time"
                value={slotForm.cutoffTime}
                onChange={(e) => setSlotForm({ ...slotForm, cutoffTime: e.target.value })}
                className="ln-input"
              />
            </div>
            <div className="min-w-0">
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">{isZh ? '取餐开始' : 'Pickup Start'}</label>
              <input
                type="time"
                value={slotForm.pickupStart}
                onChange={(e) => setSlotForm({ ...slotForm, pickupStart: e.target.value })}
                className="ln-input"
              />
            </div>
            <div className="min-w-0">
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">{isZh ? '取餐结束' : 'Pickup End'}</label>
              <input
                type="time"
                value={slotForm.pickupEnd}
                onChange={(e) => setSlotForm({ ...slotForm, pickupEnd: e.target.value })}
                className="ln-input"
              />
            </div>
          </div>
        </div>
      </Drawer>

      {/* Add Menu Item Drawer */}
      <Drawer
        open={itemDrawerOpen}
        onOpenChange={setItemDrawerOpen}
        title={isZh ? '添加餐品到餐次' : 'Add Dish to Slot'}
        description={
          itemTargetSlot ? `${itemTargetSlot.serviceDate} · ${mealTypeText(itemTargetSlot.mealType, isZh)}` : undefined
        }
        footer={
          <button
            type="button"
            onClick={async () => {
              if (!itemTargetSlot || !itemForm.name.trim()) return
              try {
                await api.createMenuItem(itemTargetSlot.id, {
                  vendorId: itemForm.vendorId || vendors[0]?.id,
                  name: itemForm.name.trim(),
                  category: itemForm.category,
                  description: itemForm.description.trim(),
                  priceCents: Math.round((parseFloat(itemForm.priceYuan) || 0) * 100),
                  stockLimit: parseInt(itemForm.stockLimit, 10) || 0,
                  allergens: itemForm.allergens
                    .split(/[|、,]/)
                    .map((s) => s.trim())
                    .filter(Boolean),
                  options: itemForm.options
                    .split(/[|、,]/)
                    .map((s) => s.trim())
                    .filter(Boolean),
                })
                await showToast('success', isZh ? '菜品已上架' : 'Dish added')
                setItemDrawerOpen(false)
                setItemForm((f) => ({ ...f, name: '', description: '' }))
                await loadAll()
              } catch (err) {
                await showToast('error', err instanceof Error ? err.message : '添加失败')
              }
            }}
            className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white ln-hover-primary"
          >
            {isZh ? '确认上架' : 'Add Dish'}
          </button>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">{isZh ? '供餐方' : 'Vendor'}</label>
              <AppSelect
                value={itemForm.vendorId}
                onValueChange={(v) => setItemForm({ ...itemForm, vendorId: v })}
                options={vendors.map((v) => ({ value: v.id, label: v.name }))}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">{isZh ? '分类' : 'Category'}</label>
              <AppSelect
                value={itemForm.category}
                onValueChange={(v) => setItemForm({ ...itemForm, category: v })}
                options={['set_meal', 'light', 'noodle', 'vegetarian', 'drink'].map((c) => ({
                  value: c,
                  label: categoryText(c, isZh),
                }))}
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">{isZh ? '餐品名称' : 'Dish Name'}</label>
            <input
              type="text"
              value={itemForm.name}
              onChange={(e) => setItemForm({ ...itemForm, name: e.target.value })}
              placeholder={isZh ? '如：红烧狮子头套餐' : 'Dish name'}
              className="ln-input"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">{isZh ? '单价（元）' : 'Price (CNY)'}</label>
              <input
                type="number"
                step="0.5"
                value={itemForm.priceYuan}
                onChange={(e) => setItemForm({ ...itemForm, priceYuan: e.target.value })}
                className="ln-input"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">{isZh ? '限量份数（0=不限）' : 'Stock Limit (0=∞)'}</label>
              <input
                type="number"
                value={itemForm.stockLimit}
                onChange={(e) => setItemForm({ ...itemForm, stockLimit: e.target.value })}
                className="ln-input"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">{isZh ? '可选规格（用 | 分隔）' : 'Options (| separated)'}</label>
            <input
              type="text"
              value={itemForm.options}
              onChange={(e) => setItemForm({ ...itemForm, options: e.target.value })}
              className="ln-input"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">{isZh ? '过敏原提示（用 | 分隔）' : 'Allergens'}</label>
            <input
              type="text"
              value={itemForm.allergens}
              onChange={(e) => setItemForm({ ...itemForm, allergens: e.target.value })}
              placeholder={isZh ? '花生|海鲜|辣' : 'Peanuts|Seafood'}
              className="ln-input"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">{isZh ? '菜品简介' : 'Description'}</label>
            <textarea
              rows={2}
              value={itemForm.description}
              onChange={(e) => setItemForm({ ...itemForm, description: e.target.value })}
              className="ln-textarea"
            />
          </div>
        </div>
      </Drawer>

      {/* Copy Week Drawer */}
      <Drawer
        open={copyOpen}
        onOpenChange={setCopyOpen}
        title={isZh ? '复制周菜单（自动跳过休假日与供应商休息日）' : 'Copy Weekly Menu'}
        footer={
          <button
            type="button"
            onClick={async () => {
              try {
                const res = await api.copyWeekMenus({
                  siteId: selectedSiteId,
                  sourceStartDate: copySource,
                  targetStartDate: copyTarget,
                })
                await showToast(
                  'success',
                  isZh
                    ? `复制成功：${res.createdSlots} 个餐次，${res.createdItems} 个餐品`
                    : `Copied ${res.createdSlots} slots, ${res.createdItems} dishes`,
                )
                setCopyOpen(false)
                await loadAll()
              } catch (err) {
                await showToast('error', err instanceof Error ? err.message : '复制失败')
              }
            }}
            className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white ln-hover-primary"
          >
            {isZh ? '确认复制' : 'Copy Week'}
          </button>
        }
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="min-w-0">
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">{isZh ? '源周起始日期' : 'Source Start Date'}</label>
            <input
              type="date"
              value={copySource}
              onChange={(e) => setCopySource(e.target.value)}
              className="ln-input"
            />
          </div>
          <div className="min-w-0">
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">{isZh ? '目标周起始日期' : 'Target Start Date'}</label>
            <input
              type="date"
              value={copyTarget}
              onChange={(e) => setCopyTarget(e.target.value)}
              className="ln-input"
            />
          </div>
        </div>
      </Drawer>

      {/* CSV Batch Import Drawer */}
      <Drawer
        open={csvOpen}
        onOpenChange={setCsvOpen}
        title={isZh ? 'CSV 批量排餐导入' : 'CSV Batch Menu Import'}
        description={isZh ? '支持先试跑校验错误行，确认后再提交入库' : 'Dry-run validate before committing'}
        footer={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                try {
                  const res = await api.importMenusCsv({
                    siteId: selectedSiteId,
                    csv: csvText,
                    dryRun: true,
                  })
                  setCsvResult(res)
                } catch (err) {
                  await showToast('error', err instanceof Error ? err.message : '校验失败')
                }
              }}
              className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)] ln-hover-button"
            >
              {isZh ? '预检校验' : 'Dry Run'}
            </button>
            <button
              type="button"
              onClick={async () => {
                try {
                  const res = await api.importMenusCsv({
                    siteId: selectedSiteId,
                    csv: csvText,
                    dryRun: false,
                  })
                  setCsvResult(res)
                  await showToast('success', isZh ? `已导入 ${res.importedCount} 条餐品` : `Imported ${res.importedCount}`)
                  await loadAll()
                } catch (err) {
                  await showToast('error', err instanceof Error ? err.message : '导入失败')
                }
              }}
              className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white ln-hover-primary"
            >
              {isZh ? '确认导入' : 'Import Now'}
            </button>
          </div>
        }
      >
        <div className="space-y-3">
          <p className="text-xs text-[var(--text-3)]">
            {isZh
              ? '列顺序：service_date,meal_type,cutoff_time,vendor_id,item_name,category,price_yuan,stock_limit,allergens,options,description'
              : 'Columns: service_date,meal_type,cutoff_time,vendor_id,item_name,category,price_yuan,stock_limit,allergens,options,description'}
          </p>
          <textarea
            rows={8}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            className="ln-textarea font-mono text-xs"
          />
          {csvResult && (
            <div className="space-y-1.5 rounded-xl bg-[var(--block-2)] p-3 text-xs">
              <div className="font-medium text-[var(--text)] tabular-nums">
                {csvResult.dryRun ? (isZh ? '预检结果：' : 'Preview: ') : isZh ? '导入完成：' : 'Imported: '}
                有效 {csvResult.validCount} 行 / 错误 {csvResult.errorCount} 行
                {!csvResult.dryRun ? ` / 已写入 ${csvResult.importedCount} 条` : ''}
              </div>
              {csvResult.errors.map((e, i) => (
                <div key={i} className="text-[var(--danger-text)]">
                  第 {e.row} 行：{e.error}
                </div>
              ))}
            </div>
          )}
        </div>
      </Drawer>

      {/* Post-lock Supplement / Reduction Drawer */}
      <Drawer
        open={suppOpen}
        onOpenChange={setSuppOpen}
        title={isZh ? '锁单后增补 / 核准减单' : 'Post-Lock Supplement / Reduction'}
        description={isZh ? '原备餐快照保持不可变，额外生成独立调整批次' : 'Original snapshot stays immutable'}
        footer={
          <button
            type="button"
            onClick={async () => {
              if (!suppSlot || !suppForm.itemName.trim()) return
              try {
                await api.createSupplement(suppSlot.id, {
                  vendorId: suppForm.vendorId || vendors[0]?.id,
                  batchType: suppForm.batchType,
                  pickupPointName: suppForm.pickupPointName,
                  itemName: suppForm.itemName.trim(),
                  optionSelected: suppForm.optionSelected,
                  qtyDelta: parseInt(suppForm.qtyDelta, 10) || 1,
                  unitPriceCents: Math.round((parseFloat(suppForm.unitPriceYuan) || 0) * 100),
                  note: suppForm.note.trim(),
                })
                await showToast('success', isZh ? '调整批次已生成' : 'Adjustment batch created')
                setSuppOpen(false)
                await loadAll()
                setSubTab('batches')
              } catch (err) {
                await showToast('error', err instanceof Error ? err.message : '提交失败')
              }
            }}
            className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white ln-hover-primary"
          >
            {isZh ? '生成调整批次' : 'Create Batch'}
          </button>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">{isZh ? '类型' : 'Type'}</label>
              <AppSelect
                value={suppForm.batchType}
                onValueChange={(v) => setSuppForm({ ...suppForm, batchType: v })}
                options={[
                  { value: 'supplement', label: isZh ? '差异增补单 (+)' : 'Supplement (+)' },
                  { value: 'reduction', label: isZh ? '核准减单 (-)' : 'Reduction (-)' },
                ]}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">{isZh ? '供应商' : 'Vendor'}</label>
              <AppSelect
                value={suppForm.vendorId}
                onValueChange={(v) => setSuppForm({ ...suppForm, vendorId: v })}
                options={vendors.map((v) => ({ value: v.id, label: v.name }))}
              />
            </div>
          </div>
          <input
            type="text"
            value={suppForm.itemName}
            onChange={(e) => setSuppForm({ ...suppForm, itemName: e.target.value })}
            placeholder={isZh ? '餐品名称' : 'Dish name'}
            className="ln-input"
          />
          <div className="grid grid-cols-2 gap-3">
            <input
              type="number"
              value={suppForm.qtyDelta}
              onChange={(e) => setSuppForm({ ...suppForm, qtyDelta: e.target.value })}
              placeholder={isZh ? '份数' : 'Qty'}
              className="ln-input"
            />
            <input
              type="number"
              step="0.5"
              value={suppForm.unitPriceYuan}
              onChange={(e) => setSuppForm({ ...suppForm, unitPriceYuan: e.target.value })}
              placeholder={isZh ? '单价（元）' : 'Unit price'}
              className="ln-input"
            />
          </div>
          <input
            type="text"
            value={suppForm.note}
            onChange={(e) => setSuppForm({ ...suppForm, note: e.target.value })}
            placeholder={isZh ? '调整原因（如：临时访客补餐）' : 'Reason'}
            className="ln-input"
          />
        </div>
      </Drawer>

      {/* Print Prep Sheet & Privacy-Safe Meal Labels Drawer */}
      <Drawer
        open={printDrawerOpen}
        onOpenChange={setPrintDrawerOpen}
        title={isZh ? '打印备餐单与餐贴' : 'Print Prep Sheet & Meal Labels'}
        description={
          printSlot ? `${printSlot.serviceDate} · ${mealTypeText(printSlot.mealType, isZh)} · 共 ${printOrders.length} 单` : undefined
        }
        sizeClassName="md:max-w-[700px]"
        footer={
          <div className="flex w-full items-center justify-between gap-3">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--text-2)]">
              <input
                type="checkbox"
                checked={printHideNames}
                onChange={(e) => setPrintHideNames(e.target.checked)}
                className="h-4 w-4 accent-[var(--brand)]"
              />
              <span>{isZh ? '隐藏餐贴真实姓名（隐私模式）' : 'Hide employee names on stickers'}</span>
            </label>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white ln-hover-primary"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>{isZh ? '打印 / 另存 PDF' : 'Print / Save PDF'}</span>
            </button>
          </div>
        }
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {printOrders.flatMap((o) =>
            o.portions.map((p, idx) => (
              <div
                key={p.id}
                className="rounded-xl border border-[var(--separator)] bg-[var(--block-2)] p-3 text-xs"
              >
                <div className="flex items-center justify-between font-mono font-bold text-sm text-[var(--text)]">
                  <span>{o.pickupCode}</span>
                  <span>
                    #{idx + 1}/{o.portions.length}
                  </span>
                </div>
                <div className="mt-1 text-sm font-semibold text-[var(--text)]">
                  {p.itemName}
                  {p.optionSelected ? ` · ${p.optionSelected}` : ''}
                </div>
                <div className="mt-1 text-[var(--text-2)]">
                  {o.pickupPointName} · {p.vendorName}
                </div>
                <div className="mt-1 text-[11px] text-[var(--text-3)]">
                  {printHideNames
                    ? `${isZh ? '单号 ' : 'Order '}${o.orderNo}`
                    : `${o.ownerName || o.guestName} · ${o.orderNo}`}
                </div>
              </div>
            )),
          )}
          {printOrders.length === 0 && (
            <p className="col-span-2 py-8 text-center text-xs text-[var(--text-3)]">
              {isZh ? '该餐次暂无有效订单可打印' : 'No active orders to print'}
            </p>
          )}
        </div>
      </Drawer>

      <VendorShareModal
        open={shareModal.open}
        onOpenChange={(o) => setShareModal((s) => ({ ...s, open: o }))}
        batchNo={shareModal.batchNo}
        vendorName={shareModal.vendorName}
        token={shareModal.token}
        expiresAt={shareModal.expiresAt}
        onRevoke={async () => {
          await api.revokeBatchShare(shareModal.batchId)
          await showToast('success', isZh ? '供应商投影链接已撤销' : 'Link revoked')
          await loadAll()
        }}
      />
    </div>
  )
}
