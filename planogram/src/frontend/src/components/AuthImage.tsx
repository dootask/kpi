import { useEffect, useState } from 'react'
import { Image as ImageIcon } from 'lucide-react'
import { fetchAuthedBlobUrl } from '@/lib/api'
import { previewPhotoSafe } from '@/lib/host'
import type { PhotoAnnotation } from '@/lib/types'

interface AuthImageProps {
  src?: string
  alt: string
  className?: string
  annotations?: PhotoAnnotation[]
  clickable?: boolean
}

export function AuthImage({
  src,
  alt,
  className = 'h-28 w-full rounded-xl object-cover',
  annotations,
  clickable = true,
}: AuthImageProps) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!src) {
      setBlobUrl(null)
      return
    }
    let alive = true
    let created: string | null = null
    setFailed(false)
    fetchAuthedBlobUrl(src)
      .then((u) => {
        if (!alive) {
          if (u) URL.revokeObjectURL(u)
          return
        }
        if (u) {
          created = u
          setBlobUrl(u)
        } else {
          setFailed(true)
        }
      })
      .catch(() => {
        if (alive) setFailed(true)
      })
    return () => {
      alive = false
      if (created) URL.revokeObjectURL(created)
    }
  }, [src])

  if (!src || failed || !blobUrl) {
    return (
      <div
        className={`flex items-center justify-center bg-[var(--fill)] text-[var(--text-3)] ${className}`}
      >
        <ImageIcon className="h-5 w-5" />
      </div>
    )
  }

  return (
    <div
      className={`relative overflow-hidden ${clickable ? 'cursor-pointer' : ''}`}
      onClick={() => {
        if (clickable && blobUrl) void previewPhotoSafe(blobUrl)
      }}
    >
      <img src={blobUrl} alt={alt} className={className} />
      {annotations && annotations.length > 0 ? (
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-0 h-full w-full"
        >
          {annotations.map((a, idx) => (
            <g key={idx}>
              <rect
                x={a.x * 100}
                y={a.y * 100}
                width={a.w * 100}
                height={a.h * 100}
                fill="rgba(240,74,74,0.14)"
                stroke="#F04A4A"
                strokeWidth="1.5"
                vectorEffect="non-scaling-stroke"
              />
            </g>
          ))}
        </svg>
      ) : null}
    </div>
  )
}
