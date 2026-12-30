import { useState } from 'react'
import { CheckCircle2, FileSpreadsheet, ShieldAlert } from 'lucide-react'
import { Drawer } from '@/components/Drawer'
import { StatusBadge } from '@/components/StatusBadge'
import { api } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import type { ImportRun } from '@/lib/types'

const SAMPLE_CSV = `email,display_name,locale,lists,source,proof_ref
lin.xin+design@QINGSHAN.INVALID,林新,zh-CN,qingshan-weekly,design_salon_2027,checkin-form-20270301
liuan@qingshan.invalid,刘安,zh-CN,brand-focus,offline_excel,manual-proof
noproof@qingshan.invalid,未附依据订户,zh-CN,qingshan-weekly,legacy_sheet,`

export default function ImportCsvDrawer({
  open,
  onOpenChange,
  onCommitted,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCommitted: () => void
}) {
  const [csvContent, setCsvContent] = useState(SAMPLE_CSV)
  const [sourceName, setSourceName] = useState('design_salon_2027')
  const [policyVersion, setPolicyVersion] = useState('2027-01')
  const [defaultList, setDefaultList] = useState('qingshan-weekly')
  const [preview, setPreview] = useState<ImportRun | null>(null)
  const [confirmProof, setConfirmProof] = useState(false)
  const [busy, setBusy] = useState(false)

  const handlePreview = async () => {
    setBusy(true)
    try {
      const res = await api.previewSubscriberImport({
        csv_content: csvContent,
        source_name: sourceName,
        policy_version: policyVersion,
        default_list: defaultList,
      })
      setPreview(res)
      void showToast('info', `预检完成：共 ${res.total_rows} 行`)
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : '预检失败')
    } finally {
      setBusy(false)
    }
  }

  const handleCommit = async () => {
    if (!preview) return
    if (!confirmProof) {
      void showToast('warning', '请先勾选确认历史名单来源与同意依据合规责任')
      return
    }
    const ok = await confirmAction({
      title: '确认提交名单导入批次',
      content: `即将写入有效行 ${preview.valid_rows} 条、进入隔离队列 ${preview.quarantine_rows} 条、跳过抑制/退订 ${preview.skipped_rows} 条。已退订或抑制地址绝不会被复活。`,
      okType: 'primary',
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.commitSubscriberImport(preview.id, true)
      void showToast('success', '名单批次已合规入库')
      setPreview(null)
      setConfirmProof(false)
      onOpenChange(false)
      onCommitted()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : '提交失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title="CSV 合规导入名单（隔离队列 + 抑制校验）"
      description="邮箱仅域名小写、本地部分原样保留；无同意证明进入隔离队列；已退订地址绝不复活"
      sizeClassName="md:max-w-[680px]"
      footer={
        <>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handlePreview()}
            className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)] nl-hover-fill disabled:opacity-50"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            <span>预检 CSV</span>
          </button>
          {preview && (
            <button
              type="button"
              disabled={busy || !confirmProof}
              onClick={() => void handleCommit()}
              className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white nl-hover-primary disabled:opacity-50"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>确认提交导入</span>
            </button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              批次来源说明
            </label>
            <input
              value={sourceName}
              onChange={(e) => setSourceName(e.target.value)}
              className="nl-input"
              placeholder="例如 design_salon_2027"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              隐私声明版本
            </label>
            <input
              value={policyVersion}
              onChange={(e) => setPolicyVersion(e.target.value)}
              className="nl-input"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              默认名单编码
            </label>
            <input
              value={defaultList}
              onChange={(e) => setDefaultList(e.target.value)}
              className="nl-input"
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
            CSV 内容（UTF-8，支持 email, display_name, locale, lists, source, proof_ref）
          </label>
          <textarea
            value={csvContent}
            onChange={(e) => {
              setCsvContent(e.target.value)
              setPreview(null)
            }}
            rows={6}
            className="nl-textarea font-mono text-xs"
          />
        </div>

        {preview && (
          <div className="space-y-3 border-t border-[var(--separator)] pt-4">
            <div className="grid grid-cols-4 gap-2 text-center text-xs">
              <div className="rounded-xl bg-[var(--primary-soft)] p-2.5 text-[var(--primary-text)]">
                <div className="text-base font-semibold tabular-nums">{preview.valid_rows}</div>
                <div>合规可发</div>
              </div>
              <div className="rounded-xl bg-[var(--warning-soft)] p-2.5 text-[var(--warning-text)]">
                <div className="text-base font-semibold tabular-nums">{preview.quarantine_rows}</div>
                <div>隔离队列</div>
              </div>
              <div className="rounded-xl bg-[var(--danger-soft)] p-2.5 text-[var(--danger-text)]">
                <div className="text-base font-semibold tabular-nums">{preview.skipped_rows}</div>
                <div>退订/抑制跳过</div>
              </div>
              <div className="rounded-xl bg-[var(--fill)] p-2.5 text-[var(--text-2)]">
                <div className="text-base font-semibold tabular-nums">{preview.error_rows}</div>
                <div>坏行错误</div>
              </div>
            </div>

            <div className="space-y-2">
              {preview.rows.map((r) => (
                <div
                  key={r.row_number}
                  className="rounded-xl bg-[var(--fill-subtle)] px-3 py-2 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono font-medium text-[var(--text)]">
                      #{r.row_number} {r.email_key || r.email}
                    </span>
                    <StatusBadge
                      tone={
                        r.action === 'create_active' || r.action === 'update_metadata'
                          ? 'primary'
                          : r.action === 'quarantine'
                            ? 'warning'
                            : 'danger'
                      }
                    >
                      {r.action}
                    </StatusBadge>
                  </div>
                  {r.issues.length > 0 && (
                    <div className="mt-1 flex items-center gap-1.5 text-[11px] text-[var(--text-2)]">
                      <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-[var(--warning-text)]" />
                      <span>{r.issues.join('；')}</span>
                    </div>
                  )}
                </div>
              ))}
            </div>

            <label className="flex items-start gap-2 pt-1 text-xs text-[var(--text)] cursor-pointer">
              <span className="flex h-5 items-center">
                <input
                  type="checkbox"
                  checked={confirmProof}
                  onChange={(e) => setConfirmProof(e.target.checked)}
                  className="h-4 w-4 accent-[var(--brand)]"
                />
              </span>
              <span className="leading-5">
                我已核实上述名单的合法同意依据（无依据行将自动进入隔离队列，已退订与抑制地址不会被重新激活）。
              </span>
            </label>
          </div>
        )}
      </div>
    </Drawer>
  )
}
