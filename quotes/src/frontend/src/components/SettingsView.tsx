import { useEffect, useState } from 'react'
import { Building2, Save } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { fetchSettingsApi, updateSettingsApi } from '@/lib/api'
import { ALL_CURRENCIES, ALL_TAX_RATES } from '@/lib/domain'
import { showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type { CompanySettings, CurrencyCode } from '@/lib/types'

interface SettingsViewProps {
  initialSettings: CompanySettings | null
  onSaved: (settings: CompanySettings) => void
}

export function SettingsView({ initialSettings, onSaved }: SettingsViewProps) {
  const { t } = useLocale()
  const [companyName, setCompanyName] = useState(
    initialSettings?.companyName ?? '',
  )
  const [bankInfo, setBankInfo] = useState(initialSettings?.bankInfo ?? '')
  const [defaultTerms, setDefaultTerms] = useState(
    initialSettings?.defaultTerms ?? '',
  )
  const [defaultCurrency, setDefaultCurrency] = useState<CurrencyCode>(
    initialSettings?.defaultCurrency ?? 'CNY',
  )
  const [defaultTaxRate, setDefaultTaxRate] = useState(
    String(initialSettings?.defaultTaxRate ?? 6),
  )
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    void fetchSettingsApi()
      .then((res) => {
        const s = res.settings
        setCompanyName(s.companyName)
        setBankInfo(s.bankInfo)
        setDefaultTerms(s.defaultTerms)
        setDefaultCurrency(s.defaultCurrency)
        setDefaultTaxRate(String(s.defaultTaxRate))
      })
      .catch(() => {})
  }, [])

  async function handleSave() {
    if (!companyName.trim()) {
      await showToast('warning', '请填写默认报价抬头公司名')
      return
    }
    setSaving(true)
    try {
      const res = await updateSettingsApi({
        companyName: companyName.trim(),
        bankInfo: bankInfo.trim(),
        defaultTerms: defaultTerms.trim(),
        defaultCurrency,
        defaultTaxRate: Number(defaultTaxRate) || 0,
      })
      onSaved(res.settings)
      await showToast('success', t('settingsSaved'))
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="max-w-3xl space-y-4">
      <div className="rounded-2xl bg-block p-5 space-y-4">
        <div className="flex items-start gap-3">
          <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary-text">
            <Building2 className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-sm font-semibold text-foreground">
              {t('settingsTitle')}
            </h2>
            <p className="mt-0.5 text-xs text-text-2">{t('settingsDesc')}</p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="space-y-1 sm:col-span-3">
            <label className="text-xs font-medium text-text-2">
              {t('companyName')}
            </label>
            <input
              type="text"
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              placeholder="例如：星辰云科信息技术有限公司"
              className="qt-input"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-text-2">
              {t('defaultCurrency')}
            </label>
            <AppSelect
              value={defaultCurrency}
              onValueChange={(v) => setDefaultCurrency(v as CurrencyCode)}
              options={ALL_CURRENCIES.map((c) => ({ value: c, label: c }))}
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-text-2">
              {t('defaultTaxRate')}
            </label>
            <AppSelect
              value={defaultTaxRate}
              onValueChange={setDefaultTaxRate}
              options={ALL_TAX_RATES.map((r) => ({
                value: String(r),
                label: `${r}%`,
              }))}
            />
          </div>

          <div className="space-y-1 sm:col-span-3">
            <label className="text-xs font-medium text-text-2">
              {t('bankInfo')}
            </label>
            <textarea
              rows={4}
              value={bankInfo}
              onChange={(e) => setBankInfo(e.target.value)}
              placeholder="户名、开户银行、收款账号、纳税人识别号"
              className="qt-textarea"
            />
          </div>

          <div className="space-y-1 sm:col-span-3">
            <label className="text-xs font-medium text-text-2">
              {t('termsLabel')}
            </label>
            <textarea
              rows={4}
              value={defaultTerms}
              onChange={(e) => setDefaultTerms(e.target.value)}
              placeholder="默认报价有效期、付款方式、开票及交付条款"
              className="qt-textarea"
            />
          </div>
        </div>

        <div className="flex justify-end pt-1">
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-xl md:rounded-lg bg-brand px-4 text-xs font-semibold text-white qt-hover-primary disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            <span>{t('saveSettings')}</span>
          </button>
        </div>
      </div>
    </div>
  )
}
