import { useEffect, useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  RefreshCw,
  Send,
  Upload,
} from 'lucide-react'
import {
  executeCSVBatch,
  listCSVBatches,
  previewCSVBatch,
  retryCSVBatch,
} from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { Drawer } from '@/components/Drawer'
import { AppSelect } from '@/components/AppSelect'
import type { CSVBatch, CSVBatchRow, Template } from '@/lib/types'

interface CSVBatchDrawerProps {
  open: boolean
  templates: Template[]
  onClose: () => void
  onBatchSent: () => void
}

export function CSVBatchDrawer({
  open,
  templates,
  onClose,
  onBatchSent,
}: CSVBatchDrawerProps) {
  const activeTemplates = templates.filter((t) => t.status === 'active')
  const [templateId, setTemplateId] = useState(activeTemplates[0]?.id ?? '')
  const [csvText, setCsvText] = useState('')
  const [previewRows, setPreviewRows] = useState<CSVBatchRow[]>([])
  const [batches, setBatches] = useState<CSVBatch[]>([])
  const [busy, setBusy] = useState(false)

  const selectedTpl = activeTemplates.find((t) => t.id === templateId) ?? activeTemplates[0]

  useEffect(() => {
    if (!open) return
    if (!templateId && activeTemplates[0]) setTemplateId(activeTemplates[0].id)
    listCSVBatches().then(setBatches).catch(() => {})
  }, [open])

  const buildSampleCSV = () => {
    if (!selectedTpl) return ''
    const cols = ['title']
    for (const r of selectedTpl.roles) {
      cols.push(`${r.roleKey}_name`, `${r.roleKey}_email`, `${r.roleKey}_passcode`)
    }
    for (const v of selectedTpl.variables ?? []) {
      cols.push(`var_${v.key}`)
    }
    const row1 = [`${selectedTpl.name} - 示例 1`]
    for (const r of selectedTpl.roles) {
      row1.push(`${r.roleLabel}张三`, 'zhangsan@example.com', '8822')
    }
    for (const v of selectedTpl.variables ?? []) {
      row1.push(v.defaultValue || '示例值')
    }
    return `\uFEFF${cols.join(',')}\n${row1.join(',')}\n`
  }

  const downloadSample = () => {
    const content = buildSampleCSV()
    if (!content) return
    const blob = new Blob([content], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${selectedTpl?.code || 'template'}-batch-sample.csv`
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 3000)
  }

  const handleFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCsvText(reader.result)
        setPreviewRows([])
      }
    }
    reader.readAsText(file, 'utf-8')
  }

  const handlePreview = async () => {
    if (!selectedTpl || !csvText.trim()) {
      void showToast('warning', '请选择模板并上传或粘贴 CSV 内容')
      return
    }
    setBusy(true)
    try {
      const res = await previewCSVBatch(selectedTpl.id, csvText)
      setPreviewRows(res.rows)
      void showToast('info', `已校验 ${res.totalRows} 行：通过 ${res.validRows} 行，异常 ${res.failedRows} 行`)
    } catch (err) {
      void showToast('error', String(err instanceof Error ? err.message : err))
    } finally {
      setBusy(false)
    }
  }

  const handleExecute = async () => {
    if (!selectedTpl || previewRows.length === 0) return
    const validCount = previewRows.filter((r) => r.valid).length
    const ok = await confirmAction({
      title: '确认批量发起签约',
      content: `模板：${selectedTpl.name}\n共 ${previewRows.length} 行，其中 ${validCount} 行校验通过并将生成独立签约信封，确认执行？`,
      okType: 'primary',
    })
    if (!ok) return
    setBusy(true)
    try {
      const res = await executeCSVBatch(selectedTpl.id, previewRows)
      void showToast('success', `批次完成：成功 ${res.successCount}，失败 ${res.failedCount}`)
      setPreviewRows([])
      setCsvText('')
      setBatches((prev) => [res, ...prev])
      onBatchSent()
    } catch (err) {
      void showToast('error', String(err instanceof Error ? err.message : err))
    } finally {
      setBusy(false)
    }
  }

  const handleRetryFailed = async (batch: CSVBatch) => {
    setBusy(true)
    try {
      const updated = await retryCSVBatch(batch.id, [])
      setBatches((prev) => prev.map((b) => (b.id === updated.id ? updated : b)))
      void showToast('info', `失败行重试完成：成功 ${updated.successCount}，仍失败 ${updated.failedCount}`)
      onBatchSent()
    } catch (err) {
      void showToast('error', String(err instanceof Error ? err.message : err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="CSV 批量发起签约"
      subtitle="每行生成一份独立信封，发前逐行校验，支持仅重试失败行不串文件"
      widthClass="md:w-[680px]"
      footer={
        <>
          <button type="button" onClick={onClose} className="es-btn-secondary">
            关闭
          </button>
          <button
            type="button"
            disabled={busy || previewRows.length === 0}
            onClick={handleExecute}
            className="es-btn-primary"
          >
            <Send className="h-3.5 w-3.5" />
            确认批量发起 ({previewRows.filter((r) => r.valid).length})
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-[200px] flex-1">
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              选择模板
            </label>
            <AppSelect
              value={templateId}
              onValueChange={setTemplateId}
              options={activeTemplates.map((t) => ({
                value: t.id,
                label: `${t.name} (v${t.version})`,
              }))}
            />
          </div>
          <button
            type="button"
            disabled={!selectedTpl}
            onClick={downloadSample}
            className="es-btn-secondary"
          >
            <Download className="h-3.5 w-3.5" />
            下载示例 CSV
          </button>
          <label className="es-btn-secondary cursor-pointer">
            <Upload className="h-3.5 w-3.5" />
            导入 CSV
            <input type="file" accept=".csv,text/csv" className="hidden" onChange={handleFilePick} />
          </label>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            CSV 数据内容（UTF-8 / UTF-8 BOM）
          </label>
          <textarea
            rows={5}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            placeholder="title,signer_1_name,signer_1_email,signer_1_passcode"
            className="w-full rounded-xl bg-[var(--fill)] p-3 font-mono text-xs text-[var(--text)] outline-none focus:bg-[var(--block)] focus:ring-1 focus:ring-[var(--brand)]"
          />
          <div className="mt-2 flex justify-end">
            <button
              type="button"
              disabled={busy || !csvText.trim() || !selectedTpl}
              onClick={handlePreview}
              className="es-btn-secondary"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              逐行校验预览
            </button>
          </div>
        </div>

        {previewRows.length > 0 && (
          <div className="space-y-2">
            <div className="text-xs font-semibold text-[var(--text-2)]">
              逐行核对结果（共 {previewRows.length} 行）
            </div>
            <div className="max-h-56 space-y-1.5 overflow-y-auto rounded-xl bg-[var(--block-2)] p-3">
              {previewRows.map((row) => (
                <div
                  key={row.rowNumber}
                  className="flex items-start justify-between gap-2 rounded-lg bg-[var(--block)] px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-[var(--text)]">
                      #{row.rowNumber} {row.title}
                    </div>
                    <div className="mt-0.5 text-[var(--text-3)]">
                      {row.recipients.map((r) => `${r.name || '未填'}(${r.email || '-'})`).join(' / ')}
                    </div>
                    {row.errors && row.errors.length > 0 && (
                      <div className="mt-1 text-[var(--danger-text)]">
                        {row.errors.join('；')}
                      </div>
                    )}
                  </div>
                  {row.valid ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
                  ) : (
                    <AlertCircle className="h-4 w-4 shrink-0 text-[var(--danger-text)]" />
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {batches.length > 0 && (
          <div className="space-y-2 border-t border-[var(--separator)] pt-4">
            <div className="text-xs font-semibold text-[var(--text-2)]">历史批发记录</div>
            <div className="space-y-2">
              {batches.map((b) => (
                <div
                  key={b.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3.5 py-2.5 text-xs"
                >
                  <div>
                    <div className="font-medium text-[var(--text)]">{b.templateName}</div>
                    <div className="mt-0.5 text-[var(--text-3)] tabular-nums">
                      共 {b.totalRows} 行 · 成功 {b.successCount} · 失败 {b.failedCount} ·{' '}
                      {b.createdAt.slice(0, 16).replace('T', ' ')}
                    </div>
                  </div>
                  {b.failedCount > 0 && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleRetryFailed(b)}
                      className="es-btn-secondary !h-7 !px-2.5 !text-xs"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      仅重试失败行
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
