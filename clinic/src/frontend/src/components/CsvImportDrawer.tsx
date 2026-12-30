import { useState } from 'react'
import { CheckCircle2, FileSpreadsheet, XCircle } from 'lucide-react'
import { Drawer } from '@/components/Drawer'
import { AppSelect } from '@/components/AppSelect'
import { clinicApi, ApiError } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useT } from '@/lib/i18n'
import type { CSVPreviewResult } from '@/lib/types'

const SAMPLE_PATIENTS_CSV = `patient_code,full_name,gender,birth_date,phone,external_source,external_id
PT-260506-101,沈知行,male,1990-04-12,13800136201,his_portal,HIS-8801
PT-260506-102,,female,1994-06-08,13900136202,his_portal,HIS-8802`

const SAMPLE_SLOTS_CSV = `provider_code,slot_date,start_time,end_time,visit_type,capacity
DR-IM-001,2026-05-10,09:00,09:20,initial,2
DR-UNKNOWN,2026-05-10,10:00,09:30,any,0`

export default function CsvImportDrawer({
  open,
  onOpenChange,
  onImported,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onImported: () => void
}) {
  const { t, locale } = useT()
  const [kind, setKind] = useState<'patients' | 'slots'>('patients')
  const [csvText, setCsvText] = useState(SAMPLE_PATIENTS_CSV)
  const [preview, setPreview] = useState<CSVPreviewResult | null>(null)
  const [busy, setBusy] = useState(false)

  const handleKindChange = (v: string) => {
    const next = v === 'slots' ? 'slots' : 'patients'
    setKind(next)
    setCsvText(next === 'slots' ? SAMPLE_SLOTS_CSV : SAMPLE_PATIENTS_CSV)
    setPreview(null)
  }

  const handlePreview = async () => {
    setBusy(true)
    try {
      const res = await clinicApi.previewCSV(kind, csvText)
      setPreview(res)
    } catch (err) {
      void showToast('error', err instanceof ApiError ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const handleCommit = async () => {
    setBusy(true)
    try {
      const res = await clinicApi.commitCSV(kind, csvText)
      void showToast(
        'success',
        locale === 'zh'
          ? `导入完成：成功 ${res.imported} 条，跳过错误行 ${res.skipped} 条`
          : `Imported ${res.imported} rows, skipped ${res.skipped} invalid rows`,
      )
      onImported()
      onOpenChange(false)
    } catch (err) {
      void showToast('error', err instanceof ApiError ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={t('csvImport')}
      description={
        locale === 'zh'
          ? '先预检逐行校验字段与错误行，再仅导入校验通过的记录'
          : 'Validate rows with line-level error reporting before committing'
      }
      footer={
        <>
          <button
            type="button"
            onClick={handlePreview}
            disabled={busy || !csvText.trim()}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)]"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            {locale === 'zh' ? '预检校验' : 'Validate Preview'}
          </button>
          <button
            type="button"
            onClick={handleCommit}
            disabled={busy || !preview || preview.valid_rows === 0}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white cl-hover-primary disabled:opacity-50"
          >
            {locale === 'zh'
              ? `导入有效行 (${preview?.valid_rows ?? 0})`
              : `Import Valid (${preview?.valid_rows ?? 0})`}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {locale === 'zh' ? '导入模板类型' : 'Import Target'}
          </label>
          <AppSelect
            value={kind}
            onValueChange={handleKindChange}
            options={[
              { value: 'patients', label: locale === 'zh' ? '患者主档与外部编号映射 (patients)' : 'Patients & External Refs (patients)' },
              { value: 'slots', label: locale === 'zh' ? '门诊号源排班 (slots)' : 'Outpatient Slots (slots)' },
            ]}
          />
        </div>
        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            CSV {locale === 'zh' ? '内容（默认含 1 条合法行与 1 条错误行示例）' : 'Content'}
          </label>
          <textarea
            value={csvText}
            onChange={(e) => {
              setCsvText(e.target.value)
              setPreview(null)
            }}
            rows={7}
            className="cl-textarea font-mono text-xs"
          />
        </div>

        {preview && (
          <div className="space-y-2">
            <div className="flex items-center gap-3 text-xs font-medium">
              <span className="text-[var(--text)]">
                {locale === 'zh' ? `共 ${preview.total_rows} 行` : `${preview.total_rows} rows`}
              </span>
              <span className="text-[var(--primary-text)]">
                {locale === 'zh' ? `通过 ${preview.valid_rows}` : `Valid ${preview.valid_rows}`}
              </span>
              <span className="text-[var(--danger-text)]">
                {locale === 'zh' ? `错误 ${preview.error_rows}` : `Errors ${preview.error_rows}`}
              </span>
            </div>
            <div className="space-y-1.5">
              {preview.rows.map((r) => (
                <div
                  key={r.line_number}
                  className={`rounded-xl p-2.5 text-xs ${
                    r.valid ? 'bg-[var(--primary-soft)]' : 'bg-[var(--danger-soft)]'
                  }`}
                >
                  <div className="flex items-center gap-2 font-medium">
                    {r.valid ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" />
                    ) : (
                      <XCircle className="h-3.5 w-3.5 shrink-0 text-[var(--danger-text)]" />
                    )}
                    <span>
                      {locale === 'zh' ? `第 ${r.line_number} 行` : `Line ${r.line_number}`}
                    </span>
                    <span className="truncate text-[var(--text-2)]">
                      {Object.values(r.fields).filter(Boolean).slice(0, 4).join(' · ')}
                    </span>
                  </div>
                  {r.errors && r.errors.length > 0 && (
                    <div className="mt-1 pl-5 text-[11px] text-[var(--danger-text)]">
                      {r.errors.join('；')}
                    </div>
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
