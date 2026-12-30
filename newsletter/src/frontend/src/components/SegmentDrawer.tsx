import { useEffect, useState } from 'react'
import { Eye, Save } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'
import { StatusBadge } from '@/components/StatusBadge'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import type { MailingList, Segment, SegmentPreview, Tag } from '@/lib/types'

export default function SegmentDrawer({
  open,
  onOpenChange,
  lists,
  tags,
  segments,
  initialSegmentId,
  onSaved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  lists: MailingList[]
  tags: Tag[]
  segments: Segment[]
  initialSegmentId?: string | null
  onSaved: () => void
}) {
  const [code, setCode] = useState('SEG-WEEKLY-ALL')
  const [name, setName] = useState('青杉主刊活跃分群')
  const [listCode, setListCode] = useState('qingshan-weekly')
  const [tagCode, setTagCode] = useState('all')
  const [preview, setPreview] = useState<SegmentPreview | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open || !initialSegmentId) return
    const target = segments.find((s) => s.id === initialSegmentId)
    if (!target) return
    setCode(target.code)
    setName(target.name)
    setListCode(target.rule.list_codes?.[0] || 'all')
    setTagCode(target.rule.tag_codes?.[0] || 'all')
    setPreview(null)
  }, [open, initialSegmentId, segments])

  const buildRule = () => ({
    list_codes: listCode && listCode !== 'all' ? [listCode] : undefined,
    tag_codes: tagCode && tagCode !== 'all' ? [tagCode] : undefined,
  })

  const handlePreview = async () => {
    setBusy(true)
    try {
      const res = await api.previewSegment({ rule: buildRule() })
      setPreview(res)
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : '预览失败')
    } finally {
      setBusy(false)
    }
  }

  const handleSave = async () => {
    setBusy(true)
    try {
      const seg = await api.saveSegment({ code, name, rule: buildRule() })
      void showToast('success', `已保存分群 ${seg.code} v${seg.version_no}`)
      onSaved()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : '保存失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title="分群预览与版本管理"
      description="仅使用安全条件组合（不执行脚本），实时拆解合格人数与未确认/退订/抑制排除原因"
      footer={
        <>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handlePreview()}
            className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)] nl-hover-fill"
          >
            <Eye className="h-3.5 w-3.5" />
            <span>预估收件人</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSave()}
            className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white nl-hover-primary"
          >
            <Save className="h-3.5 w-3.5" />
            <span>保存新版本</span>
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">分群编码</label>
            <input value={code} onChange={(e) => setCode(e.target.value)} className="nl-input" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">分群名称</label>
            <input value={name} onChange={(e) => setName(e.target.value)} className="nl-input" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">订阅名单</label>
            <AppSelect
              value={listCode}
              onValueChange={setListCode}
              options={[
                { value: 'all', label: '全部名单' },
                ...lists.map((l) => ({ value: l.code, label: `${l.title} (${l.code})` })),
              ]}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">兴趣标签</label>
            <AppSelect
              value={tagCode}
              onValueChange={setTagCode}
              options={[
                { value: 'all', label: '不限标签' },
                ...tags.map((tg) => ({ value: tg.code, label: `${tg.name} (${tg.code})` })),
              ]}
            />
          </div>
        </div>

        {preview && (
          <div className="space-y-3 rounded-xl bg-[var(--fill-subtle)] p-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-[var(--text)]">分群预估与排除分解</span>
              <span className="text-[var(--text-3)]">
                命中总人数 {preview.total_matched} · 合格可发 {preview.eligible_count}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div className="rounded-lg bg-[var(--primary-soft)] p-2 text-center text-[var(--primary-text)]">
                <div className="text-base font-semibold tabular-nums">{preview.eligible_count}</div>
                <div>合格快照</div>
              </div>
              <div className="rounded-lg bg-[var(--warning-soft)] p-2 text-center text-[var(--warning-text)]">
                <div className="text-base font-semibold tabular-nums">
                  {preview.excluded_counts.unconfirmed ?? 0}
                </div>
                <div>未确认排除</div>
              </div>
              <div className="rounded-lg bg-[var(--danger-soft)] p-2 text-center text-[var(--danger-text)]">
                <div className="text-base font-semibold tabular-nums">
                  {preview.excluded_counts.unsubscribed ?? 0}
                </div>
                <div>已退订排除</div>
              </div>
              <div className="rounded-lg bg-[var(--fill)] p-2 text-center text-[var(--text-2)]">
                <div className="text-base font-semibold tabular-nums">
                  {(preview.excluded_counts.suppressed ?? 0) +
                    (preview.excluded_counts.quarantined ?? 0)}
                </div>
                <div>抑制/隔离排除</div>
              </div>
            </div>
          </div>
        )}

        <div className="space-y-2 border-t border-[var(--separator)] pt-4">
          <h3 className="text-xs font-semibold text-[var(--text-2)]">已保存的版本化分群</h3>
          <div className="space-y-2">
            {segments.map((seg) => (
              <div
                key={seg.id}
                className="flex items-center justify-between gap-2 rounded-xl bg-[var(--fill-subtle)] px-3 py-2.5 text-xs"
              >
                <div className="min-w-0">
                  <div className="truncate font-medium text-[var(--text)]">
                    {seg.name} <span className="font-mono text-[var(--text-3)]">({seg.code})</span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                    名单：{seg.rule.list_codes?.join(', ') || '全部'} · 标签：
                    {seg.rule.tag_codes?.join(', ') || '不限'}
                  </div>
                </div>
                <StatusBadge tone="info">v{seg.version_no}</StatusBadge>
              </div>
            ))}
          </div>
        </div>
      </div>
    </Drawer>
  )
}
