import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, FileText, ShieldCheck } from 'lucide-react'
import { fetchPublicShare } from '@/lib/api'
import { useEmbedAutoResize } from '@/lib/embed'
import { useI18n } from '@/lib/i18n'
import type { Condition, DocumentFile, Submittal } from '@/lib/types'
import { StatusBadge } from '@/components/StatusBadge'

interface Props {
  token: string
  embed: boolean
  hideHeader: boolean
}

export default function PublicSharePage({ token, embed, hideHeader }: Props) {
  const { locale, t } = useI18n()
  const rootRef = useRef<HTMLDivElement>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [data, setData] = useState<{
    submittal: Submittal
    files: DocumentFile[]
    conditions: Condition[]
  } | null>(null)

  useEmbedAutoResize(rootRef, embed)

  useEffect(() => {
    setLoading(true)
    setError('')
    fetchPublicShare(token)
      .then((res) => {
        setData({
          submittal: res.submittal as Submittal,
          files: (res.files as DocumentFile[]) || [],
          conditions: (res.conditions as Condition[]) || [],
        })
      })
      .catch((err) => setError((err as Error).message))
      .finally(() => setLoading(false))
  }, [token])

  return (
    <div
      ref={rootRef}
      className={embed ? 'bg-transparent p-2' : 'min-h-screen bg-transparent p-4 md:p-8'}
    >
      <div className="mx-auto max-w-3xl space-y-4">
        {!hideHeader && (
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#2563EB] text-white">
                <ShieldCheck className="h-4 w-4" />
              </div>
              <span className="text-[15px] font-semibold text-[var(--text)]">
                {t('appName')}
              </span>
            </div>
            <span className="rounded-full bg-[var(--fill)] px-2.5 py-1 text-xs text-[var(--text-2)]">
              {locale === 'zh' ? '只读外部视图' : 'Read-Only Scoped View'}
            </span>
          </div>
        )}

        {loading && (
          <div className="rounded-2xl bg-[var(--block)] p-6 text-sm text-[var(--text-3)]">
            {t('loading')}
          </div>
        )}

        {!loading && error && (
          <div className="flex items-center gap-3 rounded-2xl bg-[var(--block)] p-6 text-sm text-[var(--danger-text)]">
            <AlertTriangle className="h-5 w-5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {!loading && data && (
          <div className="space-y-4 rounded-2xl bg-[var(--block)] p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="font-mono text-xs text-[var(--text-3)]">
                  {data.submittal.submittalNo} · {data.submittal.currentRevisionCode}
                </div>
                <h1 className="mt-1 text-base font-semibold text-[var(--text)]">
                  {data.submittal.title}
                </h1>
              </div>
              <StatusBadge status={data.submittal.status} />
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-xl bg-[var(--block-2)] p-3 text-xs sm:grid-cols-3">
              <div>
                <div className="text-[var(--text-3)]">
                  {locale === 'zh' ? '项目' : 'Project'}
                </div>
                <div className="mt-0.5 font-medium text-[var(--text)]">
                  {data.submittal.projectName}
                </div>
              </div>
              <div>
                <div className="text-[var(--text-3)]">
                  {locale === 'zh' ? '适用区域' : 'Applicable Zones'}
                </div>
                <div className="mt-0.5 font-medium text-[var(--text)]">
                  {data.submittal.applicableZones || '—'}
                </div>
              </div>
              <div>
                <div className="text-[var(--text-3)]">
                  {locale === 'zh' ? '适用图纸' : 'Drawing Ref'}
                </div>
                <div className="mt-0.5 font-medium text-[var(--text)]">
                  {data.submittal.drawingRef || '—'}
                </div>
              </div>
            </div>

            <div>
              <div className="mb-2 text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '受控文件清单' : 'Controlled Documents'}
              </div>
              <div className="space-y-1.5">
                {data.files.map((f) => (
                  <div
                    key={f.id}
                    className="flex items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <FileText className="h-4 w-4 shrink-0 text-[var(--text-3)]" />
                      <span className="truncate font-medium text-[var(--text)]">
                        {f.originalName}
                      </span>
                    </div>
                    <span className="shrink-0 text-[11px] text-[var(--text-3)]">
                      {f.revisionCode} · {f.pageCount}p
                      {f.isSuperseded
                        ? locale === 'zh'
                          ? ' · 已失效'
                          : ' · Superseded'
                        : ''}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
