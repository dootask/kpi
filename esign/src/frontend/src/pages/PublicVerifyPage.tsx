import { useRef } from 'react'
import { ShieldCheck } from 'lucide-react'
import { readEmbedFlags, useEmbedAutoResize } from '@/lib/embed'
import { VerifyPanel } from '@/components/VerifyPanel'

interface PublicVerifyPageProps {
  initialCode?: string
}

export function PublicVerifyPage({ initialCode = '' }: PublicVerifyPageProps) {
  const { embed, hideHeader } = readEmbedFlags()
  const rootRef = useRef<HTMLDivElement | null>(null)
  useEmbedAutoResize(rootRef, embed)

  return (
    <div
      ref={rootRef}
      className={embed ? 'p-2' : 'mx-auto max-w-5xl px-4 py-6 md:px-6'}
    >
      {!hideHeader && (
        <div className="mb-5 flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#1F7A5C] text-white">
            <ShieldCheck className="h-4 w-4" />
          </div>
          <div>
            <h1 className="text-base font-semibold text-[var(--text)]">
              电子签约独立防篡改验真
            </h1>
            <p className="text-xs text-[var(--text-3)]">
              零原件泄露 · 核验 SHA-256 摘要、组织 Ed25519 分离签名与审计链
            </p>
          </div>
        </div>
      )}
      <VerifyPanel initialCode={initialCode} compact={embed} />
    </div>
  )
}
