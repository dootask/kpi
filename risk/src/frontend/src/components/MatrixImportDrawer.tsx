import { useEffect, useState } from 'react'
import { api } from '@/lib/api'
import { hostToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { ImportPreviewResponse } from '@/lib/types'
import { AppSelect } from './AppSelect'
import { FieldLabel, PrimaryButton, RightDrawer, SecondaryButton, StatusPill } from './CommonUI'

const SAMPLE_RISK_CSV = `code,title,category,objective,event_desc,cause,consequence,owner_id,owner_name
FX-004,冷库备电切换延迟,operational,保障冷库断电30秒内切换,主电源故障备电未启动,柴油发电机月检漏项,库存半成品解冻报废,2001,许岚`

export default function MatrixImportDrawer({
  open,
  mode,
  onClose,
  onSaved,
}: {
  open: boolean
  mode: 'matrix' | 'import'
  onClose: () => void
  onSaved: () => void
}) {
  const { t, lang } = useI18n()
  const displayMode = useFrozenSnapshot(mode, open) ?? 'matrix'

  // Matrix draft state
  const [code, setCode] = useState('MTX-SC')
  const [name, setName] = useState('')
  const [effectiveDate, setEffectiveDate] = useState('2027-04-01')
  const [lowMax, setLowMax] = useState('4')
  const [mediumMax, setMediumMax] = useState('8')
  const [highMax, setHighMax] = useState('15')

  // CSV import state
  const [csvText, setCsvText] = useState(SAMPLE_RISK_CSV)
  const [preview, setPreview] = useState<ImportPreviewResponse | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    setPreview(null)
    if (mode === 'matrix') {
      setCode('MTX-SC')
      setName(lang === 'zh' ? '供应链 5×5 矩阵 v2（收紧门槛）' : 'Supply Chain 5x5 Matrix v2')
      setEffectiveDate('2027-04-01')
      setLowMax('3')
      setMediumMax('6')
      setHighMax('14')
    }
  }, [open, mode, lang])

  async function handleSaveMatrix() {
    setSaving(true)
    try {
      await api.createMatrixDraft({
        code: code.trim(),
        name: name.trim(),
        effectiveDate,
        aggregation: 'max',
        lowMax: Number(lowMax),
        mediumMax: Number(mediumMax),
        highMax: Number(highMax),
      })
      await hostToast(
        'success',
        lang === 'zh'
          ? '新矩阵草稿已保存；发布后仅作用于新评估，不改历史评级'
          : 'Matrix draft saved',
      )
      onSaved()
      onClose()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  async function handlePreviewImport() {
    setSaving(true)
    try {
      const res = await api.previewImport({
        kind: 'risks',
        fileName: 'risks-import.csv',
        csvText,
      })
      setPreview(res)
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  async function handleCommitImport() {
    if (!preview) return
    setSaving(true)
    try {
      const res = await api.commitImport(preview.id)
      await hostToast(
        'success',
        lang === 'zh'
          ? `导入提交完成：成功 ${res.committedCount} 条，跳过 ${res.skippedCount} 条`
          : `Committed ${res.committedCount}, skipped ${res.skippedCount}`,
      )
      onSaved()
      onClose()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title={displayMode === 'matrix' ? t('newMatrix') : t('importCsv')}
      subtitle={
        displayMode === 'matrix'
          ? lang === 'zh'
            ? '版本化 5×5 阈值配置，换版不重算历史已批评估'
            : 'Versioned 5x5 thresholds without retroactive recalculation'
          : lang === 'zh'
            ? '先预检逐行校验，存在坏行时阻断正式写入'
            : 'Validate row by row before atomic commit'
      }
      footer={
        displayMode === 'matrix' ? (
          <>
            <SecondaryButton onClick={onClose}>{t('cancel')}</SecondaryButton>
            <PrimaryButton disabled={saving} onClick={handleSaveMatrix}>
              {saving ? t('loading') : t('save')}
            </PrimaryButton>
          </>
        ) : (
          <>
            <SecondaryButton onClick={onClose}>{t('cancel')}</SecondaryButton>
            <SecondaryButton disabled={saving} onClick={handlePreviewImport}>
              {lang === 'zh' ? '预检 CSV' : 'Preview CSV'}
            </SecondaryButton>
            <PrimaryButton
              disabled={saving || !preview || preview.errorRows > 0}
              onClick={handleCommitImport}
            >
              {lang === 'zh' ? '提交导入' : 'Commit Import'}
            </PrimaryButton>
          </>
        )
      }
    >
      {displayMode === 'matrix' ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <FieldLabel required>{lang === 'zh' ? '矩阵编码' : 'Matrix Code'}</FieldLabel>
              <input className="rk-input" value={code} onChange={(e) => setCode(e.target.value)} />
            </div>
            <div className="min-w-0">
              <FieldLabel required>{lang === 'zh' ? '生效日期（同域不可重叠）' : 'Effective Date'}</FieldLabel>
              <input
                type="date"
                className="rk-input"
                value={effectiveDate}
                onChange={(e) => setEffectiveDate(e.target.value)}
              />
            </div>
          </div>
          <div>
            <FieldLabel required>{lang === 'zh' ? '矩阵名称' : 'Matrix Name'}</FieldLabel>
            <input className="rk-input" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            <FieldLabel>{lang === 'zh' ? '多维影响聚合规则' : 'Impact Aggregation'}</FieldLabel>
            <AppSelect
              value="max"
              onValueChange={() => {}}
              disabled
              options={[{ value: 'max', label: 'max（取各维影响最大值，不冲淡高影响）' }]}
            />
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <FieldLabel>{lang === 'zh' ? '低上限 (≤)' : 'Low Max'}</FieldLabel>
              <input className="rk-input" type="number" value={lowMax} onChange={(e) => setLowMax(e.target.value)} />
            </div>
            <div>
              <FieldLabel>{lang === 'zh' ? '中上限 (≤)' : 'Med Max'}</FieldLabel>
              <input className="rk-input" type="number" value={mediumMax} onChange={(e) => setMediumMax(e.target.value)} />
            </div>
            <div>
              <FieldLabel>{lang === 'zh' ? '高上限 (≤)' : 'High Max'}</FieldLabel>
              <input className="rk-input" type="number" value={highMax} onChange={(e) => setHighMax(e.target.value)} />
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div>
            <FieldLabel>{lang === 'zh' ? '粘贴 UTF-8 CSV 内容（首行为列名）' : 'Paste UTF-8 CSV'}</FieldLabel>
            <textarea
              className="rk-textarea font-mono text-xs"
              rows={7}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
            />
          </div>
          {preview ? (
            <div className="space-y-2 rounded-xl bg-[var(--block-2)] p-3.5 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span>
                  {lang === 'zh' ? '总行数' : 'Total'}: <strong>{preview.totalRows}</strong>
                </span>
                <StatusPill label={`${lang === 'zh' ? '有效' : 'Valid'} ${preview.validRows}`} tone="success" />
                {preview.errorRows > 0 && (
                  <StatusPill label={`${lang === 'zh' ? '坏行' : 'Errors'} ${preview.errorRows}`} tone="danger" />
                )}
              </div>
              <div className="space-y-1">
                {preview.rows.map((row) => (
                  <div
                    key={row.rowNo}
                    className="flex items-center justify-between gap-2 rounded-lg bg-[var(--block)] px-2.5 py-1.5"
                  >
                    <span>
                      #{row.rowNo} · {row.sourceKey || '-'}
                    </span>
                    {row.valid ? (
                      <StatusPill label="OK" tone="success" />
                    ) : (
                      <span className="text-[var(--danger-text)]">{row.error}</span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      )}
    </RightDrawer>
  )
}
