import { useEffect, useState } from 'react'
import { AlertCircle, CheckCircle2, Dices, Lock, Upload } from 'lucide-react'
import {
  FieldLabel,
  PrimaryButton,
  RightDrawer,
  SecondaryButton,
  StatusPill,
  formatMinorMoney,
} from './CommonUI'
import { AppSelect } from './AppSelect'
import { api } from '@/lib/api'
import { hostConfirm, hostToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { ImportRun, Population, SampleItem } from '@/lib/types'

const SAMPLE_CSV = `source_key,amount,currency,stratum,vendor,summary
CG-0101,18500.00,CNY,中额采购,苏南精密轴承有限公司,补录采购付款批次1
CG-0102,9200.00,CNY,常规采购,江南标准紧固件厂,补录采购付款批次2
CG-0103,14600.00,CNY,中额采购,长三角工业耗材有限公司,补录采购付款批次3
CG-0104,7500.00,CNY,常规采购,江南标准紧固件厂,补录采购付款批次4
CG-0105,22000.00,CNY,大额采购,华东特种钢材供应中心,补录采购付款批次5`

export default function SamplingDrawer({
  open,
  projectId,
  populations,
  onClose,
  onChanged,
}: {
  open: boolean
  projectId: string
  populations: Population[]
  onClose: () => void
  onChanged: () => void
}) {
  const { lang } = useI18n()
  const [mode, setMode] = useState<'sample' | 'import'>('sample')
  const [selectedPopId, setSelectedPopId] = useState('')
  const [method, setMethod] = useState('stratified')
  const [seed, setSeed] = useState('202701')
  const [sampleSize, setSampleSize] = useState('10')
  const [manualKeys, setManualKeys] = useState('')
  const [justification, setJustification] = useState('')
  const [previewItems, setPreviewItems] = useState<SampleItem[]>([])
  const [previewMeta, setPreviewMeta] = useState<{
    algorithmVersion: string
    populationVersionNo: number
  } | null>(null)

  const [csvText, setCsvText] = useState(SAMPLE_CSV)
  const [popName, setPopName] = useState('')
  const [appendBaseId, setAppendBaseId] = useState('')
  const [importRun, setImportRun] = useState<ImportRun | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    if (populations.length > 0) {
      setSelectedPopId(populations[0].id)
      setAppendBaseId(populations[0].id)
    }
    setPreviewItems([])
    setPreviewMeta(null)
    setImportRun(null)
  }, [open, populations])

  const handlePreviewSample = async () => {
    if (!selectedPopId) {
      await hostToast('error', lang === 'zh' ? '请先导入并选择总体版本' : 'Select a population')
      return
    }
    setBusy(true)
    try {
      const res = await api.previewSample(selectedPopId, {
        method,
        seed: Number(seed) || 202701,
        sampleSize: Number(sampleSize) || 10,
        manualKeys: manualKeys
          .split(/[,，\s]+/)
          .map((s) => s.trim())
          .filter(Boolean),
        justification: justification.trim(),
      })
      setPreviewItems(res.items)
      setPreviewMeta({
        algorithmVersion: res.algorithmVersion,
        populationVersionNo: res.populationVersionNo,
      })
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleFreezeSample = async () => {
    if (!selectedPopId) return
    const ok = await hostConfirm({
      title: lang === 'zh' ? '冻结样本集' : 'Freeze Sample Set',
      content:
        lang === 'zh'
          ? `确认基于总体版本冻结 ${sampleSize} 笔样本（算法 SPLITMIX64-v1，seed=${seed}）？冻结后不可篡改。`
          : `Freeze ${sampleSize} samples with seed=${seed}?`,
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.freezeSample(selectedPopId, {
        method,
        seed: Number(seed) || 202701,
        sampleSize: Number(sampleSize) || 10,
        manualKeys: manualKeys
          .split(/[,，\s]+/)
          .map((s) => s.trim())
          .filter(Boolean),
        justification: justification.trim(),
      })
      await hostToast('success', lang === 'zh' ? '样本集已冻结并固化算法种子' : 'Sample set frozen')
      onChanged()
      onClose()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handlePreviewCsv = async () => {
    setBusy(true)
    try {
      const run = await api.previewImport(projectId, csvText)
      setImportRun(run)
      if (run.errorRows > 0) {
        await hostToast(
          'warning',
          lang === 'zh'
            ? `预检发现 ${run.errorRows} 条坏行，请修正后再提交`
            : `${run.errorRows} invalid rows detected`,
        )
      } else {
        await hostToast(
          'success',
          lang === 'zh'
            ? `预检通过：${run.validRows} 条有效记录`
            : `Preview passed: ${run.validRows} valid rows`,
        )
      }
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleCommitCsv = async () => {
    if (!importRun) return
    setBusy(true)
    try {
      const pop = await api.commitImport(importRun.id, {
        name: popName.trim() || undefined,
        appendFromPopulationId: appendBaseId,
      })
      await hostToast(
        'success',
        lang === 'zh'
          ? `已生成总体新快照 v${pop.versionNo}（${pop.rowCount} 笔），旧版样本不受影响`
          : `Created population v${pop.versionNo} (${pop.rowCount} rows)`,
      )
      onChanged()
      onClose()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      widthClass="md:w-[640px]"
      title={lang === 'zh' ? '审计总体与确定性抽样' : 'Population & Deterministic Sampling'}
      subtitle={
        lang === 'zh'
          ? '总体追加产生新版本快照，不悄改原样本；同总体同种子同算法可完全复现'
          : 'Appends create versioned snapshots; identical seed reproduces exact sample'
      }
      footer={
        <>
          <SecondaryButton onClick={onClose}>
            {lang === 'zh' ? '关闭' : 'Close'}
          </SecondaryButton>
          {mode === 'sample' ? (
            <PrimaryButton
              onClick={handleFreezeSample}
              disabled={busy || !selectedPopId}
            >
              <Lock className="h-3.5 w-3.5" />
              {lang === 'zh' ? '冻结样本集' : 'Freeze Sample Set'}
            </PrimaryButton>
          ) : (
            <PrimaryButton
              onClick={handleCommitCsv}
              disabled={busy || !importRun || importRun.errorRows > 0}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              {lang === 'zh' ? '提交生成总体快照' : 'Commit Population Snapshot'}
            </PrimaryButton>
          )}
        </>
      }
    >
      <div className="space-y-4">
        <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
          <button
            type="button"
            onClick={() => setMode('sample')}
            className={`h-[28px] rounded-[10px] px-3 text-xs font-medium transition-colors ${
              mode === 'sample'
                ? 'bg-[var(--segment)] text-[var(--text)]'
                : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
            style={mode === 'sample' ? { boxShadow: 'var(--segment-shadow)' } : undefined}
          >
            {lang === 'zh' ? '抽样预览与冻结' : 'Sample Preview & Freeze'}
          </button>
          <button
            type="button"
            onClick={() => setMode('import')}
            className={`h-[28px] rounded-[10px] px-3 text-xs font-medium transition-colors ${
              mode === 'import'
                ? 'bg-[var(--segment)] text-[var(--text)]'
                : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
            style={mode === 'import' ? { boxShadow: 'var(--segment-shadow)' } : undefined}
          >
            {lang === 'zh' ? '导入 / 追加总体 CSV' : 'Import / Append Population CSV'}
          </button>
        </div>

        {mode === 'sample' ? (
          <div className="space-y-3.5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <FieldLabel required>
                  {lang === 'zh' ? '目标总体版本' : 'Population Version'}
                </FieldLabel>
                <AppSelect
                  value={selectedPopId}
                  onValueChange={setSelectedPopId}
                  placeholder={lang === 'zh' ? '选择总体版本' : 'Select population'}
                  options={populations.map((p) => ({
                    value: p.id,
                    label: `v${p.versionNo} · ${p.name} (${p.rowCount}笔)`,
                  }))}
                />
              </div>
              <div>
                <FieldLabel required>{lang === 'zh' ? '抽样方法' : 'Method'}</FieldLabel>
                <AppSelect
                  value={method}
                  onValueChange={setMethod}
                  options={[
                    { value: 'stratified', label: lang === 'zh' ? '分层随机抽样 (stratified)' : 'Stratified' },
                    { value: 'random', label: lang === 'zh' ? '简单随机抽样 (random)' : 'Random' },
                    { value: 'judgmental', label: lang === 'zh' ? '人工挑样 (judgmental)' : 'Judgmental' },
                  ]}
                />
              </div>
            </div>

            {method !== 'judgmental' ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <FieldLabel required>
                    {lang === 'zh' ? '随机种子（Seed · 可复现）' : 'Deterministic Seed'}
                  </FieldLabel>
                  <input
                    type="number"
                    className="au-input"
                    value={seed}
                    onChange={(e) => setSeed(e.target.value)}
                  />
                </div>
                <div>
                  <FieldLabel required>{lang === 'zh' ? '抽样数量' : 'Sample Size'}</FieldLabel>
                  <input
                    type="number"
                    className="au-input"
                    value={sampleSize}
                    onChange={(e) => setSampleSize(e.target.value)}
                  />
                </div>
              </div>
            ) : (
              <div>
                <FieldLabel required>
                  {lang === 'zh' ? '手工挑选来源键（逗号分隔）' : 'Manual Source Keys'}
                </FieldLabel>
                <input
                  className="au-input"
                  value={manualKeys}
                  onChange={(e) => setManualKeys(e.target.value)}
                  placeholder="CG-0088, CG-0001"
                />
              </div>
            )}

            <div>
              <FieldLabel required={method === 'judgmental'}>
                {lang === 'zh' ? '抽样说明（人工挑样必填）' : 'Sampling Justification'}
              </FieldLabel>
              <input
                className="au-input"
                value={justification}
                onChange={(e) => setJustification(e.target.value)}
                placeholder={
                  lang === 'zh'
                    ? '例如：覆盖大额与重复签字预警分层'
                    : 'Explain stratification or manual selection rationale'
                }
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <SecondaryButton onClick={handlePreviewSample} disabled={busy || !selectedPopId}>
                <Dices className="h-3.5 w-3.5" />
                {lang === 'zh' ? '运行确定性抽样预览' : 'Run Deterministic Preview'}
              </SecondaryButton>
              {previewMeta ? (
                <span className="text-xs text-[var(--text-3)]">
                  {previewMeta.algorithmVersion} · v{previewMeta.populationVersionNo} ·{' '}
                  {previewItems.length} {lang === 'zh' ? '条' : 'items'}
                </span>
              ) : null}
            </div>

            {previewItems.length > 0 ? (
              <div className="overflow-x-auto rounded-xl bg-[var(--block-2)]">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                      <th className="py-2 pl-3 pr-2 font-medium whitespace-nowrap">
                        {lang === 'zh' ? '来源键' : 'Source Key'}
                      </th>
                      <th className="py-2 px-2 font-medium whitespace-nowrap">
                        {lang === 'zh' ? '分层' : 'Stratum'}
                      </th>
                      <th className="py-2 pr-3 pl-2 text-right font-medium whitespace-nowrap">
                        {lang === 'zh' ? '金额' : 'Amount'}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {previewItems.map((it) => (
                      <tr
                        key={it.sourceKey}
                        className="border-b border-[var(--separator)] last:border-b-0"
                      >
                        <td className="py-2 pl-3 pr-2 font-mono font-medium whitespace-nowrap">
                          {it.sourceKey}
                        </td>
                        <td className="py-2 px-2 text-[var(--text-2)]">{it.stratum}</td>
                        <td className="py-2 pr-3 pl-2 text-right tabular-nums whitespace-nowrap">
                          {formatMinorMoney(it.amountMinor, it.currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="space-y-3.5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <FieldLabel>{lang === 'zh' ? '新总体快照名称' : 'Snapshot Name'}</FieldLabel>
                <input
                  className="au-input"
                  value={popName}
                  onChange={(e) => setPopName(e.target.value)}
                  placeholder={lang === 'zh' ? '例如：补录 5 笔采购总体 v2' : 'e.g. Appended Population v2'}
                />
              </div>
              <div>
                <FieldLabel>{lang === 'zh' ? '基于旧版追加（保留旧样本隔离）' : 'Append From Base'}</FieldLabel>
                <AppSelect
                  value={appendBaseId}
                  onValueChange={setAppendBaseId}
                  options={[
                    { value: '', label: lang === 'zh' ? '全新导入（不继承旧行）' : 'Fresh import' },
                    ...populations.map((p) => ({
                      value: p.id,
                      label: `基于 v${p.versionNo} (${p.rowCount}笔) 追加`,
                    })),
                  ]}
                />
              </div>
            </div>

            <div>
              <FieldLabel required>
                {lang === 'zh'
                  ? 'CSV 明细（表头：source_key,amount,currency,stratum,vendor,summary）'
                  : 'CSV Data'}
              </FieldLabel>
              <textarea
                className="au-textarea min-h-[150px] font-mono text-xs"
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
              />
            </div>

            <div className="flex items-center gap-2">
              <SecondaryButton onClick={handlePreviewCsv} disabled={busy}>
                <Upload className="h-3.5 w-3.5" />
                {lang === 'zh' ? '执行导入预检' : 'Preview & Validate CSV'}
              </SecondaryButton>
              {importRun ? (
                <div className="flex items-center gap-2 text-xs">
                  <StatusPill
                    label={`${lang === 'zh' ? '有效' : 'Valid'} ${importRun.validRows}`}
                    tone="success"
                  />
                  {importRun.errorRows > 0 ? (
                    <StatusPill
                      label={`${lang === 'zh' ? '错误' : 'Errors'} ${importRun.errorRows}`}
                      tone="danger"
                    />
                  ) : null}
                </div>
              ) : null}
            </div>

            {importRun && importRun.errors.length > 0 ? (
              <div className="rounded-xl bg-[var(--danger-soft)] p-3 text-xs text-[var(--danger-text)]">
                <div className="mb-1 flex items-center gap-1.5 font-semibold">
                  <AlertCircle className="h-4 w-4" />
                  {lang === 'zh' ? '逐行错误明细（修正前禁止提交）' : 'Row Validation Errors'}
                </div>
                <ul className="space-y-1 pl-4 list-disc">
                  {importRun.errors.map((e, idx) => (
                    <li key={idx}>
                      Row {e.rowNo} ({e.sourceKey || '-'}): {e.error}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        )}
      </div>
    </RightDrawer>
  )
}
