import { useEffect, useState } from 'react'
import { HeaderFooterTool } from './HeaderFooterTool'
import type { LocalOpPayload } from './OrganizeTool'
import { SignStampTool } from './SignStampTool'
import { WatermarkTool } from './WatermarkTool'
import type { WatermarkPreset, WatermarkPresetInput } from '@/lib/api'
import { useI18n } from '@/lib/i18n'
import { cn } from '@/lib/utils'

type AnnotateTab = 'watermark' | 'sign' | 'header-footer'

export function AnnotateGroup({
  presets,
  externalPreset,
  hostConnected,
  onSaveAsPreset,
  onRecordLocal,
}: {
  presets: WatermarkPreset[]
  externalPreset: WatermarkPreset | null
  hostConnected: boolean
  onSaveAsPreset: (draft: WatermarkPresetInput) => void
  onRecordLocal: (op: LocalOpPayload) => void
}) {
  const { t } = useI18n()
  const [subTab, setSubTab] = useState<AnnotateTab>('watermark')

  useEffect(() => {
    if (externalPreset) {
      setSubTab('watermark')
    }
  }, [externalPreset])

  return (
    <div className="space-y-4">
      <div className="pt-no-scrollbar flex overflow-x-auto">
        <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5 select-none">
          {(
            [
              { key: 'watermark', label: t('annWatermarkTab') },
              { key: 'sign', label: t('annSignTab') },
              { key: 'header-footer', label: t('annHeaderFooterTab') },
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

      {subTab === 'watermark' && (
        <WatermarkTool
          presets={presets}
          externalPreset={externalPreset}
          onSaveAsPreset={onSaveAsPreset}
          onRecordLocal={onRecordLocal}
        />
      )}
      {subTab === 'sign' && (
        <SignStampTool
          hostConnected={hostConnected}
          onRecordLocal={onRecordLocal}
        />
      )}
      {subTab === 'header-footer' && (
        <HeaderFooterTool onRecordLocal={onRecordLocal} />
      )}
    </div>
  )
}
