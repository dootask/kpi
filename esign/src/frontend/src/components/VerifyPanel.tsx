import { useEffect, useState } from 'react'
import {
  CheckCircle2,
  Copy,
  FileSearch,
  KeyRound,
  ShieldAlert,
  ShieldCheck,
  Upload,
  XCircle,
} from 'lucide-react'
import { listPublicKeys, verifyPublicPDF } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { SigningKeyInfo, VerificationResult } from '@/lib/types'

interface VerifyPanelProps {
  initialCode?: string
  compact?: boolean
}

export function VerifyPanel({ initialCode = '', compact = false }: VerifyPanelProps) {
  const { t } = useI18n()
  const [file, setFile] = useState<File | null>(null)
  const [verifyCode, setVerifyCode] = useState(initialCode)
  const [checking, setChecking] = useState(false)
  const [result, setResult] = useState<VerificationResult | null>(null)
  const [orgName, setOrgName] = useState('')
  const [keys, setKeys] = useState<SigningKeyInfo[]>([])

  useEffect(() => {
    listPublicKeys()
      .then((res) => {
        setOrgName(res.orgName)
        setKeys(res.keys)
      })
      .catch(() => {})
  }, [])

  const runVerify = async (pickedFile?: File | null) => {
    const targetFile = pickedFile !== undefined ? pickedFile : file
    if (!targetFile && !verifyCode.trim()) {
      void showToast('warning', '请上传待验真 PDF 文件或输入验证编号')
      return
    }
    setChecking(true)
    try {
      const res = await verifyPublicPDF(targetFile, verifyCode)
      setResult(res)
    } catch (err) {
      void showToast('error', String(err instanceof Error ? err.message : err))
    } finally {
      setChecking(false)
    }
  }

  return (
    <div className={compact ? 'space-y-4' : 'grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]'}>
      {/* Left: Dropzone & Result */}
      <div className="space-y-4 rounded-2xl bg-[var(--block)] p-5">
        <div className="flex items-center gap-2">
          <FileSearch className="h-5 w-5 text-[var(--primary-text)]" />
          <div>
            <h2 className="text-[15px] font-semibold text-[var(--text)]">
              PDF 防篡改独立验真
            </h2>
            <p className="text-xs text-[var(--text-3)]">{t('verifyDropDesc')}</p>
          </div>
        </div>

        <label
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault()
            const f = e.dataTransfer.files?.[0]
            if (f) {
              setFile(f)
              void runVerify(f)
            }
          }}
          className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-[var(--separator)] bg-[var(--block-2)] px-4 py-7 text-center transition-colors hover:border-[var(--brand)]"
        >
          <Upload className="mb-2 h-6 w-6 text-[var(--primary-text)]" />
          <div className="text-sm font-medium text-[var(--text)]">
            {file ? file.name : t('verifyDropTitle')}
          </div>
          <div className="mt-1 text-xs text-[var(--text-3)]">
            {file ? `${(file.size / 1024).toFixed(1)} KB · 点击重新选择` : '支持拖放或点击选择成品 PDF 文件'}
          </div>
          <input
            type="file"
            accept="application/pdf,.pdf"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0] ?? null
              setFile(f)
              if (f) void runVerify(f)
            }}
          />
        </label>

        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-[200px] flex-1">
            <label className="mb-1 block text-xs text-[var(--text-2)]">
              {t('verifyCodeLabel')}
            </label>
            <input
              value={verifyCode}
              onChange={(e) => setVerifyCode(e.target.value.toUpperCase())}
              placeholder="例如：ES-XXXX-XXXX-XXXX"
              className="es-input font-mono"
            />
          </div>
          <button
            type="button"
            disabled={checking || (!file && !verifyCode.trim())}
            onClick={() => runVerify()}
            className="es-btn-primary"
          >
            <ShieldCheck className="h-4 w-4" />
            {checking ? '校验中…' : t('verifyNow')}
          </button>
        </div>

        {result && (
          <div
            className={`space-y-3 rounded-xl p-4 ${
              result.valid
                ? 'bg-[var(--primary-soft)]'
                : 'bg-[var(--danger-soft)]'
            }`}
          >
            <div className="flex items-start gap-2.5">
              {result.valid ? (
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[var(--primary-text)]" />
              ) : (
                <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-[var(--danger-text)]" />
              )}
              <div className="min-w-0">
                <div
                  className={`text-sm font-semibold ${
                    result.valid ? 'text-[var(--primary-text)]' : 'text-[var(--danger-text)]'
                  }`}
                >
                  {result.valid ? t('verifySuccess') : t('verifyFailed')}
                </div>
                <p className="mt-0.5 text-xs text-[var(--text-2)]">{result.reason}</p>
              </div>
            </div>

            {/* Honest 3-tier trust pills */}
            <div className="flex flex-wrap gap-1.5 text-xs">
              <span
                className={`rounded-full px-2.5 py-0.5 font-medium ${
                  result.digestMatch
                    ? 'bg-[var(--block)] text-[var(--primary-text)]'
                    : 'bg-[var(--block)] text-[var(--danger-text)]'
                }`}
              >
                {result.digestMatch ? t('trustDigestOk') : t('trustDigestBad')}
              </span>
              <span
                className={`rounded-full px-2.5 py-0.5 font-medium ${
                  result.orgSignatureValid
                    ? 'bg-[var(--block)] text-[var(--primary-text)]'
                    : 'bg-[var(--block)] text-[var(--danger-text)]'
                }`}
              >
                {result.orgSignatureValid ? t('trustOrgSigOk') : t('trustOrgSigBad')}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--block)] px-2.5 py-0.5 font-medium text-[var(--warning-text)]">
                <ShieldAlert className="h-3 w-3" />
                {t('trustCaUnknown')}
              </span>
            </div>

            <div className="space-y-1 rounded-lg bg-[var(--block)]/80 p-3 font-mono text-[11px] text-[var(--text-2)] break-all">
              {result.envelopeNo && <div>信封编号：{result.envelopeNo}</div>}
              {result.title && <div>文档标题：{result.title}</div>}
              {result.completedAt && <div>完结时间：{result.completedAt}</div>}
              {result.signerCount ? <div>签署人数：{result.signerCount}</div> : null}
              {result.uploadedSha256 && <div>上传文件 SHA-256：{result.uploadedSha256}</div>}
              {result.expectedSha256 && <div>存证记录 SHA-256：{result.expectedSha256}</div>}
              {result.signingKeyId && <div>组织签名密钥：{result.signingKeyId}</div>}
            </div>
          </div>
        )}
      </div>

      {/* Right: Published Organization Ed25519 Public Keys */}
      <div className="space-y-3 rounded-2xl bg-[var(--block)] p-5">
        <div className="flex items-center gap-2">
          <KeyRound className="h-4 w-4 text-[var(--primary-text)]" />
          <h3 className="text-sm font-semibold text-[var(--text)]">
            已公布的组织验真公钥
          </h3>
        </div>
        <p className="text-xs text-[var(--text-3)]">
          组织：{orgName || 'Workspace Organization'}。您可下载证据包 ZIP 并使用以下 PEM 公钥在完全离线环境通过 OpenSSL 独立验签。
        </p>
        <div className="space-y-2.5">
          {keys.length === 0 ? (
            <div className="rounded-xl bg-[var(--block-2)] p-3 text-xs text-[var(--text-3)]">
              尚未发布活跃的组织 Ed25519 公钥。
            </div>
          ) : (
            keys.map((k) => (
              <div key={k.id} className="space-y-1.5 rounded-xl bg-[var(--block-2)] p-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-semibold text-[var(--text)]">{k.keyId}</span>
                  <button
                    type="button"
                    onClick={async () => {
                      await navigator.clipboard.writeText(k.publicKeyPem)
                      void showToast('success', '已复制 PEM 公钥')
                    }}
                    className="inline-flex items-center gap-1 rounded-md bg-[var(--fill)] px-2 py-0.5 text-[11px] text-[var(--text-2)] hover:text-[var(--text)]"
                  >
                    <Copy className="h-3 w-3" />
                    复制 PEM
                  </button>
                </div>
                <div className="font-mono text-[10px] text-[var(--text-3)] break-all">
                  指纹：{k.fingerprint}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
