import { useState } from 'react'
import type { LocalOpPayload } from './OrganizeTool'
import { RedactTool } from './RedactTool'
import { TextExtractTool } from './TextExtractTool'
import { useI18n } from '@/lib/i18n'
import { cn } from '@/lib/utils'

type ExtractRedactTab = 'extract' | 'redact'

export function ExtractRedactGroup({
  onRecordLocal,
}: {
  onRecordLocal: (op: LocalOpPayload) => void
}) {
  const { t } = useI18n()
  const [subTab, setSubTab] = useState<ExtractRedactTab>('extract')

  return (
    <div className="space-y-4">
      <div className="pt-no-scrollbar flex overflow-x-auto">
        <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5 select-none">
          {(
            [
              { key: 'extract', label: t('erExtractTab') },
              { key: 'redact', label: t('erRedactTab') },
            ] as const
          ).map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setSubTab(item.key)}
              className={cn(
                'h-[28px] shrink-0 whitespace-nowrap rounded-[10px] px-3 text-xs font-medium transition-colors',
                subTab === item.key
                  ? 'bg-[var(--segment)] text-[var(--text)]'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]',
              )}
              style={
                subTab === item.key
                  ? { boxShadow: 'var(--segment-shadow)' }
                  : undefined
              }
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {subTab === 'extract' && (
        <TextExtractTool onRecordLocal={onRecordLocal} />
      )}
      {subTab === 'redact' && <RedactTool onRecordLocal={onRecordLocal} />}
    </div>
  )
}
