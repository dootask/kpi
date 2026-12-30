import { useEffect, useRef, useState } from 'react'
import { AlertCircle, Factory, Lock, RefreshCw } from 'lucide-react'
import { ShopfloorLogo, StatusBadge } from '@/components/CommonUI'
import { ApiError, fetchPublicBoard } from '@/lib/api'
import {
  isEmbedMode,
  isHideHeaderMode,
  useEmbedResizeReporter,
} from '@/lib/embed'
import { formatShortTime, useT } from '@/lib/i18n'
import type { PublicBoardData } from '@/lib/types'

export function PublicBoardPage({ token }: { token: string }) {
  const t = useT()
  const embed = isEmbedMode()
  const hideHeader = isHideHeaderMode()
  const rootRef = useRef<HTMLDivElement>(null)
  const [board, setBoard] = useState<PublicBoardData | null>(null)
  const [passcode, setPasscode] = useState('')
  const [needPasscode, setNeedPasscode] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [loading, setLoading] = useState(true)

  useEmbedResizeReporter(rootRef, embed)

  const loadBoard = async (pass?: string) => {
    setLoading(true)
    setErrorMsg('')
    try {
      const data = await fetchPublicBoard(token, pass)
      setBoard(data)
      setNeedPasscode(false)
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        setNeedPasscode(true)
      } else {
        setBoard(null)
        setErrorMsg(
          t('该看板链接无效或已过期', 'This display board link is invalid or expired'),
        )
      }
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadBoard()
    const iv = window.setInterval(() => {
      if (!needPasscode) void loadBoard(passcode)
    }, 30_000)
    return () => window.clearInterval(iv)
  }, [token])

  return (
    <div
      ref={rootRef}
      className={`w-full ${embed ? 'bg-transparent p-2' : 'min-h-screen bg-[var(--canvas)] p-4 md:p-6'}`}
    >
      {!hideHeader ? (
        <header className="mb-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <ShopfloorLogo size={28} />
            <div>
              <h1 className="text-base font-bold text-[var(--text)]">
                {board?.siteName || t('车间电子看板', 'Shop Floor Display Board')}
              </h1>
              <p className="text-xs text-[var(--text-3)]">
                {board
                  ? `${board.teamName} · ${t('最后同步', 'Updated')} ${formatShortTime(board.updatedAt)}`
                  : t('只读生产在制投屏', 'Read-Only WIP Display')}
              </p>
            </div>
          </div>
          {board ? (
            <button
              type="button"
              onClick={() => loadBoard(passcode)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              {t('刷新', 'Refresh')}
            </button>
          ) : null}
        </header>
      ) : null}

      {needPasscode ? (
        <div className="mx-auto max-w-sm rounded-2xl bg-[var(--block)] p-6 text-center space-y-3">
          <Lock className="mx-auto h-8 w-8 text-[var(--text-3)]" />
          <div className="text-sm font-semibold">
            {t('请输入看板访问口令', 'Enter Display Passcode')}
          </div>
          <input
            type="password"
            className="sf-input"
            value={passcode}
            onChange={(e) => setPasscode(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void loadBoard(passcode)
            }}
          />
          <button
            type="button"
            onClick={() => loadBoard(passcode)}
            className="h-9 w-full rounded-lg bg-[var(--brand)] text-xs font-semibold text-white"
          >
            {t('验证并进入', 'Verify')}
          </button>
        </div>
      ) : errorMsg ? (
        <div className="mx-auto max-w-md rounded-2xl bg-[var(--block)] p-8 text-center space-y-2">
          <AlertCircle className="mx-auto h-8 w-8 text-[var(--text-3)]" />
          <div className="text-sm font-medium text-[var(--text)]">{errorMsg}</div>
        </div>
      ) : board ? (
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-3">
            <div className="rounded-2xl bg-[var(--block)] p-4">
              <div className="text-xs text-[var(--text-3)]">{t('总在制量', 'Total WIP')}</div>
              <div className="mt-1 text-2xl font-bold tabular-nums text-[var(--info-text)]">
                {board.totalWipQty}
              </div>
            </div>
            <div className="rounded-2xl bg-[var(--block)] p-4">
              <div className="text-xs text-[var(--text-3)]">{t('质检待判', 'QA Hold')}</div>
              <div className="mt-1 text-2xl font-bold tabular-nums text-[var(--warning-text)]">
                {board.totalHoldQty}
              </div>
            </div>
            <div className="rounded-2xl bg-[var(--block)] p-4">
              <div className="text-xs text-[var(--text-3)]">{t('暂停工位', 'Paused')}</div>
              <div className="mt-1 text-2xl font-bold tabular-nums text-[var(--danger-text)]">
                {board.pausedStations}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {board.items.map((item, idx) => (
              <div
                key={`${item.stationCode}-${item.shortWoNo}-${idx}`}
                className="rounded-2xl bg-[var(--block)] p-4 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-sm font-bold text-[var(--text)]">
                    <Factory className="h-4 w-4 text-[var(--primary-text)]" />
                    <span>{item.stationCode}</span>
                  </div>
                  <StatusBadge status={item.status} />
                </div>
                <div className="text-xs text-[var(--text-2)]">
                  {item.stepCode} {item.stepName} · #{item.shortWoNo} ({item.productCode})
                </div>
                <div className="grid grid-cols-3 gap-2 pt-1 text-center">
                  <div className="rounded-lg bg-[var(--block-2)] py-1.5">
                    <div className="text-[10px] text-[var(--text-3)]">{t('在制', 'WIP')}</div>
                    <div className="text-base font-bold tabular-nums text-[var(--info-text)]">
                      {item.wipQty}
                    </div>
                  </div>
                  <div className="rounded-lg bg-[var(--block-2)] py-1.5">
                    <div className="text-[10px] text-[var(--text-3)]">{t('合格', 'Good')}</div>
                    <div className="text-base font-bold tabular-nums text-[var(--primary-text)]">
                      {item.goodQty}
                    </div>
                  </div>
                  <div className="rounded-lg bg-[var(--block-2)] py-1.5">
                    <div className="text-[10px] text-[var(--text-3)]">{t('待判', 'Hold')}</div>
                    <div className="text-base font-bold tabular-nums text-[var(--warning-text)]">
                      {item.holdQty}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  )
}
