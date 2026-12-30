import { useEffect, useState } from 'react'
import {
  Box,
  Building2,
  FileCode2,
  PackageCheck,
  Plus,
  ShoppingBag,
  Trash2,
  Upload,
} from 'lucide-react'
import { RightDrawer } from '@/components/RightDrawer'
import { AppSelect } from '@/components/AppSelect'
import { api } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type {
  BoxTemplate,
  DocTemplate,
  Goods,
  ImportPreviewResult,
  Party,
  SourceOrder,
} from '@/lib/types'

interface MastersTabProps {
  parties: Party[]
  goods: Goods[]
  boxes: BoxTemplate[]
  orders: SourceOrder[]
  templates: DocTemplate[]
  canManage: boolean
  initialSubTab?: MasterSubTab
  highlightId?: string
  onSubTabChange?: (subTab: MasterSubTab) => void
  onReload: () => Promise<void>
}

type MasterSubTab = 'parties' | 'goods' | 'boxes' | 'orders' | 'templates'

export function MastersTab({
  parties,
  goods,
  boxes,
  orders,
  templates,
  canManage,
  initialSubTab = 'parties',
  highlightId = '',
  onSubTabChange,
  onReload,
}: MastersTabProps) {
  const { locale, t } = useI18n()
  const [subTab, setSubTab] = useState<MasterSubTab>(initialSubTab)

  useEffect(() => {
    setSubTab(initialSubTab)
  }, [initialSubTab])

  useEffect(() => {
    if (!highlightId) return
    const timer = window.setTimeout(() => {
      const target = document.querySelector(`[data-entity-id="${CSS.escape(highlightId)}"]`)
      target?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }, 80)
    return () => window.clearTimeout(timer)
  }, [highlightId, subTab])

  // Party Drawer
  const [partyDrawerOpen, setPartyDrawerOpen] = useState(false)
  const [editingParty, setEditingParty] = useState<Party | null>(null)
  const [pType, setPType] = useState<Party['party_type']>('shipper')
  const [pCode, setPCode] = useState('')
  const [pNameEN, setPNameEN] = useState('')
  const [pNameZH, setPNameZH] = useState('')
  const [pAddrEN, setPAddrEN] = useState('')
  const [pCountry, setPCountry] = useState('')
  const [pTax, setPTax] = useState('')
  const [pBank, setPBank] = useState('')

  // Goods Drawer
  const [goodsDrawerOpen, setGoodsDrawerOpen] = useState(false)
  const [gSKU, setGSKU] = useState('')
  const [gNameEN, setGNameEN] = useState('')
  const [gNameZH, setGNameZH] = useState('')
  const [gHS, setGHS] = useState('')
  const [gOrigin, setGOrigin] = useState('CN')
  const [gUnit, setGUnit] = useState('PCS')
  const [gPrice, setGPrice] = useState('10.00')
  const [gCost, setGCost] = useState('6.00')

  // Box Drawer
  const [boxDrawerOpen, setBoxDrawerOpen] = useState(false)
  const [bCode, setBCode] = useState('')
  const [bName, setBName] = useState('')
  const [bL, setBL] = useState('60')
  const [bW, setBW] = useState('40')
  const [bH, setBH] = useState('50')
  const [bTare, setBTare] = useState('1.500')
  const [bType, setBType] = useState('CTN')

  // Order Drawer
  const [orderDrawerOpen, setOrderDrawerOpen] = useState(false)
  const [oNo, setONo] = useState('')
  const [oCustomer, setOCustomer] = useState('')
  const [oCurrency, setOCurrency] = useState('USD')
  const [oGoodsId, setOGoodsId] = useState('')
  const [oQty, setOQty] = useState('100')
  const [oPrice, setOPrice] = useState('10.00')

  // Template Drawer
  const [tplDrawerOpen, setTplDrawerOpen] = useState(false)
  const [tplCode, setTplCode] = useState('')
  const [tplName, setTplName] = useState('')
  const [tplLang, setTplLang] = useState('bilingual')
  const [tplHeader, setTplHeader] = useState('{{shipper_name_en}}')
  const [tplFooter, setTplFooter] = useState('Certified true and correct.')

  // Import Drawer
  const [importOpen, setImportOpen] = useState(false)
  const [importTarget, setImportTarget] = useState<'goods' | 'parties'>('goods')
  const [importFile, setImportFile] = useState<File | null>(null)
  const [importPreview, setImportPreview] = useState<ImportPreviewResult | null>(null)
  const [importing, setImporting] = useState(false)

  const openPartyForm = (p: Party | null) => {
    setEditingParty(p)
    if (p) {
      setPType(p.party_type)
      setPCode(p.code)
      setPNameEN(p.name_en)
      setPNameZH(p.name_zh)
      setPAddrEN(p.address_en)
      setPCountry(p.country_name)
      setPTax(p.tax_id)
      setPBank(p.bank_info)
    } else {
      setPType('consignee')
      setPCode('')
      setPNameEN('')
      setPNameZH('')
      setPAddrEN('')
      setPCountry('')
      setPTax('')
      setPBank('')
    }
    setPartyDrawerOpen(true)
  }

  const saveParty = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      const payload = {
        party_type: pType,
        code: pCode,
        name_en: pNameEN,
        name_zh: pNameZH,
        address_en: pAddrEN,
        country_name: pCountry,
        tax_id: pTax,
        bank_info: pBank,
      }
      if (editingParty) {
        await api.updateParty(editingParty.id, payload)
        void showToast('success', locale === 'zh' ? '抬头已更新（已发放旧快照不受影响）' : 'Party updated (issued snapshots unaffected)')
      } else {
        await api.createParty(payload)
        void showToast('success', locale === 'zh' ? '已新增抬头资料' : 'Party created')
      }
      setPartyDrawerOpen(false)
      await onReload()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Save failed')
    }
  }

  const saveGoods = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      await api.createGoods({
        sku: gSKU,
        name_en: gNameEN,
        name_zh: gNameZH,
        hs_code: gHS,
        origin_country: gOrigin,
        unit: gUnit,
        default_unit_price: gPrice,
        internal_cost: gCost,
      })
      void showToast('success', locale === 'zh' ? '已新增商品资料' : 'Goods created')
      setGoodsDrawerOpen(false)
      await onReload()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Save failed')
    }
  }

  const saveBox = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      await api.createBox({
        code: bCode,
        name: bName,
        length_cm: bL,
        width_cm: bW,
        height_cm: bH,
        tare_weight_kg: bTare,
        package_type: bType,
      })
      void showToast('success', locale === 'zh' ? '已新增箱规模板' : 'Box template created')
      setBoxDrawerOpen(false)
      await onReload()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Save failed')
    }
  }

  const saveOrder = async (e: React.FormEvent) => {
    e.preventDefault()
    const g = goods.find((x) => x.id === oGoodsId) ?? goods[0]
    if (!g) return
    try {
      await api.createOrder({
        order_no: oNo,
        customer_name: oCustomer,
        currency: oCurrency,
        lines: [
          {
            id: '',
            order_id: '',
            line_no: 1,
            goods_id: g.id,
            sku: g.sku,
            name_en: g.name_en,
            name_zh: g.name_zh,
            hs_code: g.hs_code,
            origin_country: g.origin_country,
            unit: g.unit,
            ordered_qty: oQty,
            unit_price: oPrice,
            internal_cost: g.internal_cost,
          },
        ],
      })
      void showToast('success', locale === 'zh' ? '已新增来源订单' : 'Source order created')
      setOrderDrawerOpen(false)
      await onReload()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Save failed')
    }
  }

  const saveTemplate = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      await api.createTemplate({
        code: tplCode,
        name: tplName,
        lang: tplLang,
        header_title: tplHeader,
        footer_note: tplFooter,
        show_logo: true,
      })
      void showToast('success', locale === 'zh' ? '已创建单证模板' : 'Template created')
      setTplDrawerOpen(false)
      await onReload()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Template rejected')
    }
  }

  const handleFileChange = async (file: File | null) => {
    setImportFile(file)
    setImportPreview(null)
    if (!file) return
    setImporting(true)
    try {
      const prev = await api.previewImportFile(importTarget, file)
      setImportPreview(prev)
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Preview failed')
    } finally {
      setImporting(false)
    }
  }

  const handleCommitImport = async () => {
    if (!importFile) return
    setImporting(true)
    try {
      const res = await api.commitImportFile(importTarget, importFile)
      void showToast(
        'success',
        locale === 'zh'
          ? `导入完成：新增 ${res.created_rows}，更新 ${res.updated_rows}，公式中和 ${res.formula_fixed}`
          : `Imported: ${res.created_rows} created, ${res.updated_rows} updated`,
      )
      setImportOpen(false)
      setImportFile(null)
      setImportPreview(null)
      await onReload()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Import failed')
    } finally {
      setImporting(false)
    }
  }

  return (
    <div className="space-y-4">
      {/* Sub-navigation & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="inline-flex overflow-x-auto td-no-scrollbar rounded-[12px] bg-[var(--fill)] p-0.5 max-w-full">
          {(
            [
              { id: 'parties', label: t('masterParties'), icon: Building2, count: parties.length },
              { id: 'goods', label: t('masterGoods'), icon: PackageCheck, count: goods.length },
              { id: 'boxes', label: t('masterBoxes'), icon: Box, count: boxes.length },
              { id: 'orders', label: t('masterOrders'), icon: ShoppingBag, count: orders.length },
              { id: 'templates', label: t('masterTemplates'), icon: FileCode2, count: templates.length },
            ] as const
          ).map((item) => {
            const Icon = item.icon
            const active = subTab === item.id
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setSubTab(item.id)
                  onSubTabChange?.(item.id)
                }}
                className={`inline-flex h-[28px] shrink-0 items-center gap-1.5 rounded-[10px] px-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
                style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span>{item.label}</span>
                <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--fill)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--text-2)]">
                  <span>{item.count}</span>
                </span>
              </button>
            )
          })}
        </div>

        <div className="flex items-center gap-2">
          {canManage && (subTab === 'parties' || subTab === 'goods') && (
            <button
              type="button"
              onClick={() => {
                setImportTarget(subTab)
                setImportFile(null)
                setImportPreview(null)
                setImportOpen(true)
              }}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>{t('importCsvXlsx')}</span>
            </button>
          )}
          {canManage && (
            <button
              type="button"
              onClick={() => {
                if (subTab === 'parties') openPartyForm(null)
                else if (subTab === 'goods') setGoodsDrawerOpen(true)
                else if (subTab === 'boxes') setBoxDrawerOpen(true)
                else if (subTab === 'orders') {
                  setOGoodsId(goods[0]?.id ?? '')
                  setOrderDrawerOpen(true)
                } else setTplDrawerOpen(true)
              }}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white hover:bg-[var(--brand-hover)]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>
                {subTab === 'parties'
                  ? t('addParty')
                  : subTab === 'goods'
                    ? t('addGoods')
                    : subTab === 'boxes'
                      ? t('addBox')
                      : subTab === 'orders'
                        ? t('addOrder')
                        : t('addTemplate')}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Sub-tab 1: Parties */}
      {subTab === 'parties' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {parties.map((p) => (
            <div
              key={p.id}
              data-entity-id={p.id}
              className={`td-card-hover rounded-2xl bg-[var(--block)] p-4 space-y-2 ${
                highlightId === p.id ? 'ring-2 ring-[var(--brand)]' : ''
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="rounded bg-[var(--primary-soft)] px-1.5 py-0.5 text-[10px] font-semibold uppercase text-[var(--primary-text)]">
                      {p.party_type}
                    </span>
                    <span className="font-mono text-xs text-[var(--text-3)]">{p.code}</span>
                  </div>
                  <div className="mt-1 font-semibold text-sm text-[var(--text)]">{p.name_en}</div>
                  {p.name_zh && <div className="text-xs text-[var(--text-2)]">{p.name_zh}</div>}
                </div>
                {canManage && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openPartyForm(p)}
                      className="inline-flex h-7 items-center rounded-lg bg-[var(--fill)] px-2 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-hover)]"
                    >
                      {t('edit')}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const ok = await confirmAction({
                          title: `${t('delete')} ${p.code}`,
                          message: locale === 'zh' ? '停用该抬头资料？历史已发放快照不受影响。' : 'Deactivate this party? Issued snapshots remain intact.',
                          danger: true,
                        })
                        if (ok) {
                          await api.deleteParty(p.id)
                          await onReload()
                        }
                      }}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--danger-text)] hover:bg-[var(--danger-soft)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>
              <div className="text-xs text-[var(--text-2)]">{p.address_en || '—'}</div>
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[var(--text-3)]">
                {p.country_name && <span>{p.country_name}</span>}
                {p.tax_id && <span className="font-mono">TAX: {p.tax_id}</span>}
                {p.contact_name && <span>{p.contact_name}</span>}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Sub-tab 2: Goods & HS Codes */}
      {subTab === 'goods' && (
        <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
          <div className="min-w-0 overflow-x-auto">
            <table className="w-full border-collapse text-left text-[13px]">
              <thead>
                <tr className="border-b border-[var(--separator)] text-xs font-medium text-[var(--text-3)]">
                  <th className="py-3 pl-4 pr-3 whitespace-nowrap">SKU</th>
                  <th className="py-3 px-3 whitespace-nowrap">{locale === 'zh' ? '中英文品名' : 'Goods Name'}</th>
                  <th className="py-3 px-3 whitespace-nowrap">HS Code</th>
                  <th className="py-3 px-3 whitespace-nowrap">{locale === 'zh' ? '原产地 / 单位' : 'Origin / Unit'}</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">{locale === 'zh' ? '出口单价' : 'Unit Price'}</th>
                  <th className="py-3 pl-3 pr-4 text-right whitespace-nowrap">{locale === 'zh' ? '内部成本(不外发)' : 'Internal Cost'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--separator)]">
                {goods.map((g) => (
                  <tr
                    key={g.id}
                    data-entity-id={g.id}
                    className={`td-row-hover ${highlightId === g.id ? 'bg-[var(--primary-soft)]' : ''}`}
                  >
                    <td className="py-3 pl-4 pr-3 font-mono font-semibold text-[var(--text)] whitespace-nowrap">{g.sku}</td>
                    <td className="py-3 px-3">
                      <div className="font-medium text-[var(--text)]">{g.name_en}</div>
                      <div className="text-xs text-[var(--text-3)]">{g.name_zh}</div>
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums text-[var(--text)] whitespace-nowrap">{g.hs_code}</td>
                    <td className="py-3 px-3 whitespace-nowrap text-[var(--text-2)]">{g.origin_country} / {g.unit}</td>
                    <td className="py-3 px-3 text-right tabular-nums font-medium whitespace-nowrap">
                      {g.default_currency} {g.default_unit_price}
                    </td>
                    <td className="py-3 pl-3 pr-4 text-right tabular-nums text-[var(--text-3)] whitespace-nowrap">
                      {g.default_currency} {g.internal_cost}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Sub-tab 3: Box Templates */}
      {subTab === 'boxes' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {boxes.map((b) => {
            const cbm = (
              (parseFloat(b.length_cm) / 100) *
              (parseFloat(b.width_cm) / 100) *
              (parseFloat(b.height_cm) / 100)
            ).toFixed(3)
            return (
              <div key={b.id} className="td-card-hover rounded-2xl bg-[var(--block)] p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-semibold text-[var(--primary-text)]">{b.code}</span>
                  <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-2)]">
                    {b.package_type}
                  </span>
                </div>
                <div className="font-semibold text-sm text-[var(--text)]">{b.name}</div>
                <div className="text-xs text-[var(--text-2)] tabular-nums">
                  {b.length_cm} × {b.width_cm} × {b.height_cm} cm = <strong>{cbm} m³</strong>
                </div>
                <div className="text-xs text-[var(--text-3)] tabular-nums">
                  {locale === 'zh' ? '皮重' : 'Tare'}: {b.tare_weight_kg} kg · Max G.W.: {b.max_gross_weight_kg} kg
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Sub-tab 4: Source Orders */}
      {subTab === 'orders' && (
        <div className="space-y-3">
          {orders.map((o) => (
            <div
              key={o.id}
              data-entity-id={o.id}
              className={`rounded-2xl bg-[var(--block)] p-4 space-y-2.5 ${
                highlightId === o.id ? 'ring-2 ring-[var(--brand)]' : ''
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-mono text-sm font-semibold text-[var(--text)]">{o.order_no}</span>
                  <span className="ml-2 text-xs text-[var(--text-2)]">{o.customer_name}</span>
                </div>
                <div className="text-sm font-semibold tabular-nums text-[var(--primary-text)]">
                  {o.currency} {o.total_amount}
                </div>
              </div>
              <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)] px-3">
                {o.lines.map((ln) => (
                  <div key={ln.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs">
                    <div>
                      <span className="font-semibold text-[var(--text)]">{ln.sku}</span>
                      <span className="ml-2 text-[var(--text-2)]">{ln.name_en}</span>
                    </div>
                    <div className="flex items-center gap-3 tabular-nums">
                      <span>{locale === 'zh' ? '订单量' : 'Ordered'}: <strong>{ln.ordered_qty}</strong></span>
                      <span className="text-[var(--info-text)]">{locale === 'zh' ? '已分配' : 'Alloc'}: {ln.allocated_qty}</span>
                      <span className={Number(ln.remaining_qty) > 0 ? 'font-semibold text-[var(--primary-text)]' : 'text-[var(--text-3)]'}>
                        {locale === 'zh' ? '剩余' : 'Rem'}: {ln.remaining_qty} {ln.unit}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Sub-tab 5: Document Templates */}
      {subTab === 'templates' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {templates.map((tpl) => (
            <div key={tpl.id} className="td-card-hover rounded-2xl bg-[var(--block)] p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-semibold text-[var(--primary-text)]">{tpl.code}</span>
                <span className="rounded bg-[var(--fill)] px-2 py-0.5 text-[10px] font-medium uppercase text-[var(--text-2)]">
                  {tpl.lang} · v{tpl.version}
                </span>
              </div>
              <div className="font-semibold text-sm text-[var(--text)]">{tpl.name}</div>
              <div className="rounded-lg bg-[var(--block-2)] p-2.5 text-xs text-[var(--text-2)] space-y-1 font-mono">
                <div>Header: {tpl.header_title || '—'}</div>
                <div>Footer: {tpl.footer_note || '—'}</div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Party Drawer */}
      <RightDrawer
        open={partyDrawerOpen}
        onOpenChange={setPartyDrawerOpen}
        title={editingParty ? `${t('edit')} · ${editingParty.code}` : t('addParty')}
        footer={
          <>
            <button type="button" onClick={() => setPartyDrawerOpen(false)} className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)]">{t('cancel')}</button>
            <button type="submit" form="party-form" className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white">{t('save')}</button>
          </>
        }
      >
        <form id="party-form" onSubmit={saveParty} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">{locale === 'zh' ? '主体角色' : 'Party Type'}</label>
              <AppSelect value={pType} onValueChange={(v) => setPType(v as Party['party_type'])} options={[
                { value: 'shipper', label: 'Shipper / Exporter' },
                { value: 'consignee', label: 'Consignee' },
                { value: 'notify', label: 'Notify Party' },
                { value: 'forwarder', label: 'Forwarder' },
              ]} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">{locale === 'zh' ? '编码 *' : 'Code *'}</label>
              <input type="text" value={pCode} onChange={(e) => setPCode(e.target.value)} className="td-input font-mono" required />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">{locale === 'zh' ? '英文抬头 *' : 'Legal Name (EN) *'}</label>
            <input type="text" value={pNameEN} onChange={(e) => setPNameEN(e.target.value)} className="td-input" required />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">{locale === 'zh' ? '中文名称' : 'Name (ZH)'}</label>
            <input type="text" value={pNameZH} onChange={(e) => setPNameZH(e.target.value)} className="td-input" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">{locale === 'zh' ? '英文地址' : 'Address (EN)'}</label>
            <textarea rows={2} value={pAddrEN} onChange={(e) => setPAddrEN(e.target.value)} className="td-textarea" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">{locale === 'zh' ? '国家/地区' : 'Country'}</label>
              <input type="text" value={pCountry} onChange={(e) => setPCountry(e.target.value)} className="td-input" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">{locale === 'zh' ? '税号 / EORI' : 'Tax ID / EORI'}</label>
              <input type="text" value={pTax} onChange={(e) => setPTax(e.target.value)} className="td-input font-mono" />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">{locale === 'zh' ? '收款银行信息 (CI 页脚)' : 'Bank Info'}</label>
            <textarea rows={2} value={pBank} onChange={(e) => setPBank(e.target.value)} className="td-textarea" />
          </div>
        </form>
      </RightDrawer>

      {/* Goods Drawer */}
      <RightDrawer
        open={goodsDrawerOpen}
        onOpenChange={setGoodsDrawerOpen}
        title={t('addGoods')}
        footer={
          <>
            <button type="button" onClick={() => setGoodsDrawerOpen(false)} className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)]">{t('cancel')}</button>
            <button type="submit" form="goods-form" className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white">{t('save')}</button>
          </>
        }
      >
        <form id="goods-form" onSubmit={saveGoods} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <div><label className="mb-1 block text-xs font-medium text-[var(--text-2)]">SKU *</label><input type="text" value={gSKU} onChange={(e) => setGSKU(e.target.value)} className="td-input font-mono" required /></div>
            <div><label className="mb-1 block text-xs font-medium text-[var(--text-2)]">HS Code (保留前导零)</label><input type="text" value={gHS} onChange={(e) => setGHS(e.target.value)} className="td-input font-mono" placeholder="0805100010" /></div>
          </div>
          <div><label className="mb-1 block text-xs font-medium text-[var(--text-2)]">Description (EN) *</label><input type="text" value={gNameEN} onChange={(e) => setGNameEN(e.target.value)} className="td-input" required /></div>
          <div><label className="mb-1 block text-xs font-medium text-[var(--text-2)]">中文品名</label><input type="text" value={gNameZH} onChange={(e) => setGNameZH(e.target.value)} className="td-input" /></div>
          <div className="grid grid-cols-4 gap-2.5">
            <div><label className="mb-1 block text-xs font-medium text-[var(--text-2)]">Origin</label><input type="text" value={gOrigin} onChange={(e) => setGOrigin(e.target.value)} className="td-input" /></div>
            <div><label className="mb-1 block text-xs font-medium text-[var(--text-2)]">Unit</label><input type="text" value={gUnit} onChange={(e) => setGUnit(e.target.value)} className="td-input" /></div>
            <div><label className="mb-1 block text-xs font-medium text-[var(--text-2)]">Price</label><input type="number" step="any" value={gPrice} onChange={(e) => setGPrice(e.target.value)} className="td-input tabular-nums" /></div>
            <div><label className="mb-1 block text-xs font-medium text-[var(--text-2)]">Cost</label><input type="number" step="any" value={gCost} onChange={(e) => setGCost(e.target.value)} className="td-input tabular-nums" /></div>
          </div>
        </form>
      </RightDrawer>

      {/* Box Drawer */}
      <RightDrawer
        open={boxDrawerOpen}
        onOpenChange={setBoxDrawerOpen}
        title={t('addBox')}
        footer={
          <>
            <button type="button" onClick={() => setBoxDrawerOpen(false)} className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)]">{t('cancel')}</button>
            <button type="submit" form="box-form" className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white">{t('save')}</button>
          </>
        }
      >
        <form id="box-form" onSubmit={saveBox} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <div><label className="mb-1 block text-xs font-medium text-[var(--text-2)]">Code *</label><input type="text" value={bCode} onChange={(e) => setBCode(e.target.value)} className="td-input font-mono" required /></div>
            <div><label className="mb-1 block text-xs font-medium text-[var(--text-2)]">Type</label><AppSelect value={bType} onValueChange={setBType} options={[{ value: 'CTN', label: 'CTN' }, { value: 'PLT', label: 'PLT' }, { value: 'WOODEN_CASE', label: 'WOODEN_CASE' }]} /></div>
          </div>
          <div><label className="mb-1 block text-xs font-medium text-[var(--text-2)]">Name *</label><input type="text" value={bName} onChange={(e) => setBName(e.target.value)} className="td-input" required /></div>
          <div className="grid grid-cols-4 gap-2">
            <div><label className="mb-1 block text-xs font-medium text-[var(--text-2)]">L (cm)</label><input type="number" step="any" value={bL} onChange={(e) => setBL(e.target.value)} className="td-input tabular-nums" required /></div>
            <div><label className="mb-1 block text-xs font-medium text-[var(--text-2)]">W (cm)</label><input type="number" step="any" value={bW} onChange={(e) => setBW(e.target.value)} className="td-input tabular-nums" required /></div>
            <div><label className="mb-1 block text-xs font-medium text-[var(--text-2)]">H (cm)</label><input type="number" step="any" value={bH} onChange={(e) => setBH(e.target.value)} className="td-input tabular-nums" required /></div>
            <div><label className="mb-1 block text-xs font-medium text-[var(--text-2)]">Tare kg</label><input type="number" step="any" value={bTare} onChange={(e) => setBTare(e.target.value)} className="td-input tabular-nums" /></div>
          </div>
        </form>
      </RightDrawer>

      {/* Order Drawer */}
      <RightDrawer
        open={orderDrawerOpen}
        onOpenChange={setOrderDrawerOpen}
        title={t('addOrder')}
        footer={
          <>
            <button type="button" onClick={() => setOrderDrawerOpen(false)} className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)]">{t('cancel')}</button>
            <button type="submit" form="order-form" className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white">{t('save')}</button>
          </>
        }
      >
        <form id="order-form" onSubmit={saveOrder} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <div><label className="mb-1 block text-xs font-medium text-[var(--text-2)]">Order No *</label><input type="text" value={oNo} onChange={(e) => setONo(e.target.value)} className="td-input font-mono" placeholder="ORD-202612-2001" required /></div>
            <div><label className="mb-1 block text-xs font-medium text-[var(--text-2)]">Currency</label><AppSelect value={oCurrency} onValueChange={setOCurrency} options={[{ value: 'USD', label: 'USD' }, { value: 'EUR', label: 'EUR' }, { value: 'CNY', label: 'CNY' }]} /></div>
          </div>
          <div><label className="mb-1 block text-xs font-medium text-[var(--text-2)]">Customer *</label><input type="text" value={oCustomer} onChange={(e) => setOCustomer(e.target.value)} className="td-input" required /></div>
          <div><label className="mb-1 block text-xs font-medium text-[var(--text-2)]">Goods SKU</label><AppSelect value={oGoodsId} onValueChange={(v) => { setOGoodsId(v); const g = goods.find((x) => x.id === v); if (g) setOPrice(g.default_unit_price) }} options={goods.map((g) => ({ value: g.id, label: `${g.sku} · ${g.name_en}` }))} /></div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="mb-1 block text-xs font-medium text-[var(--text-2)]">Ordered Qty *</label><input type="number" step="any" value={oQty} onChange={(e) => setOQty(e.target.value)} className="td-input tabular-nums" required /></div>
            <div><label className="mb-1 block text-xs font-medium text-[var(--text-2)]">Unit Price *</label><input type="number" step="any" value={oPrice} onChange={(e) => setOPrice(e.target.value)} className="td-input tabular-nums" required /></div>
          </div>
        </form>
      </RightDrawer>

      {/* Template Drawer */}
      <RightDrawer
        open={tplDrawerOpen}
        onOpenChange={setTplDrawerOpen}
        title={t('addTemplate')}
        description={locale === 'zh' ? '仅允许白名单变量 {{shipper_name_en}} 等，拒绝宏/脚本/外链' : 'Whitelisted variables only; scripts, macros, and external URLs rejected'}
        footer={
          <>
            <button type="button" onClick={() => setTplDrawerOpen(false)} className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)]">{t('cancel')}</button>
            <button type="submit" form="tpl-form" className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white">{t('save')}</button>
          </>
        }
      >
        <form id="tpl-form" onSubmit={saveTemplate} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <div><label className="mb-1 block text-xs font-medium text-[var(--text-2)]">Code *</label><input type="text" value={tplCode} onChange={(e) => setTplCode(e.target.value)} className="td-input font-mono" required /></div>
            <div><label className="mb-1 block text-xs font-medium text-[var(--text-2)]">Language</label><AppSelect value={tplLang} onValueChange={setTplLang} options={[{ value: 'bilingual', label: 'Bilingual' }, { value: 'en', label: 'English' }, { value: 'zh', label: 'Chinese' }]} /></div>
          </div>
          <div><label className="mb-1 block text-xs font-medium text-[var(--text-2)]">Template Name *</label><input type="text" value={tplName} onChange={(e) => setTplName(e.target.value)} className="td-input" required /></div>
          <div><label className="mb-1 block text-xs font-medium text-[var(--text-2)]">Header Title</label><input type="text" value={tplHeader} onChange={(e) => setTplHeader(e.target.value)} className="td-input font-mono text-xs" /></div>
          <div><label className="mb-1 block text-xs font-medium text-[var(--text-2)]">Footer Note</label><textarea rows={3} value={tplFooter} onChange={(e) => setTplFooter(e.target.value)} className="td-textarea text-xs" /></div>
        </form>
      </RightDrawer>

      {/* CSV/XLSX Import Drawer */}
      <RightDrawer
        open={importOpen}
        onOpenChange={setImportOpen}
        title={`${t('importCsvXlsx')} (${importTarget})`}
        description={
          locale === 'zh'
            ? '支持 UTF-8 BOM / GB18030 CSV 与 XLSX，自动保留长编号前导零并中和公式注入'
            : 'Preserves leading-zero HS codes/SKUs and neutralizes formula injection'
        }
        footer={
          <>
            <button type="button" onClick={() => setImportOpen(false)} className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)]">{t('cancel')}</button>
            <button
              type="button"
              disabled={!importPreview || importPreview.valid_rows === 0 || importing}
              onClick={handleCommitImport}
              className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white disabled:opacity-50"
            >
              {importing ? t('loading') : locale === 'zh' ? '确认导入有效行' : 'Commit Valid Rows'}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <input
            type="file"
            accept=".csv,.xlsx"
            onChange={(e) => handleFileChange(e.target.files?.[0] ?? null)}
            className="block w-full text-xs text-[var(--text-2)] file:mr-3 file:rounded-lg file:border-0 file:bg-[var(--primary-soft)] file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-[var(--primary-text)]"
          />

          {importPreview && (
            <div className="space-y-3">
              <div className="grid grid-cols-4 gap-2 rounded-xl bg-[var(--block-2)] p-3 text-center text-xs tabular-nums">
                <div><div className="text-[var(--text-3)]">Total</div><div className="font-semibold">{importPreview.total_rows}</div></div>
                <div><div className="text-[var(--text-3)]">Valid</div><div className="font-semibold text-[var(--primary-text)]">{importPreview.valid_rows}</div></div>
                <div><div className="text-[var(--text-3)]">Errors</div><div className="font-semibold text-[var(--danger-text)]">{importPreview.error_rows}</div></div>
                <div><div className="text-[var(--text-3)]">Formula Safe</div><div className="font-semibold text-[var(--warning-text)]">{importPreview.formula_fixed}</div></div>
              </div>
              <div className="space-y-1.5 max-h-80 overflow-y-auto">
                {importPreview.rows.slice(0, 50).map((r) => (
                  <div
                    key={r.row_no}
                    className={`rounded-lg px-3 py-2 text-xs ${
                      r.action === 'error'
                        ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                        : 'bg-[var(--block-2)] text-[var(--text)]'
                    }`}
                  >
                    <div className="flex justify-between font-mono">
                      <span>Row #{r.row_no} · {r.key || '(missing key)'}</span>
                      <span className="uppercase font-semibold">{r.action}</span>
                    </div>
                    {r.error && <div className="mt-0.5 text-[11px]">{r.error}</div>}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </RightDrawer>
    </div>
  )
}
