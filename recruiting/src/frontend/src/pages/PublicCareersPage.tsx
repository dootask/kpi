import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  Briefcase,
  Building2,
  MapPin,
  Search,
  Users,
} from 'lucide-react'
import { EmploymentTypeBadge } from '@/components/RecruitingBadges'
import { AppSelect } from '@/components/ui/AppSelect'
import { fetchPublicJobs } from '@/lib/api'
import { applyDocumentTheme } from '@/lib/dootask'
import {
  type ParsedEmbedParams,
  buildForwardedEmbedQuery,
  parseEmbedSearchParams,
} from '@/lib/embed'
import { setAppLocale, useLocale } from '@/lib/i18n'
import type { EmploymentType, PublicJobSummary } from '@/lib/types'

export function PublicCareersPage() {
  const { t } = useLocale()
  const containerRef = useRef<HTMLDivElement | null>(null)

  const [embedParams] = useState<ParsedEmbedParams>(() =>
    typeof window !== 'undefined'
      ? parseEmbedSearchParams(window.location.search)
      : { embed: false, hideHeader: false, theme: null, lang: null },
  )

  const [jobs, setJobs] = useState<Array<PublicJobSummary>>([])
  const [departments, setDepartments] = useState<Array<string>>([])
  const [department, setDepartment] = useState('all')
  const [employmentType, setEmploymentType] = useState<EmploymentType | 'all'>(
    'all',
  )
  const [keyword, setKeyword] = useState('')
  const [loading, setLoading] = useState(true)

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
    fetchPublicJobs({ department, employmentType, keyword })
      .then((res) => {
        if (!cancelled) {
          setJobs(res.items ?? [])
          if (res.departments?.length) {
            setDepartments((prev) =>
              prev.length > 0 ? prev : res.departments,
            )
          }
        }
      })
      .catch(() => {
        if (!cancelled) setJobs([])
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [department, employmentType, keyword])

  // iframe 嵌入模式下通过 ResizeObserver 向宿主页发送高度同步消息（50ms 防抖去重）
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

  const forwardedQuery = buildForwardedEmbedQuery(embedParams)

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
          embedParams.embed ? 'w-full space-y-4' : 'mx-auto max-w-4xl space-y-6'
        }
      >
        {!embedParams.hideHeader && (
          <header className="rounded-2xl bg-[var(--block)] p-5 sm:p-7">
            <div className="flex items-center gap-3">
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--brand)] text-white">
                <Briefcase className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <h1 className="text-lg font-bold tracking-tight text-[var(--text)] sm:text-xl">
                  {t('publicPortalTitle')}
                </h1>
                <p className="mt-0.5 text-xs text-[var(--text-2)] sm:text-sm">
                  {t('publicPortalSubtitle')}
                </p>
              </div>
            </div>
          </header>
        )}

        {/* 公开页筛选栏（全部使用 Radix AppSelect，移动端搜索独立占满第一行） */}
        <div className="flex flex-col gap-2 md:flex-row md:items-center">
          <div className="relative w-full min-w-0 md:max-w-xs md:flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-3)]" />
            <input
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder={t('searchJobs')}
              className="rc-input with-icon h-9 md:h-8"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {departments.length > 0 && (
              <AppSelect
                variant="pill"
                value={department}
                onValueChange={setDepartment}
                options={[
                  { value: 'all', label: t('allDepartments') },
                  ...departments.map((d) => ({ value: d, label: d })),
                ]}
              />
            )}

            <AppSelect
              variant="pill"
              value={employmentType}
              onValueChange={(v) =>
                setEmploymentType(v as EmploymentType | 'all')
              }
              options={[
                { value: 'all', label: t('publicAllTypes') },
                { value: 'full_time', label: t('emp_full_time') },
                { value: 'intern', label: t('emp_intern') },
                { value: 'part_time', label: t('emp_part_time') },
                { value: 'contractor', label: t('emp_contractor') },
              ]}
            />
          </div>
        </div>

        {/* 在招职位列表 */}
        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className="h-32 animate-pulse rounded-2xl bg-[var(--block)]"
              />
            ))}
          </div>
        ) : jobs.length === 0 ? (
          <div className="rounded-2xl bg-[var(--block)] py-14 text-center space-y-2">
            <Briefcase className="mx-auto h-8 w-8 text-[var(--text-4)]" />
            <p className="text-xs text-[var(--text-3)]">{t('emptyJobs')}</p>
          </div>
        ) : (
          <div className="space-y-3">
            {jobs.map((job) => (
              <a
                key={job.slug}
                href={`/apps/recruiting/j/${encodeURIComponent(job.slug)}${forwardedQuery}`}
                className="block rounded-2xl bg-[var(--block)] p-5 transition rc-card-hover"
              >
                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                  <div className="min-w-0 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-semibold text-[var(--text)]">
                        {job.title}
                      </h2>
                      <EmploymentTypeBadge type={job.employmentType} />
                      {job.salaryRange && (
                        <span className="rounded-md bg-[var(--primary-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--primary-text)]">
                          {job.salaryRange}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-2)]">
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

                    {job.summary && (
                      <p className="line-clamp-2 text-xs leading-relaxed text-[var(--text-2)]">
                        {job.summary}
                      </p>
                    )}
                  </div>

                  <span className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-full bg-[var(--brand)] px-4 text-xs font-medium text-white">
                    <span>{t('publicApplyNow')}</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </span>
                </div>
              </a>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
