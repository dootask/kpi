import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Bookmark,
  Combine,
  FileImage,
  FileSearch,
  History,
  LayoutGrid,
  Shield,
  Stamp,
} from 'lucide-react'
import { Toaster } from 'sonner'
import { ConfirmFallbackHost } from '@/components/ConfirmFallback'
import { HistoryDrawer } from '@/components/HistoryDrawer'
import { PresetsDrawer } from '@/components/PresetsDrawer'
import { AnnotateGroup } from '@/components/tools/AnnotateGroup'
import { ConvertTool } from '@/components/tools/ConvertTool'
import { ExtractRedactGroup } from '@/components/tools/ExtractRedactGroup'
import { MergeSplitTool } from '@/components/tools/MergeSplitTool'
import { type LocalOpPayload, OrganizeTool } from '@/components/tools/OrganizeTool'
import { SecurityTool } from '@/components/tools/SecurityTool'
import {
  api,
  type OperationRecord,
  type UserProfile,
  type WatermarkPreset,
  type WatermarkPresetInput,
} from '@/lib/api'
import { initHostBridge, type ThemeMode } from '@/lib/host-bridge'
import { formatMessage, I18nContext, type Lang, type MessageKey } from '@/lib/i18n'
import { cn } from '@/lib/utils'

type ToolKey =
  | 'organize'
  | 'merge-split'
  | 'annotate'
  | 'extract-redact'
  | 'convert'
  | 'security'

function BrandIcon() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 128 128"
      fill="none"
      className="h-7 w-7 shrink-0"
      aria-hidden="true"
    >
      <rect width="128" height="128" rx="32" fill="#DE4C42" />
      <g transform="translate(64 64) scale(0.85) translate(-64 -64)">
        <path
          d="M36 20H72L96 44V100C96 104.418 92.4183 108 88 108H36C31.5817 108 28 104.418 28 100V28C28 23.5817 31.5817 20 36 20Z"
          fill="#FFFFFF"
        />
        <path
          d="M72 20L96 44H80C75.5817 44 72 40.4183 72 36V20Z"
          fill="#DE4C42"
          fillOpacity="0.28"
        />
        <rect x="42" y="56" width="40" height="8" rx="4" fill="#DE4C42" />
        <rect
          x="42"
          y="72"
          width="40"
          height="8"
          rx="4"
          fill="#DE4C42"
          fillOpacity="0.72"
        />
        <rect
          x="42"
          y="88"
          width="26"
          height="8"
          rx="4"
          fill="#DE4C42"
          fillOpacity="0.48"
        />
      </g>
    </svg>
  )
}

