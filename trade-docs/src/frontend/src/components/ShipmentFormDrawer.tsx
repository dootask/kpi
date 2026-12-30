import { useEffect, useState } from 'react'
import { User } from 'lucide-react'
import { RightDrawer } from '@/components/RightDrawer'
import { AppSelect } from '@/components/AppSelect'
import { api } from '@/lib/api'
import { enrichUsers, pickSingleUser, showToast, type PickedUser } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { DocTemplate, Party, Shipment, ShipmentDetail } from '@/lib/types'

interface ShipmentFormDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  editing: Shipment | null
  parties: Party[]
  templates: DocTemplate[]
  onSaved: (detail: ShipmentDetail) => void
}

const INCOTERM_OPTIONS = [
  { value: 'FOB', label: 'FOB' },
  { value: 'CIF', label: 'CIF' },
  { value: 'CFR', label: 'CFR' },
  { value: 'EXW', label: 'EXW' },
  { value: 'FCA', label: 'FCA' },
  { value: 'DAP', label: 'DAP' },
  { value: 'DDP', label: 'DDP' },
]

const CURRENCY_OPTIONS = [
  { value: 'USD', label: 'USD' },
  { value: 'EUR', label: 'EUR' },
  { value: 'CNY', label: 'CNY' },
  { value: 'GBP', label: 'GBP' },
  { value: 'HKD', label: 'HKD' },
  { value: 'JPY', label: 'JPY' },
]

const MODE_OPTIONS = [
  { value: 'SEA', label: 'SEA (Ocean)' },
  { value: 'AIR', label: 'AIR' },
  { value: 'RAIL', label: 'RAIL' },
  { value: 'EXPRESS', label: 'EXPRESS' },
]

