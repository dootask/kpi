import { useState } from 'react'
import {
  Building2,
  Edit3,
  MapPin,
  Plus,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react'
import { UserChip } from '@/components/InventoryBadges'
import {
  createWarehouseApi,
  deleteWarehouseApi,
  updateWarehouseApi,
} from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { confirmAction, pickDooTaskUsers, showToast } from '@/lib/dootask'
import { formatMoney, formatQty, useLocale } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type { Warehouse } from '@/lib/types'

interface WarehousesViewProps {
  warehouses: Array<Warehouse>
  isAdmin: boolean
  onChanged: () => void
  onFilterByWarehouse: (warehouseId: string) => void
}

export function WarehousesView({
  warehouses,
  isAdmin,
  onChanged,
  onFilterByWarehouse,
}: WarehousesViewProps) {
  const { t } = useLocale()
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<Warehouse | null>(null)
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [location, setLocation] = useState('')
  const [managerId, setManagerId] = useState(0)
  const [managerName, setManagerName] = useState('')
  const [remark, setRemark] = useState('')
  const [saving, setSaving] = useState(false)

  const { rendered, state } = useAnimatedPresence(modalOpen, 180)
  useBackLayer(modalOpen, () => setModalOpen(false))

  function openForm(wh: Warehouse | null) {
    setEditing(wh)
    setCode(wh?.code ?? '')
    setName(wh?.name ?? '')
    setLocation(wh?.location ?? '')
    setManagerId(wh?.managerId ?? 0)
    setManagerName(wh?.managerName ?? '')
    setRemark(wh?.remark ?? '')
    setModalOpen(true)
  }

  async function handlePickManager() {
    const picked = await pickDooTaskUsers({
      selected: managerId > 0 ? [managerId] : undefined,
      max: 1,
    })
    if (picked === null) {
      await showToast('info', '独立模式请直接填写仓管负责人姓名')
      return
    }
    const first = picked[0]
    if (first) {
      setManagerId(first.userid)
      setManagerName(first.nickname)
    } else {
      setManagerId(0)
      setManagerName('')
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    if (!code.trim() || !name.trim()) {
      await showToast('warning', '请填写仓库编码和名称')
      return
    }
    setSaving(true)
    try {
      const payload = {
        code: code.trim(),
        name: name.trim(),
        location: location.trim(),
        managerId,
        managerName: managerName.trim(),
        remark: remark.trim(),
      }
      if (editing) {
        await updateWarehouseApi(editing.id, payload)
        await showToast('success', '仓库信息已更新')
      } else {
        await createWarehouseApi(payload)
        await showToast('success', '仓库创建成功')
      }
      setModalOpen(false)
      onChanged()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete(wh: Warehouse) {
    const ok = await confirmAction({
      title: '删除仓库',
      content: `确定要删除仓库「${wh.name}」吗？仅允许删除在库库存为 0 的空仓库。`,
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deleteWarehouseApi(wh.id)
      await showToast('success', '仓库已删除')
      onChanged()
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs text-[var(--text-2)]">
          共 {warehouses.length} 个仓库 · 汇总库存货值{' '}
          <strong className="tabular-nums text-[var(--text)]">
            {formatMoney(
              warehouses.reduce((acc, w) => acc + w.totalValue, 0),
              true,
            )}
          </strong>
        </div>
        {isAdmin && (
          <button
            type="button"
            onClick={() => openForm(null)}
            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--primary-soft)] px-3 text-xs font-semibold text-[var(--primary-text)] transition hover:bg-[var(--primary-soft-hover)]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t('newWarehouse')}</span>
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
        {warehouses.map((wh) => (
          <div
            key={wh.id}
            onClick={() => onFilterByWarehouse(wh.id)}
            className="cursor-pointer rounded-2xl bg-[var(--block)] p-4 inv-card-hover"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--primary-soft)] text-[var(--primary-text)]">
                  <Building2 className="h-4.5 w-4.5" />
                </span>
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-[var(--text)]">
                    {wh.name}
                  </div>
                  <div className="font-mono text-[11px] text-[var(--text-3)]">
                    {wh.code}
                  </div>
                </div>
              </div>
              {isAdmin && (
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      openForm(wh)
                    }}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] inv-hover-fill hover:text-[var(--text)]"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      void handleDelete(wh)
                    }}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] inv-hover-fill hover:text-[var(--danger-text)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>

            <div className="mt-3.5 grid grid-cols-3 gap-2 rounded-xl bg-[var(--fill-subtle)] p-2.5 text-center">
              <div>
                <div className="text-[10px] text-[var(--text-3)]">在库 SKU</div>
                <div className="mt-0.5 text-sm font-bold tabular-nums text-[var(--text)]">
                  {wh.skuCount}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-[var(--text-3)]">总件数</div>
                <div className="mt-0.5 text-sm font-bold tabular-nums text-[var(--text)]">
                  {formatQty(wh.totalQty)}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-[var(--text-3)]">库存货值</div>
                <div className="mt-0.5 text-sm font-bold tabular-nums text-[var(--primary-text)]">
                  {formatMoney(wh.totalValue, true)}
                </div>
              </div>
            </div>

            <div className="mt-3 space-y-1.5 text-xs text-[var(--text-2)]">
              {wh.location && (
                <div className="flex items-center gap-1.5 truncate">
                  <MapPin className="h-3.5 w-3.5 shrink-0 text-[var(--text-3)]" />
                  <span className="truncate">{wh.location}</span>
                </div>
              )}
              <div className="flex items-center justify-between gap-2 pt-0.5">
                <UserChip
                  userid={wh.managerId}
                  name={wh.managerName || '未指定仓管'}
                  size="xs"
                />
                <span className="text-[11px] font-medium text-[var(--primary-text)]">
                  查看在库商品 →
                </span>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Add/Edit Warehouse Modal */}
      {rendered && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]">
          <div
            data-state={state}
            onClick={() => setModalOpen(false)}
            className="inv-backdrop fixed inset-0 bg-[var(--mask)]"
          />
          <div
            role="dialog"
            aria-modal="true"
            data-state={state}
            className="inv-modal-panel relative z-10 flex max-h-full w-full max-w-md flex-col overflow-hidden rounded-2xl bg-[var(--block)]"
            style={{ boxShadow: 'var(--overlay-shadow)' }}
          >
            <div className="flex shrink-0 items-center justify-between border-b border-[var(--separator)] px-5 py-3.5">
              <h3 className="text-sm font-semibold text-[var(--text)]">
                {editing ? '编辑仓库' : t('newWarehouse')}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-2)] inv-hover-fill"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSave} className="flex min-h-0 flex-1 flex-col overflow-hidden">
              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    {t('warehouseCode')} *
                  </label>
                  <input
                    type="text"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="WH-SOUTH"
                    className="inv-input font-mono"
                    required
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    {t('warehouseName')} *
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="华南分仓"
                    className="inv-input"
                    required
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {t('location')}
                </label>
                <input
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="城市 / 园区 / 楼层"
                  className="inv-input"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {t('manager')}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={managerName}
                    onChange={(e) => {
                      setManagerName(e.target.value)
                      setManagerId(0)
                    }}
                    placeholder="仓管员姓名"
                    className="inv-input flex-1"
                  />
                  <button
                    type="button"
                    onClick={handlePickManager}
                    className="inline-flex h-10 md:h-8 shrink-0 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] transition inv-hover-fill"
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    <span>选人</span>
                  </button>
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {t('remark')}
                </label>
                <textarea
                  value={remark}
                  onChange={(e) => setRemark(e.target.value)}
                  className="inv-textarea"
                  placeholder="仓库定位与存放范围..."
                />
              </div>
              </div>
              <div className="flex shrink-0 justify-end gap-2 border-t border-[var(--separator)] px-5 py-3">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="h-10 md:h-8 rounded-full bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] inv-hover-fill"
                >
                  {t('cancel')}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="h-10 md:h-8 rounded-full bg-[var(--brand)] px-5 text-xs font-medium text-white inv-hover-primary disabled:opacity-50"
                >
                  {saving ? t('saving') : t('save')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
