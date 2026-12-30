import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  BarChart3,
  CheckCircle2,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  ListPlus,
  Loader2,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react'
import { UserAvatar } from '@/components/ui/UserAvatar'
import { formsApi } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import {
  confirmAction,
  downloadDooTaskFile,
  fetchDooTaskUsers,
  openDooTaskAddTask,
  openDooTaskTask,
  previewDooTaskImages,
  showToast,
} from '@/lib/dootask'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import type {
  FormDTO,
  FormField,
  FormResponseDTO,
  FormStatsDTO,
  UploadedFileRef,
  UserLite,
} from '@/lib/types'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import { formatOptionDisplay } from '@/lib/validation'

interface FormResponsesViewProps {
  form: FormDTO
  mode: 'responses' | 'analytics'
  initialResponseId?: string | null
  onConsumeInitialResponse?: () => void
}

function formatDateTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function formatTaskQaHtml(title: string, text: string): string {
  const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')
  if (lines.length <= 1) {
    return `<p><strong>${escapeHtml(title)}：</strong>${escapeHtml(lines[0] ?? '')}</p>`
  }
  const first = `<p><strong>${escapeHtml(title)}：</strong>${escapeHtml(lines[0])}</p>`
  const rest = lines
    .slice(1)
    .map((line) => (line ? `<p>${escapeHtml(line)}</p>` : '<p><br/></p>'))
    .join('')
  return first + rest
}

function formatAnswerText(field: FormField | undefined, val: unknown): string {
  if (val === undefined || val === null || val === '') return '—'
  if (field?.type === 'consent') {
    return val === true || val === 'true' || val === 1 ? '已同意' : '未勾选'
  }
  if (field?.type === 'signature') {
    return '已签名'
  }
  if (field?.type === 'datetime') {
    return String(val).replace('T', ' ')
  }
  if (field?.type === 'image' || field?.type === 'file') {
    if (Array.isArray(val)) {
      const files = val as Array<UploadedFileRef>
      if (files.length === 0) return '—'
      return files.map((f) => f.name).join('、')
    }
    return String(val)
  }
  if (Array.isArray(val)) {
    return val.map((item) => formatOptionDisplay(String(item))).join('、')
  }
  return formatOptionDisplay(String(val))
}

