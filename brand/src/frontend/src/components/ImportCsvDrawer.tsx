import { useState } from 'react'
import { Drawer } from '@/components/Drawer'
import { StatusBadge } from '@/components/StatusBadge'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import type { ImportRun } from '@/lib/types'

const SAMPLE_CSV = `code,title,type,brand_code,series,campaign_tag,tags,locale,color_mode,author_name,external_key
BR-BOTTLE-02,随行玻璃水杯场景图,photo,HEGUANG,轻旅系列,2027春季焕新,水杯|场景图|春季,zh-CN,RGB,顾禾,SPU-CUP-002
BR-BAG-01,品牌环保帆布袋主视觉,photo,HEGUANG,周边系列,2027春季焕新,帆布袋|周边,zh-CN,RGB,顾禾,`

export function ImportCsvDrawer({
  open,
  onOpenChange,
  onCommitted,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCommitted: () => void
}) {
  const [csvText, setCsvText] = useState(SAMPLE_CSV)
  const [preview, setPreview] = useState<ImportRun | null>(null)
  const [busy, setBusy] = useState(false)

  const handlePreview = async () => {
    setBusy(true)
    try {
      const res = await api.previewImport('brand-assets-batch.csv', csvText)
      setPreview(res)
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleCommit = async () => {
    if (!preview) return
    setBusy(true)
    try {
      const res = await api.commitImport(preview.id)
      setPreview(res)
      await showToast(
        'success',
        `导入完成：新建 ${res.created_rows} 条，跳过重复 ${res.skipped_rows} 条`,
      )
      onCommitted()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title="CSV 批量建档预检与提交"
      description="先预检逐行错误与重复编码，零错误批次原子提交，不留半张业务单"
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="h-10 md:h-8 rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] dam-hover-fill"
          >
            关闭
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handlePreview}
            className="h-10 md:h-8 rounded-lg bg-[var(--info-soft)] px-4 text-xs font-medium text-[var(--info-text)] disabled:opacity-50"
          >
            预检 CSV
          </button>
          <button
            type="button"
            disabled={
              busy ||
              !preview ||
              preview.error_rows > 0 ||
              preview.valid_rows === 0 ||
              preview.status === 'committed'
            }
            onClick={handleCommit}
            className="h-10 md:h-8 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white dam-hover-primary disabled:opacity-50"
          >
            确认提交批次
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="space-y-1">
          <label className="text-xs font-medium text-[var(--text-2)]">
            CSV 数据内容（UTF-8，必填 code、title、type）
          </label>
          <textarea
            className="dam-textarea font-mono text-xs"
            rows={7}
            value={csvText}
            onChange={(e) => {
              setCsvText(e.target.value)
              setPreview(null)
            }}
          />
        </div>

        {preview && (
          <div className="space-y-2.5 border-t border-[var(--separator)] pt-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <StatusBadge status={preview.status === 'committed' ? 'active' : 'reviewing'} label={preview.status} />
              <span className="tabular-nums text-[var(--text-2)]">
                总计 {preview.total_rows} 行 · 有效 {preview.valid_rows} · 重复跳过{' '}
                {preview.skipped_rows} · 错误 {preview.error_rows}
              </span>
            </div>
            <div className="space-y-1.5">
              {(preview.rows || []).map((row) => (
                <div
                  key={row.row_no}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--block-2)] px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <span className="font-mono text-[11px] text-[var(--text-3)] mr-2">
                      #{row.row_no}
                    </span>
                    <span className="font-medium text-[var(--text)]">
                      {row.data.code || '—'} · {row.data.title || '—'}
                    </span>
                    {row.error && (
                      <div className="text-[11px] text-[var(--danger-text)]">
                        {row.error}
                      </div>
                    )}
                  </div>
                  <StatusBadge
                    status={
                      row.status === 'valid' || row.status === 'committed'
                        ? 'verified'
                        : row.status === 'duplicate'
                          ? 'returned'
                          : 'failed'
                    }
                    label={row.status}
                  />
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </Drawer>
  )
}
