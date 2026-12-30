import { useEffect, useState } from 'react'
import { AlertCircle, CheckCircle2, FileUp, ShieldCheck } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'
import { api } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { ImportRun, TemplateItem, VulnSystem } from '@/lib/types'

interface ImportScanDrawerProps {
  open: boolean
  systems: Array<VulnSystem>
  templates: Array<TemplateItem>
  initialTemplateId?: string | null
  onOpenChange: (open: boolean) => void
  onCommitted: () => void
}

const DEFAULT_CSV = `system_code,asset_external_key,locator_redacted,rule_namespace,rule_key,title,cve,cwe,cvss_version,cvss_vector,cvss_score,component_location,source_finding_key,evidence_redacted,fixed_version,severity
OMS-01,oms-demo.invalid,oms-demo.invalid (order-core-svc),synthetic,DEMO-DEP-001,依赖版本待升级 · 序列化组件安全补丁基线,CVE-2027-0001-DEMO,CWE-1104,3.1,CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:N,8.1,pom.xml:jackson-databind@2.15.2,demo-import-001,SCA 依赖清单检出低于安全基线版本,2.18.3,high`

export default function ImportScanDrawer({
  open,
  systems,
  templates,
  initialTemplateId,
  onOpenChange,
  onCommitted,
}: ImportScanDrawerProps) {
  const { locale, t } = useI18n()
  const [format, setFormat] = useState<'csv' | 'json' | 'sarif'>('csv')
  const [source, setSource] = useState('sca-bom-scanner')
  const [systemId, setSystemId] = useState('')
  const [externalRunKey, setExternalRunKey] = useState('')
  const [scopeManifest, setScopeManifest] = useState('')
  const [isCompleteScope, setIsCompleteScope] = useState(false)
  const [coverageProof, setCoverageProof] = useState('')
  const [content, setContent] = useState(DEFAULT_CSV)
  const [preview, setPreview] = useState<ImportRun | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    setPreview(null)
    setExternalRunKey(`SCAN-${new Date().toISOString().slice(0, 10).replaceAll('-', '')}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`)
    if (!systemId && systems.length > 0) {
      setSystemId(systems[0].id)
    }
    if (initialTemplateId) {
      const tpl = templates.find((x) => x.id === initialTemplateId)
      if (tpl) {
        setFormat((tpl.format as 'csv' | 'json' | 'sarif') || 'csv')
        if (tpl.sample_content) setContent(tpl.sample_content)
      }
    }
  }, [open, initialTemplateId, systems, templates, systemId])

  function loadTemplate(tpl: TemplateItem) {
    setFormat((tpl.format as 'csv' | 'json' | 'sarif') || 'csv')
    if (tpl.sample_content) setContent(tpl.sample_content)
    setPreview(null)
  }

  function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    if (file.name.endsWith('.sarif')) setFormat('sarif')
    else if (file.name.endsWith('.json')) setFormat('json')
    else if (file.name.endsWith('.csv')) setFormat('csv')
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setContent(reader.result)
        setPreview(null)
      }
    }
    reader.readAsText(file)
  }

  async function handlePreview() {
    if (!content.trim()) {
      void showToast('warning', locale === 'zh' ? '请粘贴或选择扫描文件内容' : 'Provide scan report content')
      return
    }
    setBusy(true)
    try {
      const sys = systems.find((s) => s.id === systemId)
      const res = await api.previewScanImport({
        format,
        source: source.trim() || `manual-${format}`,
        system_id: systemId || undefined,
        system_code: sys?.code,
        external_run_key: externalRunKey.trim() || undefined,
        scope_manifest: scopeManifest.trim(),
        is_complete_scope: isCompleteScope,
        coverage_proof: coverageProof.trim(),
        content,
      })
      setPreview(res)
      void showToast(
        'info',
        locale === 'zh'
          ? `预检完成：有效 ${res.valid_rows} 行，异常 ${res.error_rows} 行`
          : `Preview ready: ${res.valid_rows} valid, ${res.error_rows} invalid`,
      )
    } catch (err) {
      void showToast('error', String((err as Error).message))
    } finally {
      setBusy(false)
    }
  }

  async function handleCommit() {
    if (!preview) return
    const ok = await confirmAction({
      title: locale === 'zh' ? '确认提交扫描批次入库' : 'Commit Scan Batch',
      content:
        locale === 'zh'
          ? `将提交批次 ${preview.external_run_key}（有效 ${preview.valid_rows} 行，${isCompleteScope ? '完整范围扫描' : '部分范围扫描'}）。重复提交同批次号将幂等返回原记录。`
          : `Commit ${preview.external_run_key} (${preview.valid_rows} valid rows)?`,
      okType: 'primary',
    })
    if (!ok) return
    setBusy(true)
    try {
      const sr = await api.commitScanRun({
        import_id: preview.id,
        external_run_key: externalRunKey.trim() || preview.external_run_key,
        scope_manifest: scopeManifest.trim(),
        is_complete_scope: isCompleteScope,
        coverage_proof: coverageProof.trim(),
      })
      void showToast(
        'success',
        locale === 'zh'
          ? `入库完成：新增 ${sr.new_instances} 实例，归并 ${sr.merged_count} 条观察`
          : `Committed: ${sr.new_instances} new, ${sr.merged_count} merged`,
      )
      onCommitted()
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
      sizeClassName="md:max-w-[660px]"
      title={t('importScan')}
      description={
        locale === 'zh'
          ? '支持 CSV / JSON / SARIF 2.1.0 离线导入；自动脱敏令牌且绝不抓取外部 URL'
          : 'CSV / JSON / SARIF 2.1.0 offline import with redaction & zero remote fetches'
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
            onClick={handlePreview}
            className="h-10 md:h-8 pointer-coarse:h-10 rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)] vn-hover-fill disabled:opacity-50"
          >
            {t('preview')}
          </button>
          <button
            type="button"
            disabled={busy || !preview || (preview.valid_rows === 0 && !isCompleteScope)}
            onClick={handleCommit}
            className="h-10 md:h-8 pointer-coarse:h-10 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white vn-hover-primary disabled:opacity-50"
          >
            {t('commitScan')}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {/* Templates Quick Load */}
        {templates.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-[var(--text-3)]">
              {locale === 'zh' ? '示范模板：' : 'Templates:'}
            </span>
            {templates.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => loadTemplate(tpl)}
                className="h-7 rounded-full bg-[var(--fill)] px-2.5 text-xs text-[var(--text-2)] vn-hover-fill hover:text-[var(--text)]"
              >
                {tpl.name} ({tpl.format.toUpperCase()})
              </button>
            ))}
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs text-[var(--text-2)]">
              {locale === 'zh' ? '文件格式' : 'Format'}
            </label>
            <AppSelect
              value={format}
              onValueChange={(v) => setFormat(v as 'csv' | 'json' | 'sarif')}
              options={[
                { value: 'csv', label: 'CSV (UTF-8 / BOM)' },
                { value: 'sarif', label: 'SARIF 2.1.0 (Static Analysis)' },
                { value: 'json', label: 'JSON Findings Array' },
              ]}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[var(--text-2)]">
              {locale === 'zh' ? '默认归属系统' : 'Default System'}
            </label>
            <AppSelect
              value={systemId}
              onValueChange={setSystemId}
              options={systems.map((s) => ({ value: s.id, label: `${s.code} · ${s.name}` }))}
              placeholder={locale === 'zh' ? '选择系统' : 'Select system'}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[var(--text-2)]">
              {locale === 'zh' ? '扫描来源标识' : 'Scanner Source'}
            </label>
            <input
              value={source}
              onChange={(e) => setSource(e.target.value)}
              className="vn-input"
              placeholder="sca-bom-scanner"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[var(--text-2)]">
              {locale === 'zh' ? '外部运行批次号（防重幂等键）' : 'External Run Key'}
            </label>
            <input
              value={externalRunKey}
              onChange={(e) => setExternalRunKey(e.target.value)}
              className="vn-input"
              placeholder="SCAN-20270210-01"
            />
          </div>
        </div>

        {/* Scope & Coverage Proof */}
        <div className="space-y-2.5 rounded-xl bg-[var(--block-2)] p-3.5">
          <label className="flex cursor-pointer items-start gap-2 text-xs">
            <span className="flex h-5 items-center">
              <input
                type="checkbox"
                checked={isCompleteScope}
                onChange={(e) => setIsCompleteScope(e.target.checked)}
                className="accent-[var(--brand)]"
              />
            </span>
            <span>
              <span className="font-medium text-[var(--text)]">
                {locale === 'zh' ? '声明为完整范围扫描（需附覆盖证明）' : 'Complete Scope Scan (with Coverage Proof)'}
              </span>
              <span className="block text-[11px] text-[var(--text-3)]">
                {locale === 'zh'
                  ? '未勾选时按部分扫描处理，缺失项不会改变漏洞状态；完整扫描且有覆盖证明仅生成“待复测建议”，仍需独立复测人确认关闭。'
                  : 'Partial scans never alter status; complete scans with proof only suggest retest.'}
              </span>
            </span>
          </label>
          <input
            value={scopeManifest}
            onChange={(e) => setScopeManifest(e.target.value)}
            className="vn-input"
            placeholder={locale === 'zh' ? '扫描范围说明（如：OMS-01 全部依赖清单与镜像层）' : 'Scan scope manifest'}
          />
          {isCompleteScope && (
            <input
              value={coverageProof}
              onChange={(e) => setCoverageProof(e.target.value)}
              className="vn-input"
              placeholder={locale === 'zh' ? '覆盖证明摘要（如：manifest:oms-01-ci-build-9012）' : 'Coverage proof digest'}
            />
          )}
        </div>

        {/* Local File Picker + Textarea */}
        <div>
          <div className="mb-1 flex items-center justify-between">
            <label className="text-xs text-[var(--text-2)]">
              {locale === 'zh' ? '扫描内容（支持粘贴或读取本地文件，最大 10MB / 10,000 行）' : 'Report Payload (Max 10MB / 10,000 rows)'}
            </label>
            <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 py-1 text-xs font-medium text-[var(--text-2)] vn-hover-fill">
              <FileUp className="h-3.5 w-3.5" />
              {locale === 'zh' ? '选择文件' : 'Load File'}
              <input type="file" accept=".csv,.json,.sarif,.txt" onChange={handleFileSelect} className="hidden" />
            </label>
          </div>
          <textarea
            value={content}
            onChange={(e) => {
              setContent(e.target.value)
              setPreview(null)
            }}
            rows={7}
            className="vn-textarea font-mono text-xs"
          />
        </div>

        {/* Preview Summary */}
        {preview && (
          <div className="space-y-2.5 rounded-xl bg-[var(--block-2)] p-3.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--text)]">
                <ShieldCheck className="h-4 w-4 text-[var(--primary-text)]" />
                {locale === 'zh' ? '预检与脱敏结果' : 'Validation & Redaction Preview'}
              </span>
              <span className="tabular-nums text-[var(--text-2)]">
                {locale === 'zh'
                  ? `总计 ${preview.total_rows} · 有效 ${preview.valid_rows} · 坏行 ${preview.error_rows}`
                  : `Total ${preview.total_rows} · Valid ${preview.valid_rows} · Errors ${preview.error_rows}`}
              </span>
            </div>
            {(preview.redacted_count > 0 || preview.remote_url_blocked > 0) && (
              <div className="rounded-lg bg-[var(--warning-soft)] px-3 py-2 text-[11px] text-[var(--warning-text)]">
                {locale === 'zh'
                  ? `安全保护已触发：脱敏敏感凭据 ${preview.redacted_count} 处，拦截外部 URL ${preview.remote_url_blocked} 处（0 远程抓取）。`
                  : `Security guard: ${preview.redacted_count} secret(s) redacted, ${preview.remote_url_blocked} remote URL(s) neutralized (0 fetches).`}
              </div>
            )}
            <div className="max-h-52 divide-y divide-[var(--separator)] overflow-y-auto rounded-lg bg-[var(--block)]">
              {(preview.preview_rows ?? []).slice(0, 20).map((r) => (
                <div key={r.row_no} className="flex items-start gap-2 px-3 py-2">
                  {r.valid ? (
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" />
                  ) : (
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--danger-text)]" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-[11px] text-[var(--text-3)]">#{r.row_no}</span>
                      <span className="font-medium text-[var(--text)]">{r.rule_key || '—'}</span>
                      <span className="text-[var(--text-2)]">{r.system_code} / {r.locator_redacted}</span>
                    </div>
                    {r.valid ? (
                      <div className="truncate text-[11px] text-[var(--text-3)]">{r.component_location} · {r.evidence_redacted}</div>
                    ) : (
                      <div className="text-[11px] text-[var(--danger-text)]">{r.error}</div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </Drawer>
  )
}
