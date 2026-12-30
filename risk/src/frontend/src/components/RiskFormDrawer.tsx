import { useEffect, useState } from 'react'
import { UserRoundSearch } from 'lucide-react'
import { api } from '@/lib/api'
import { hostFetchUsers, hostSelectUsers, hostToast, isHostEnvironment } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { RiskItem } from '@/lib/types'
import { AppSelect } from './AppSelect'
import { FieldLabel, PrimaryButton, RightDrawer, SecondaryButton } from './CommonUI'

export default function RiskFormDrawer({
  open,
  editingRisk,
  defaultDomain,
  defaultOwnerId,
  defaultOwnerName,
  onClose,
  onSaved,
}: {
  open: boolean
  editingRisk: RiskItem | null
  defaultDomain: string
  defaultOwnerId: number
  defaultOwnerName: string
  onClose: () => void
  onSaved: () => void
}) {
  const { t, lang } = useI18n()
  const displayRisk = useFrozenSnapshot(editingRisk, open)
  const isEdit = Boolean(displayRisk)

  const [code, setCode] = useState('')
  const [title, setTitle] = useState('')
  const [category, setCategory] = useState('supply_chain')
  const [objective, setObjective] = useState('')
  const [eventDesc, setEventDesc] = useState('')
  const [cause, setCause] = useState('')
  const [consequence, setConsequence] = useState('')
  const [entityName, setEntityName] = useState('澄川食品')
  const [applicablePeriod, setApplicablePeriod] = useState('2027-Q1')
  const [ownerId, setOwnerId] = useState<number>(defaultOwnerId || 2001)
  const [ownerName, setOwnerName] = useState<string>(defaultOwnerName || '许岚')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    if (editingRisk) {
      setCode(editingRisk.code)
      setTitle(editingRisk.title)
      setCategory(editingRisk.category)
      setObjective(editingRisk.objective)
      setEventDesc(editingRisk.eventDesc)
      setCause(editingRisk.cause)
      setConsequence(editingRisk.consequence)
      setEntityName(editingRisk.entityName)
      setApplicablePeriod(editingRisk.applicablePeriod)
      setOwnerId(editingRisk.ownerId)
      setOwnerName(editingRisk.ownerName)
    } else {
      setCode('')
      setTitle('')
      setCategory(defaultDomain === 'finance' ? 'financial' : 'supply_chain')
      setObjective('')
      setEventDesc('')
      setCause('')
      setConsequence('')
      setEntityName('澄川食品')
      setApplicablePeriod('2027-Q1')
      setOwnerId(defaultOwnerId || 2001)
      setOwnerName(defaultOwnerName || '许岚')
    }
  }, [open, editingRisk, defaultDomain, defaultOwnerId, defaultOwnerName])

  async function handlePickOwner() {
    const picked = await hostSelectUsers({ selected: ownerId ? [ownerId] : [], max: 1 })
    if (!picked || picked.length === 0) return
    const uid = picked[0]
    setOwnerId(uid)
    const map = await hostFetchUsers([uid])
    const info = map.get(uid)
    setOwnerName(info?.nickname || `#${uid}`)
  }

  async function handleSubmit() {
    if (!title.trim() || !eventDesc.trim() || !cause.trim() || !consequence.trim()) {
      await hostToast(
        'warning',
        lang === 'zh'
          ? '请填写风险名称、风险事件、成因与后果'
          : 'Title, risk event, cause, and consequence are required',
      )
      return
    }
    setSaving(true)
    try {
      const payload = {
        code: code.trim() || undefined,
        title: title.trim(),
        category,
        objective: objective.trim(),
        eventDesc: eventDesc.trim(),
        cause: cause.trim(),
        consequence: consequence.trim(),
        entityName: entityName.trim(),
        applicablePeriod: applicablePeriod.trim(),
        ownerId,
        ownerName: ownerName.trim(),
      }
      if (editingRisk) {
        await api.updateRisk(editingRisk.id, {
          ...payload,
          expectedVersion: editingRisk.version,
        })
      } else {
        await api.createRisk(payload)
      }
      await hostToast(
        'success',
        lang === 'zh' ? '风险草稿已保存' : 'Risk draft saved',
      )
      onSaved()
      onClose()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title={
        isEdit
          ? lang === 'zh'
            ? `编辑风险草稿 · ${displayRisk?.code}`
            : `Edit Draft · ${displayRisk?.code}`
          : t('newRisk')
      }
      subtitle={
        lang === 'zh'
          ? '按“业务目标 → 风险事件 → 成因/后果”建册，激活前可修改'
          : 'Register objective, risk event, cause, and consequence'
      }
      footer={
        <>
          <SecondaryButton onClick={onClose}>{t('cancel')}</SecondaryButton>
          <PrimaryButton onClick={handleSubmit} disabled={saving}>
            {saving ? t('loading') : t('save')}
          </PrimaryButton>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <FieldLabel>{t('code')}</FieldLabel>
            <input
              className="rk-input"
              placeholder={lang === 'zh' ? '留空自动编号，如 FX-004' : 'Auto if empty'}
              value={code}
              disabled={isEdit}
              onChange={(e) => setCode(e.target.value)}
            />
          </div>
          <div>
            <FieldLabel required>{t('category')}</FieldLabel>
            <AppSelect
              value={category}
              onValueChange={setCategory}
              options={[
                { value: 'supply_chain', label: t('catSupplyChain') },
                { value: 'operational', label: t('catOperational') },
                { value: 'compliance', label: t('catCompliance') },
                { value: 'financial', label: t('catFinancial') },
                { value: 'strategic', label: t('catStrategic') },
                { value: 'safety', label: t('catSafety') },
              ]}
            />
          </div>
        </div>

        <div>
          <FieldLabel required>{t('title')}</FieldLabel>
          <input
            className="rk-input"
            placeholder={
              lang === 'zh' ? '例如：关键包材单一供应商断供' : 'e.g. Single-source packaging vendor'
            }
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>

        <div>
          <FieldLabel>{lang === 'zh' ? '业务目标' : 'Business Objective'}</FieldLabel>
          <input
            className="rk-input"
            placeholder={
              lang === 'zh' ? '保障主产线连续交付率 ≥ 99.5%' : 'Target business outcome'
            }
            value={objective}
            onChange={(e) => setObjective(e.target.value)}
          />
        </div>

        <div>
          <FieldLabel required>{lang === 'zh' ? '风险事件' : 'Risk Event'}</FieldLabel>
          <textarea
            className="rk-textarea"
            rows={2}
            placeholder={lang === 'zh' ? '描述可能发生的不确定事件' : 'Describe the risk event'}
            value={eventDesc}
            onChange={(e) => setEventDesc(e.target.value)}
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <FieldLabel required>{lang === 'zh' ? '成因分析' : 'Root Cause'}</FieldLabel>
            <textarea
              className="rk-textarea"
              rows={3}
              value={cause}
              onChange={(e) => setCause(e.target.value)}
            />
          </div>
          <div>
            <FieldLabel required>{lang === 'zh' ? '业务后果' : 'Consequence'}</FieldLabel>
            <textarea
              className="rk-textarea"
              rows={3}
              value={consequence}
              onChange={(e) => setConsequence(e.target.value)}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <FieldLabel>{lang === 'zh' ? '归属实体' : 'Business Entity'}</FieldLabel>
            <input
              className="rk-input"
              value={entityName}
              onChange={(e) => setEntityName(e.target.value)}
            />
          </div>
          <div>
            <FieldLabel>{lang === 'zh' ? '适用期' : 'Applicable Period'}</FieldLabel>
            <input
              className="rk-input"
              value={applicablePeriod}
              onChange={(e) => setApplicablePeriod(e.target.value)}
            />
          </div>
        </div>

        <div>
          <FieldLabel>{t('owner')}</FieldLabel>
          <div className="flex items-center gap-2">
            <div className="flex h-10 md:h-8 min-w-0 flex-1 items-center gap-2 rounded-[10px] md:rounded-lg bg-[var(--fill)] px-3 text-[13px] text-[var(--text)]">
              <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] text-[11px] font-semibold text-[var(--primary-text)]">
                {(ownerName || '?').slice(0, 1)}
              </span>
              <span className="min-w-0 flex-1 truncate">
                {ownerName || (lang === 'zh' ? '未指定' : 'Unassigned')}
              </span>
            </div>
            {isHostEnvironment() ? (
              <SecondaryButton onClick={handlePickOwner}>
                <UserRoundSearch className="size-4" />
                {t('pickUser')}
              </SecondaryButton>
            ) : (
              <div className="w-36">
                <AppSelect
                  value={String(ownerId)}
                  onValueChange={(v) => {
                    const id = Number(v)
                    setOwnerId(id)
                    setOwnerName(
                      id === 2001 ? '许岚' : id === 2002 ? '孙越' : id === 2004 ? '沈澈' : '韩静',
                    )
                  }}
                  options={[
                    { value: '2001', label: '许岚' },
                    { value: '2002', label: '孙越' },
                    { value: '2003', label: '韩静' },
                    { value: '2004', label: '沈澈' },
                  ]}
                />
              </div>
            )}
          </div>
        </div>
      </div>
    </RightDrawer>
  )
}
