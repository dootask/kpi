import { useEffect, useState } from 'react'
import { Plus, Upload } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'
import { api } from '@/lib/api'
import { showToast } from '@/lib/host'
import { useI18n } from '@/lib/i18n'
import type { DisplayItem, Store } from '@/lib/types'

interface StoreFixtureDrawerProps {
  open: boolean
  onClose: () => void
  stores: Store[]
  items: DisplayItem[]
  onChanged: () => void
}

export default function StoreFixtureDrawer({
  open,
  onClose,
  stores,
  items,
  onChanged,
}: StoreFixtureDrawerProps) {
  const { t } = useI18n()
  const [section, setSection] = useState<'store' | 'item' | 'import'>('store')
  const [saving, setSaving] = useState(false)

  // New store fields
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [storeType, setStoreType] = useState('standard_cvs')
  const [regionId, setRegionId] = useState('east-china')
  const [address, setAddress] = useState('')

  // New display item fields
  const [extKey, setExtKey] = useState('')
  const [itemName, setItemName] = useState('')
  const [widthMM, setWidthMM] = useState('60')
  const [heightMM, setHeightMM] = useState('220')
  const [depthMM, setDepthMM] = useState('60')

  // CSV import fields
  const [importKind, setImportKind] = useState<'stores' | 'items'>('stores')
  const [csvText, setCsvText] = useState(
    'code,name,store_type,region_id,region_name,timezone\nSH-XH-01,优邻便利·上海徐汇店,standard_cvs,east-china,华东区,Asia/Shanghai',
  )
  const [previewInfo, setPreviewInfo] = useState<{
    id: string
    total_rows: number
    valid_rows: number
    error_rows: number
  } | null>(null)

  useEffect(() => {
    if (!open) {
      setPreviewInfo(null)
    }
  }, [open])

  const handleCreateStore = async () => {
    if (!code.trim() || !name.trim()) {
      void showToast('warning', '请填写门店编码与名称')
      return
    }
    setSaving(true)
    try {
      await api.createStore({
        code: code.trim(),
        name: name.trim(),
        store_type: storeType,
        region_id: regionId,
        region_name: regionId === 'east-china' ? '华东区' : '华南区',
        timezone: 'Asia/Shanghai',
        address: address.trim(),
      })
      void showToast('success', '门店已创建')
      setCode('')
      setName('')
      setAddress('')
      onChanged()
    } catch (e) {
      void showToast('error', (e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const handleCreateItem = async () => {
    if (!extKey.trim() || !itemName.trim()) {
      void showToast('warning', '请填写商品编码与名称')
      return
    }
    setSaving(true)
    try {
      await api.createItem({
        external_key: extKey.trim(),
        name: itemName.trim(),
        width_mm: Number(widthMM) || 0,
        height_mm: Number(heightMM) || 0,
        depth_mm: Number(depthMM) || 0,
      })
      void showToast('success', '陈列商品尺寸快照已保存')
      setExtKey('')
      setItemName('')
      onChanged()
    } catch (e) {
      void showToast('error', (e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const handlePreviewCSV = async () => {
    setSaving(true)
    try {
      const res = await api.previewImport(importKind, `${importKind}.csv`, csvText)
      setPreviewInfo(res)
      void showToast('info', `预检完成：有效 ${res.valid_rows} 行，错误 ${res.error_rows} 行`)
    } catch (e) {
      void showToast('error', (e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const handleCommitCSV = async () => {
    if (!previewInfo) return
    setSaving(true)
    try {
      const res = await api.commitImport(previewInfo.id)
      void showToast('success', `导入提交完成：新增 ${res.created_count}，跳过 ${res.skipped_count}`)
      setPreviewInfo(null)
      onChanged()
    } catch (e) {
      void showToast('error', (e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={t('storesAndFixtures')}
      subtitle={`${stores.length} 门店 · ${items.length} 陈列商品`}
      widthClass="md:max-w-[640px]"
    >
      <div className="space-y-4">
        <div className="inline-flex items-center rounded-[12px] bg-[var(--fill)] p-0.5 select-none">
          {(
            [
              ['store', '门店与货架'],
              ['item', '商品毫米尺寸'],
              ['import', 'CSV 批量导入'],
            ] as const
          ).map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              onClick={() => setSection(k)}
              className={`h-[28px] rounded-[10px] px-3 text-xs font-medium transition-colors ${
                section === k
                  ? 'bg-[var(--segment)] text-[var(--text)]'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
              style={section === k ? { boxShadow: 'var(--segment-shadow)' } : undefined}
            >
              {lbl}
            </button>
          ))}
        </div>

        {section === 'store' ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  门店编码
                </label>
                <input
                  className="pg-input"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="SH-JA-01"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  门店名称
                </label>
                <input
                  className="pg-input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="优邻便利·静安店"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  店型
                </label>
                <AppSelect
                  value={storeType}
                  onValueChange={setStoreType}
                  options={[
                    { value: 'standard_cvs', label: '标准便利店 (standard_cvs)' },
                    { value: 'premium_cvs', label: '精品社区店 (premium_cvs)' },
                  ]}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  所属区域
                </label>
                <AppSelect
                  value={regionId}
                  onValueChange={setRegionId}
                  options={[
                    { value: 'east-china', label: '华东区 (east-china)' },
                    { value: 'south-china', label: '华南区 (south-china)' },
                  ]}
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                门店地址
              </label>
              <input
                className="pg-input"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="选填地址"
              />
            </div>
            <button
              type="button"
              disabled={saving}
              onClick={handleCreateStore}
              className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white transition-colors pg-hover-primary disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>新建门店</span>
            </button>

            <div className="space-y-2 pt-2">
              <div className="text-xs font-semibold text-[var(--text-2)]">
                当前已建模门店与货架
              </div>
              <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
                {stores.map((st) => (
                  <div key={st.id} className="px-3.5 py-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[var(--text)]">
                        {st.code} · {st.name}
                      </span>
                      <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] text-[var(--text-2)]">
                        {st.region_name}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-2 text-[11px] text-[var(--text-3)]">
                      {(st.fixtures || []).map((fx) => (
                        <span key={fx.id}>
                          {fx.code} {fx.name} ({fx.width_mm}×{fx.height_mm}×{fx.depth_mm}mm, {fx.shelves.length}层)
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : null}

        {section === 'item' ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  商品外部编码
                </label>
                <input
                  className="pg-input"
                  value={extKey}
                  onChange={(e) => setExtKey(e.target.value)}
                  placeholder="SKU-DRK-009"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  商品名称
                </label>
                <input
                  className="pg-input"
                  value={itemName}
                  onChange={(e) => setItemName(e.target.value)}
                  placeholder="蜜桃乌龙 500ml"
                />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  宽 (mm)
                </label>
                <input
                  type="number"
                  className="pg-input"
                  value={widthMM}
                  onChange={(e) => setWidthMM(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  高 (mm)
                </label>
                <input
                  type="number"
                  className="pg-input"
                  value={heightMM}
                  onChange={(e) => setHeightMM(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  深 (mm)
                </label>
                <input
                  type="number"
                  className="pg-input"
                  value={depthMM}
                  onChange={(e) => setDepthMM(e.target.value)}
                />
              </div>
            </div>
            <p className="text-[11px] text-[var(--text-3)]">
              任一尺寸为 0 时自动标记为「尺寸未校验」，将阻断陈列方案发布，绝不伪称自动适配。
            </p>
            <button
              type="button"
              disabled={saving}
              onClick={handleCreateItem}
              className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white transition-colors pg-hover-primary disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>新增商品尺寸快照</span>
            </button>

            <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
              {items.map((it) => (
                <div
                  key={it.id}
                  className="flex items-center justify-between gap-2 px-3.5 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium text-[var(--text)]">
                      {it.external_key} · {it.name}
                    </div>
                    <div className="text-[11px] tabular-nums text-[var(--text-3)]">
                      {it.width_mm} × {it.height_mm} × {it.depth_mm} mm
                    </div>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                      it.dimension_status === 'verified'
                        ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                        : 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                    }`}
                  >
                    {it.dimension_status === 'verified'
                      ? t('dimensionVerified')
                      : t('dimensionUnverified')}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {section === 'import' ? (
          <div className="space-y-3">
            <AppSelect
              value={importKind}
              onValueChange={(v) => {
                const k = v as 'stores' | 'items'
                setImportKind(k)
                setPreviewInfo(null)
                setCsvText(
                  k === 'stores'
                    ? 'code,name,store_type,region_id,region_name,timezone\nSH-XH-01,优邻便利·上海徐汇店,standard_cvs,east-china,华东区,Asia/Shanghai'
                    : 'external_key,name,brand,category,width_mm,height_mm,depth_mm\nSKU-DRK-010,西柚苏打 500ml,优邻精选,气泡水,60,220,60',
                )
              }}
              options={[
                { value: 'stores', label: '导入门店 CSV' },
                { value: 'items', label: '导入商品陈列尺寸 CSV' },
              ]}
            />
            <textarea
              className="pg-textarea font-mono text-xs"
              rows={5}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
            />
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={handlePreviewCSV}
                className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] pg-hover-fill"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>预检 CSV</span>
              </button>
              {previewInfo && previewInfo.error_rows === 0 ? (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleCommitCSV}
                  className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white pg-hover-primary"
                >
                  <span>确认提交（{previewInfo.valid_rows} 行）</span>
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </Drawer>
  )
}