export function App() {
  const [theme, setTheme] = useState<ThemeMode>('light')
  const [lang, setLang] = useState<Lang>('zh')
  const [hostConnected, setHostConnected] = useState(false)
  const [activeTool, setActiveTool] = useState<ToolKey>('organize')

  const [user, setUser] = useState<UserProfile | null>(null)
  const [maxUploadMB, setMaxUploadMB] = useState(50)
  const [presets, setPresets] = useState<WatermarkPreset[]>([])
  const [history, setHistory] = useState<OperationRecord[]>([])

  const [presetsOpen, setPresetsOpen] = useState(false)
  const [presetDraft, setPresetDraft] = useState<WatermarkPresetInput | null>(
    null,
  )
  const [appliedPreset, setAppliedPreset] = useState<WatermarkPreset | null>(
    null,
  )
  const [historyOpen, setHistoryOpen] = useState(false)

  const t = useCallback(
    (key: MessageKey, vars?: Record<string, string | number>) =>
      formatMessage(lang, key, vars),
    [lang],
  )

  const i18nValue = useMemo(() => ({ lang, t }), [lang, t])

  const loadBackendData = useCallback(async () => {
    try {
      const [meRes, presetsRes, histRes] = await Promise.all([
        api.getMe(),
        api.listPresets('all'),
        api.listHistory(50),
      ])
      setUser(meRes.user)
      setMaxUploadMB(meRes.maxUploadMB || 50)
      setPresets(presetsRes.items)
      setHistory(histRes.items)
    } catch {
      // Standalone mode without host token: keep local workbench functional
    }
  }, [])

  useEffect(() => {
    let cleanupFn: (() => void) | undefined
    initHostBridge({
      onTheme: setTheme,
      onLang: setLang,
    }).then(({ cleanup, hostConnected: connected }) => {
      cleanupFn = cleanup
      setHostConnected(connected)
      if (connected) {
        void loadBackendData()
      }
    })
    return () => cleanupFn?.()
  }, [loadBackendData])

  const handleRecordLocal = useCallback(
    (op: LocalOpPayload) => {
      if (!hostConnected) return
      api
        .recordLocalOperation(op)
        .then((created) => {
          setHistory((prev) => [created, ...prev].slice(0, 50))
        })
        .catch(() => {})
    },
    [hostConnected],
  )

  const refreshHistory = useCallback(() => {
    if (!hostConnected) return
    api
      .listHistory(50)
      .then((res) => setHistory(res.items))
      .catch(() => {})
  }, [hostConnected])

  const refreshPresets = useCallback(() => {
    if (!hostConnected) return
    api
      .listPresets('all')
      .then((res) => setPresets(res.items))
      .catch(() => {})
  }, [hostConnected])

  const navItems: Array<{
    key: ToolKey
    label: string
    icon: typeof LayoutGrid
  }> = [
    { key: 'organize', label: t('navOrganize'), icon: LayoutGrid },
    { key: 'merge-split', label: t('navMergeSplit'), icon: Combine },
    { key: 'annotate', label: t('navAnnotate'), icon: Stamp },
    { key: 'extract-redact', label: t('navExtractRedact'), icon: FileSearch },
    { key: 'convert', label: t('navConvert'), icon: FileImage },
    { key: 'security', label: t('navSecurity'), icon: Shield },
  ]

  return (
    <I18nContext.Provider value={i18nValue}>
      <div className="flex h-[100dvh] w-full flex-col overflow-hidden bg-transparent text-[var(--text)]">
        {/* Transparent borderless header aligned to host capsule */}
        <header className="pt-header flex shrink-0 items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <BrandIcon />
              <h1 className="truncate text-[15px] font-semibold tracking-tight text-[var(--text)]">
                {t('appName')}
              </h1>
            </div>

            {/* Desktop primary navigation segmented tabs (>= 1024px; mutually exclusive with < 1024px row) */}
            <nav
              aria-label="Tools"
              className="hidden h-[var(--capsule-height,30px)] items-center lg:flex"
            >
              <div className="inline-flex items-center rounded-[12px] bg-[var(--fill)] p-0.5 select-none">
                {navItems.map((item) => {
                  const Icon = item.icon
                  const active = activeTool === item.key
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setActiveTool(item.key)}
                      className={cn(
                        'inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-2.5 text-xs font-medium whitespace-nowrap transition-colors',
                        active
                          ? 'bg-[var(--segment)] text-[var(--text)]'
                          : 'text-[var(--text-2)] hover:text-[var(--text)]',
                      )}
                      style={
                        active
                          ? { boxShadow: 'var(--segment-shadow)' }
                          : undefined
                      }
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span className="leading-none">{item.label}</span>
                    </button>
                  )
                })}
              </div>
            </nav>
          </div>

          {/* Right header utilities aligned with capsule height */}
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setPresetDraft(null)
                setPresetsOpen(true)
              }}
              className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1.5 rounded-lg bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--text-2)] pt-hover-block hover:text-[var(--text)] whitespace-nowrap select-none"
              title={t('btnPresets')}
            >
              <Bookmark className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden leading-none xl:inline">
                {t('btnPresets')}
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                setHistoryOpen(true)
                refreshHistory()
              }}
              className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1.5 rounded-lg bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--text-2)] pt-hover-block hover:text-[var(--text)] whitespace-nowrap select-none"
              title={t('btnHistory')}
            >
              <History className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden leading-none xl:inline">
                {t('btnHistory')}
              </span>
              {history.length > 0 && (
                <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] px-1 text-[11px] font-semibold leading-none text-[var(--primary-text)] tabular-nums">
                  <span>{history.length > 99 ? '99+' : history.length}</span>
                </span>
              )}
            </button>
          </div>
        </header>

        {/* Compact / Tablet / Mobile dedicated primary segmented tabs (< 1024px; mutually exclusive) */}
        <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:px-6 lg:hidden">
          <div className="pt-no-scrollbar flex overflow-x-auto">
            <div className="inline-flex items-center rounded-[12px] bg-[var(--fill)] p-0.5 select-none">
              {navItems.map((item) => {
                const Icon = item.icon
                const active = activeTool === item.key
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setActiveTool(item.key)}
                    className={cn(
                      'inline-flex h-[28px] shrink-0 items-center gap-1.5 rounded-[10px] px-2.5 text-xs font-medium whitespace-nowrap transition-colors',
                      active
                        ? 'bg-[var(--segment)] text-[var(--text)]'
                        : 'text-[var(--text-2)]',
                    )}
                    style={
                      active
                        ? { boxShadow: 'var(--segment-shadow)' }
                        : undefined
                    }
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span className="leading-none">{item.label}</span>
                  </button>
                )
              })}
            </div>
          </div>
        </div>

        {/* Full-width fluid scrollable workbench */}
        <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 lg:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
          {activeTool === 'organize' && (
            <OrganizeTool onRecordLocal={handleRecordLocal} />
          )}
          {activeTool === 'merge-split' && (
            <MergeSplitTool
              hostConnected={hostConnected}
              maxUploadMB={maxUploadMB}
              onRecordLocal={handleRecordLocal}
              onServerCompleted={refreshHistory}
            />
          )}
          {activeTool === 'annotate' && (
            <AnnotateGroup
              presets={presets}
              externalPreset={appliedPreset}
              hostConnected={hostConnected}
              onSaveAsPreset={(draft) => {
                setPresetDraft(draft)
                setPresetsOpen(true)
              }}
              onRecordLocal={handleRecordLocal}
            />
          )}
          {activeTool === 'extract-redact' && (
            <ExtractRedactGroup onRecordLocal={handleRecordLocal} />
          )}
          {activeTool === 'convert' && (
            <ConvertTool
              presets={presets}
              hostConnected={hostConnected}
              maxUploadMB={maxUploadMB}
              onRecordLocal={handleRecordLocal}
              onServerCompleted={refreshHistory}
            />
          )}
          {activeTool === 'security' && (
            <SecurityTool
              hostConnected={hostConnected}
              maxUploadMB={maxUploadMB}
              onRecordLocal={handleRecordLocal}
              onServerCompleted={refreshHistory}
            />
          )}
        </main>

        <PresetsDrawer
          open={presetsOpen}
          onOpenChange={setPresetsOpen}
          presets={presets}
          isAdmin={Boolean(user?.isAdmin)}
          currentUserId={user?.userId ?? null}
          hostConnected={hostConnected}
          draftFromTool={presetDraft}
          onApplyPreset={(p) => {
            setAppliedPreset({ ...p })
            setActiveTool('annotate')
          }}
          onChanged={refreshPresets}
        />

        <HistoryDrawer
          open={historyOpen}
          onOpenChange={setHistoryOpen}
          items={history}
          hostConnected={hostConnected}
          onChanged={refreshHistory}
        />

        <ConfirmFallbackHost />
        <Toaster
          theme={theme}
          position="top-center"
          toastOptions={{
            style: {
              background: 'var(--overlay)',
              color: 'var(--text)',
              border: '1px solid var(--separator)',
            },
          }}
        />
      </div>
    </I18nContext.Provider>
  )
}
