import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
} from 'react'
import { Wallet } from 'lucide-react'
import { useDooTask } from '#/lib/dootask'
import type { DooTaskState } from '#/lib/dootask'
import { Toaster } from '#/components/ui/sonner'
import { useT } from '#/lib/i18n'

// 握手状态通过 context 下发，避免页面重复握手。
const DooTaskContext = createContext<DooTaskState>({
  status: 'loading',
  user: null,
})

export function useDooTaskState(): DooTaskState {
  return useContext(DooTaskContext)
}

export interface HeaderTabItem {
  id: string
  label: string
  badge?: number
  alert?: boolean
}

export interface HeaderConfig {
  tabs?: Array<HeaderTabItem>
  activeTab?: string
  onTabChange?: (id: string) => void
  rightSlot?: React.ReactNode
}

const HeaderSetterContext = createContext<(cfg: HeaderConfig) => void>(() => {})

export function useAppHeader(): (cfg: HeaderConfig) => void {
  return useContext(HeaderSetterContext)
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const state = useDooTask()
  const { t } = useT()
  const [header, setHeader] = useState<HeaderConfig>({})

  const updateHeader = useCallback((cfg: HeaderConfig) => {
    setHeader(cfg)
  }, [])

  const tabs = useMemo(() => header.tabs ?? [], [header.tabs])

  return (
    <DooTaskContext.Provider value={state}>
      <HeaderSetterContext.Provider value={updateHeader}>
        <div className="flex min-h-screen w-full flex-col overflow-x-hidden bg-[var(--canvas)] text-[var(--text)]">
          {/* 通透无底边顶栏：28x28 质感翠绿图标盒 + 15px 标题 + 桌面分段胶囊轨 + 右侧主 CTA，严格避让宿主胶囊 */}
          <header className="ps-header flex shrink-0 items-center gap-3">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <div className="flex min-w-0 items-center gap-2">
                <span
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-white shadow-xs"
                  style={{ backgroundColor: '#16A34A' }}
                >
                  <Wallet className="h-4 w-4" />
                </span>
                <h1 className="truncate text-[15px] font-semibold tracking-tight text-foreground">
                  {t('common.appName')}
                </h1>
              </div>

              {/* 桌面端（md+）一级分段胶囊轨 */}
              {tabs.length > 0 && (
                <nav className="hidden items-center gap-0.5 rounded-[12px] bg-[var(--fill)] p-0.5 md:inline-flex">
                  {tabs.map((item) => {
                    const active = header.activeTab === item.id
                    const badgeCount = item.badge ?? 0
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => header.onTabChange?.(item.id)}
                        className={`inline-flex h-[28px] items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] px-3 text-[13px] transition-all duration-150 ${
                          active
                            ? 'bg-[var(--segment)] font-semibold text-foreground shadow-[var(--segment-shadow)]'
                            : 'font-medium text-text-2 hover:text-foreground'
                        }`}
                      >
                        <span>{item.label}</span>
                        {badgeCount > 0 && (
                          <span
                            className={`inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-none tabular-nums ${
                              item.alert
                                ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                                : 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                            }`}
                          >
                            <span>{badgeCount > 99 ? '99+' : badgeCount}</span>
                          </span>
                        )}
                      </button>
                    )
                  })}
                </nav>
              )}
            </div>

            {header.rightSlot && (
              <div className="flex shrink-0 items-center gap-2">
                {header.rightSlot}
              </div>
            )}
          </header>

          {/* 移动端（<md）一级分段胶囊轨 */}
          {tabs.length > 0 && (
            <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
              <div className="flex items-center gap-0.5 rounded-[12px] bg-[var(--fill)] p-0.5">
                {tabs.map((item) => {
                  const active = header.activeTab === item.id
                  const badgeCount = item.badge ?? 0
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => header.onTabChange?.(item.id)}
                      className={`inline-flex h-[28px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] px-2 text-[13px] transition-all duration-150 ${
                        active
                          ? 'bg-[var(--segment)] font-semibold text-foreground shadow-[var(--segment-shadow)]'
                          : 'font-medium text-text-2'
                      }`}
                    >
                      <span className="truncate">{item.label}</span>
                      {badgeCount > 0 && (
                        <span
                          className={`inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-none tabular-nums ${
                            item.alert
                              ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                              : 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                          }`}
                        >
                          <span>{badgeCount > 99 ? '99+' : badgeCount}</span>
                        </span>
                      )}
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          {/* 主内容全宽容器：桌面 px-6 pt-4，移动 px-4 pt-0 */}
          <main className="ps-safe-bottom flex-1 w-full px-4 pt-0 pb-6 md:px-6 md:pt-4">
            {children}
          </main>

          {/* 全局 toast 出口：lib/dootask 在独立模式下回退到 sonner。 */}
          <Toaster />
        </div>
      </HeaderSetterContext.Provider>
    </DooTaskContext.Provider>
  )
}