export function FormResponsesView({
  form,
  mode,
  initialResponseId,
  onConsumeInitialResponse,
}: FormResponsesViewProps) {
  const { t } = useLocale()
  const [keyword, setKeyword] = useState('')
  const [page, setPage] = useState(1)
  const [responses, setResponses] = useState<Array<FormResponseDTO>>([])
  const [total, setTotal] = useState(0)
  const [loadingResp, setLoadingResp] = useState(false)
  const [hasLoadedResp, setHasLoadedResp] = useState(false)
  const [selected, setSelected] = useState<FormResponseDTO | null>(null)
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null)
  const [exportingFormat, setExportingFormat] = useState<'xlsx' | 'csv' | null>(null)
  const [resolvedSubmitters, setResolvedSubmitters] = useState<
    Record<number, UserLite>
  >({})

  const [trendDays, setTrendDays] = useState<7 | 14>(7)
  const [stats, setStats] = useState<FormStatsDTO | null>(null)
  const [loadingStats, setLoadingStats] = useState(false)

  // 平滑进出场过渡 + 退场内容冻结，杜绝关闭瞬间空白抖动
  const drawerPresence = useAnimatedPresence(Boolean(selected), 220)
  const frozenSelectedRef = useRef<FormResponseDTO | null>(selected)
  if (selected) {
    frozenSelectedRef.current = selected
  }
  const activeSelected = selected ?? frozenSelectedRef.current

  const lightboxPresence = useAnimatedPresence(Boolean(lightboxUrl), 180)
  const frozenLightboxRef = useRef<string | null>(lightboxUrl)
  if (lightboxUrl) {
    frozenLightboxRef.current = lightboxUrl
  }
  const activeLightboxUrl = lightboxUrl ?? frozenLightboxRef.current

  useBackLayer(Boolean(lightboxUrl), () => setLightboxUrl(null))
  useBackLayer(Boolean(selected), () => setSelected(null))

  useEffect(() => {
    if (!selected) return
    return holdDrawerCapsule()
  }, [selected])

  // 切换表单时重置本地缓存
  useEffect(() => {
    setHasLoadedResp(false)
    setStats(null)
    setResponses([])
    setTotal(0)
    setPage(1)
    setKeyword('')
  }, [form.id])

  const loadResponses = useCallback(async () => {
    setLoadingResp(true)
    try {
      const res = await formsApi.listResponses(form.id, {
        keyword,
        page,
        pageSize: 20,
      })
      setResponses(res.items)
      setTotal(res.total)
      setHasLoadedResp(true)
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '加载失败')
    } finally {
      setLoadingResp(false)
    }
  }, [form.id, keyword, page])

  const loadStats = useCallback(async () => {
    setLoadingStats(true)
    try {
      const res = await formsApi.getStats(form.id, trendDays)
      setStats(res.stats)
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '加载统计失败')
    } finally {
      setLoadingStats(false)
    }
  }, [form.id, trendDays])

  useEffect(() => {
    if (mode === 'responses') {
      void loadResponses()
    } else {
      void loadStats()
    }
  }, [mode, loadResponses, loadStats])

  useEffect(() => {
    if (mode !== 'responses') return
    const ids = Array.from(
      new Set(
        [...responses, ...(selected ? [selected] : [])]
          .filter((r) => !r.isAnonymous && r.submitterId && r.submitterId > 0)
          .map((r) => Number(r.submitterId)),
      ),
    )
    if (ids.length === 0) return
    let cancelled = false
    Promise.all([
      formsApi.resolveUsers(ids).catch(() => null),
      fetchDooTaskUsers(ids).catch(() => ({})),
    ]).then(([apiRes, hostUsers]) => {
      if (cancelled) return
      setResolvedSubmitters((prev) => {
        const next = { ...prev }
        if (apiRes?.users) {
          for (const [k, u] of Object.entries(apiRes.users)) {
            const uid = Number(k)
            if (uid > 0) next[uid] = { ...next[uid], ...u }
          }
        }
        for (const [k, u] of Object.entries(hostUsers)) {
          const uid = Number(k)
          if (uid > 0) {
            next[uid] = {
              ...next[uid],
              ...u,
              avatar: u.avatar || next[uid]?.avatar,
            }
          }
        }
        return next
      })
    })
    return () => {
      cancelled = true
    }
  }, [mode, responses, selected])

  const getSubmitterAvatar = (resp: FormResponseDTO): string | undefined => {
    if (resp.isAnonymous) return undefined
    if (resp.submitterId && resolvedSubmitters[resp.submitterId]?.avatar) {
      return resolvedSubmitters[resp.submitterId].avatar
    }
    return resp.submitterAvatar || undefined
  }

  // 支持机器人消息卡片深链直达指定回复详情抽屉
  useEffect(() => {
    if (mode !== 'responses' || !initialResponseId) return
    let cancelled = false
    const hit = responses.find((r) => r.id === initialResponseId)
    if (hit) {
      setSelected(hit)
      onConsumeInitialResponse?.()
      return
    }
    formsApi
      .getResponse(form.id, initialResponseId)
      .then((res) => {
        if (!cancelled && res.response) {
          setSelected(res.response)
          onConsumeInitialResponse?.()
        }
      })
      .catch(() => {
        if (!cancelled) onConsumeInitialResponse?.()
      })
    return () => {
      cancelled = true
    }
  }, [mode, initialResponseId, form.id, responses, onConsumeInitialResponse])

  const handleDeleteResponse = async (resp: FormResponseDTO) => {
    const ok = await confirmAction({
      title: t('actionDelete'),
      content: t('confirmDeleteResponse'),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await formsApi.deleteResponse(form.id, resp.id)
      if (selected?.id === resp.id) setSelected(null)
      await loadResponses()
      await showToast('success', '已删除回复')
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '删除失败')
    }
  }

  const fetchAllResponsesForExport = async (): Promise<Array<FormResponseDTO>> => {
    const all: Array<FormResponseDTO> = []
    let curPage = 1
    while (true) {
      const res = await formsApi.listResponses(form.id, {
        page: curPage,
        pageSize: 100,
      })
      all.push(...res.items)
      if (all.length >= res.total || res.items.length < 100 || curPage >= 100) {
        break
      }
      curPage += 1
    }
    return all
  }

  const handleExport = async (format: 'xlsx' | 'csv') => {
    setExportingFormat(format)
    try {
      if (format === 'xlsx') {
        const [allResponses, { buildFormResponsesXlsxBase64 }] = await Promise.all([
          fetchAllResponsesForExport(),
          import('@/lib/export'),
        ])
        const { filename, contentBase64 } = await buildFormResponsesXlsxBase64(
          form,
          allResponses,
        )
        const signed = await formsApi.createExportShortLink({
          filename,
          contentBase64,
          mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        })
        await downloadDooTaskFile(signed.url || signed.downloadUrl, signed.filename)
      } else {
        const signed = await formsApi.signExportDownload(form.id, 'csv')
        await downloadDooTaskFile(signed.downloadUrl, signed.filename)
      }
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '导出失败')
    } finally {
      setExportingFormat(null)
    }
  }

  /** 弹出 DooTask 原生新建任务弹窗并自动预填标题与结构化问答内容 */
  const handleOpenNativeAddTask = async (resp: FormResponseDTO) => {
    const answerFields = form.fields.filter(
      (f) => f.type !== 'section' && f.type !== 'page_break',
    )
    const firstTextField = answerFields.find(
      (f) =>
        (f.type === 'text' || f.type === 'textarea' || f.type === 'radio') &&
        resp.answers[f.id],
    )
    const firstSummary = firstTextField
      ? formatAnswerText(firstTextField, resp.answers[firstTextField.id]).slice(0, 40)
      : ''
    const name = firstSummary
      ? `[${form.title}] ${resp.submitterName} - ${firstSummary}`
      : `[${form.title}] ${resp.submitterName}`

    const qaRows = answerFields.map((f) => {
      const text = formatAnswerText(f, resp.answers[f.id])
      return formatTaskQaHtml(f.title, text)
    })
    const content = [
      `<p><strong>来源表单：</strong>${escapeHtml(form.title)}</p>`,
      `<p><strong>提交人：</strong>${escapeHtml(resp.submitterName)}</p>`,
      `<p><strong>提交时间：</strong>${escapeHtml(formatDateTime(resp.submittedAt))}</p>`,
      `<hr/>`,
      ...qaRows,
    ].join('')

    const result = await openDooTaskAddTask({ name, content })
    if (result === 'unsupported') {
      await showToast('info', t('convertToTaskStandaloneHint'))
    }
  }

  const handlePreviewImage = async (urls: Array<string>, index: number) => {
    const handled = await previewDooTaskImages(urls, index)
    if (!handled) {
      setLightboxUrl(urls[index] ?? urls[0] ?? null)
    }
  }

  const handleDownloadAttachment = async (file: UploadedFileRef) => {
    try {
      const signed = await formsApi.signDownload(file.id)
      await downloadDooTaskFile(signed.downloadUrl, signed.filename)
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '下载失败')
    }
  }

  if (mode === 'analytics') {
    if (loadingStats && !stats) {
      return (
        <div className="rounded-2xl bg-block p-10 text-center text-sm text-text-3">
          {t('loading')}
        </div>
      )
    }
    if (!stats) return null

    const maxTrend = Math.max(1, ...stats.trend.map((p) => p.count))

    return (
      <div className="space-y-4">
        <div className="grid grid-cols-3 gap-3">
          <div className="rounded-2xl bg-block p-4 md:p-5">
            <div className="text-xs text-text-2">{t('statsTotal')}</div>
            <div className="mt-1.5 text-2xl md:text-3xl font-bold text-foreground tabular-nums">
              {stats.totalResponses}
            </div>
          </div>
          <div className="rounded-2xl bg-block p-4 md:p-5">
            <div className="text-xs text-text-2">{t('statsToday')}</div>
            <div className="mt-1.5 text-2xl md:text-3xl font-bold text-primary-text tabular-nums">
              +{stats.todayResponses}
            </div>
          </div>
          <div className="rounded-2xl bg-block p-4 md:p-5">
            <div className="text-xs text-text-2">{t('statsFields')}</div>
            <div className="mt-1.5 text-2xl md:text-3xl font-bold text-foreground tabular-nums">
              {stats.fields.length}
            </div>
          </div>
        </div>

        <div className="rounded-2xl bg-block p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <BarChart3 className="h-4 w-4 text-primary-text" />
              <span>{t('statsTrend')}</span>
            </div>
            <div className="inline-flex rounded-[12px] bg-fill p-0.5 text-xs">
              {([7, 14] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setTrendDays(d)}
                  className={`inline-flex h-[28px] items-center rounded-[10px] px-2.5 font-medium transition-colors ${
                    trendDays === d
                      ? 'bg-segment text-foreground shadow-[var(--segment-shadow)]'
                      : 'text-text-2'
                  }`}
                >
                  {d === 7 ? t('days7') : t('days14')}
                </button>
              ))}
            </div>
          </div>

          <div className="h-44 flex items-end gap-1.5 md:gap-2.5 pt-6">
            {stats.trend.map((pt) => {
              const pct = Math.max(4, Math.round((pt.count / maxTrend) * 100))
              return (
                <div
                  key={pt.date}
                  className="flex-1 flex flex-col items-center justify-end gap-1.5 h-full min-w-0"
                >
                  <div className="w-full flex-1 flex items-end justify-center">
                    <div
                      className={`relative w-full max-w-[32px] rounded-t-lg transition-all ${
                        pt.count > 0 ? 'bg-brand' : 'bg-fill'
                      }`}
                      style={{ height: `${pt.count > 0 ? pct : 6}%` }}
                      title={`${pt.date}: ${pt.count}`}
                    >
                      {pt.count > 0 ? (
                        <span className="absolute -top-5 left-1/2 -translate-x-1/2 text-[11px] font-medium leading-none text-text-2 tabular-nums whitespace-nowrap">
                          {pt.count}
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <span className="text-[10px] text-text-3 truncate max-w-full tabular-nums">
                    {pt.date.slice(5)}
                  </span>
                </div>
              )
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {stats.fields.map((fs, idx) => (
            <div key={fs.fieldId} className="rounded-2xl bg-block p-5 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="text-sm font-semibold leading-snug">
                  <span className="mr-1.5 text-xs font-mono text-text-3">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  {fs.title}
                </div>
                <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-fill px-2 py-0.5 text-[11px] tabular-nums text-text-2">
                  {t('answeredCount', { n: fs.answeredCount })}
                </span>
              </div>

              {fs.options ? (
                <div className="space-y-2.5">
                  {fs.options.map((opt) => (
                    <div key={opt.option} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-foreground truncate pr-2">
                          {opt.option}
                        </span>
                        <span className="text-text-2 shrink-0 tabular-nums">
                          {opt.count} ({opt.percentage}%)
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-fill">
                        <div
                          className="h-full rounded-full bg-brand transition-all"
                          style={{ width: `${opt.percentage}%` }}
                        />
                      </div>
                    </div>
                  ))}
                  {fs.otherTexts && fs.otherTexts.length > 0 ? (
                    <div className="pt-2 border-t border-separator space-y-1">
                      <div className="text-[11px] font-medium text-text-2">
                        「{t('otherOption')}」具体填写：
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {fs.otherTexts.map((txt, i) => (
                          <span
                            key={i}
                            className="rounded-lg bg-fill px-2 py-0.5 text-xs text-foreground"
                          >
                            {txt}
                          </span>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {fs.type === 'rating' ? (
                <div className="space-y-3">
                  <div className="flex items-baseline gap-2">
                    <span className="text-2xl font-bold text-primary-text tabular-nums">
                      {fs.average ?? 0}
                    </span>
                    <span className="text-xs text-text-2">
                      / {fs.ratingMax ?? 5} · {t('avgScore')}
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {(fs.ratingDistribution ?? []).map((rd) => {
                      const pct =
                        fs.answeredCount > 0
                          ? Math.round((rd.count / fs.answeredCount) * 100)
                          : 0
                      return (
                        <div
                          key={rd.score}
                          className="flex items-center gap-2 text-xs"
                        >
                          <span className="w-8 flex items-center gap-0.5 text-text-2 shrink-0">
                            {rd.score}
                            <Star className="h-3 w-3 text-brand fill-current" />
                          </span>
                          <div className="h-2 flex-1 overflow-hidden rounded-full bg-fill">
                            <div
                              className="h-full rounded-full bg-brand"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="w-8 text-right text-text-2 tabular-nums">
                            {rd.count}
                          </span>
                        </div>
                      )
                    })}
                  </div>
                </div>
              ) : null}

              {fs.type === 'number' ? (
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-xl bg-fill p-2.5">
                    <div className="text-[11px] text-text-2">{t('avgScore')}</div>
                    <div className="mt-0.5 text-base font-semibold tabular-nums">
                      {fs.average ?? '—'}
                    </div>
                  </div>
                  <div className="rounded-xl bg-fill p-2.5">
                    <div className="text-[11px] text-text-2">Min</div>
                    <div className="mt-0.5 text-base font-semibold tabular-nums">
                      {fs.min ?? '—'}
                    </div>
                  </div>
                  <div className="rounded-xl bg-fill p-2.5">
                    <div className="text-[11px] text-text-2">Max</div>
                    <div className="mt-0.5 text-base font-semibold tabular-nums">
                      {fs.max ?? '—'}
                    </div>
                  </div>
                </div>
              ) : null}

              {fs.recentValues ? (
                <div className="space-y-1.5">
                  {fs.recentValues.length === 0 ? (
                    <div className="text-xs text-text-3">—</div>
                  ) : (
                    fs.recentValues.map((val, vIdx) => (
                      <div
                        key={vIdx}
                        className="rounded-lg bg-fill px-3 py-2 text-xs text-foreground line-clamp-2"
                      >
                        {val}
                      </div>
                    ))
                  )}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      </div>
    )
  }

  // 回复列表视图
  const answerFields = form.fields.filter(
    (f) => f.type !== 'section' && f.type !== 'page_break',
  )
  const previewFields = answerFields.slice(0, 3)
  const totalPages = Math.max(1, Math.ceil(total / 20))

  return (
    <div className="space-y-4">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
        <div className="relative w-full md:flex-1 md:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-text-3" />
          <input
            type="text"
            className="fm-input with-icon !h-9 md:!h-8 bg-block"
            placeholder={t('searchResponsesPlaceholder')}
            value={keyword}
            onChange={(e) => {
              setKeyword(e.target.value)
              setPage(1)
            }}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={exportingFormat !== null}
            onClick={() => void handleExport('xlsx')}
            className="inline-flex h-9 md:h-8 items-center justify-center gap-1.5 rounded-xl md:rounded-lg bg-primary-soft px-3.5 text-xs font-medium text-primary-text fm-hover-fill disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {exportingFormat === 'xlsx' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
            ) : (
              <FileSpreadsheet className="h-3.5 w-3.5 shrink-0" />
            )}
            {exportingFormat === 'xlsx' ? t('exporting') : t('exportExcel')}
          </button>
          <button
            type="button"
            disabled={exportingFormat !== null}
            onClick={() => void handleExport('csv')}
            className="inline-flex h-9 md:h-8 items-center justify-center gap-1.5 rounded-xl md:rounded-lg bg-fill-button px-3 text-xs font-medium text-foreground fm-hover-fill disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {exportingFormat === 'csv' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
            ) : (
              <Download className="h-3.5 w-3.5 shrink-0" />
            )}
            {t('exportCsvShort')}
          </button>
        </div>
      </div>

      {loadingResp && !hasLoadedResp ? (
        <div className="rounded-2xl bg-block p-10 text-center text-sm text-text-3">
          {t('loading')}
        </div>
      ) : responses.length === 0 ? (
        <div className="rounded-2xl bg-block p-10 text-center text-sm text-text-3">
          {t('noResponsesYet')}
        </div>
      ) : (
        <>
          <div className="hidden md:block overflow-x-auto rounded-2xl bg-block">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-separator text-xs text-text-2">
                  <th className="px-4 py-3 font-medium whitespace-nowrap">{t('submitter')}</th>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">{t('receiptCodeLabel')}</th>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">{t('submittedAt')}</th>
                  {previewFields.map((f) => (
                    <th key={f.id} className="px-4 py-3 font-medium max-w-[180px] truncate">
                      {f.title}
                    </th>
                  ))}
                  <th className="px-4 py-3 font-medium whitespace-nowrap">{t('linkedTask')}</th>
                  <th className="px-4 py-3 font-medium text-right" />
                </tr>
              </thead>
              <tbody>
                {responses.map((resp) => (
                  <tr
                    key={resp.id}
                    onClick={() => setSelected(resp)}
                    className="border-b border-separator last:border-0 cursor-pointer fm-hover-fill"
                  >
                    <td className="px-4 py-3 font-medium whitespace-nowrap">
                      <span className="inline-flex items-center gap-2">
                        <UserAvatar
                          name={resp.submitterName}
                          avatar={getSubmitterAvatar(resp)}
                          seed={resp.submitterId ?? resp.submitterName}
                          size="sm"
                        />
                        <span>{resp.submitterName}</span>
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs font-mono text-text-2 whitespace-nowrap">
                      {resp.receiptCode || '—'}
                    </td>
                    <td className="px-4 py-3 text-xs text-text-2 whitespace-nowrap tabular-nums">
                      {formatDateTime(resp.submittedAt)}
                    </td>
                    {previewFields.map((f) => (
                      <td
                        key={f.id}
                        className="px-4 py-3 text-xs text-foreground max-w-[200px] truncate"
                      >
                        {formatAnswerText(f, resp.answers[f.id])}
                      </td>
                    ))}
                    <td className="px-4 py-3 whitespace-nowrap">
                      {resp.linkedTaskId ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            void openDooTaskTask(resp.linkedTaskId!)
                          }}
                          className="inline-flex h-[20px] shrink-0 items-center justify-center gap-1 rounded-full bg-primary-soft px-2.5 text-xs font-medium leading-none tabular-nums text-primary-text"
                        >
                          <span>#{resp.linkedTaskId}</span>
                          <ExternalLink className="h-3 w-3 shrink-0" />
                        </button>
                      ) : (
                        <span className="text-xs text-text-3">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          void handleDeleteResponse(resp)
                        }}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-text-3 hover:text-danger-text fm-hover-fill"
                        title={t('actionDelete')}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="space-y-2.5 md:hidden">
            {responses.map((resp) => (
              <div
                key={resp.id}
                onClick={() => setSelected(resp)}
                className="rounded-2xl bg-block p-4 space-y-2 cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 font-medium text-sm min-w-0">
                    <UserAvatar
                      name={resp.submitterName}
                      avatar={getSubmitterAvatar(resp)}
                      seed={resp.submitterId ?? resp.submitterName}
                      size="sm"
                    />
                    <span className="truncate">{resp.submitterName}</span>
                  </span>
                  <span className="text-xs text-text-3 tabular-nums shrink-0">
                    {formatDateTime(resp.submittedAt)}
                  </span>
                </div>
                {resp.receiptCode || resp.linkedTaskId ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {resp.receiptCode ? (
                      <span className="rounded-md bg-fill px-2 py-0.5 text-[11px] font-mono text-text-2">
                        {resp.receiptCode}
                      </span>
                    ) : null}
                    {resp.linkedTaskId ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          void openDooTaskTask(resp.linkedTaskId!)
                        }}
                        className="inline-flex h-[18px] shrink-0 items-center justify-center gap-1 rounded-full bg-primary-soft px-2 text-[11px] font-medium leading-none tabular-nums text-primary-text"
                      >
                        <span>#{resp.linkedTaskId}</span>
                        <ExternalLink className="h-3 w-3 shrink-0" />
                      </button>
                    ) : null}
                  </div>
                ) : null}
                <div className="space-y-1 text-xs text-text-2">
                  {previewFields.slice(0, 2).map((f) => (
                    <div key={f.id} className="truncate">
                      <span className="text-text-3">{f.title}：</span>
                      <span className="text-foreground">
                        {formatAnswerText(f, resp.answers[f.id])}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>

          {totalPages > 1 ? (
            <div className="flex items-center justify-center gap-2 pt-1 text-xs">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex h-9 md:h-8 items-center rounded-lg bg-block px-3 text-text-2 disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                上一页
              </button>
              <span className="text-text-2 tabular-nums">
                {page} / {totalPages}
              </span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex h-9 md:h-8 items-center rounded-lg bg-block px-3 text-text-2 disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                下一页
              </button>
            </div>
          ) : null}
        </>
      )}

      {/* 回复详情抽屉（平滑进出场 + 退场内容冻结） */}
      {drawerPresence.mounted && activeSelected ? (
        <div
          data-state={drawerPresence.state}
          className={`fm-backdrop fixed inset-0 z-50 flex justify-end bg-mask ${
            drawerPresence.state === 'open' ? '' : 'pointer-events-none'
          }`}
          onClick={() => setSelected(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            data-state={drawerPresence.state}
            className="fm-drawer-panel flex h-full w-full max-w-lg flex-col bg-surface shadow-[var(--drawer-shadow)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="fm-drawer-header border-b border-separator">
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg bg-fill text-text-2 fm-hover-fill"
                aria-label="Close"
              >
                <ArrowLeft className="h-4 w-4 md:hidden" />
                <X className="h-4 w-4 hidden md:block" />
              </button>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold truncate">
                  {t('responseDetail')}
                </div>
                <div className="flex items-center gap-1.5 text-xs text-text-2 min-w-0">
                  <UserAvatar
                    name={activeSelected.submitterName}
                    avatar={getSubmitterAvatar(activeSelected)}
                    seed={activeSelected.submitterId ?? activeSelected.submitterName}
                    size="xs"
                  />
                  <span className="truncate">
                    {activeSelected.submitterName} · {formatDateTime(activeSelected.submittedAt)}
                    {activeSelected.receiptCode ? ` · ${activeSelected.receiptCode}` : ''}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 md:p-5 space-y-3">
              {answerFields.map((f, idx) => {
                const rawVal = activeSelected.answers[f.id]
                return (
                  <div key={f.id} className="rounded-xl bg-block-2 p-3.5 space-y-1.5">
                    <div className="text-xs text-text-2">
                      {idx + 1}. {f.title}
                    </div>

                    {f.type === 'image' && Array.isArray(rawVal) && rawVal.length > 0 ? (
                      <div className="grid grid-cols-3 gap-2 pt-1">
                        {(rawVal as Array<UploadedFileRef>).map((img, i) => (
                          <button
                            key={img.id}
                            type="button"
                            onClick={() =>
                              void handlePreviewImage(
                                (rawVal as Array<UploadedFileRef>).map((x) => x.url),
                                i,
                              )
                            }
                            className="aspect-square overflow-hidden rounded-lg bg-fill"
                          >
                            <img
                              src={img.url}
                              alt={img.name}
                              className="h-full w-full object-cover"
                            />
                          </button>
                        ))}
                      </div>
                    ) : f.type === 'file' && Array.isArray(rawVal) && rawVal.length > 0 ? (
                      <div className="space-y-1.5 pt-1">
                        {(rawVal as Array<UploadedFileRef>).map((file) => (
                          <div
                            key={file.id}
                            className="flex items-center justify-between gap-2 rounded-lg bg-block px-3 py-2 text-xs"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <FileText className="h-4 w-4 text-primary-text shrink-0" />
                              <span className="truncate font-medium">
                                {file.name}
                              </span>
                              <span className="text-text-3 shrink-0">
                                {formatBytes(file.size)}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => void handleDownloadAttachment(file)}
                              className="inline-flex h-7 items-center gap-1 rounded-lg bg-primary-soft px-2.5 text-xs font-medium text-primary-text shrink-0"
                            >
                              <Download className="h-3 w-3" />
                              {t('downloadFile')}
                            </button>
                          </div>
                        ))}
                      </div>
                    ) : f.type === 'signature' && typeof rawVal === 'string' && rawVal ? (
                      <div className="pt-1">
                        <img
                          src={rawVal}
                          alt="Signature"
                          className="max-h-36 rounded-lg border border-separator bg-white p-1"
                        />
                      </div>
                    ) : f.type === 'url' && typeof rawVal === 'string' && rawVal ? (
                      <a
                        href={rawVal}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-sm text-link underline break-all"
                      >
                        {rawVal}
                        <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                      </a>
                    ) : f.type === 'consent' ? (
                      <div className="inline-flex items-center gap-1 text-xs font-medium">
                        {rawVal === true ? (
                          <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-primary-soft px-2.5 py-0.5 text-primary-text">
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                            {t('agreedLabel')}
                          </span>
                        ) : (
                          <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-fill px-2.5 py-0.5 text-text-3">
                            {t('notAgreedLabel')}
                          </span>
                        )}
                      </div>
                    ) : (
                      <div className="text-sm text-foreground whitespace-pre-wrap break-words">
                        {formatAnswerText(f, rawVal)}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>

            <div className="border-t border-separator bg-surface px-4 py-3 space-y-2 fm-safe-bottom">
              {activeSelected.linkedTaskId ? (
                <button
                  type="button"
                  onClick={() => void openDooTaskTask(activeSelected.linkedTaskId!)}
                  className="w-full inline-flex h-10 md:h-8 items-center justify-center gap-2 rounded-xl md:rounded-lg bg-primary-soft px-4 text-sm md:text-[13px] font-semibold text-primary-text whitespace-nowrap"
                >
                  <ExternalLink className="h-4 w-4 shrink-0" />
                  {t('openLinkedTask')} (#{activeSelected.linkedTaskId})
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => void handleOpenNativeAddTask(activeSelected)}
                className="w-full inline-flex h-10 md:h-8 items-center justify-center gap-2 rounded-xl md:rounded-lg bg-brand px-4 text-sm md:text-[13px] font-semibold text-white fm-hover-primary whitespace-nowrap"
              >
                <ListPlus className="h-4 w-4 shrink-0" />
                {t('convertToTaskNative')}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* 独立环境内置图片灯箱预览（平滑进出场 + 退场冻结） */}
      {lightboxPresence.mounted && activeLightboxUrl ? (
        <div
          data-state={lightboxPresence.state}
          className={`fm-backdrop fixed inset-0 z-[60] flex items-center justify-center bg-black/80 px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)] ${
            lightboxPresence.state === 'open' ? '' : 'pointer-events-none'
          }`}
          onClick={() => setLightboxUrl(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxUrl(null)}
            className="absolute top-[calc(var(--overlay-top)+12px)] right-4 flex h-9 w-9 items-center justify-center rounded-full bg-white/15 text-white"
            aria-label="Close preview"
          >
            <X className="h-5 w-5" />
          </button>
          <img
            src={activeLightboxUrl}
            alt="Preview"
            data-state={lightboxPresence.state}
            className="fm-modal-panel max-h-full max-w-full rounded-xl object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      ) : null}
    </div>
  )
}
