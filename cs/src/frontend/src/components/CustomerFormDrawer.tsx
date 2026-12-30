import { useEffect, useState } from 'react'
import { AppSelect } from '@/components/AppSelect'
import { DrawerShell } from '@/components/DrawerShell'
import { UserPicker } from '@/components/UserPicker'
import { csApi } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type { AuthMe } from '@/lib/types'

export default function CustomerFormDrawer({
  open,
  onClose,
  me,
  onCreated,
}: {
  open: boolean
  onClose: () => void
  me: AuthMe | null
  onCreated: () => void
}) {
  const { t } = useLocale()
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [source, setSource] = useState('contracts')
  const [externalKey, setExternalKey] = useState('')
  const [segment, setSegment] = useState('growth')
  const [csmId, setCsmId] = useState(me?.userid ?? 201)
  const [csmName, setCsmName] = useState(me?.nickname ?? '苏澄')
  const [productName, setProductName] = useState('项目协作企业版')
  const [startOn, setStartOn] = useState('2027-01-01')
  const [endOn, setEndOn] = useState('2027-12-31')
  const [currency, setCurrency] = useState('CNY')
  const [amountMajor, setAmountMajor] = useState('36000')
  const [goal, setGoal] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (open && me && csmId === 0) {
      setCsmId(me.userid)
      setCsmName(me.nickname)
    }
  }, [open, me, csmId])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim() || !externalKey.trim()) {
      void showToast(
        'warning',
        t('请填写客户名称与成交来源编号', 'Please enter customer name and source reference'),
      )
      return
    }
    setSubmitting(true)
    try {
      const minor = Math.round((parseFloat(amountMajor) || 0) * 100)
      await csApi.createCustomerDraft({
        name: name.trim(),
        code: code.trim(),
        source,
        external_key: externalKey.trim(),
        segment,
        csm_id: csmId,
        csm_name: csmName,
        product_key: productName.trim().toLowerCase().replace(/\s+/g, '-') || 'core-suite',
        product_name: productName.trim() || '标准服务套件',
        start_on: startOn,
        end_on: endOn,
        contract_ref: externalKey.trim(),
        currency,
        reference_amount_minor: minor,
        success_goal: goal.trim(),
      })
      void showToast('success', t('客户成功档案草稿已创建', 'Customer draft created'))
      setName('')
      setCode('')
      setExternalKey('')
      setGoal('')
      onCreated()
      onClose()
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      title={t('新建成交后客户档案', 'New Post-Sale Customer')}
      subtitle={t(
        '仅收录已成交或服务已开通客户，来源编号确保幂等不重档',
        'Onboard paying customers with verified source references',
      )}
      footer={
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-10 md:h-8 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] cs-hover-fill"
          >
            {t('取消', 'Cancel')}
          </button>
          <button
            type="submit"
            form="cs-new-customer-form"
            disabled={submitting}
            className="h-10 md:h-8 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white cs-hover-primary disabled:opacity-50"
          >
            {submitting ? t('保存中...', 'Saving...') : t('保存草稿', 'Save Draft')}
          </button>
        </div>
      }
    >
      <form id="cs-new-customer-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {t('客户名称 *', 'Customer Name *')}
            </label>
            <input
              className="cs-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('例如：明远物流', 'e.g. Mingyuan Logistics')}
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {t('客户编号', 'Customer Code')}
            </label>
            <input
              className="cs-input"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder={t('留空自动生成', 'Auto-generated if empty')}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {t('成交来源系统', 'Source System')}
            </label>
            <AppSelect
              value={source}
              onValueChange={setSource}
              options={[
                { value: 'contracts', label: t('合同系统 (contracts)', 'Contracts') },
                { value: 'manual', label: t('手工交接 (manual)', 'Manual Handoff') },
                { value: 'csv', label: t('CSV 导入 (csv)', 'CSV Import') },
              ]}
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {t('来源合同/订单号 *', 'Source Reference *')}
            </label>
            <input
              className="cs-input"
              value={externalKey}
              onChange={(e) => setExternalKey(e.target.value)}
              placeholder="CTR-2027-001"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {t('客户分层', 'Segment')}
            </label>
            <AppSelect
              value={segment}
              onValueChange={setSegment}
              options={[
                { value: 'enterprise', label: t('大客户 (Enterprise)', 'Enterprise') },
                { value: 'growth', label: t('成长型 (Growth)', 'Growth') },
                { value: 'smb', label: t('标准版 (SMB)', 'SMB') },
              ]}
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {t('负责 CSM', 'Assigned CSM')}
            </label>
            <UserPicker
              userid={csmId}
              name={csmName}
              onChange={(u) => {
                setCsmId(u.userid)
                setCsmName(u.name)
              }}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-medium text-[var(--text-2)]">
            {t('首期服务产品实例', 'Initial Service Product')}
          </label>
          <input
            className="cs-input"
            value={productName}
            onChange={(e) => setProductName(e.target.value)}
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="min-w-0 space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {t('服务开始日期', 'Service Start')}
            </label>
            <input
              type="date"
              className="cs-input"
              value={startOn}
              onChange={(e) => setStartOn(e.target.value)}
            />
          </div>
          <div className="min-w-0 space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {t('服务到期日期', 'Service End')}
            </label>
            <input
              type="date"
              className="cs-input"
              value={endOn}
              onChange={(e) => setEndOn(e.target.value)}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {t('参考币种', 'Currency')}
            </label>
            <AppSelect
              value={currency}
              onValueChange={setCurrency}
              options={[
                { value: 'CNY', label: 'CNY' },
                { value: 'USD', label: 'USD' },
                { value: 'EUR', label: 'EUR' },
              ]}
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {t('参考年服务费（仅作授权参考）', 'Reference Annual Fee')}
            </label>
            <input
              type="number"
              step="0.01"
              className="cs-input"
              value={amountMajor}
              onChange={(e) => setAmountMajor(e.target.value)}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-medium text-[var(--text-2)]">
            {t('客户成功目标', 'Success Goal')}
          </label>
          <textarea
            className="cs-textarea"
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            placeholder={t(
              '记录客户期望达成的核心采用目标与业务价值...',
              'Describe the customer adoption objective and business outcome...',
            )}
          />
        </div>
      </form>
    </DrawerShell>
  )
}
