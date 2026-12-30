import React, { useState } from 'react'
import { Calculator, CheckCircle2, FileSpreadsheet, AlertTriangle } from 'lucide-react'
import { api } from '@/lib/api'
import { hostToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { AppSelect } from './AppSelect'
import { CenterModal, PrimaryButton, SecondaryButton } from './CommonUI'

const SAMPLE_CSV = `caseNo,title,jurisdiction,applicant,adverse,amountYuan,hearingDate
LC-2026-0201,华北区经销渠道违约索赔案,中国大陆,星河科技,北方某科技公司,450000,2026-08-18
LC-2026-0088,测试重复案号拦截行,中国大陆,星河科技,测试方,10000,2026-99-99`

export function CsvImportModal({
  open,
  onClose,
  onImported,
}: {
  open: boolean
  onClose: () => void
  onImported: () => void
}) {
  const { lang, t } = useI18n()
  const [csvText, setCsvText] = useState(SAMPLE_CSV)
  const [preview, setPreview] = useState<{
    validCount: number
    errorCount: number
    validRows: Array<Record<string, string>>
    errors: Array<{ line: number; caseNo: string; title: string; errors: string[] }>
  } | null>(null)
  const [busy, setBusy] = useState(false)

  const handlePreview = async () => {
    setBusy(true)
    try {
      const res = await api.previewCsvImport(csvText)
      setPreview(res)
    } catch (err) {
      await hostToast('error', err instanceof Error ? err.message : '预览失败')
    } finally {
      setBusy(false)
    }
  }

  const handleCommit = async () => {
    setBusy(true)
    try {
      const res = await api.commitCsvImport(csvText)
      await hostToast(
        'success',
        lang === 'zh'
          ? `已成功导入 ${res.importedCount} 条有效案件并自动执行利益冲突筛查`
          : `Imported ${res.importedCount} valid cases with conflict screening`,
      )
      setPreview(null)
      onImported()
      onClose()
    } catch (err) {
      await hostToast('error', err instanceof Error ? err.message : '导入失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <CenterModal
      open={open}
      onClose={onClose}
      title={lang === 'zh' ? 'CSV 批量预览导入（行级校验）' : 'CSV Preview & Import'}
      maxWidthClass="max-w-2xl"
      footer={
        <>
          <SecondaryButton onClick={onClose}>{t('cancel')}</SecondaryButton>
          <SecondaryButton disabled={busy} onClick={() => void handlePreview()}>
            <FileSpreadsheet className="h-3.5 w-3.5" />
            {lang === 'zh' ? '预览校验' : 'Preview'}
          </SecondaryButton>
          <PrimaryButton
            disabled={busy || !preview || preview.validCount === 0}
            onClick={() => void handleCommit()}
          >
            {lang === 'zh'
              ? `导入有效行 (${preview?.validCount ?? 0})`
              : `Import Valid (${preview?.validCount ?? 0})`}
          </PrimaryButton>
        </>
      }
    >
      <div className="space-y-3 py-1">
        <p className="text-xs text-[var(--text-3)]">
          {lang === 'zh'
            ? '列格式：caseNo,title,jurisdiction,applicant,adverse,amountYuan,hearingDate（自动识别重复案号与非法日期）'
            : 'Columns: caseNo,title,jurisdiction,applicant,adverse,amountYuan,hearingDate'}
        </p>
        <textarea
          className="lc-textarea font-mono text-xs"
          rows={6}
          value={csvText}
          onChange={(e) => {
            setCsvText(e.target.value)
            setPreview(null)
          }}
        />
        {preview && (
          <div className="space-y-2">
            <div className="flex items-center gap-3 text-xs">
              <span className="inline-flex items-center gap-1 font-medium text-[var(--primary-text)]">
                <CheckCircle2 className="h-3.5 w-3.5" />
                {lang === 'zh' ? `校验通过：${preview.validCount} 行` : `Valid: ${preview.validCount}`}
              </span>
              <span className="inline-flex items-center gap-1 font-medium text-[var(--danger-text)]">
                <AlertTriangle className="h-3.5 w-3.5" />
                {lang === 'zh' ? `错误行：${preview.errorCount} 行` : `Errors: ${preview.errorCount}`}
              </span>
            </div>
            {preview.errors.length > 0 && (
              <div className="rounded-xl bg-[var(--danger-soft)] p-3 text-xs space-y-1">
                {preview.errors.map((e) => (
                  <div key={e.line} className="text-[var(--danger-text)]">
                    第 {e.line} 行 ({e.caseNo || '-'}): {e.errors.join('；')}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </CenterModal>
  )
}

export function DeadlineCalcModal({
  open,
  onClose,
}: {
  open: boolean
  onClose: () => void
}) {
  const { lang, t } = useI18n()
  const [baseDate, setBaseDate] = useState('2026-04-16')
  const [statutoryDays, setStatutoryDays] = useState('15')
  const [graceDays, setGraceDays] = useState('0')
  const [calendarCode, setCalendarCode] = useState('CN_STATUTORY')
  const [result, setResult] = useState<{
    rawDate: string
    dueDate: string
    effectiveDueDate: string
    shiftedForHolidayOrWeekend: boolean
  } | null>(null)

  const handleCalc = async () => {
    try {
      const res = await api.previewDeadline({
        baseDate,
        statutoryDays: Number(statutoryDays || '0'),
        graceDays: Number(graceDays || '0'),
        calendarCode,
      })
      setResult(res)
    } catch (err) {
      await hostToast('error', err instanceof Error ? err.message : '计算失败')
    }
  }

  return (
    <CenterModal
      open={open}
      onClose={onClose}
      title={lang === 'zh' ? '法定日历期限试算（只读）' : 'Statutory Deadline Calculator'}
      footer={
        <>
          <SecondaryButton onClick={onClose}>{t('cancel')}</SecondaryButton>
          <PrimaryButton onClick={() => void handleCalc()}>
            <Calculator className="h-3.5 w-3.5" />
            {lang === 'zh' ? '立即试算' : 'Calculate'}
          </PrimaryButton>
        </>
      }
    >
      <div className="space-y-3 py-1">
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-[var(--text-2)]">
            {lang === 'zh' ? '适用法定日历' : 'Statutory Calendar'}
          </label>
          <AppSelect
            value={calendarCode}
            onValueChange={setCalendarCode}
            options={[
              { value: 'CN_STATUTORY', label: 'CN_STATUTORY（中国大陆法定节假日顺延）' },
              { value: 'HK_STATUTORY', label: 'HK_STATUTORY（香港法定节假日顺延）' },
              { value: 'US_FEDERAL', label: 'US_FEDERAL（美国联邦节假日顺延）' },
              { value: 'WORKING_DAYS', label: 'WORKING_DAYS（纯工作日计算）' },
              { value: 'CALENDAR_DAYS', label: 'CALENDAR_DAYS（自然日不顺延）' },
            ]}
          />
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <div className="space-y-1 min-w-0">
            <label className="text-xs text-[var(--text-2)]">
              {lang === 'zh' ? '基准日期' : 'Base Date'}
            </label>
            <input
              type="date"
              className="lc-input"
              value={baseDate}
              onChange={(e) => setBaseDate(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs text-[var(--text-2)]">
              {lang === 'zh' ? '法定天数' : 'Statutory Days'}
            </label>
            <input
              type="number"
              min="0"
              className="lc-input tabular-nums"
              value={statutoryDays}
              onChange={(e) => setStatutoryDays(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs text-[var(--text-2)]">
              {lang === 'zh' ? '宽限天数' : 'Grace Days'}
            </label>
            <input
              type="number"
              min="0"
              className="lc-input tabular-nums"
              value={graceDays}
              onChange={(e) => setGraceDays(e.target.value)}
            />
          </div>
        </div>
        {result && (
          <div className="rounded-xl bg-[var(--block-2)] p-3.5 text-xs space-y-1.5 tabular-nums">
            <div>
              {lang === 'zh' ? '自然日落点：' : 'Raw Calendar Date: '}
              <span className="font-medium">{result.rawDate}</span>
            </div>
            <div>
              {lang === 'zh' ? '法定到期日：' : 'Statutory Due Date: '}
              <span className="font-semibold text-[var(--primary-text)]">{result.dueDate}</span>
              {result.shiftedForHolidayOrWeekend ? (
                <span className="ml-2 rounded bg-[var(--warning-soft)] px-1.5 py-0.5 text-[11px] text-[var(--warning-text)]">
                  {lang === 'zh' ? '遇节假日/周末已自动顺延' : 'Shifted past holiday/weekend'}
                </span>
              ) : null}
            </div>
            <div>
              {lang === 'zh' ? '含宽限最终截止日：' : 'Effective Final Due: '}
              <span className="font-semibold">{result.effectiveDueDate}</span>
            </div>
          </div>
        )}
      </div>
    </CenterModal>
  )
}
