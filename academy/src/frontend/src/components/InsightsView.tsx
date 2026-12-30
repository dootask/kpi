import { useCallback, useEffect, useState } from 'react'
import {
  Award,
  BarChart3,
  Copy,
  Download,
  ExternalLink,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react'
import {
  buildPublicVerifyUrl,
  CertPreviewModal,
} from '@/components/CertPreviewModal'
import { UserAvatar } from '@/components/UserAvatar'
import {
  createExportShortLink,
  fetchAnalytics,
  fetchCertificates,
  revokeCertificateApi,
} from '@/lib/api'
import {
  confirmAction,
  copyToClipboard,
  downloadDooTaskFile,
  showToast,
} from '@/lib/dootask'
import { buildAnalyticsDualSheetXlsxBase64 } from '@/lib/excel'
import { useLocale } from '@/lib/i18n'
import type { AnalyticsData, AuthUser, CertificateItem } from '@/lib/types'

let cachedCerts: Array<CertificateItem> | null = null
let cachedAnalytics: AnalyticsData | null = null

export function InsightsView({
  currentUser,
  exportTrigger,
}: {
  currentUser: AuthUser | null
  exportTrigger: number
}) {
  const { t } = useLocale()
  const isAdmin = Boolean(currentUser?.isAdmin)

  const [subTab, setSubTab] = useState<'certs' | 'analytics'>('certs')
  const [certScope, setCertScope] = useState<'mine' | 'all'>(
    isAdmin ? 'all' : 'mine',
  )
  const [certs, setCerts] = useState<Array<CertificateItem>>(
    () => cachedCerts ?? [],
  )
  const [analytics, setAnalytics] = useState<AnalyticsData | null>(
    () => cachedAnalytics,
  )
  const [previewCert, setPreviewCert] = useState<CertificateItem | null>(null)
  const [exporting, setExporting] = useState(false)

  const loadCerts = useCallback(async () => {
    try {
      const res = await fetchCertificates(isAdmin ? certScope : 'mine')
      cachedCerts = res.items ?? []
      setCerts(cachedCerts)
    } catch {
      // ignore
    }
  }, [isAdmin, certScope])

  const loadAnalytics = useCallback(async () => {
    try {
      const data = await fetchAnalytics()
      cachedAnalytics = data
      setAnalytics(data)
    } catch {
      // ignore
    }
  }, [])

  useEffect(() => {
    void loadCerts()
    void loadAnalytics()
  }, [loadCerts, loadAnalytics])

  const handleExportDualXlsx = useCallback(async () => {
    setExporting(true)
    try {
      const data = analytics ?? (await fetchAnalytics())
      const b64 = await buildAnalyticsDualSheetXlsxBase64(data)
      const link = await createExportShortLink({
        filename: `academy-report-${new Date().toISOString().slice(0, 10)}.xlsx`,
        contentBase64: b64,
      })
      await downloadDooTaskFile(link.url, link.filename)
      await showToast(
        'success',
        '已导出双工作表 Excel（成绩明细 + 证书台账）',
      )
    } catch (err) {
      await showToast('error', (err as Error).message || '导出失败')
    } finally {
      setExporting(false)
    }
  }, [analytics])

  useEffect(() => {
    if (exportTrigger > 0) {
      void handleExportDualXlsx()
    }
  }, [exportTrigger, handleExportDualXlsx])

  const maxBucket = Math.max(
    1,
    ...(analytics?.scoreDistribution.map((d) => d.count) ?? [1]),
  )

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-0.5 rounded-[12px] bg-[var(--fill)] p-0.5">
          <button
            type="button"
            onClick={() => setSubTab('certs')}
            className={`inline-flex h-8 items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium transition ${
              subTab === 'certs'
                ? 'bg-[var(--segment)] font-semibold text-[var(--text)] shadow-xs'
                : 'text-[var(--text-2)]'
            }`}
          >
            <Award className="h-3.5 w-3.5" />
            <span>{t('subMyCerts')}</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('analytics')}
            className={`inline-flex h-8 items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium transition ${
              subTab === 'analytics'
                ? 'bg-[var(--segment)] font-semibold text-[var(--text)] shadow-xs'
                : 'text-[var(--text-2)]'
            }`}
          >
            <BarChart3 className="h-3.5 w-3.5" />
            <span>{t('subAnalytics')}</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          {subTab === 'certs' && isAdmin && (
            <div className="inline-flex rounded-full bg-[var(--fill)] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setCertScope('mine')}
                className={`h-7 rounded-full px-3 font-medium transition ${
                  certScope === 'mine'
                    ? 'bg-[var(--segment)] text-[var(--text)] shadow-xs'
                    : 'text-[var(--text-2)]'
                }`}
              >
                我的证书
              </button>
              <button
                type="button"
                onClick={() => setCertScope('all')}
                className={`h-7 rounded-full px-3 font-medium transition ${
                  certScope === 'all'
                    ? 'bg-[var(--segment)] text-[var(--text)] shadow-xs'
                    : 'text-[var(--text-2)]'
                }`}
              >
                全部台账
              </button>
            </div>
          )}

          {subTab === 'analytics' && (
            <button
              type="button"
              disabled={exporting}
              onClick={() => void handleExportDualXlsx()}
              className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--brand)] px-3.5 text-xs font-medium text-white ac-hover-primary disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{exporting ? '生成中...' : '导出双表 .xlsx'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Certificates Tab */}
      {subTab === 'certs' && (
        <>
          {certs.length === 0 ? (
            <div className="rounded-2xl bg-[var(--block)] p-12 text-center">
              <Award className="mx-auto h-9 w-9 text-[var(--text-3)]" />
              <p className="mt-2 text-sm text-[var(--text-2)]">
                暂无电子结业证书，通过开启证书的在线考试后将自动颁发
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
              {certs.map((c) => {
                const verifyUrl = buildPublicVerifyUrl(c.certCode)
                return (
                  <div
                    key={c.id}
                    className="ac-card-hover flex flex-col justify-between rounded-2xl bg-[var(--block)] p-4"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--primary-soft)] text-[var(--primary-text)]">
                          <Award className="h-5 w-5" />
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            c.status === 'valid'
                              ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                              : 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                          }`}
                        >
                          {c.status === 'valid' ? (
                            <ShieldCheck className="h-3 w-3" />
                          ) : (
                            <ShieldAlert className="h-3 w-3" />
                          )}
                          {c.status === 'valid'
                            ? t('certValid')
                            : t('certRevoked')}
                        </span>
                      </div>

                      <h3 className="mt-3 text-[15px] font-semibold text-[var(--text)]">
                        {c.certTitle}
                      </h3>
                      <p className="mt-1 text-xs text-[var(--text-2)]">
                        {c.examTitle} · {c.score}/{c.maxScore} 分
                      </p>

                      <div className="mt-3 flex items-center justify-between text-xs">
                        <UserAvatar
                          userid={c.userId}
                          nickname={c.holderName}
                          size={22}
                          preferNickname
                        />
                        <span className="font-mono text-[11px] text-[var(--text-3)]">
                          {c.certCode}
                        </span>
                      </div>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--separator)] pt-3">
                      <span className="text-[11px] text-[var(--text-3)]">
                        颁发：{c.issuedDate}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            const ok = await copyToClipboard(verifyUrl)
                            await showToast(
                              ok ? 'success' : 'error',
                              ok ? '已复制免登录验真链接' : '复制失败',
                            )
                          }}
                          className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--fill)] px-2.5 text-[11px] font-medium text-[var(--text)] hover:bg-[var(--fill-hover)]"
                          title={t('copyVerifyLink')}
                        >
                          <Copy className="h-3 w-3" />
                        </button>
                        <a
                          href={verifyUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--fill)] px-2.5 text-[11px] font-medium text-[var(--text)] hover:bg-[var(--fill-hover)]"
                          title={t('verifyOnline')}
                        >
                          <ExternalLink className="h-3 w-3" />
                        </a>
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={async () => {
                              const nextStatus =
                                c.status === 'valid' ? 'revoked' : 'valid'
                              const ok = await confirmAction({
                                title:
                                  nextStatus === 'revoked'
                                    ? t('revokeCert')
                                    : t('restoreCert'),
                                content: `确认将证书 ${c.certCode} 状态设为「${nextStatus === 'revoked' ? '已吊销' : '有效'}」吗？`,
                                okType:
                                  nextStatus === 'revoked'
                                    ? 'danger'
                                    : 'primary',
                              })
                              if (!ok) return
                              await revokeCertificateApi(c.id, nextStatus)
                              await loadCerts()
                            }}
                            className="inline-flex h-7 items-center rounded-full bg-[var(--fill)] px-2.5 text-[11px] text-[var(--text-2)] hover:bg-[var(--fill-hover)]"
                          >
                            {c.status === 'valid' ? '吊销' : '恢复'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setPreviewCert(c)}
                          className="inline-flex h-7 items-center rounded-full bg-[var(--brand)] px-3 text-[11px] font-medium text-white ac-hover-primary"
                        >
                          {t('viewCert')}
                        </button>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </>
      )}

      {/* Score Analytics Dashboard Tab */}
      {subTab === 'analytics' && analytics && (
        <div className="space-y-4">
          {/* 4 KPI Cards */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="ac-card-hover rounded-2xl bg-[var(--block)] p-4">
              <div className="text-xs text-[var(--text-3)]">
                {t('kpiPassRate')}
              </div>
              <div className="mt-1.5 text-2xl font-bold text-[var(--primary-text)] tabular-nums">
                {analytics.summary.passRate}%
              </div>
              <div className="mt-1 text-[11px] text-[var(--text-3)]">
                已判分 {analytics.summary.gradedAttempts} 人次
              </div>
            </div>
            <div className="ac-card-hover rounded-2xl bg-[var(--block)] p-4">
              <div className="text-xs text-[var(--text-3)]">
                {t('kpiAvgScore')}
              </div>
              <div className="mt-1.5 text-2xl font-bold text-[var(--text)] tabular-nums">
                {analytics.summary.avgScore}%
              </div>
              <div className="mt-1 text-[11px] text-[var(--text-3)]">
                待阅卷 {analytics.summary.pendingReviews} 份
              </div>
            </div>
            <div className="ac-card-hover rounded-2xl bg-[var(--block)] p-4">
              <div className="text-xs text-[var(--text-3)]">
                {t('kpiCertsIssued')}
              </div>
              <div className="mt-1.5 text-2xl font-bold text-[var(--info-text)] tabular-nums">
                {analytics.summary.totalCerts}
              </div>
              <div className="mt-1 text-[11px] text-[var(--text-3)]">
                共 {analytics.summary.totalExams} 场认证考试
              </div>
            </div>
            <div className="ac-card-hover rounded-2xl bg-[var(--block)] p-4">
              <div className="text-xs text-[var(--text-3)]">
                {t('kpiCourseCompletion')}
              </div>
              <div className="mt-1.5 text-2xl font-bold text-[var(--text)] tabular-nums">
                {analytics.summary.avgCourseCompletionRate}%
              </div>
              <div className="mt-1 text-[11px] text-[var(--text-3)]">
                共 {analytics.summary.totalCourses} 门在线课程
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Score Distribution */}
            <div className="rounded-2xl bg-[var(--block)] p-4 lg:col-span-6">
              <h3 className="text-sm font-semibold text-[var(--text)]">
                {t('scoreDistTitle')}
              </h3>
              <div className="mt-4 space-y-3">
                {analytics.scoreDistribution.map((b) => {
                  const pct = Math.round((b.count / maxBucket) * 100)
                  const isFail = b.bucket === '0-59'
                  return (
                    <div key={b.bucket} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-[var(--text-2)]">
                          {b.bucket} 分
                        </span>
                        <span className="font-semibold text-[var(--text)] tabular-nums">
                          {b.count} 人次
                        </span>
                      </div>
                      <div className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            isFail ? 'bg-[var(--danger)]' : 'bg-[var(--brand)]'
                          }`}
                          style={{ width: `${b.count > 0 ? Math.max(8, pct) : 0}%` }}
                        />
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>

            {/* Top Missed Questions */}
            <div className="rounded-2xl bg-[var(--block)] p-4 lg:col-span-6">
              <h3 className="text-sm font-semibold text-[var(--text)]">
                {t('topWrongTitle')}
              </h3>
              {analytics.topWrongQuestions.length === 0 ? (
                <p className="py-8 text-center text-xs text-[var(--text-3)]">
                  暂无错题统计数据
                </p>
              ) : (
                <div className="mt-3 space-y-2">
                  {analytics.topWrongQuestions.map((wq, idx) => (
                    <div
                      key={wq.questionId}
                      className="flex items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-3 py-2"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--danger-soft)] text-[11px] font-bold leading-none tabular-nums text-[var(--danger-text)]">
                          <span>{idx + 1}</span>
                        </span>
                        <div className="min-w-0">
                          <div className="truncate text-xs font-medium text-[var(--text)]">
                            {wq.stem}
                          </div>
                          <div className="text-[10px] text-[var(--text-3)]">
                            {wq.category}
                          </div>
                        </div>
                      </div>
                      <span className="shrink-0 rounded-full bg-[var(--danger-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--danger-text)] tabular-nums">
                        错 {wq.wrongCount} 次
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Per-Exam Breakdown */}
          <div className="rounded-2xl bg-[var(--block)] p-4">
            <h3 className="text-sm font-semibold text-[var(--text)]">
              {t('examBreakdownTitle')}
            </h3>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[520px] text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                    <th className="py-2 pr-3 font-medium whitespace-nowrap">考试名称</th>
                    <th className="py-2 pr-3 font-medium whitespace-nowrap">已判分人次</th>
                    <th className="py-2 pr-3 font-medium whitespace-nowrap">通过人次</th>
                    <th className="py-2 pr-3 font-medium whitespace-nowrap">通过率</th>
                    <th className="py-2 font-medium whitespace-nowrap">平均分 / 满分</th>
                  </tr>
                </thead>
                <tbody>
                  {analytics.examBreakdown.map((ex) => (
                    <tr
                      key={ex.examId}
                      className="border-b border-[var(--separator)] last:border-b-0"
                    >
                      <td className="py-2.5 pr-3 font-medium text-[var(--text)]">
                        {ex.title}
                      </td>
                      <td className="py-2.5 pr-3 tabular-nums text-[var(--text-2)]">
                        {ex.gradedCount}
                      </td>
                      <td className="py-2.5 pr-3 tabular-nums text-[var(--text-2)]">
                        {ex.passedCount}
                      </td>
                      <td className="py-2.5 pr-3 tabular-nums font-semibold text-[var(--primary-text)]">
                        {ex.passRate}%
                      </td>
                      <td className="py-2.5 tabular-nums text-[var(--text)]">
                        {ex.avgScore} / {ex.totalScore}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      <CertPreviewModal
        open={Boolean(previewCert)}
        cert={previewCert}
        onClose={() => setPreviewCert(null)}
      />
    </div>
  )
}
