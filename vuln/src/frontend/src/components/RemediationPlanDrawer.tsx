import { useEffect, useState } from 'react'
import { Drawer } from '@/components/Drawer'
import { api } from '@/lib/api'
import { pickHostUser, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { VulnInstance } from '@/lib/types'

interface RemediationPlanDrawerProps {
  open: boolean
  instances: Array<VulnInstance>
  preselectedIds?: Array<string>
  onOpenChange: (open: boolean) => void
  onCreated: () => void
}

export default function RemediationPlanDrawer({
  open,
  instances,
  preselectedIds = [],
  onOpenChange,
  onCreated,
}: RemediationPlanDrawerProps) {
  const { locale, t } = useI18n()
  const [title, setTitle] = useState('')
  const [targetDate, setTargetDate] = useState('')
  const [changeRef, setChangeRef] = useState('')
  const [ownerId, setOwnerId] = useState('')
  const [ownerName, setOwnerName] = useState('')
  const [notes, setNotes] = useState('')
  const [selectedIds, setSelectedIds] = useState<Array<string>>([])
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    setTitle('')
    setTargetDate('')
    setChangeRef('')
    setNotes('')
    setSelectedIds(preselectedIds)
  }, [open, preselectedIds])

  const activeCandidates = instances.filter(
    (i) => !['resolved', 'false_positive', 'accepted_risk'].includes(i.status),
  )

  async function handleSubmit() {
    if (!title.trim()) {
      void showToast('warning', locale === 'zh' ? '请填写修复计划标题' : 'Plan title is required')
      return
    }
    setBusy(true)
    try {
      await api.createPlan({
        title: title.trim(),
        target_date: targetDate || undefined,
        change_ref: changeRef.trim() || undefined,
        owner_id: Number(ownerId) || undefined,
        owner_name: ownerName.trim() || undefined,
        notes: notes.trim() || undefined,
        instance_ids: selectedIds,
      })
      void showToast('success', locale === 'zh' ? '修复计划草稿已创建' : 'Remediation plan draft created')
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
      sizeClassName="md:max-w-[560px]"
      title={t('newPlan')}
      description={
        locale === 'zh'
          ? '一份修复计划可关联多个漏洞实例，但各实例仍须分别独立复测关闭'
          : 'Group multiple instances into one plan; each instance still requires independent retest'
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
        <div>
          <label className="mb-1 block text-xs text-[var(--text-2)]">
            {locale === 'zh' ? '计划标题（必填）' : 'Plan Title (Required)'}
          </label>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="vn-input"
            placeholder={locale === 'zh' ? '例如：OMS-01 序列化组件与配置联合补丁批次' : 'e.g. OMS-01 Q1 dependency upgrade batch'}
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="min-w-0">
            <label className="mb-1 block text-xs text-[var(--text-2)]">
              {locale === 'zh' ? '目标完成日期' : 'Target Date'}
            </label>
            <input type="date" value={targetDate} onChange={(e) => setTargetDate(e.target.value)} className="vn-input" />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[var(--text-2)]">
              {locale === 'zh' ? '关联变更单号' : 'Change Ref'}
            </label>
            <input value={changeRef} onChange={(e) => setChangeRef(e.target.value)} className="vn-input" placeholder="CHG-2027-0220" />
          </div>
        </div>

        <div>
          <div className="mb-1 flex items-center justify-between">
            <label className="text-xs text-[var(--text-2)]">{locale === 'zh' ? '计划责任人' : 'Plan Owner'}</label>
            <button
              type="button"
              onClick={async () => {
                const u = await pickHostUser(Number(ownerId) || undefined)
                if (u) {
                  setOwnerId(String(u.id))
                  setOwnerName(u.name)
                }
              }}
              className="text-xs font-medium text-[var(--primary-text)]"
            >
              {locale === 'zh' ? '选择成员' : 'Pick Member'}
            </button>
          </div>
          <input
            value={ownerName}
            onChange={(e) => setOwnerName(e.target.value)}
            className="vn-input"
            placeholder={locale === 'zh' ? '默认当前用户' : 'Default: current user'}
          />
        </div>

        <div>
          <label className="mb-1 block text-xs text-[var(--text-2)]">
            {locale === 'zh' ? `关联漏洞实例（已选 ${selectedIds.length} 项）` : `Linked Instances (${selectedIds.length})`}
          </label>
          <div className="max-h-56 divide-y divide-[var(--separator)] overflow-y-auto rounded-xl bg-[var(--block-2)]">
            {activeCandidates.map((inst) => {
              const checked = selectedIds.includes(inst.id)
              return (
                <label key={inst.id} className="flex cursor-pointer items-start gap-2.5 px-3 py-2 text-xs">
                  <span className="flex h-5 items-center">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        setSelectedIds((prev) =>
                          e.target.checked ? [...prev, inst.id] : prev.filter((x) => x !== inst.id),
                        )
                      }
                      className="accent-[var(--brand)]"
                    />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="font-medium text-[var(--text)]">{inst.instance_code}</span>
                    <span className="ml-2 text-[var(--text-3)]">{inst.system_code}</span>
                    <div className="truncate text-[11px] text-[var(--text-2)]">{inst.title}</div>
                  </span>
                </label>
              )
            })}
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs text-[var(--text-2)]">{locale === 'zh' ? '补丁与回归备注' : 'Notes'}</label>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="vn-textarea"
            placeholder={locale === 'zh' ? '说明停机窗口、回滚预案或回归验证范围' : 'Rollout window & verification plan'}
          />
        </div>
      </div>
    </Drawer>
  )
}
