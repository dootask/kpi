import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  Briefcase,
  Building2,
  CheckCircle2,
  MapPin,
  Paperclip,
  Send,
  Upload,
  Users,
} from 'lucide-react'
import { EmploymentTypeBadge } from '@/components/RecruitingBadges'
import { fetchPublicJobDetail, submitPublicApplicationApi } from '@/lib/api'
import { formatFileSize } from '@/lib/domain'
import { applyDocumentTheme, showToast } from '@/lib/dootask'
import {
  type ParsedEmbedParams,
  buildForwardedEmbedQuery,
  parseEmbedSearchParams,
} from '@/lib/embed'
import { setAppLocale, useLocale } from '@/lib/i18n'
import { renderMarkdownToSafeHtml } from '@/lib/markdown'
import type { PublicJobDetail } from '@/lib/types'

export function PublicJobApplyPage({ slug }: { slug: string }) {
  const { t } = useLocale()
  const containerRef = useRef<HTMLDivElement | null>(null)

  const [embedParams] = useState<ParsedEmbedParams>(() =>
    typeof window !== 'undefined'
      ? parseEmbedSearchParams(window.location.search)
      : { embed: false, hideHeader: false, theme: null, lang: null },
  )

  const [job, setJob] = useState<PublicJobDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [notFound, setNotFound] = useState(false)

  // 投递表单
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [expectedSalary, setExpectedSalary] = useState('')
  const [intro, setIntro] = useState('')
  const [resumeFile, setResumeFile] = useState<File | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [submittedCode, setSubmittedCode] = useState<string | null>(null)

  useEffect(() => {
    if (typeof window === 'undefined') return
    if (embedParams.theme) applyDocumentTheme(embedParams.theme)
    if (embedParams.lang) setAppLocale(embedParams.lang)
    if (embedParams.embed) {
      document.documentElement.style.background = 'transparent'
      document.body.style.background = 'transparent'
    }
  }, [embedParams.embed, embedParams.theme, embedParams.lang])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setNotFound(false)
    fetchPublicJobDetail(slug)
      .then((res) => {
        if (!cancelled) setJob(res.job)
      })
      .catch(() => {
        if (!cancelled) setNotFound(true)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [slug])

  // iframe 嵌入模式下通过 ResizeObserver 向父窗口发送高度同步消息（50ms 防抖去重）
  useEffect(() => {
    if (
      !embedParams.embed ||
      typeof window === 'undefined' ||
      window.parent === window
    ) {
      return
    }
    const el = containerRef.current
    if (!el) return

    let timer: ReturnType<typeof setTimeout> | null = null
    let lastHeight = -1

    const postHeight = () => {
      const height = Math.ceil(el.getBoundingClientRect().height)
      if (height > 0 && height !== lastHeight) {
        lastHeight = height
        window.parent.postMessage(
          { type: 'dootask:recruiting:resize', height },
          '*',
        )
      }
    }

    const schedulePost = () => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(postHeight, 50)
    }

    postHeight()
    const observer =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(schedulePost)
        : null
    observer?.observe(el)
    window.addEventListener('resize', schedulePost)
    return () => {
      if (timer) clearTimeout(timer)
      observer?.disconnect()
      window.removeEventListener('resize', schedulePost)
    }
  }, [embedParams.embed])

  const renderedDesc = useMemo(
    () => renderMarkdownToSafeHtml(job?.descriptionMd ?? ''),
    [job?.descriptionMd],
  )

  const forwardedQuery = buildForwardedEmbedQuery(embedParams)

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setErrorMsg('')
    const f = e.target.files?.[0] ?? null
    if (!f) {
      setResumeFile(null)
      return
    }
    const ext = f.name.split('.').pop()?.toLowerCase() ?? ''
    if (!['pdf', 'doc', 'docx'].includes(ext)) {
      const msg = '仅允许上传 .pdf、.doc、.docx 格式的简历附件'
      setErrorMsg(msg)
      void showToast('error', msg)
      e.target.value = ''
      return
    }
    if (f.size > 10 * 1024 * 1024) {
      const msg = '单份简历文件大小不能超过 10MB'
      setErrorMsg(msg)
      void showToast('error', msg)
      e.target.value = ''
      return
    }
    setResumeFile(f)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMsg('')
    if (!name.trim()) {
      setErrorMsg('请填写您的姓名')
      return
    }
    if (!phone.trim() && !email.trim()) {
      setErrorMsg('请至少填写手机号或邮箱中的一项')
      return
    }

    setSubmitting(true)
    try {
      const fd = new FormData()
      fd.append('name', name.trim())
      fd.append('phone', phone.trim())
      fd.append('email', email.trim())
      fd.append('expectedSalary', expectedSalary.trim())
      fd.append('intro', intro.trim())
      if (resumeFile) fd.append('resume', resumeFile)

      const res = await submitPublicApplicationApi(slug, fd)
      setSubmittedCode(res.applicationCode)

      // 投递成功后若处于 iframe 嵌入模式，向父页面发送事件
      if (typeof window !== 'undefined' && window.parent !== window) {
        window.parent.postMessage(
          {
            type: 'dootask:recruiting:applied',
            jobSlug: res.jobSlug,
            applicationCode: res.applicationCode,
          },
          '*',
        )
      }
    } catch (err) {
      const msg = (err as Error).message
      setErrorMsg(msg)
      await showToast('error', msg)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      ref={containerRef}
      className={
        embedParams.embed
          ? 'w-full bg-transparent p-2 sm:p-3'
          : 'min-h-screen w-full bg-[var(--canvas)] px-4 py-6 sm:px-6 sm:py-10'
      }
    >
      <div
        className={
          embedParams.embed ? 'w-full space-y-4' : 'mx-auto max-w-3xl space-y-5'
        }
      >
        {!embedParams.hideHeader && (
          <div className="flex items-center justify-between">
            <a
              href={`/apps/recruiting/careers${forwardedQuery}`}
              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--block)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-2)] transition rc-hover-block hover:text-[var(--text)]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>{t('publicBackToList')}</span>
            </a>
          </div>
        )}

        {loading ? (
          <div className="space-y-3 rounded-2xl bg-[var(--block)] p-6 animate-pulse">
            <div className="h-7 w-2/3 rounded bg-[var(--fill)]" />
            <div className="h-4 w-1/2 rounded bg-[var(--fill)]" />
            <div className="h-44 w-full rounded bg-[var(--fill)]" />
          </div>
        ) : notFound || !job ? (
          <div className="rounded-2xl bg-[var(--block)] p-10 text-center space-y-2">
            <Briefcase className="mx-auto h-10 w-10 text-[var(--text-4)]" />
            <h1 className="text-base font-semibold text-[var(--text)]">
              {t('publicNotFound')}
            </h1>
          </div>
        ) : (
          <>
            {/* 职位详情卡片 */}
            <article className="rounded-2xl bg-[var(--block)] p-5 sm:p-7 space-y-4">
              <div className="space-y-2.5 border-b border-[var(--separator)] pb-4">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-xl font-bold text-[var(--text)] sm:text-2xl">
                    {job.title}
                  </h1>
                  <EmploymentTypeBadge type={job.employmentType} />
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[var(--text-2)]">
                  {job.salaryRange && (
                    <span className="rounded-md bg-[var(--primary-soft)] px-2 py-0.5 font-semibold text-[var(--primary-text)]">
                      {job.salaryRange}
                    </span>
                  )}
                  {job.departmentName && (
                    <span className="inline-flex items-center gap-1">
                      <Building2 className="h-3.5 w-3.5 text-[var(--text-3)]" />
                      {job.departmentName}
                    </span>
                  )}
                  {job.location && (
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5 text-[var(--text-3)]" />
                      {job.location}
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1">
                    <Users className="h-3.5 w-3.5 text-[var(--text-3)]" />
                    招 {job.headcount} 人
                  </span>
                </div>
              </div>

              <div
                className="rc-md"
                dangerouslySetInnerHTML={{ __html: renderedDesc }}
              />
            </article>

            {/* 免登录在线投递表单 / 投递成功回执 */}
            <section className="rounded-2xl bg-[var(--block)] p-5 sm:p-7">
              {submittedCode ? (
                <div className="py-6 text-center space-y-3">
                  <CheckCircle2 className="mx-auto h-12 w-12 text-[var(--brand)]" />
                  <h2 className="text-lg font-bold text-[var(--text)]">
                    {t('publicAppliedTitle')}
                  </h2>
                  <p className="mx-auto max-w-md text-xs leading-relaxed text-[var(--text-2)]">
                    {t('publicAppliedDesc')}
                  </p>
                  <div className="inline-flex flex-col items-center rounded-2xl bg-[var(--primary-soft)] px-6 py-3">
                    <span className="text-[11px] text-[var(--primary-text)]">
                      {t('publicAppCode')}
                    </span>
                    <span className="mt-0.5 font-mono text-xl font-bold tracking-wider text-[var(--primary-text)]">
                      {submittedCode}
                    </span>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-4">
                  <h2 className="text-base font-semibold text-[var(--text)]">
                    {t('publicApplyTitle')}
                  </h2>

                  {errorMsg && (
                    <div className="rounded-xl bg-[var(--danger-soft)] px-3.5 py-2.5 text-xs font-medium text-[var(--danger-text)]">
                      {errorMsg}
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-[var(--text-2)]">
                        姓名 *
                      </label>
                      <input
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="请输入您的真实姓名"
                        className="rc-input"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-[var(--text-2)]">
                        期望薪资
                      </label>
                      <input
                        value={expectedSalary}
                        onChange={(e) => setExpectedSalary(e.target.value)}
                        placeholder="如：30K / 面议"
                        className="rc-input"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-[var(--text-2)]">
                        手机号（手机或邮箱至少填一项）
                      </label>
                      <input
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="138-0000-0000"
                        className="rc-input"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-[var(--text-2)]">
                        电子邮箱
                      </label>
                      <input
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@example.com"
                        className="rc-input"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-medium text-[var(--text-2)]">
                      上传简历附件（仅限 .pdf / .doc / .docx，≤ 10MB）
                    </label>
                    <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-dashed border-[var(--separator)] bg-[var(--block-2)] px-4 py-3 text-xs transition hover:border-[var(--brand)]">
                      <div className="flex min-w-0 items-center gap-2">
                        {resumeFile ? (
                          <Paperclip className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
                        ) : (
                          <Upload className="h-4 w-4 shrink-0 text-[var(--text-3)]" />
                        )}
                        <span className="truncate text-[var(--text)]">
                          {resumeFile
                            ? `${resumeFile.name} (${formatFileSize(resumeFile.size)})`
                            : '点击选择 PDF 或 Word 简历文件'}
                        </span>
                      </div>
                      <input
                        type="file"
                        accept=".pdf,.doc,.docx"
                        onChange={handleFileChange}
                        className="hidden"
                      />
                      <span className="shrink-0 rounded-md bg-[var(--fill-button)] px-2.5 py-1 text-[11px] font-medium text-[var(--text)]">
                        选择文件
                      </span>
                    </label>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-medium text-[var(--text-2)]">
                      自我介绍 / 核心经历
                    </label>
                    <textarea
                      rows={4}
                      value={intro}
                      onChange={(e) => setIntro(e.target.value)}
                      placeholder="简要介绍您的工作亮点、代表项目或作品集链接..."
                      className="rc-textarea"
                    />
                  </div>

                  <div className="flex justify-end pt-1">
                    <button
                      type="submit"
                      disabled={submitting}
                      className="inline-flex h-10 items-center justify-center gap-1.5 rounded-full bg-[var(--brand)] px-6 text-sm font-medium text-white transition rc-hover-primary disabled:opacity-60"
                    >
                      <Send className="h-4 w-4" />
                      <span>
                        {submitting
                          ? t('publicSubmitting')
                          : t('publicSubmitApply')}
                      </span>
                    </button>
                  </div>
                </form>
              )}
            </section>
          </>
        )}
      </div>
    </div>
  )
}
