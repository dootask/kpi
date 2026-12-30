import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, UserPlus, X } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { UserChip } from '@/components/SealBadges'
import { createSealApi, updateSealApi } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { ALL_SEAL_TYPES } from '@/lib/domain'
import {
  pickDooTaskUsers,
  registerBeforeClose,
  showToast,
} from '@/lib/dootask'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type { SealMedium, SealRecord, SealType, UserLite } from '@/lib/types'

export function SealFormModal({
  open,
  seal,
  currentUser,
  onClose,
  onSaved,
}: {
  open: boolean
  seal: SealRecord | null
  currentUser: UserLite | null
  onClose: () => void
  onSaved: () => void
}) {
  const { t } = useLocale()
  const { rendered, state } = useAnimatedPresence(open, 200)
  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  const frozenRef = useRef<SealRecord | null>(null)
  if (open) frozenRef.current = seal
  const activeSeal = open ? seal : frozenRef.current

  const [sealCode, setSealCode] = useState('')
  const [name, setName] = useState('')
  const [sealType, setSealType] = useState<SealType>('company_seal')
  const [medium, setMedium] = useState<SealMedium>('physical')
  const [entityName, setEntityName] = useState('')
  const [keeper, setKeeper] = useState<UserLite | null>(null)
  const [allowOuting, setAllowOuting] = useState(true)
  const [requireProof, setRequireProof] = useState(true)
  const [location, setLocation] = useState('')
  const [remark, setRemark] = useState('')
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)

  useEffect(() => {
    if (!open || !dirty) return
    let disposed = false
    let unregister: (() => void) | null = null
    void registerBeforeClose('当前表单有未保存的修改，确定离开吗？').then(
      (off) => {
        if (disposed) off()
        else unregister = off
      },
    )
    return () => {
      disposed = true
      unregister?.()
    }
  }, [open, dirty])

  useEffect(() => {
    if (!open) return
    setDirty(false)
    if (seal) {
      setSealCode(seal.sealCode)
      setName(seal.name)
      setSealType(seal.sealType)
      setMedium(seal.medium)
      setEntityName(seal.entityName)
      setKeeper({
        userid: seal.keeperId,
        nickname: seal.keeperName,
        avatar: seal.keeperAvatar,
      })
      setAllowOuting(seal.allowOuting)
      setRequireProof(seal.requireProof)
      setLocation(seal.location)
      setRemark(seal.remark)
    } else {
      setSealCode('')
      setName('')
      setSealType('company_seal')
      setMedium('physical')
      setEntityName('星河科技有限公司')
      setKeeper(currentUser)
      setAllowOuting(true)
      setRequireProof(true)
      setLocation('')
      setRemark('')
    }
  }, [open, seal, currentUser])

  async function handlePickKeeper() {
    const picked = await pickDooTaskUsers({
      selected: keeper && keeper.userid > 0 ? [keeper.userid] : [],
      max: 1,
    })
    if (picked.status === 'picked' && picked.users.length > 0) {
      setKeeper(picked.users[0])
      setDirty(true)
    } else if (picked.status === 'unsupported') {
      await showToast('info', '请在工作台内使用组织通讯录选人')
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!sealCode.trim() || !name.trim() || !entityName.trim()) {
      await showToast('warning', '请填写印章编号、印章名称及所属主体')
      return
    }
    setSaving(true)
    try {
      const payload = {
        sealCode: sealCode.trim().toUpperCase(),
        name: name.trim(),
        sealType,
        medium,
        entityName: entityName.trim(),
        keeperId: keeper?.userid ?? currentUser?.userid ?? 0,
        keeperName: keeper?.nickname ?? currentUser?.nickname ?? '',
        keeperAvatar: keeper?.avatar ?? currentUser?.avatar ?? '',
        allowOuting: medium === 'electronic' ? false : allowOuting,
        requireProof,
        location: location.trim(),
        remark: remark.trim(),
      }
      if (activeSeal) {
        await updateSealApi(activeSeal.id, payload)
        await showToast('success', '印章档案已更新')
      } else {
        await createSealApi(payload)
        await showToast('success', '已登记新印章档案')
      }
      setDirty(false)
      onSaved()
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  if (!rendered) return null

  return createPortal(
    <div className="fixed inset-0 z-[70] flex justify-end">
      <div
        data-state={state}
        onClick={onClose}
        className="sl-backdrop fixed inset-0 bg-[var(--mask)]"
      />
      <form
        noValidate
        onSubmit={(e) => void handleSubmit(e)}
        onInput={() => setDirty(true)}
        role="dialog"
        aria-modal="true"
        data-state={state}
        className="sl-drawer-panel relative z-10 flex h-full w-full max-w-[540px] flex-col bg-[var(--block)]"
        style={{ boxShadow: 'var(--drawer-shadow)' }}
      >
        <div className="sl-drawer-header border-b border-[var(--separator)]">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] sl-hover-fill"
            aria-label="关闭"
          >
            <ArrowLeft className="h-4 w-4 md:hidden" />
            <X className="hidden h-4 w-4 md:block" />
          </button>
          <h3 className="truncate text-[15px] font-semibold text-[var(--text)]">
            {activeSeal ? t('editSeal') : t('addSeal')}
          </h3>
        </div>

        <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto overscroll-contain px-4 py-4 md:px-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                印章编号 *
              </label>
              <input
                type="text"
                value={sealCode}
                onChange={(e) => setSealCode(e.target.value)}
                placeholder="如 GZ-002"
                className="sl-input font-mono"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                印章类型
              </label>
              <AppSelect
                value={sealType}
                onValueChange={(v) => setSealType(v as SealType)}
                options={ALL_SEAL_TYPES.map((st) => ({
                  value: st,
                  label: t(`sealType_${st}`),
                }))}
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              印章全称 *
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="如 星河科技有限公司合同专用章"
              className="sl-input"
              required
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                所属主体 / 公司 *
              </label>
              <input
                type="text"
                value={entityName}
                onChange={(e) => setEntityName(e.target.value)}
                placeholder="所属法人主体名称"
                className="sl-input"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                印章载体
              </label>
              <AppSelect
                value={medium}
                onValueChange={(v) => {
                  const next = v as SealMedium
                  setMedium(next)
                  if (next === 'electronic') setAllowOuting(false)
                }}
                options={[
                  { value: 'physical', label: t('medium_physical') },
                  { value: 'electronic', label: t('medium_electronic') },
                ]}
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              印章保管人
            </label>
            <div className="flex items-center justify-between gap-2 rounded-xl bg-[var(--fill)] px-3 py-2">
              {keeper ? (
                <UserChip
                  userid={keeper.userid}
                  name={keeper.nickname}
                  avatar={keeper.avatar}
                />
              ) : (
                <span className="text-xs text-[var(--text-3)]">未指定保管人</span>
              )}
              <button
                type="button"
                onClick={() => void handlePickKeeper()}
                className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--text)] sl-hover-block"
              >
                <UserPlus className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                <span>选择保管人</span>
              </button>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              存放位置 / 保险柜编号
            </label>
            <input
              type="text"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="如 总部 12F 行政保险柜 A-01"
              className="sl-input"
            />
          </div>

          <div className="space-y-2.5 rounded-xl bg-[var(--fill-subtle)] p-3.5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-medium text-[var(--text)]">
                  允许外带借出
                </div>
                <div className="text-[11px] text-[var(--text-3)]">
                  开启后支持申请外带，并通过后端互斥锁防止重复借出
                </div>
              </div>
              <button
                type="button"
                role="switch"
                disabled={medium === 'electronic'}
                aria-checked={medium === 'electronic' ? false : allowOuting}
                onClick={() => setAllowOuting((v) => !v)}
                className="sl-switch disabled:opacity-40"
              />
            </div>
            <div className="h-px bg-[var(--separator)]" />
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-medium text-[var(--text)]">
                  强制盖章后上传留底扫描件
                </div>
                <div className="text-[11px] text-[var(--text-3)]">
                  开启后未上传盖章照片或 PDF 扫描件将严禁标记「已用印归档」
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={requireProof}
                onClick={() => setRequireProof((v) => !v)}
                className="sl-switch"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              管理备注
            </label>
            <textarea
              value={remark}
              onChange={(e) => setRemark(e.target.value)}
              placeholder="如使用范围限制、组合用印规范等..."
              className="sl-textarea"
              rows={2}
            />
          </div>
        </div>

        <div
          className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--separator)] px-4 pt-3 md:px-5"
          style={{
            paddingBottom: 'calc(20px + var(--safe-area-bottom, 0px))',
          }}
        >
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center rounded-[10px] md:rounded-lg pointer-coarse:rounded-[10px] bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text-2)] sl-hover-fill"
          >
            {t('cancel')}
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center rounded-[10px] md:rounded-lg pointer-coarse:rounded-[10px] bg-primary px-4 text-xs font-medium text-primary-foreground sl-hover-primary disabled:opacity-50"
          >
            {saving ? '保存中...' : t('save')}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  )
}
