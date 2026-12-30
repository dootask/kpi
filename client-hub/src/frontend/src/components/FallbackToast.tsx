import { useEffect, useState } from 'react'
import { AlertCircle, CheckCircle2, Info } from 'lucide-react'
import { subscribeFallbackToast } from '@/lib/dootask'

export function FallbackToast() {
  const [item, setItem] = useState<{
    text: string
    tone: 'success' | 'error' | 'info'
  } | null>(null)

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null
    subscribeFallbackToast((msg) => {
      setItem(msg)
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => setItem(null), 2800)
    })
    return () => {
      subscribeFallbackToast(null)
      if (timer) clearTimeout(timer)
    }
  }, [])

  if (!item) return null

  return (
    <div className="pointer-events-none fixed inset-x-0 top-[calc(var(--overlay-top,0px)+14px)] z-[110] flex justify-center px-4">
      <div
        className="flex max-w-md items-center gap-2 rounded-xl bg-[var(--overlay)] px-4 py-2.5 text-[13px] font-medium text-[var(--text)]"
        style={{ boxShadow: 'var(--overlay-shadow)' }}
      >
        {item.tone === 'success' ? (
          <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
        ) : item.tone === 'error' ? (
          <AlertCircle className="h-4 w-4 shrink-0 text-[var(--danger-text)]" />
        ) : (
          <Info className="h-4 w-4 shrink-0 text-[var(--info-text)]" />
        )}
        <span>{item.text}</span>
      </div>
    </div>
  )
}
