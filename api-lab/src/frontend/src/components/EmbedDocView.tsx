import { useEffect, useRef, useState } from 'react'
import { Lock, ShieldCheck } from 'lucide-react'
import { api } from '@/lib/api'
import { useI18n } from '@/lib/i18n'
import type { CollectionTree } from '@/lib/types'
import { methodBadgeClass } from '@/lib/utils'

export function EmbedDocView({ collectionId }: { collectionId: string }) {
  const { locale, t } = useI18n()
  const rootRef = useRef<HTMLDivElement>(null)
  const [tree, setTree] = useState<CollectionTree | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    const load = async () => {
      try {
        let targetId = collectionId
        if (!targetId) {
          const cols = await api.listCollections('all')
          targetId = cols.items[0]?.id ?? ''
        }
        if (!targetId) {
          setError(locale === 'zh' ? '未找到可预览的集合' : 'No collection available')
          return
        }
        const data = await api.getCollectionTree(targetId)
        setTree(data)
      } catch {
        setError(
          locale === 'zh'
            ? '只读接口文档需要登录工作台后访问。'
            : 'Sign in to the workspace to view read-only API documentation.',
        )
      }
    }
    void load()
  }, [collectionId, locale])

  // Report content height to parent frame via ResizeObserver
  useEffect(() => {
    const el = rootRef.current
    if (!el || typeof window === 'undefined' || window.parent === window) return
    let lastHeight = 0
    let timer: ReturnType<typeof setTimeout> | null = null
    const targetOrigin = document.referrer
      ? (() => {
          try {
            return new URL(document.referrer).origin
          } catch {
            return window.location.origin
          }
        })()
      : window.location.origin

    const emit = () => {
      const h = Math.ceil(el.getBoundingClientRect().height)
      if (h > 0 && h !== lastHeight) {
        lastHeight = h
        window.parent.postMessage({ type: 'dootask:api-lab:resize', height: h }, targetOrigin)
      }
    }

    emit()
    const obs = new ResizeObserver(() => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(emit, 50)
    })
    obs.observe(el)
    return () => {
      if (timer) clearTimeout(timer)
      obs.disconnect()
    }
  }, [tree, error])

  return (
    <div ref={rootRef} className="bg-transparent p-3 text-[var(--text)]">
      {error ? (
        <div className="flex items-center gap-2 rounded-2xl bg-[var(--block)] p-5 text-xs text-[var(--text-2)]">
          <Lock className="h-4 w-4 text-[var(--warning-text)]" />
          <span>{error}</span>
        </div>
      ) : !tree ? (
        <div className="h-36 animate-pulse rounded-2xl bg-[var(--block)]" />
      ) : (
        <div className="space-y-3 rounded-2xl bg-[var(--block)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--separator)] pb-3">
            <div>
              <h1 className="text-base font-semibold text-[var(--text)]">
                {tree.collection.name}
              </h1>
              {tree.collection.description && (
                <p className="mt-0.5 text-xs text-[var(--text-2)]">
                  {tree.collection.description}
                </p>
              )}
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--primary-text)]">
              <ShieldCheck className="h-3.5 w-3.5" />
              {t('embedReadOnly')}
            </span>
          </div>

          <div className="divide-y divide-[var(--separator)]">
            {tree.requests.map((req) => (
              <div key={req.id} className="py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex w-14 justify-center rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${methodBadgeClass(req.method)}`}
                  >
                    {req.method}
                  </span>
                  <code className="font-mono text-xs font-medium text-[var(--text)]">
                    {req.path}
                  </code>
                  <span className="text-xs text-[var(--text-2)]">{req.name}</span>
                  {req.authType !== 'none' && (
                    <span className="ml-auto rounded-full bg-[var(--fill)] px-2 py-0.5 text-[10px] text-[var(--text-3)]">
                      Auth: {req.authType}
                    </span>
                  )}
                </div>
                {req.description && (
                  <p className="mt-1 text-xs text-[var(--text-3)]">{req.description}</p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
