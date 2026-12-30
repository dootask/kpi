import { useCallback, useEffect, useState } from 'react'
import {
  Award,
  GraduationCap,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShieldX,
} from 'lucide-react'
import { verifyPublicCertificate } from '@/lib/api'
import type { PublicCertInfo } from '@/lib/types'

export function PublicCertVerifyPage({ initialCode }: { initialCode: string }) {
  const [queryCode, setQueryCode] = useState(initialCode)
  const [cert, setCert] = useState<PublicCertInfo | null>(null)
  const [errorMsg, setErrorMsg] = useState('')
  const [loading, setLoading] = useState(Boolean(initialCode))

  const doVerify = useCallback(async (code: string) => {
    const trimmed = code.trim()
    if (!trimmed) return
    setLoading(true)
    setErrorMsg('')
    try {
      const res = await verifyPublicCertificate(trimmed)
      setCert(res.certificate)
    } catch (err) {
      setCert(null)
      setErrorMsg((err as Error).message || '未查询到该证书编号')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (initialCode) {
      void doVerify(initialCode)
    }
  }, [initialCode, doVerify])

  return (
    <div className="min-h-screen bg-[var(--canvas)] px-4 py-8 md:py-14">
      <div className="mx-auto max-w-xl space-y-5">
        {/* Brand Header */}
        <div className="flex items-center justify-center gap-2.5">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl text-white shadow-xs" style={{ backgroundColor: '#38A1E5' }}>
            <GraduationCap className="h-4.5 w-4.5" />
          </span>
          <div className="text-left">
            <h1 className="text-base font-semibold text-[var(--text)]">
              企业电子证书官方验真
            </h1>
            <p className="text-[11px] text-[var(--text-3)]">
              Academy Certificate Verification · 免登录隐私隔离查询
            </p>
          </div>
        </div>

        {/* Search Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void doVerify(queryCode)
          }}
          className="flex items-center gap-2 rounded-2xl bg-[var(--block)] p-3"
        >
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
            <input
              type="text"
              value={queryCode}
              onChange={(e) => setQueryCode(e.target.value)}
              placeholder="输入证书防伪编码（如 CERT-2026-XXXXXX）"
              className="ac-input with-icon font-mono"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="inline-flex h-10 shrink-0 items-center rounded-full bg-[var(--brand)] px-5 text-xs font-medium text-white ac-hover-primary disabled:opacity-50 md:h-8"
          >
            {loading ? '核验中...' : '立即验真'}
          </button>
        </form>

        {/* Result Card */}
        {loading ? (
          <div className="h-60 animate-pulse rounded-2xl bg-[var(--block)]" />
        ) : cert ? (
          <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
            <div
              className={`flex items-center gap-3 px-6 py-4 ${
                cert.valid
                  ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                  : 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
              }`}
            >
              {cert.valid ? (
                <ShieldCheck className="h-6 w-6 shrink-0" />
              ) : (
                <ShieldAlert className="h-6 w-6 shrink-0" />
              )}
              <div>
                <div className="text-sm font-bold">
                  {cert.valid
                    ? '证书核验通过 · 官方有效'
                    : '该证书已被签发机构吊销'}
                </div>
                <div className="font-mono text-xs opacity-85">
                  防伪编码：{cert.certCode}
                </div>
              </div>
            </div>

            <div className="space-y-3 p-6 text-sm">
              <div className="flex items-center justify-between border-b border-[var(--separator)] pb-2.5">
                <span className="text-xs text-[var(--text-3)]">证书名称</span>
                <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--text)]">
                  <Award className="h-4 w-4 text-[var(--brand)]" />
                  {cert.certTitle}
                </span>
              </div>
              <div className="flex items-center justify-between border-b border-[var(--separator)] pb-2.5">
                <span className="text-xs text-[var(--text-3)]">
                  持证人（脱敏展示）
                </span>
                <span className="font-semibold text-[var(--text)]">
                  {cert.maskedHolderName}
                </span>
              </div>
              <div className="flex items-center justify-between border-b border-[var(--separator)] pb-2.5">
                <span className="text-xs text-[var(--text-3)]">通过考核</span>
                <span className="text-right font-medium text-[var(--text)]">
                  {cert.examTitle}
                </span>
              </div>
              {cert.courseTitle && (
                <div className="flex items-center justify-between border-b border-[var(--separator)] pb-2.5">
                  <span className="text-xs text-[var(--text-3)]">关联课程</span>
                  <span className="text-right font-medium text-[var(--text)]">
                    {cert.courseTitle}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between border-b border-[var(--separator)] pb-2.5">
                <span className="text-xs text-[var(--text-3)]">颁发日期</span>
                <span className="font-mono text-xs font-medium text-[var(--text)]">
                  {cert.issuedDate}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-[var(--text-3)]">有效状态</span>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                    cert.valid
                      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                      : 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                  }`}
                >
                  {cert.valid ? '有效（Valid）' : '已吊销（Revoked）'}
                </span>
              </div>
            </div>
          </div>
        ) : errorMsg ? (
          <div className="rounded-2xl bg-[var(--block)] p-8 text-center">
            <ShieldX className="mx-auto h-10 w-10 text-[var(--danger-text)]" />
            <h2 className="mt-2.5 text-sm font-semibold text-[var(--text)]">
              核验未通过
            </h2>
            <p className="mt-1 text-xs text-[var(--text-3)]">{errorMsg}</p>
          </div>
        ) : null}

        <p className="text-center text-[11px] text-[var(--text-3)]">
          为保护员工隐私，公开验真页仅展示脱敏姓名、认证项目、颁发日期与有效状态。
        </p>
      </div>
    </div>
  )
}