export function ShipmentFormDrawer({
  open,
  onOpenChange,
  editing,
  parties,
  templates,
  onSaved,
}: ShipmentFormDrawerProps) {
  const { locale, t } = useI18n()
  const displayEditing = useFrozenSnapshot(editing, open)

  const shippers = parties.filter((p) => p.party_type === 'shipper')
  const consignees = parties.filter((p) => p.party_type === 'consignee')
  const notifies = parties.filter((p) => p.party_type === 'notify' || p.party_type === 'forwarder')

  const [shipperId, setShipperId] = useState('')
  const [consigneeId, setConsigneeId] = useState('')
  const [notifyId, setNotifyId] = useState('')
  const [incoterm, setIncoterm] = useState('FOB')
  const [incotermVersion, setIncotermVersion] = useState('Incoterms 2020')
  const [incotermPlace, setIncotermPlace] = useState('Shanghai')
  const [pol, setPol] = useState('Shanghai, China')
  const [pod, setPod] = useState('')
  const [finalDest, setFinalDest] = useState('')
  const [destCountry, setDestCountry] = useState('')
  const [mode, setMode] = useState('SEA')
  const [vessel, setVessel] = useState('')
  const [containerNo, setContainerNo] = useState('')
  const [sealNo, setSealNo] = useState('')
  const [currency, setCurrency] = useState('USD')
  const [paymentTerms, setPaymentTerms] = useState('T/T 30 DAYS')
  const [marks, setMarks] = useState('N/M')
  const [invoiceDate, setInvoiceDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [etd, setEtd] = useState('')
  const [eta, setEta] = useState('')
  const [cutoffDate, setCutoffDate] = useState('')
  const [templateId, setTemplateId] = useState('')
  const [internalNotes, setInternalNotes] = useState('')
  const [reviewer, setReviewer] = useState<PickedUser | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    if (editing) {
      setShipperId(editing.shipper_id)
      setConsigneeId(editing.consignee_id)
      setNotifyId(editing.notify_party_id || '')
      setIncoterm(editing.incoterm || 'FOB')
      setIncotermVersion(editing.incoterm_version || 'Incoterms 2020')
      setIncotermPlace(editing.incoterm_place || '')
      setPol(editing.port_of_loading || '')
      setPod(editing.port_of_discharge || '')
      setFinalDest(editing.final_destination || '')
      setDestCountry(editing.destination_country || '')
      setMode(editing.transport_mode || 'SEA')
      setVessel(editing.vessel_voyage || '')
      setContainerNo(editing.container_no || '')
      setSealNo(editing.seal_no || '')
      setCurrency(editing.currency || 'USD')
      setPaymentTerms(editing.payment_terms || '')
      setMarks(editing.shipping_marks || 'N/M')
      setInvoiceDate(editing.invoice_date || new Date().toISOString().slice(0, 10))
      setEtd(editing.etd || '')
      setEta(editing.eta || '')
      setCutoffDate(editing.cutoff_date || '')
      setTemplateId(editing.template_id || templates[0]?.id || '')
      setInternalNotes(editing.internal_notes || '')
      if (editing.reviewer_user_id > 0) {
        setReviewer({ id: editing.reviewer_user_id, nickname: `User #${editing.reviewer_user_id}`, avatar: '' })
        void enrichUsers([editing.reviewer_user_id]).then((map) => {
          if (map[editing.reviewer_user_id]) setReviewer(map[editing.reviewer_user_id])
        })
      } else {
        setReviewer(null)
      }
    } else {
      setShipperId(shippers[0]?.id ?? '')
      setConsigneeId(consignees[0]?.id ?? '')
      setNotifyId(notifies[0]?.id ?? '')
      setIncoterm('FOB')
      setIncotermVersion('Incoterms 2020')
      setIncotermPlace('Shanghai')
      setPol('Shanghai, China')
      setPod(consignees[0]?.country_name === 'Sweden' ? 'Gothenburg, Sweden' : '')
      setFinalDest('')
      setDestCountry(consignees[0]?.country_name ?? '')
      setMode('SEA')
      setVessel('')
      setContainerNo('')
      setSealNo('')
      setCurrency('USD')
      setPaymentTerms('T/T 30 DAYS')
      setMarks('N/M')
      setInvoiceDate(new Date().toISOString().slice(0, 10))
      setEtd('')
      setEta('')
      setCutoffDate('')
      setTemplateId(templates[0]?.id ?? 'tpl-bilingual-std')
      setInternalNotes('')
      setReviewer(null)
    }
  }, [open, editing])

  const handlePickReviewer = async () => {
    const picked = await pickSingleUser(reviewer?.id)
    if (picked) setReviewer(picked)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!shipperId || !consigneeId) {
      void showToast('warning', locale === 'zh' ? '请选择发货抬头与收货人' : 'Please select Shipper and Consignee')
      return
    }
    setSaving(true)
    try {
      const payload = {
        shipper_id: shipperId,
        consignee_id: consigneeId,
        notify_party_id: notifyId,
        incoterm,
        incoterm_version: incotermVersion,
        incoterm_place: incotermPlace,
        port_of_loading: pol,
        port_of_discharge: pod,
        final_destination: finalDest || pod,
        destination_country: destCountry,
        transport_mode: mode,
        vessel_voyage: vessel,
        container_no: containerNo,
        seal_no: sealNo,
        currency,
        payment_terms: paymentTerms,
        shipping_marks: marks,
        invoice_date: invoiceDate,
        etd,
        eta,
        cutoff_date: cutoffDate,
        template_id: templateId,
        reviewer_user_id: reviewer?.id ?? 0,
        internal_notes: internalNotes,
        version: editing?.version ?? 0,
      }
      const res = editing
        ? await api.updateShipment(editing.id, payload)
        : await api.createShipment(payload)
      void showToast('success', editing ? (locale === 'zh' ? '批次条款已更新' : 'Shipment updated') : (locale === 'zh' ? '已创建出运草稿' : 'Draft shipment created'))
      onSaved(res)
      onOpenChange(false)
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Save failed')
    } finally {
      setSaving(false)
    }
  }

  return (
    <RightDrawer
      open={open}
      onOpenChange={onOpenChange}
      title={
        displayEditing
          ? `${t('edit')} · ${displayEditing.shipment_no}`
          : t('newShipment')
      }
      description={
        locale === 'zh'
          ? '配置中英文抬头、贸易条款（Incoterms）、港口船期与单证模板'
          : 'Configure parties, Incoterms, ports, sailing dates, and document template'
      }
      sizeClassName="md:max-w-[600px]"
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
          >
            {t('cancel')}
          </button>
          <button
            type="submit"
            form="shipment-form"
            disabled={saving}
            className="inline-flex h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white hover:bg-[var(--brand-hover)] disabled:opacity-50"
          >
            {saving ? t('loading') : t('save')}
          </button>
        </>
      }
    >
      <form id="shipment-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '发货人抬头 (Shipper) *' : 'Shipper / Exporter *'}
            </label>
            <AppSelect
              value={shipperId}
              onValueChange={setShipperId}
              placeholder={locale === 'zh' ? '选择发货抬头' : 'Select shipper'}
              options={shippers.map((p) => ({
                value: p.id,
                label: `${p.code} · ${p.name_en}`,
              }))}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '收货人 (Consignee) *' : 'Consignee *'}
            </label>
            <AppSelect
              value={consigneeId}
              onValueChange={(val) => {
                setConsigneeId(val)
                const found = consignees.find((c) => c.id === val)
                if (found?.country_name && !destCountry) setDestCountry(found.country_name)
              }}
              placeholder={locale === 'zh' ? '选择收货人' : 'Select consignee'}
              options={consignees.map((p) => ({
                value: p.id,
                label: `${p.code} · ${p.name_en}`,
              }))}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '通知方 (Notify Party)' : 'Notify Party'}
            </label>
            <AppSelect
              value={notifyId}
              onValueChange={setNotifyId}
              options={[
                { value: '', label: locale === 'zh' ? '同收货人 (Same as Consignee)' : 'Same as Consignee' },
                ...notifies.map((p) => ({
                  value: p.id,
                  label: `${p.code} · ${p.name_en}`,
                })),
              ]}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '复核人（组织架构选人）' : 'Document Reviewer'}
            </label>
            <button
              type="button"
              onClick={handlePickReviewer}
              className={`inline-flex h-8 pointer-coarse:h-10 w-full items-center rounded-[10px] md:rounded-lg bg-[var(--fill)] text-left text-xs text-[var(--text)] border-[1.5px] border-transparent hover:border-[var(--input-border-hover)] transition-colors ${
                reviewer ? 'pl-[10px] pr-3 gap-1.5' : 'px-3 gap-2'
              }`}
            >
              {reviewer ? (
                <>
                  {reviewer.avatar ? (
                    <img
                      src={reviewer.avatar}
                      alt={reviewer.nickname}
                      className="size-5 shrink-0 rounded-full object-cover"
                    />
                  ) : (
                    <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] text-[10px] font-semibold text-[var(--primary-text)]">
                      {reviewer.nickname.slice(0, 1).toUpperCase()}
                    </span>
                  )}
                  <span className="min-w-0 flex-1 truncate">{reviewer.nickname}</span>
                </>
              ) : (
                <>
                  <User className="size-4 shrink-0 text-[var(--text-3)]" />
                  <span className="min-w-0 flex-1 truncate text-[var(--text-3)]">
                    {locale === 'zh' ? '点击选择复核人' : 'Select reviewer'}
                  </span>
                </>
              )}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2.5">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              Incoterms
            </label>
            <AppSelect
              value={incoterm}
              onValueChange={setIncoterm}
              options={INCOTERM_OPTIONS}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '术语版本' : 'Version'}
            </label>
            <input
              type="text"
              value={incotermVersion}
              onChange={(e) => setIncotermVersion(e.target.value)}
              className="td-input"
              placeholder="Incoterms 2020"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '指定地点' : 'Named Place'}
            </label>
            <input
              type="text"
              value={incotermPlace}
              onChange={(e) => setIncotermPlace(e.target.value)}
              className="td-input"
              placeholder="Shanghai"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '起运港 (POL)' : 'Port of Loading'}
            </label>
            <input
              type="text"
              value={pol}
              onChange={(e) => setPol(e.target.value)}
              className="td-input"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '目的港 (POD)' : 'Port of Discharge'}
            </label>
            <input
              type="text"
              value={pod}
              onChange={(e) => setPod(e.target.value)}
              className="td-input"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '目的国家' : 'Destination Country'}
            </label>
            <input
              type="text"
              value={destCountry}
              onChange={(e) => setDestCountry(e.target.value)}
              className="td-input"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '结算币种' : 'Currency'}
            </label>
            <AppSelect
              value={currency}
              onValueChange={setCurrency}
              options={CURRENCY_OPTIONS}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '运输方式' : 'Mode'}
            </label>
            <AppSelect value={mode} onValueChange={setMode} options={MODE_OPTIONS} />
          </div>
          <div className="col-span-2">
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '付款方式' : 'Payment Terms'}
            </label>
            <input
              type="text"
              value={paymentTerms}
              onChange={(e) => setPaymentTerms(e.target.value)}
              className="td-input"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '船名航次' : 'Vessel / Voyage'}
            </label>
            <input
              type="text"
              value={vessel}
              onChange={(e) => setVessel(e.target.value)}
              className="td-input"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '柜号 (Container)' : 'Container No'}
            </label>
            <input
              type="text"
              value={containerNo}
              onChange={(e) => setContainerNo(e.target.value)}
              className="td-input font-mono"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '封号 (Seal)' : 'Seal No'}
            </label>
            <input
              type="text"
              value={sealNo}
              onChange={(e) => setSealNo(e.target.value)}
              className="td-input font-mono"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="min-w-0">
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '发票日期' : 'Invoice Date'}
            </label>
            <input
              type="date"
              value={invoiceDate}
              onChange={(e) => setInvoiceDate(e.target.value)}
              className="td-input"
            />
          </div>
          <div className="min-w-0">
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '截单日' : 'Cutoff'}
            </label>
            <input
              type="date"
              value={cutoffDate}
              onChange={(e) => setCutoffDate(e.target.value)}
              className="td-input"
            />
          </div>
          <div className="min-w-0">
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              ETD
            </label>
            <input
              type="date"
              value={etd}
              onChange={(e) => setEtd(e.target.value)}
              className="td-input"
            />
          </div>
          <div className="min-w-0">
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              ETA
            </label>
            <input
              type="date"
              value={eta}
              onChange={(e) => setEta(e.target.value)}
              className="td-input"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '单证模板' : 'Document Template'}
            </label>
            <AppSelect
              value={templateId}
              onValueChange={setTemplateId}
              options={templates.map((tpl) => ({
                value: tpl.id,
                label: `${tpl.code} · ${tpl.name}`,
              }))}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '最终目的地' : 'Final Destination'}
            </label>
            <input
              type="text"
              value={finalDest}
              onChange={(e) => setFinalDest(e.target.value)}
              className="td-input"
              placeholder={pod}
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
            {locale === 'zh' ? '唛头 (Shipping Marks)' : 'Shipping Marks'}
          </label>
          <textarea
            rows={2}
            value={marks}
            onChange={(e) => setMarks(e.target.value)}
            className="td-textarea font-mono text-xs"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
            {locale === 'zh'
              ? '内部跟单备注（仅内部可见，严禁外发给货代）'
              : 'Internal Notes (Never exposed in snapshots or forwarder shares)'}
          </label>
          <textarea
            rows={2}
            value={internalNotes}
            onChange={(e) => setInternalNotes(e.target.value)}
            className="td-textarea text-xs"
          />
        </div>
      </form>
    </RightDrawer>
  )
}
