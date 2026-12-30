import { useEffect, useState } from 'react'
import { AlertTriangle, GitMerge } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'
import { api } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { MergePreview, VulnInstance } from '@/lib/types'

interface MergeInstancesDrawerProps {
  open: boolean
  selectedInstances: Array<VulnInstance>
  onOpenChange: (open: boolean) => void
  onMerged: () => void
}

export default function MergeInstancesDrawer({
  open,
  selectedInstances,
  onOpenChange,
  onMerged,
}: MergeInstancesDrawerProps) {
  const { locale, t } = useI18n()
  const [targetId, setTargetId] = useState('')
  const [reason, setReason] = useState('')
  const [preview, setPreview] = useState<MergePreview | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open || selectedInstances.length < 2) return
    const first = selectedInstances[0].id
    setTargetId(first)
    setReason('')
  }, [open, selectedInstances])

  useEffect(() => {
    if (!open || !targetId || selectedInstances.length < 2) return
    const sources = selectedInstances.filter((x) => x.id !== targetId).map((x) => x.id)
    if (sources.length === 0) return
    let cancelled = false
    api
      .previewMerge({ target_instance_id: targetId, source_instance_ids: sources })
      .then((res) => {
        if (!cancelled) setPreview(res)
      })
      .catch(() => {
        if (!cancelled) setPreview(null)
      })
    return () => {
      cancelled = true
    }
  }, [open, targetId, selectedInstances])

  async function handleMerge() {
    if (!preview || preview.cross_system_blocked) return
    const sources = selectedInstances.filter((x) => x.id !== targetId).map((x) => x.id)
    const ok = await confirmAction({
      title: locale === 'zh' ? '确认合并漏洞实例' : 'Confirm Instance Merge',
      content:
        locale === 'zh'
          ? `将 ${sources.length} 个重复实例合并入目标主实例，所有观察与任务关联将迁移并保留审计别名。`
          : `Merge ${sources.length} source instance(s) into target with audit aliases?`,
      okType: 'warning',
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.mergeInstances({
        target_instance_id: targetId,
        source_instance_ids: sources,
        reason: reason.trim() || '合并同系统重复指纹实例',
      })
      void showToast('success', locale === 'zh' ? '已合并漏洞实例并留存审计别名' : 'Instances merged')
      onMerged()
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
      sizeClassName="md:max-w-[540px]"
      title={t('mergeAction')}
      description={
        locale === 'zh'
          ? '仅允许同系统内归并；严禁跨系统误并，合并后保留最早首次发现时间与审计别名'
          : 'Same-system merge only; preserves earliest first_seen and audit aliases'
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
            disabled={busy || !preview || preview.cross_system_blocked}
            onClick={handleMerge}
            className="h-10 md:h-8 pointer-coarse:h-10 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white vn-hover-primary disabled:opacity-50"
          >
            {t('confirm')}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div>
          <label className="mb-1 block text-xs text-[var(--text-2)]">
            {locale === 'zh' ? '保留为主实例' : 'Target Instance'}
          </label>
          <AppSelect
            value={targetId}
            onValueChange={setTargetId}
            options={selectedInstances.map((i) => ({
              value: i.id,
              label: `${i.instance_code} (${i.system_code}) · ${i.title}`,
            }))}
          />
        </div>

        {preview && preview.cross_system_blocked && (
          <div className="flex items-start gap-2 rounded-xl bg-[var(--danger-soft)] p-3 text-xs text-[var(--danger-text)]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <div className="font-semibold">
                {locale === 'zh' ? '禁止跨系统合并' : 'Cross-System Merge Blocked'}
              </div>
              <p className="mt-0.5">{preview.blocked_reason}</p>
            </div>
          </div>
        )}

        {preview && !preview.cross_system_blocked && (
          <div className="space-y-1.5 rounded-xl bg-[var(--block-2)] p-3.5 text-xs">
            <div className="flex items-center gap-1.5 font-semibold text-[var(--text)]">
              <GitMerge className="h-4 w-4 text-[var(--primary-text)]" />
              {locale === 'zh' ? '归并影响预览' : 'Merge Impact Preview'}
            </div>
            <div className="text-[var(--text-2)]">
              {locale === 'zh' ? '合并后总观察数：' : 'Total Observations: '}
              <strong className="tabular-nums text-[var(--text)]">{preview.total_observations}</strong>
            </div>
            <div className="text-[var(--text-2)]">
              {locale === 'zh' ? '受影响任务关联：' : 'Affected Task Links: '}
              <strong className="tabular-nums text-[var(--text)]">{preview.affected_task_links}</strong>
            </div>
            <div className="text-[var(--text-2)]">
              {locale === 'zh' ? '保留最早首次发现：' : 'Earliest First Seen: '}
              <strong className="tabular-nums text-[var(--text)]">{preview.earliest_first_seen.slice(0, 10)}</strong>
            </div>
          </div>
        )}

        <div>
          <label className="mb-1 block text-xs text-[var(--text-2)]">
            {locale === 'zh' ? '归并说明' : 'Merge Reason'}
          </label>
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="vn-textarea"
            placeholder={locale === 'zh' ? '说明同漏洞不同扫描源定位映射原因' : 'Explain duplicate mapping rationale'}
          />
        </div>
      </div>
    </Drawer>
  )
}
