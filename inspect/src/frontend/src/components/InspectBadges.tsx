import { useEffect, useState } from 'react'
import { Download, ImageIcon, X } from 'lucide-react'
import { signFileLinksApi } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import {
  downloadDooTaskFile,
  getCachedUserProfile,
  normalizeAvatarUrl,
  openUserCardSafe,
  requestUserProfileAvatar,
  showToast,
  subscribeUserProfiles,
} from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type { PointFrequency, TicketStatus } from '@/lib/types'

const AVATAR_PALETTE = [
  '#4caf50',
  '#3b82f6',
  '#f59e0b',
  '#8b5cf6',
  '#ec4899',
  '#06b6d4',
  '#ef4444',
  '#14b8a6',
] as const

function avatarFallbackColor(userid: number, name: string): string {
  let seed = Math.abs(Number(userid) || 0)
  if (!seed && name) {
    for (let i = 0; i < name.length; i += 1) {
      seed = (seed * 31 + name.charCodeAt(i)) >>> 0
    }
  }
  return AVATAR_PALETTE[seed % AVATAR_PALETTE.length]
}

export function UserAvatar({
  userid,
  name,
  avatar,
  size = 'sm',
}: {
  userid: number
  name: string
  avatar?: string
  size?: 'sm' | 'md'
}) {
  const directAvatar = normalizeAvatarUrl(avatar)
  const [cachedAvatar, setCachedAvatar] = useState<string>(
    () => directAvatar || getCachedUserProfile(userid)?.avatar || '',
  )
  const [imgFailed, setImgFailed] = useState(false)

  useEffect(() => {
    const resolved = directAvatar || getCachedUserProfile(userid)?.avatar || ''
    setCachedAvatar(resolved)
    setImgFailed(false)
    if (!resolved && userid > 0) {
      requestUserProfileAvatar(userid)
    }
    return subscribeUserProfiles(() => {
      const next = directAvatar || getCachedUserProfile(userid)?.avatar || ''
      setCachedAvatar((prev) => (prev === next ? prev : next))
    })
  }, [userid, directAvatar])

  const finalAvatar = directAvatar || cachedAvatar
  const initial = (name.trim() || `#${userid}` || '?').slice(0, 1).toUpperCase()
  const sizeClass =
    size === 'md' ? 'h-5 w-5 text-[11px]' : 'h-4 w-4 text-[10px]'

  if (finalAvatar && !imgFailed) {
    return (
      <img
        src={finalAvatar}
        alt={name || `#${userid}`}
        onError={() => setImgFailed(true)}
        className={`${sizeClass} shrink-0 rounded-full object-cover`}
      />
    )
  }

  return (
    <span
      className={`${sizeClass} inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white select-none`}
      style={{ backgroundColor: avatarFallbackColor(userid, name) }}
    >
      {initial}
    </span>
  )
}

export function UserChip({
  userid,
  name,
  avatar,
}: {
  userid: number
  name: string
  avatar?: string
}) {
  const label = name.trim() || (userid > 0 ? `#${userid}` : '未指派')
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        if (userid > 0) void openUserCardSafe(userid)
      }}
      className="inline-flex max-w-full shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--fill)] py-0.5 pl-1 pr-2 text-xs text-[var(--text)] transition ins-hover-fill"
    >
      <UserAvatar userid={userid} name={label} avatar={avatar} size="sm" />
      <span className="truncate whitespace-nowrap">{label}</span>
    </button>
  )
}

export function PointStatusBadge({
  lastStatus,
  isOverdue,
  overdueHours,
  openTicketCount,
}: {
  lastStatus: 'normal' | 'abnormal' | 'never'
  isOverdue: boolean
  overdueHours?: number
  openTicketCount?: number
}) {
  const { t } = useLocale()
  if (lastStatus === 'abnormal' || (openTicketCount ?? 0) > 0) {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md bg-[var(--danger-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--danger-text)]">
        <span className="h-1.5 w-1.5 rounded-full bg-[var(--danger)]" />
        {t('statusAbnormal')}
      </span>
    )
  }
  if (isOverdue) {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md bg-[var(--warning-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--warning-text)]">
        <span className="h-1.5 w-1.5 rounded-full bg-[var(--warning)]" />
        {overdueHours && overdueHours > 0
          ? t('overdueHours', { n: overdueHours })
          : t('statusOverdue')}
      </span>
    )
  }
  if (lastStatus === 'normal') {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--primary-text)]">
        <span className="h-1.5 w-1.5 rounded-full bg-[var(--brand)]" />
        {t('statusNormal')}
      </span>
    )
  }
  return (
    <span className="inline-flex shrink-0 items-center rounded-md bg-[var(--fill)] px-2 py-0.5 text-[11px] font-medium whitespace-nowrap text-[var(--text-2)]">
      {t('statusNever')}
    </span>
  )
}

