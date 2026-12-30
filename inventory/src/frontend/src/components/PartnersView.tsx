import { useCallback, useEffect, useState } from 'react'
import {
  BellRing,
  CheckCircle2,
  Edit3,
  MessageSquare,
  Phone,
  Plus,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { PartnerTypeBadge } from '@/components/InventoryBadges'
import {
  createPartnerApi,
  deletePartnerApi,
  fetchAlertLogs,
  fetchPartners,
  updatePartnerApi,
  updateSettingsApi,
} from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { confirmAction, pickDooTaskGroup, showToast } from '@/lib/dootask'
import { formatMoney, formatTimestamp, useLocale } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type { AlertLog, AppSettings, Partner, PartnerType } from '@/lib/types'

interface PartnersViewProps {
  isAdmin: boolean
  settings: AppSettings
  refreshKey: number
  initialKeyword?: string | null
  onInitialKeywordConsumed?: () => void
  onChanged: () => void
  onSettingsSaved: (s: AppSettings) => void
  onTriggerGroupAlert: () => void
  alertSending: boolean
}

export function PartnersView({
  isAdmin,
  settings,
  refreshKey,
  initialKeyword,
  onInitialKeywordConsumed,
  onChanged,
  onSettingsSaved,
  onTriggerGroupAlert,
  alertSending,
}: PartnersViewProps) {
  const { t } = useLocale()
  const [typeFilter, setTypeFilter] = useState('all')
  const [keyword, setKeyword] = useState('')
  const [partners, setPartners] = useState<Array<Partner>>([])
  const [alertLogs, setAlertLogs] = useState<Array<AlertLog>>([])

  useEffect(() => {
    if (!initialKeyword) return
    setTypeFilter('all')
    setKeyword(initialKeyword)
    onInitialKeywordConsumed?.()
  }, [initialKeyword, onInitialKeywordConsumed])

  // Alert Settings state
  const [dialogIdInput, setDialogIdInput] = useState(
    settings.alertDialogId > 0 ? String(settings.alertDialogId) : '',
  )
  const [dialogNameInput, setDialogNameInput] = useState(
    settings.alertDialogName || '',
  )
  const [savingSettings, setSavingSettings] = useState(false)

  // Modal state
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<Partner | null>(null)
  const [pType, setPType] = useState<PartnerType>('supplier')
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [contactName, setContactName] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [paymentTerms, setPaymentTerms] = useState('月结 30 天')
  const [address, setAddress] = useState('')
  const [remark, setRemark] = useState('')
  const [saving, setSaving] = useState(false)

  const { rendered, state } = useAnimatedPresence(modalOpen, 180)
  useBackLayer(modalOpen, () => setModalOpen(false))

  useEffect(() => {
    setDialogIdInput(
      settings.alertDialogId > 0 ? String(settings.alertDialogId) : '',
    )
    setDialogNameInput(settings.alertDialogName || '')
  }, [settings])

  const loadAll = useCallback(async () => {
    try {
      const [pRes, logRes] = await Promise.all([
        fetchPartners({ partnerType: typeFilter, keyword }),
        fetchAlertLogs(),
      ])
      setPartners(pRes.items ?? [])
      setAlertLogs(logRes.items ?? [])
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }, [typeFilter, keyword])

  useEffect(() => {
    void loadAll()
  }, [loadAll, refreshKey])

  function openForm(p: Partner | null) {
    setEditing(p)
    setPType(p?.partnerType ?? 'supplier')
    setCode(p?.code ?? '')
    setName(p?.name ?? '')
    setContactName(p?.contactName ?? '')
    setPhone(p?.phone ?? '')
    setEmail(p?.email ?? '')
    setPaymentTerms(p?.paymentTerms ?? '月结 30 天')
    setAddress(p?.address ?? '')
    setRemark(p?.remark ?? '')
    setModalOpen(true)
  }

  async function handleSavePartner(e: React.FormEvent) {
    e.preventDefault()
    if (!code.trim() || !name.trim()) {
      await showToast('warning', '请填写往来单位编码和名称')
      return
    }
    setSaving(true)
    try {
      const payload = {
        partnerType: pType,
        code: code.trim(),
        name: name.trim(),
        contactName: contactName.trim(),
        phone: phone.trim(),
        email: email.trim(),
        paymentTerms: paymentTerms.trim(),
        address: address.trim(),
        remark: remark.trim(),
      }
      if (editing) {
        await updatePartnerApi(editing.id, payload)
        await showToast('success', '往来单位已更新')
      } else {
        await createPartnerApi(payload)
        await showToast('success', '往来单位创建成功')
      }
      setModalOpen(false)
      onChanged()
      void loadAll()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  async function handleDeletePartner(p: Partner) {
    const ok = await confirmAction({
      title: '删除往来单位',
      content: `确定要删除「${p.name}」吗？历史单据中的往来名称仍会保留。`,
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deletePartnerApi(p.id)
      await showToast('success', '往来单位已删除')
      onChanged()
      void loadAll()
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handlePickAlertGroup() {
    const group = await pickDooTaskGroup(Number(dialogIdInput) || undefined)
    if (!group) {
      await showToast('info', '独立模式可直接输入群聊 ID')
      return
    }
    setDialogIdInput(String(group.dialogId))
    setDialogNameInput(group.name)
  }

  async function handleSaveSettings() {
    setSavingSettings(true)
    try {
      const saved = await updateSettingsApi({
        alertDialogId: Math.max(0, Number(dialogIdInput) || 0),
        alertDialogName: dialogNameInput.trim(),
      })
      onSettingsSaved(saved)
      await showToast('success', '低库存告警群配置已保存')
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSavingSettings(false)
    }
  }

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-3)]" />
            <input
              type="text"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder={t('partnerSearchPlaceholder')}
              className="inv-input with-icon pr-8"
            />
            {keyword && (
              <button
                type="button"
                onClick={() => setKeyword('')}
                className="absolute top-1/2 right-2.5 -translate-y-1/2 text-[var(--text-3)] hover:text-[var(--text)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <AppSelect
            variant="pill"
            value={typeFilter}
            onValueChange={setTypeFilter}
            options={[
              { value: 'all', label: t('allPartners') },
              { value: 'supplier', label: t('supplier') },
              { value: 'customer', label: t('customer') },
            ]}
          />
        </div>

        <button
          type="button"
          onClick={() => openForm(null)}
          className="inline-flex h-10 w-fit shrink-0 self-start items-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--primary-soft)] px-3 text-xs font-semibold text-[var(--primary-text)] transition hover:bg-[var(--primary-soft-hover)] sm:self-auto md:h-8"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>{t('newPartner')}</span>
        </button>
      </div>

      {/* Partners Grid */}
      {partners.length === 0 ? (
        <div className="rounded-2xl bg-[var(--block)] px-6 py-10 text-center text-sm text-[var(--text-3)]">
          {t('noData')}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {partners.map((p) => (
            <div
              key={p.id}
              className="rounded-2xl bg-[var(--block)] p-4 inv-card-hover"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <PartnerTypeBadge type={p.partnerType} />
                    <span className="font-mono text-[11px] text-[var(--text-3)]">
                      {p.code}
                    </span>
                  </div>
                  <div className="mt-1.5 truncate text-sm font-semibold text-[var(--text)]">
                    {p.name}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => openForm(p)}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] inv-hover-fill hover:text-[var(--text)]"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                  </button>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => void handleDeletePartner(p)}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] inv-hover-fill hover:text-[var(--danger-text)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div className="mt-3 space-y-1 text-xs text-[var(--text-2)]">
                <div className="flex items-center gap-1.5">
                  <Users className="h-3.5 w-3.5 text-[var(--text-3)]" />
                  <span>{p.contactName || '-'}</span>
                  {p.paymentTerms && (
                    <span className="ml-auto rounded-md bg-[var(--fill-subtle)] px-1.5 py-0.5 text-[11px] text-[var(--text-2)]">
                      {p.paymentTerms}
                    </span>
                  )}
                </div>
                {p.phone && (
                  <div className="flex items-center gap-1.5">
                    <Phone className="h-3.5 w-3.5 text-[var(--text-3)]" />
                    <span className="tabular-nums">{p.phone}</span>
                  </div>
                )}
              </div>

              <div className="mt-3 flex items-center justify-between border-t border-[var(--separator)] pt-2.5 text-xs">
                <span className="text-[var(--text-3)]">
                  {t('tradeTotal')}（{p.orderCount} 单）
                </span>
                <span className="font-bold tabular-nums text-[var(--text)]">
                  {formatMoney(p.totalTradeAmount)}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Low-Stock Alert Group Settings & Dispatch History */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <section className="rounded-2xl bg-[var(--block)] p-4 lg:col-span-6">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BellRing className="h-4 w-4 text-[var(--danger)]" />
              <h3 className="text-sm font-semibold text-[var(--text)]">
                {t('alertSettingsTitle')}
              </h3>
            </div>
            <button
              type="button"
              disabled={alertSending}
              onClick={onTriggerGroupAlert}
              className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--danger-soft)] px-2.5 text-xs font-medium text-[var(--danger-text)] transition hover:opacity-90 disabled:opacity-50"
            >
              <BellRing className="h-3 w-3" />
              <span>{alertSending ? t('pushingAlert') : t('pushGroupAlert')}</span>
            </button>
          </div>
          <p className="mt-1 text-xs text-[var(--text-3)]">
            {t('alertSettingsDesc')}
          </p>

          <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('alertDialogIdLabel')}
              </label>
              <input
                type="number"
                min="0"
                disabled={!isAdmin}
                value={dialogIdInput}
                onChange={(e) => setDialogIdInput(e.target.value)}
                placeholder="例如 1024"
                className="inv-input tabular-nums"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                采购群名称
              </label>
              <input
                type="text"
                disabled={!isAdmin}
                value={dialogNameInput}
                onChange={(e) => setDialogNameInput(e.target.value)}
                placeholder="供应链采购补货群"
                className="inv-input"
              />
            </div>
          </div>

          {isAdmin && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handlePickAlertGroup}
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] transition inv-hover-fill"
              >
                <MessageSquare className="h-3.5 w-3.5" />
                <span>{t('pickGroup')}</span>
              </button>
              <button
                type="button"
                disabled={savingSettings}
                onClick={handleSaveSettings}
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--brand)] px-4 text-xs font-medium text-white transition inv-hover-primary disabled:opacity-50"
              >
                <span>{savingSettings ? t('saving') : t('save')}</span>
              </button>
            </div>
          )}
        </section>

        <section className="rounded-2xl bg-[var(--block)] p-4 lg:col-span-6">
          <h3 className="text-sm font-semibold text-[var(--text)]">
            {t('alertHistoryTitle')}
          </h3>
          {alertLogs.length === 0 ? (
            <div className="mt-4 rounded-xl bg-[var(--fill-subtle)] py-6 text-center text-xs text-[var(--text-3)]">
              暂无低库存告警推送记录
            </div>
          ) : (
            <div className="mt-3 max-h-48 space-y-2 overflow-y-auto">
              {alertLogs.map((log) => (
                <div
                  key={log.id}
                  className="rounded-xl bg-[var(--fill-subtle)] px-3 py-2 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 font-medium text-[var(--text)]">
                      <CheckCircle2
                        className={`h-3.5 w-3.5 ${
                          log.sentOk
                            ? 'text-[var(--primary-text)]'
                            : 'text-[var(--warning)]'
                        }`}
                      />
                      <span>
                        {log.skuCount} 个缺货 SKU
                        {log.dialogId > 0 ? ` · 群 #${log.dialogId}` : ' · 私聊提醒'}
                      </span>
                    </span>
                    <span className="tabular-nums text-[11px] text-[var(--text-3)]">
                      {formatTimestamp(log.createdAt)}
                    </span>
                  </div>
                  <div className="mt-1 truncate text-[11px] text-[var(--text-3)]">
                    {log.summary}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Add/Edit Partner Modal */}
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
            className="inv-modal-panel relative z-10 flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-[var(--block)]"
            style={{ boxShadow: 'var(--overlay-shadow)' }}
          >
            <div className="flex shrink-0 items-center justify-between border-b border-[var(--separator)] px-5 py-3.5">
              <h3 className="text-sm font-semibold text-[var(--text)]">
                {editing ? '编辑往来单位' : t('newPartner')}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-2)] inv-hover-fill"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSavePartner} className="flex min-h-0 flex-1 flex-col overflow-hidden">
              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    类型
                  </label>
                  <AppSelect
                    value={pType}
                    onValueChange={(v) => setPType(v as PartnerType)}
                    options={[
                      { value: 'supplier', label: t('supplier') },
                      { value: 'customer', label: t('customer') },
                      { value: 'both', label: t('bothPartner') },
                    ]}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    {t('partnerCode')} *
                  </label>
                  <input
                    type="text"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="SUP-004"
                    className="inv-input font-mono"
                    required
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    {t('paymentTerms')}
                  </label>
                  <input
                    type="text"
                    value={paymentTerms}
                    onChange={(e) => setPaymentTerms(e.target.value)}
                    placeholder="月结 30 天"
                    className="inv-input"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {t('partnerName')} *
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="公司全称"
                  className="inv-input"
                  required
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    {t('contactName')}
                  </label>
                  <input
                    type="text"
                    value={contactName}
                    onChange={(e) => setContactName(e.target.value)}
                    className="inv-input"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    {t('phone')}
                  </label>
                  <input
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="inv-input"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    {t('email')}
                  </label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="inv-input"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {t('address')}
                </label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="inv-input"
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
