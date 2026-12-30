import { useEffect, useState } from 'react'
import { CheckCircle2, QrCode, Search, ShieldAlert, X } from 'lucide-react'
import { PermitStatusBadge } from '@/components/PermitBadges'
import { verifyPermitCode } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { showToast } from '@/lib/dootask'
import { formatTimeRangeShort, useLocale } from '@/lib/i18n'
import type { VerifyResult } from '@/lib/types'
import { useAnimatedPresence } from '@/lib/use-animated-presence'

export default function QrVerifyModal({
  open,
  initialCode = '',
  onClose,
}: {
  open: boolean
  initialCode?: string
  onClose: () => void
}) {
  const { locale, t } = useLocale()
  const { rendered, state } = useAnimatedPresence(open, 180)
  useBackLayer(open, onClose)

  const [code, setCode] = useState(initialCode || 'PTW-VERIFY-260504-009')
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState<VerifyResult | null>(null)

  useEffect(() => {
    if (open) {
      const next = initialCode || 'PTW-VERIFY-260504-009'
      setCode(next)
      void runVerify(next)
    }
  }, [open, initialCode])

  async function runVerify(target: string) {
    const trimmed = target.trim()
    if (!trimmed) return
    setLoading(true)
    try {
      const res = await verifyPermitCode(trimmed)
      setResult(res)
    } catch (err) {
      setResult(null)
      await showToast(
        'error',
        err instanceof Error ? err.message : t('核验失败', 'Verify failed'),
      )
    } finally {
      setLoading(false)
    }
  }

  if (!rendered) return null

  const isValid = result?.verdict === 'VALID'

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]"
      data-back-managed="true"
      role="dialog"
      aria-modal="true"
    >
      <div
        className="ptw-backdrop fixed inset-0 bg-[var(--mask)]"
        data-state={state}
        onClick={onClose}
      />
      <div
        className="ptw-modal-panel relative z-10 flex max-h-full w-full max-w-md flex-col overflow-hidden rounded-2xl bg-[var(--block)]"
        style={{ boxShadow: 'var(--overlay-shadow)' }}
        data-state={state}
      >
        <div className="flex shrink-0 items-center justify-between gap-2 px-5 pt-4 pb-3">
          <div className="flex items-center gap-2">
            <QrCode className="size-4 text-[var(--primary-text)]" />
            <h3 className="text-[15px] font-semibold text-[var(--text)]">
              {t('现场二维码 / 许可号核验', 'On-Site QR / Permit Verification')}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('关闭', 'Close')}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-2)] ptw-hover-fill"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5 space-y-4">
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void runVerify(code)
            }}
            className="flex items-center gap-2"
          >
            <input
              type="text"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder={t(
                '输入核验码或单号，如 PTW-TH-260504-009',
                'Enter verify code or permit no.',
              )}
              className="ptw-input flex-1"
            />
            <button
              type="submit"
              disabled={loading}
              className="inline-flex h-10 md:h-8 pointer-coarse:h-10 shrink-0 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white ptw-hover-primary"
            >
              <Search className="size-3.5" />
              <span>{t('核验', 'Verify')}</span>
            </button>
          </form>

          {result && (
            <div className="space-y-3 rounded-xl bg-[var(--block-2)] p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {isValid ? (
                    <CheckCircle2 className="size-5 text-[var(--primary-text)]" />
                  ) : (
                    <ShieldAlert className="size-5 text-[var(--danger-text)]" />
                  )}
                  <span
                    className={`text-sm font-semibold ${
                      isValid
                        ? 'text-[var(--primary-text)]'
                        : 'text-[var(--danger-text)]'
                    }`}
                  >
                    {isValid
                      ? t('有效许可 · 准予现场作业', 'VALID · Authorized On-Site')
                      : t(`核验状态：${result.verdict}`, `Verdict: ${result.verdict}`)}
                  </span>
                </div>
                <PermitStatusBadge status={result.permit.status} />
              </div>

              <div className="grid grid-cols-2 gap-y-2 gap-x-3 text-xs">
                <div>
                  <div className="text-[var(--text-3)]">{t('许可编号', 'Permit No.')}</div>
                  <div className="font-medium text-[var(--text)] tabular-nums">
                    {result.permit.permitNo} (V{result.permit.version})
                  </div>
                </div>
                <div>
                  <div className="text-[var(--text-3)]">{t('作业类型', 'Type')}</div>
                  <div className="font-medium text-[var(--text)]">
                    {locale === 'zh'
                      ? result.permit.permitTypeName
                      : result.permit.permitTypeNameEn}
                  </div>
                </div>
                <div>
                  <div className="text-[var(--text-3)]">{t('作业区域', 'Area')}</div>
                  <div className="font-medium text-[var(--text)]">
                    {result.permit.projectName} · {result.permit.areaName}
                  </div>
                </div>
                <div>
                  <div className="text-[var(--text-3)]">{t('有效时间窗', 'Valid Window')}</div>
                  <div className="font-medium text-[var(--text)] tabular-nums">
                    {formatTimeRangeShort(
                      result.permit.plannedStartAt,
                      result.permit.plannedEndAt,
                      result.permit.timezone,
                    )}
                  </div>
                </div>
                <div>
                  <div className="text-[var(--text-3)]">
                    {t('申请人 / 监护人（脱敏）', 'Applicant / Guardian (Masked)')}
                  </div>
                  <div className="font-medium text-[var(--text)]">
                    {result.permit.applicantName} / {result.permit.guardianName}
                  </div>
                </div>
                <div>
                  <div className="text-[var(--text-3)]">
                    {t('应急电话（脱敏）', 'Emergency Phone (Masked)')}
                  </div>
                  <div className="font-medium text-[var(--text)] tabular-nums">
                    {result.permit.emergencyPhone || '—'}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