export function FrequencyBadge({ frequency }: { frequency: PointFrequency }) {
  const { t } = useLocale()
  return (
    <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-md bg-[var(--fill)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-2)]">
      {t(`freq_${frequency}`)}
    </span>
  )
}

export function TicketStatusBadge({ status }: { status: TicketStatus }) {
  const { t } = useLocale()
  const clsMap: Record<TicketStatus, string> = {
    pending: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
    in_progress: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    pending_review: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    closed: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
  }
  return (
    <span
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-md px-2 py-0.5 text-[11px] font-medium ${clsMap[status]}`}
    >
      {t(`ticket_${status}`)}
    </span>
  )
}

export function SeverityBadge({
  severity,
}: {
  severity: 'low' | 'medium' | 'high'
}) {
  const { t } = useLocale()
  const cls =
    severity === 'high'
      ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
      : severity === 'medium'
        ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
        : 'bg-[var(--fill)] text-[var(--text-2)]'
  return (
    <span
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-md px-2 py-0.5 text-[11px] font-medium ${cls}`}
    >
      {t(`severity_${severity}`)}
    </span>
  )
}

export function formatDateTimeShort(iso?: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16).replace('T', ' ')
  const pad = (n: number) => (n < 10 ? `0${n}` : String(n))
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/**
 * 现场照/整改复检照安全画廊：
 * - 通过 `POST /api/files/sign` 获取 60s 一次性短链加载预览，并用 Blob URL 缓存防二次请求失效
 * - 点击查看大图，支持一键通过新的 60s 一次性短链安全下载原图
 */
export function SignedPhotoGrid({
  fileIds,
  emptyText,
}: {
  fileIds: Array<string>
  emptyText?: string
}) {
  const { t } = useLocale()
  const [blobUrls, setBlobUrls] = useState<Record<string, string>>({})
  const [lightboxId, setLightboxId] = useState<string | null>(null)
  const key = fileIds.join(',')

  useBackLayer(Boolean(lightboxId), () => setLightboxId(null))

  useEffect(() => {
    if (!key) {
      setBlobUrls({})
      return
    }
    let cancelled = false
    const createdObjectUrls: Array<string> = []
    async function load() {
      try {
        const res = await signFileLinksApi(fileIds, true)
        const nextMap: Record<string, string> = {}
        await Promise.all(
          fileIds.map(async (fid) => {
            const url = res.links[fid]
            if (!url) return
            try {
              const resp = await fetch(url)
              if (!resp.ok) return
              const blob = await resp.blob()
              const objUrl = URL.createObjectURL(blob)
              createdObjectUrls.push(objUrl)
              nextMap[fid] = objUrl
            } catch {
              // ignore single image failure
            }
          }),
        )
        if (!cancelled) {
          setBlobUrls(nextMap)
        }
      } catch {
        // ignore
      }
    }
    void load()
    return () => {
      cancelled = true
      for (const u of createdObjectUrls) URL.revokeObjectURL(u)
    }
  }, [key])

  async function handleDownload(fid: string) {
    try {
      const res = await signFileLinksApi([fid], false)
      await downloadDooTaskFile(res.url, res.filename)
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  if (fileIds.length === 0) {
    return (
      <div className="flex h-24 items-center justify-center rounded-xl border border-dashed border-[var(--separator)] bg-[var(--fill-subtle)] text-xs text-[var(--text-3)]">
        <ImageIcon className="mr-1.5 h-3.5 w-3.5" />
        {emptyText ?? t('noPhotos')}
      </div>
    )
  }

  return (
    <>
      <div className="grid grid-cols-3 gap-2">
        {fileIds.map((fid) => {
          const src = blobUrls[fid]
          return (
            <button
              key={fid}
              type="button"
              onClick={() => src && setLightboxId(fid)}
              className="group relative aspect-square overflow-hidden rounded-xl bg-[var(--fill)]"
            >
              {src ? (
                <img
                  src={src}
                  alt={fid}
                  className="h-full w-full object-cover transition duration-200 group-hover:scale-105"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-[var(--text-3)]">
                  <ImageIcon className="h-4 w-4 animate-pulse" />
                </div>
              )}
            </button>
          )
        })}
      </div>

      {lightboxId && blobUrls[lightboxId] && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/80 px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]"
          onClick={() => setLightboxId(null)}
        >
          <div
            className="relative max-h-full max-w-[92vw]"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={blobUrls[lightboxId]}
              alt={lightboxId}
              className="max-h-[82vh] max-w-[90vw] rounded-2xl object-contain"
            />
            <div className="mt-3 flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => void handleDownload(lightboxId)}
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white/15 px-4 text-xs font-medium text-white backdrop-blur hover:bg-white/25"
              >
                <Download className="h-3.5 w-3.5" />
                下载原图
              </button>
              <button
                type="button"
                onClick={() => setLightboxId(null)}
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white/15 px-4 text-xs font-medium text-white backdrop-blur hover:bg-white/25"
              >
                <X className="h-3.5 w-3.5" />
                {t('close')}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
