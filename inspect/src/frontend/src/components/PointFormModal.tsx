import { useEffect, useState } from 'react'
import { ArrowLeft, Users, X } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { UserAvatar } from '@/components/InspectBadges'
import { createPointApi, updatePointApi } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import {
  pickDooTaskGroups,
  pickDooTaskUsers,
  showToast,
} from '@/lib/dootask'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import {
  useAnimatedPresence,
  useFrozenValue,
} from '@/lib/use-animated-presence'
import type {
  ChecklistTemplate,
  InspectionPoint,
  PointFrequency,
} from '@/lib/types'

export function PointFormModal({
  open,
  editingPoint,
  templates,
  currentUser,
  onClose,
  onSaved,
}: {
  open: boolean
  editingPoint: InspectionPoint | null
  templates: Array<ChecklistTemplate>
  currentUser: { userid: number; nickname: string; avatar?: string } | null
  onClose: () => void
  onSaved: () => void
}) {
  const { t } = useLocale()
  const { rendered, state } = useAnimatedPresence(open, 200)
  const frozenEditing = useFrozenValue(editingPoint)
  const activeEditing = open ? editingPoint : frozenEditing

  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [area, setArea] = useState('')
  const [category, setCategory] = useState('')
  const [location, setLocation] = useState('')
  const [ownerId, setOwnerId] = useState(0)
  const [ownerName, setOwnerName] = useState('')
  const [ownerAvatar, setOwnerAvatar] = useState('')
  const [templateId, setTemplateId] = useState('')
  const [frequency, setFrequency] = useState<PointFrequency>('daily')
  const [publicScanEnabled, setPublicScanEnabled] = useState(true)
  const [verifyCode, setVerifyCode] = useState('')
  const [generateVerifyCode, setGenerateVerifyCode] = useState(false)
  const [cooldownMinutes, setCooldownMinutes] = useState('10')
  const [alertDialogId, setAlertDialogId] = useState(0)
  const [alertDialogName, setAlertDialogName] = useState('')
  const [active, setActive] = useState(true)
  const [saving, setSaving] = useState(false)

  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  useEffect(() => {
    if (!open) return
    if (editingPoint) {
      setCode(editingPoint.code)
      setName(editingPoint.name)
      setArea(editingPoint.area)
      setCategory(editingPoint.category)
      setLocation(editingPoint.location)
      setOwnerId(editingPoint.ownerId)
      setOwnerName(editingPoint.ownerName)
      setOwnerAvatar(editingPoint.ownerAvatar)
      setTemplateId(editingPoint.templateId)
      setFrequency(editingPoint.frequency)
      setPublicScanEnabled(editingPoint.publicScanEnabled)
      setVerifyCode(editingPoint.verifyCode)
      setGenerateVerifyCode(false)
      setCooldownMinutes(String(editingPoint.cooldownMinutes))
      setAlertDialogId(editingPoint.alertDialogId)
      setAlertDialogName(
        editingPoint.alertDialogId > 0 ? `群组 #${editingPoint.alertDialogId}` : '',
      )
      setActive(editingPoint.active)
    } else {
      setCode('')
      setName('')
      setArea('')
      setCategory('')
      setLocation('')
      setOwnerId(currentUser?.userid ?? 0)
      setOwnerName(currentUser?.nickname ?? '')
      setOwnerAvatar(currentUser?.avatar ?? '')
      setTemplateId(templates[0]?.id ?? '')
      setFrequency('daily')
      setPublicScanEnabled(true)
      setVerifyCode('')
      setGenerateVerifyCode(false)
      setCooldownMinutes('10')
      setAlertDialogId(0)
      setAlertDialogName('')
      setActive(true)
    }
  }, [open, editingPoint, templates, currentUser])

  if (!rendered) return null

  async function handlePickOwner() {
    const picked = await pickDooTaskUsers({
      selected: ownerId > 0 ? [ownerId] : [],
      max: 1,
    })
    if (!picked) {
      await showToast('info', '请在工作台内选择责任人，或直接输入姓名')
      return
    }
    if (picked.length > 0) {
      setOwnerId(picked[0].userid)
      setOwnerName(picked[0].nickname)
      setOwnerAvatar(picked[0].avatar ?? '')
    }
  }

  async function handlePickGroup() {
    const res = await pickDooTaskGroups({
      selected: alertDialogId > 0 ? [alertDialogId] : [],
    })
    if (res.status === 'picked' && res.groups.length > 0) {
      setAlertDialogId(res.groups[0].dialogId)
      setAlertDialogName(res.groups[0].name)
    } else if (res.status === 'unsupported') {
      await showToast('info', '请在工作台应用内选择告警群')
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!code.trim() || !name.trim()) {
      await showToast('warning', '请填写点位名称与编号')
      return
    }
    if (!templateId) {
      await showToast('warning', '请先选择绑定的检查表模板')
      return
    }
    setSaving(true)
    try {
      const payload = {
        code: code.trim(),
        name: name.trim(),
        area: area.trim(),
        category: category.trim(),
        location: location.trim(),
        ownerId,
        ownerName: ownerName.trim(),
        ownerAvatar,
        templateId,
        frequency,
        publicScanEnabled,
        verifyCode: verifyCode.trim(),
        generateVerifyCode,
        cooldownMinutes: Math.max(0, Number(cooldownMinutes) || 0),
        alertDialogId,
        active,
      }
      if (activeEditing) {
        await updatePointApi(activeEditing.id, payload)
        await showToast('success', '巡检点位已更新')
      } else {
        await createPointApi(payload)
        await showToast('success', '巡检点位已创建，已生成专属二维码')
      }
      onSaved()
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-[70] flex justify-end"
      role="dialog"
      aria-modal="true"
      data-state={state}
    >
      <div
        className="ins-backdrop fixed inset-0"
        data-state={state}
        onClick={onClose}
      />
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="ins-drawer-panel relative z-10 flex h-full w-full max-w-xl flex-col bg-[var(--block)]"
        data-state={state}
        style={{ boxShadow: 'var(--drawer-shadow)' }}
      >
        <div className="ins-drawer-header border-b border-[var(--separator)]">
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--text-2)] ins-hover-fill"
          >
            <ArrowLeft className="h-4 w-4 md:hidden" />
            <X className="hidden h-4 w-4 md:block" />
          </button>
          <h3 className="min-w-0 flex-1 truncate text-[15px] font-semibold text-[var(--text)]">
            {activeEditing ? '编辑巡检点位' : '新建巡检点位 / 设备资产'}
          </h3>
        </div>

        <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto px-4 py-4 md:px-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('pointName')} *
              </label>
              <input
                className="ins-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="如：A01 核心机柜区"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('assetCode')} *
              </label>
              <input
                className="ins-input"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="如：DC-A01"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('area')}
              </label>
              <input
                className="ins-input"
                value={area}
                onChange={(e) => setArea(e.target.value)}
                placeholder="如：A栋3楼核心机房"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('category')}
              </label>
              <input
                className="ins-input"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="如：机房设备 / 消防设施"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {t('location')}
            </label>
            <input
              className="ins-input"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="如：3F 北侧冷通道 1 号机柜旁"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('template')} *
              </label>
              <AppSelect
                value={templateId}
                onValueChange={setTemplateId}
                options={templates.map((tpl) => ({
                  value: tpl.id,
                  label: `${tpl.name} (${tpl.items.length}项)`,
                }))}
                placeholder="选择检查表模板"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('frequency')}
              </label>
              <AppSelect
                value={frequency}
                onValueChange={(v) => setFrequency(v as PointFrequency)}
                options={[
                  { value: 'daily', label: t('freq_daily') },
                  { value: 'weekly', label: t('freq_weekly') },
                  { value: 'monthly', label: t('freq_monthly') },
                ]}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('owner')}
              </label>
              <div className="flex items-center gap-2">
                <input
                  className="ins-input flex-1"
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                  placeholder="责任人姓名"
                />
                <button
                  type="button"
                  onClick={() => void handlePickOwner()}
                  className="inline-flex h-10 md:h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] ins-hover-fill"
                >
                  {ownerId > 0 ? (
                    <UserAvatar
                      userid={ownerId}
                      name={ownerName}
                      avatar={ownerAvatar}
                      size="sm"
                    />
                  ) : (
                    <Users className="h-3.5 w-3.5" />
                  )}
                  选人
                </button>
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('cooldownMinutes')}
              </label>
              <input
                type="number"
                min={0}
                max={1440}
                className="ins-input"
                value={cooldownMinutes}
                onChange={(e) => setCooldownMinutes(e.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('verifyCode')}
              </label>
              <input
                className="ins-input"
                value={verifyCode}
                onChange={(e) => {
                  setVerifyCode(e.target.value)
                  if (e.target.value) setGenerateVerifyCode(false)
                }}
                placeholder="留空则免校验码；支持后端随机生成"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                专属告警群（可选，留空走全局）
              </label>
              <div className="flex items-center gap-2">
                <div className="flex h-10 md:h-8 min-w-0 flex-1 items-center rounded-lg bg-[var(--fill)] px-3 text-xs text-[var(--text-2)]">
                  <span className="truncate">
                    {alertDialogId > 0
                      ? alertDialogName || `群组 #${alertDialogId}`
                      : '跟随全局告警群'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void handlePickGroup()}
                  className="inline-flex h-10 md:h-8 shrink-0 items-center whitespace-nowrap rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] ins-hover-fill"
                >
                  选群
                </button>
              </div>
            </div>
          </div>

          <div className="space-y-2.5 rounded-xl bg-[var(--fill-subtle)] p-3.5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-medium text-[var(--text)]">
                  {t('publicScanEnabled')}
                </div>
                <div className="text-[11px] text-[var(--text-3)]">
                  允许外协人员或一线员工用手机浏览器直接扫码打卡（严格隐私隔离）
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={publicScanEnabled}
                onClick={() => setPublicScanEnabled((v) => !v)}
                className="ins-switch"
              />
            </div>

            {!activeEditing && !verifyCode && (
              <div className="flex items-center justify-between gap-3 border-t border-[var(--separator)] pt-2.5">
                <div>
                  <div className="text-xs font-medium text-[var(--text)]">
                    后端密码学随机生成 6 位防伪校验码
                  </div>
                  <div className="text-[11px] text-[var(--text-3)]">
                    防止非现场人员截图转发二维码异地代打卡
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={generateVerifyCode}
                  onClick={() => setGenerateVerifyCode((v) => !v)}
                  className="ins-switch"
                />
              </div>
            )}

            {activeEditing && (
              <div className="flex items-center justify-between gap-3 border-t border-[var(--separator)] pt-2.5">
                <div className="text-xs font-medium text-[var(--text)]">
                  {t('activeStatus')}
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={active}
                  onClick={() => setActive((v) => !v)}
                  className="ins-switch"
                />
              </div>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--separator)] px-4 pt-3 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-5">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 md:h-8 items-center rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] ins-hover-fill"
          >
            {t('cancel')}
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex h-10 md:h-8 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white ins-hover-primary disabled:opacity-50"
          >
            {saving ? t('saving') : t('save')}
          </button>
        </div>
      </form>
    </div>
  )
}
