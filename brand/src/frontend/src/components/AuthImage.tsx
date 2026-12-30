import { useEffect, useState } from 'react'
import { FileCode2, FileImage, Type } from 'lucide-react'
import { apiUrl } from '@/lib/api'
import { getAppTokenSafe } from '@/lib/dootask'

const urlCache = new Map<string, string>()

export function AuthImage({
  fileId,
  alt,
  assetType,
  className = '',
}: {
  fileId?: string
  alt: string
  assetType?: string
  className?: string
}) {
  const [src, setSrc] = useState<string>(() =>
    fileId ? (urlCache.get(fileId) ?? '') : '',
  )
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!fileId) {
      setSrc('')
      return
    }
    const cached = urlCache.get(fileId)
    if (cached) {
      setSrc(cached)
      setFailed(false)
      return
    }
    let cancelled = false
    setFailed(false)
    ;(async () => {
      try {
        const token = await getAppTokenSafe()
        const headers: Record<string, string> = {}
        if (token) headers.Authorization = `Bearer ${token}`
        const resp = await fetch(apiUrl(`/api/files/${fileId}/preview`), {
          headers,
        })
        if (!resp.ok) throw new Error('preview failed')
        const blob = await resp.blob()
        const objUrl = URL.createObjectURL(blob)
        urlCache.set(fileId, objUrl)
        if (!cancelled) setSrc(objUrl)
      } catch {
        if (!cancelled) setFailed(true)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [fileId])

  if (!fileId || failed || !src) {
    return (
      <div
        className={`flex flex-col items-center justify-center gap-1.5 bg-[var(--block-2)] text-[var(--text-3)] ${className}`}
      >
        {assetType === 'font' ? (
          <Type className="h-7 w-7 opacity-70" />
        ) : assetType === 'poster' || assetType === 'source_file' ? (
          <FileCode2 className="h-7 w-7 opacity-70" />
        ) : (
          <FileImage className="h-7 w-7 opacity-70" />
        )}
        <span className="text-[11px] font-medium uppercase tracking-wide opacity-80">
          {assetType === 'font' ? 'Aa 字体包' : assetType || 'ASSET'}
        </span>
      </div>
    )
  }

  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      className={`object-contain ${className}`}
    />
  )
}
