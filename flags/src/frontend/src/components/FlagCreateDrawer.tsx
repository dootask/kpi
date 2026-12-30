import { useEffect, useState } from 'react'
import { Plus, Trash2, User } from 'lucide-react'
import { Drawer } from '@/components/Drawer'
import { AppSelect } from '@/components/AppSelect'
import { api, ApiError } from '@/lib/api'
import {
  pickHostUsers,
  showToast,
  useBeforeCloseGuard,
  useResolvedUsers,
} from '@/lib/dootask'
import { useT } from '@/lib/i18n'
import type { FlagRecord, FlagTemplate, Variant } from '@/lib/types'

interface FlagCreateDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  templates: FlagTemplate[]
  existingFlags: FlagRecord[]
  defaultOwner?: { userid: number; nickname: string }
  onCreated: () => void
}

export function FlagCreateDrawer({
  open,
  onOpenChange,
  templates,
  existingFlags,
  defaultOwner,
  onCreated,
}: FlagCreateDrawerProps) {
  const t = useT()
  const [templateId, setTemplateId] = useState('')
  const [key, setKey] = useState('')
  const [name, setName] = useState('')
  const [type, setType] = useState<'boolean' | 'multivariate'>('boolean')
  const [purpose, setPurpose] = useState('')
  const [description, setDescription] = useState('')
  const [cleanupDate, setCleanupDate] = useState('')
  const [tags, setTags] = useState('order')
  const [ownerUserid, setOwnerUserid] = useState(defaultOwner?.userid ?? 0)
  const [ownerName, setOwnerName] = useState(defaultOwner?.nickname ?? '')
  const [variants, setVariants] = useState<Variant[]>([
    { key: 'control', value: 'standard', description: 'Control' },
    { key: 'variant_b', value: 'treatment', description: 'Treatment' },
  ])
  const [defaultVariant, setDefaultVariant] = useState('false')
  const [prereqKey, setPrereqKey] = useState('')
  const [saving, setSaving] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')

  const getUser = useResolvedUsers(ownerUserid ? [ownerUserid] : [])
  const resolvedOwner = ownerUserid ? getUser(ownerUserid) : null
  const isDirty = open && (key.trim() !== '' || name.trim() !== '')
  useBeforeCloseGuard(isDirty, 'Unsaved flag draft will be lost')

  useEffect(() => {
    if (open) {
      setErrorMsg('')
      if (!ownerUserid && defaultOwner?.userid) {
        setOwnerUserid(defaultOwner.userid)
        setOwnerName(defaultOwner.nickname)
      }
    }
  }, [open, defaultOwner, ownerUserid])

  const applyTemplate = (id: string) => {
    setTemplateId(id)
    const tpl = templates.find((item) => item.id === id)
    if (!tpl) return
    setType(tpl.type)
    setDefaultVariant(tpl.defaultVariant)
    if (tpl.type === 'multivariate' && tpl.variants?.length) {
      setVariants(tpl.variants)
    }
    if (tpl.tags?.length) {
      setTags(tpl.tags.join(', '))
    }
  }

  const handlePickOwner = async () => {
    const res = await pickHostUsers({
      selected: ownerUserid ? [ownerUserid] : [],
      max: 1,
    })
    if (res.status === 'picked' && res.users[0]) {
      setOwnerUserid(res.users[0].userid)
      setOwnerName(res.users[0].nickname)
    }
  }

  const resetForm = () => {
    setTemplateId('')
    setKey('')
    setName('')
    setType('boolean')
    setPurpose('')
    setDescription('')
    setCleanupDate('')
    setTags('order')
    setDefaultVariant('false')
    setPrereqKey('')
    setErrorMsg('')
  }

  const handleSubmit = async () => {
    const cleanKey = key.trim().toLowerCase()
    const cleanName = name.trim()
    if (!cleanKey || !/^[a-z0-9][a-z0-9_-]*$/.test(cleanKey)) {
      setErrorMsg(t('flagKeyHint'))
      return
    }
    if (!cleanName) {
      setErrorMsg(t('flagName'))
      return
    }
    setSaving(true)
    setErrorMsg('')
    try {
      const tpl = templates.find((item) => item.id === templateId)
      const finalVariants =
        type === 'boolean'
          ? [
              { key: 'true', value: true, description: 'On' },
              { key: 'false', value: false, description: 'Off' },
            ]
          : variants.filter((v) => v.key.trim() !== '')
      const defVar =
        type === 'boolean'
          ? defaultVariant === 'true'
            ? 'true'
            : 'false'
          : finalVariants[0]?.key || 'control'

      await api.createFlag({
        key: cleanKey,
        name: cleanName,
        description: description.trim(),
        type,
        variants: finalVariants,
        defaultVariant: defVar,
        offVariant: type === 'boolean' ? 'false' : defVar,
        ownerUserid,
        ownerName: resolvedOwner?.nickname || ownerName,
        purpose: purpose.trim(),
        cleanupDate: cleanupDate.trim(),
        tags: tags
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        prerequisites: prereqKey
          ? [{ flagKey: prereqKey, requiredVariant: 'true' }]
          : [],
        rules: tpl?.rules ?? [],
      })
      void showToast('success', `${cleanName} (${cleanKey})`)
      resetForm()
      onOpenChange(false)
      onCreated()
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : String(err)
      setErrorMsg(msg)
      void showToast('error', msg)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={t('createFlagTitle')}
      description={t('createFlagDesc')}
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-8 pointer-coarse:h-10 items-center justify-center rounded-lg px-3.5 text-[13px] font-medium text-[var(--text-2)] bg-[var(--fill-button)] ff-hover-button"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSubmit()}
            className="inline-flex h-8 pointer-coarse:h-10 items-center justify-center rounded-lg px-4 text-[13px] font-medium text-white bg-[var(--brand)] ff-hover-primary disabled:opacity-50"
          >
            {saving ? t('loading') : t('save')}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {errorMsg && (
          <div className="rounded-xl bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger-text)]">
            {errorMsg}
          </div>
        )}

        {templates.length > 0 && (
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('fromTemplate')}
            </label>
            <AppSelect
              value={templateId}
              onValueChange={applyTemplate}
              options={[
                { value: '', label: t('noTemplate') },
                ...templates.map((tpl) => ({
                  value: tpl.id,
                  label: `${tpl.name} (${tpl.type})`,
                })),
              ]}
            />
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('flagKey')} *
            </label>
            <input
              type="text"
              className="ff-input font-mono"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              placeholder="checkout_new_ui"
            />
          </div>
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('flagName')} *
            </label>
            <input
              type="text"
              className="ff-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="新版收银台开关"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('flagType')}
            </label>
            <AppSelect
              value={type}
              onValueChange={(v) => {
                const next = v === 'multivariate' ? 'multivariate' : 'boolean'
                setType(next)
                setDefaultVariant(next === 'boolean' ? 'false' : variants[0]?.key || 'control')
              }}
              options={[
                { value: 'boolean', label: t('typeBoolean') },
                { value: 'multivariate', label: t('typeMultivariate') },
              ]}
            />
          </div>
          <div className="space-y-1.5 min-w-0">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('cleanupDate')}
            </label>
            <input
              type="date"
              className="ff-input"
              value={cleanupDate}
              onChange={(e) => setCleanupDate(e.target.value)}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('flagOwner')}
            </label>
            <button
              type="button"
              onClick={() => void handlePickOwner()}
              className={`flex h-8 pointer-coarse:h-10 w-full items-center rounded-lg pointer-coarse:rounded-[10px] bg-[var(--fill)] text-[14px] pointer-coarse:text-[16px] text-[var(--text)] border-[1.5px] border-transparent hover:border-[var(--input-border-hover)] transition-colors ${
                ownerUserid > 0 ? 'pl-[10px] pr-3 gap-1.5' : 'px-3 gap-2'
              }`}
            >
              {ownerUserid > 0 ? (
                resolvedOwner?.avatar ? (
                  <img
                    src={resolvedOwner.avatar}
                    alt=""
                    className="size-5 shrink-0 rounded-full object-cover"
                  />
                ) : (
                  <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] text-[11px] font-semibold text-[var(--primary-text)]">
                    {(resolvedOwner?.nickname || ownerName || '?').slice(0, 1).toUpperCase()}
                  </span>
                )
              ) : (
                <User className="size-4 shrink-0 text-[var(--text-3)]" />
              )}
              <span className="min-w-0 flex-1 truncate text-left">
                {ownerUserid > 0
                  ? resolvedOwner?.nickname || ownerName || `#${ownerUserid}`
                  : t('pickOwner')}
              </span>
            </button>
          </div>
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('tagsLabel')}
            </label>
            <input
              type="text"
              className="ff-input"
              value={tags}
              onChange={(e) => setTags(e.target.value)}
              placeholder="order, checkout"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[var(--text-2)]">
            {t('flagPurpose')}
          </label>
          <input
            type="text"
            className="ff-input"
            value={purpose}
            onChange={(e) => setPurpose(e.target.value)}
            placeholder="说明业务目标与下线标准"
          />
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[var(--text-2)]">
            {t('prerequisitesLabel')}
          </label>
          <AppSelect
            value={prereqKey}
            onValueChange={setPrereqKey}
            placeholder="None"
            options={[
              { value: '', label: '—' },
              ...existingFlags.map((f) => ({
                value: f.key,
                label: `${f.name} (${f.key})`,
              })),
            ]}
          />
        </div>

        {type === 'multivariate' && (
          <div className="space-y-2 pt-1">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[var(--text-2)]">
                {t('variantsLabel')}
              </span>
              <button
                type="button"
                onClick={() =>
                  setVariants((prev) => [
                    ...prev,
                    {
                      key: `variant_${prev.length + 1}`,
                      value: `value_${prev.length + 1}`,
                    },
                  ])
                }
                className="inline-flex items-center gap-1 text-xs font-medium text-[var(--primary-text)]"
              >
                <Plus className="size-3.5" />
                {t('addVariant')}
              </button>
            </div>
            <div className="space-y-2">
              {variants.map((v, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <input
                    className="ff-input font-mono"
                    value={v.key}
                    onChange={(e) =>
                      setVariants((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, key: e.target.value } : item,
                        ),
                      )
                    }
                    placeholder="variant key"
                  />
                  <input
                    className="ff-input"
                    value={String(v.value ?? '')}
                    onChange={(e) =>
                      setVariants((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, value: e.target.value } : item,
                        ),
                      )
                    }
                    placeholder="payload value"
                  />
                  {variants.length > 2 && (
                    <button
                      type="button"
                      onClick={() =>
                        setVariants((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </Drawer>
  )
}
