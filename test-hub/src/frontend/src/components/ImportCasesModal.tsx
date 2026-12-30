import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Upload,
  X,
} from 'lucide-react'
import { CaseTypeBadge, PriorityBadge } from '#/components/TestBadges'
import { AppSelect } from '#/components/ui/AppSelect'
import {
  commitCasesImportApi,
  createExportShortLinkApi,
} from '#/lib/api'
import { useBackLayer } from '#/lib/back-intercept'
import { downloadDooTaskFile, showToast } from '#/lib/dootask'
import { useLocale } from '#/lib/i18n'
import { useAnimatedPresence } from '#/lib/use-animated-presence'
import type { ImportPreviewResult, TestModule } from '#/lib/types'

interface ImportCasesModalProps {
  open: boolean
  projectId: number
  projectName: string
  modules: Array<TestModule>
  defaultModuleId: string | null
  onClose: () => void
  onImported: () => void
}

export function ImportCasesModal({
  open,
  projectId,
  projectName,
  modules,
  defaultModuleId,
  onClose,
  onImported,
}: ImportCasesModalProps) {
  const { t } = useLocale()
  const { rendered, state: animState } = useAnimatedPresence(open, 180)
  useBackLayer(open, onClose)

  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [targetModuleId, setTargetModuleId] = useState<string>(
    defaultModuleId &&
      defaultModuleId !== 'all' &&
      defaultModuleId !== 'unassigned'
      ? defaultModuleId
      : '',
  )
  const [parsing, setParsing] = useState(false)
  const [importing, setImporting] = useState(false)
  const [downloadingTpl, setDownloadingTpl] = useState(false)
  const [preview, setPreview] = useState<ImportPreviewResult | null>(null)

  // 仅在重新打开时复位预览与默认目标模块，退出动画期间保留内容防塌陷
  useEffect(() => {
    if (!open) return
    setPreview(null)
    setTargetModuleId(
      defaultModuleId &&
        defaultModuleId !== 'all' &&
        defaultModuleId !== 'unassigned'
        ? defaultModuleId
        : '',
    )
  }, [open, defaultModuleId])

  if (!rendered) return null

  const moduleOptions = [
    { value: '', label: '按表格「所属模块」自动归类（留空进未分组）' },
    ...modules.map((m) => ({ value: m.id, label: m.name })),
  ]

  async function handleDownloadTemplate() {
    setDownloadingTpl(true)
    try {
      const { buildCaseTemplateXlsxBase64 } = await import('#/lib/excel')
      const contentBase64 = await buildCaseTemplateXlsxBase64()
      const res = await createExportShortLinkApi({
        filename: 'test-hub-cases-template.xlsx',
        contentBase64,
        mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      })
      await downloadDooTaskFile(res.url, res.filename)
      await showToast('success', '标准 .xlsx 模板已开始下载')
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setDownloadingTpl(false)
    }
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return

    setParsing(true)
    try {
      const { validateAndParseImportFile } = await import('#/lib/excel')
      const parsed = await validateAndParseImportFile(file)
      setPreview(parsed)
      await showToast(
        'info',
        `解析完成：共 ${parsed.totalRows} 行，有效 ${parsed.validRows} 条`,
      )
    } catch (err) {
      setPreview(null)
      await showToast('error', (err as Error).message)
    } finally {
      setParsing(false)
    }
  }

  async function handleCommit() {
    if (!preview) return
    const validRows = preview.rows.filter((r) => r.valid)
    if (validRows.length === 0) {
      await showToast('warning', '没有可导入的有效用例行')
      return
    }
    setImporting(true)
    try {
      const res = await commitCasesImportApi({
        projectId,
        defaultModuleId: targetModuleId || null,
        rows: validRows.map((r) => ({
          modulePath: r.modulePath,
          title: r.title,
          priority: r.priority,
          caseType: r.caseType,
          preconditions: r.preconditions,
          steps: r.steps.map((s) => ({
            action: s.action,
            expected: s.expected,
          })),
          tags: r.tags,
        })),
      })
      await showToast('success', `成功导入 ${res.createdCount} 条测试用例`)
      onImported()
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setImporting(false)
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center px-4 pt-[calc(var(--overlay-top,0px)+12px)] pb-[calc(var(--safe-area-bottom,0px)+12px)]">
      <div
        data-state={animState}
        onClick={onClose}
        className="th-backdrop fixed inset-0 bg-[var(--mask)]"
      />
      <div
        role="dialog"
        aria-modal="true"
        data-state={animState}
        className="th-modal-panel relative z-10 flex max-h-full w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-[var(--block)]"
        style={{ boxShadow: 'var(--overlay-shadow)' }}
      >
        <div className="flex shrink-0 items-center gap-2 border-b border-[var(--separator)] px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] transition th-hover-fill"
          >
            <X className="h-4 w-4" />
          </button>
          <FileSpreadsheet className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
          <h3 className="truncate text-[15px] font-semibold text-[var(--text)]">
            批量导入测试用例（.xlsx / .csv）
          </h3>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] p-3">
            <div className="min-w-0 text-xs text-[var(--text-2)]">
              <div className="font-medium text-[var(--text)]">
                目标项目：{projectName}
              </div>
              <div className="mt-0.5 text-[var(--text-3)]">
                仅支持真 Excel（.xlsx）或 .csv，支持按「所属模块」列自动创建多级目录
              </div>
            </div>
            <button
              type="button"
              disabled={downloadingTpl}
              onClick={handleDownloadTemplate}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)] transition hover:bg-[var(--primary-soft-hover)] md:h-8"
            >
              <Download className="h-3.5 w-3.5 shrink-0" />
              <span>{downloadingTpl ? '生成中...' : t('downloadTemplate')}</span>
            </button>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              默认目标模块（当表格「所属模块」留空时生效）
            </label>
            <AppSelect
              value={targetModuleId}
              onValueChange={setTargetModuleId}
              options={moduleOptions}
            />
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
            onChange={handleFileChange}
            className="hidden"
          />

          <button
            type="button"
            disabled={parsing}
            onClick={() => fileInputRef.current?.click()}
            className="flex w-full flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-[var(--fill-strong)] bg-[var(--fill-subtle)] px-4 py-6 text-center transition hover:border-[var(--brand)] hover:bg-[var(--primary-soft)]/30"
          >
            <Upload className="h-6 w-6 text-[var(--primary-text)]" />
            <div className="text-xs font-medium text-[var(--text)]">
              {parsing
                ? '正在安全校验并解析表格...'
                : preview
                  ? `已解析：${preview.filename}（点击重新选择文件）`
                  : '点击选择 .xlsx 或 .csv 文件进行解析预览'}
            </div>
            <div className="text-[11px] text-[var(--text-3)]">
              单次最多导入 500 条用例，自动拦截非法文件类型
            </div>
          </button>

          {preview && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2.5 py-0.5 font-medium text-[var(--primary-text)]">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  有效 {preview.validRows} 条
                </span>
                {preview.invalidRows > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[var(--danger-soft)] px-2.5 py-0.5 font-medium text-[var(--danger-text)]">
                    <AlertCircle className="h-3.5 w-3.5" />
                    异常跳过 {preview.invalidRows} 条
                  </span>
                )}
              </div>

              <div className="max-h-60 space-y-1.5 overflow-y-auto rounded-xl bg-[var(--block-2)] p-2">
                {preview.rows.slice(0, 50).map((row) => (
                  <div
                    key={row.rowNumber}
                    className={`rounded-lg px-3 py-2 text-xs ${
                      row.valid
                        ? 'bg-[var(--block)]'
                        : 'bg-[var(--danger-soft)]/70'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span className="font-mono text-[11px] text-[var(--text-3)]">
                          行{row.rowNumber}
                        </span>
                        <PriorityBadge priority={row.priority} />
                        <span className="truncate font-medium text-[var(--text)]">
                          {row.title || '（无标题）'}
                        </span>
                      </div>
                      <CaseTypeBadge caseType={row.caseType} />
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-3)]">
                      <span>模块：{row.modulePath || '默认目标模块'}</span>
                      <span>步骤：{row.steps.length} 步</span>
                      {!row.valid && (
                        <span className="font-medium text-[var(--danger-text)]">
                          {row.errors.join('；')}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
                {preview.rows.length > 50 && (
                  <div className="py-1 text-center text-[11px] text-[var(--text-3)]">
                    仅展示前 50 行预览，确认后将导入全部 {preview.validRows} 条有效用例
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--separator)] px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 pointer-coarse:h-10 items-center justify-center whitespace-nowrap rounded-[10px] md:rounded-lg pointer-coarse:rounded-[10px] bg-[var(--fill-button)] px-4 text-sm font-medium text-[var(--text)] transition hover:bg-[var(--fill-button-hover)] md:h-8 md:text-[13px]"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            disabled={!preview || preview.validRows === 0 || importing}
            onClick={handleCommit}
            className="inline-flex h-10 pointer-coarse:h-10 items-center justify-center whitespace-nowrap rounded-[10px] md:rounded-lg pointer-coarse:rounded-[10px] bg-primary px-4 text-sm font-semibold text-primary-foreground transition th-hover-primary disabled:opacity-50 md:h-8 md:text-[13px]"
          >
            {importing
              ? '导入中...'
              : `一键导入 ${preview?.validRows ?? 0} 条用例`}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
