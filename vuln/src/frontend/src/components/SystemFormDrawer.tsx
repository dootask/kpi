import { useEffect, useState } from 'react'
import { AppSelect } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'

interface SystemFormDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreated: () => void
}

export default function SystemFormDrawer({
  open,
  onOpenChange,
  onCreated,
}: SystemFormDrawerProps) {
  const { locale, t } = useI18n()
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [criticality, setCriticality] = useState('high')
  const [exposure, setExposure] = useState('internal')
  const [description, setDescription] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    setCode('')
    setName('')
    setCriticality('high')
    setExposure('internal')
    setDescription('')
  }, [open])

  async function handleSubmit() {
    if (!code.trim() || !name.trim()) {
      void showToast('warning', locale === 'zh' ? '请填写系统编码与名称' : 'System code and name are required')
      return
    }
    setBusy(true)
    try {
      await api.createSystem({
        code: code.trim().toUpperCase(),
        name: name.trim(),
        criticality,
        exposure,
        description: description.trim(),
      })
      void showToast('success', locale === 'zh' ? '已登记业务系统' : 'System registered')
      onCreated()
      onOpenChange(false)
    } catch (err) {
      void showToast('error', String((err as Error).message))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      sizeClassName="md:max-w-[500px]"
      title={t('newSystem')}
      description={
        locale === 'zh'
          ? '登记最小系统定位引用与暴露面，用于扫描归并、SLA 评级与范围授权'
          : 'Register minimal business system reference for triage and scoped access'
      }
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="h-10 md:h-8 pointer-coarse:h-10 rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)]"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleSubmit}
            className="h-10 md:h-8 pointer-coarse:h-10 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white vn-hover-primary disabled:opacity-50"
          >
            {t('save')}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs text-[var(--text-2)]">
              {locale === 'zh' ? '系统编码（必填）' : 'System Code'}
            </label>
            <input value={code} onChange={(e) => setCode(e.target.value)} className="vn-input" placeholder="CRM-04" />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[var(--text-2)]">
              {locale === 'zh' ? '系统名称（必填）' : 'System Name'}
            </label>
            <input value={name} onChange={(e) => setName(e.target.value)} className="vn-input" placeholder={locale === 'zh' ? '会员营销服务' : 'Member Service'} />
          </div>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs text-[var(--text-2)]">
              {locale === 'zh' ? '业务重要等级' : 'Criticality'}
            </label>
            <AppSelect
              value={criticality}
              onValueChange={setCriticality}
              options={[
                { value: 'critical', label: locale === 'zh' ? '核心关键 (Critical)' : 'Critical' },
                { value: 'high', label: locale === 'zh' ? '高重要 (High)' : 'High' },
                { value: 'medium', label: locale === 'zh' ? '一般 (Medium)' : 'Medium' },
                { value: 'low', label: locale === 'zh' ? '边缘 (Low)' : 'Low' },
              ]}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[var(--text-2)]">
              {locale === 'zh' ? '网络暴露面' : 'Exposure'}
            </label>
            <AppSelect
              value={exposure}
              onValueChange={setExposure}
              options={[
                { value: 'internet_facing', label: locale === 'zh' ? '公网暴露' : 'Internet Facing' },
                { value: 'internal_dmz', label: locale === 'zh' ? '内网 DMZ' : 'Internal DMZ' },
                { value: 'internal', label: locale === 'zh' ? '受控内网' : 'Internal' },
                { value: 'isolated', label: locale === 'zh' ? '隔离区' : 'Isolated' },
              ]}
            />
          </div>
        </div>
        <div>
          <label className="mb-1 block text-xs text-[var(--text-2)]">
            {locale === 'zh' ? '系统职责说明' : 'Description'}
          </label>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="vn-textarea"
            placeholder={locale === 'zh' ? '简要描述系统承载的业务边界（不填敏感内网 IP 或凭据）' : 'Describe system scope (no internal secrets)'}
          />
        </div>
      </div>
    </Drawer>
  )
}
