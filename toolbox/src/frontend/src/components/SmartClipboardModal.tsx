import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowRight, ClipboardPaste, Sparkles } from 'lucide-react'
import { Modal } from '@/components/Modal'
import { detectClipboardMatches, type ClipboardMatch } from '@/lib/clipboard-detect'
import { useI18n } from '@/lib/i18n'
import { TOOLS_BY_ID } from '@/lib/tools-registry'

export interface SmartClipboardModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onJump: (match: ClipboardMatch) => void
}

export function SmartClipboardModal({
  open,
  onOpenChange,
  onJump,
}: SmartClipboardModalProps) {
  const { locale, t } = useI18n()
  const [text, setText] = useState('')
  const [readHint, setReadHint] = useState('')

  const readFromClipboard = useCallback(async () => {
    setReadHint('')
    try {
      if (navigator.clipboard?.readText) {
        const clip = await navigator.clipboard.readText()
        if (clip.trim()) {
          setText(clip)
          setReadHint(t('已自动读取剪贴板内容', 'Read from clipboard automatically'))
          return
        }
        setReadHint(t('剪贴板为空，可直接在下方粘贴文本', 'Clipboard is empty; paste text below'))
        return
      }
    } catch {
      // Permission denied or non-secure context
    }
    setReadHint(
      t(
        '请按 Ctrl+V / ⌘V 粘贴文本，系统将本地离线识别并推荐直达工具',
        'Press Ctrl+V / ⌘V to paste — detected 100% locally offline',
      ),
    )
  }, [t])

  useEffect(() => {
    if (!open) return
    void readFromClipboard()
  }, [open, readFromClipboard])

  const matches = useMemo(() => detectClipboardMatches(text), [text])

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={t('剪贴板智能识别直达', 'Smart Clipboard Detector')}
      description={t(
        '自动识别 JWT、JSON、时间戳、Cron、URL、色值、证件/税号、财务金额与表格，一键预填打开',
        'Auto-detects JWT, JSON, timestamps, Cron, URLs, colors, IDs, amounts & CSV',
      )}
      maxWidthClass="max-w-xl"
      zIndexClassName="z-[72]"
    >
      <div className="space-y-4">
        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="text-xs text-[var(--text-3)]">{readHint}</span>
            <button
              type="button"
              onClick={() => void readFromClipboard()}
              className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)] tb-hover-fill hover:text-[var(--text)]"
            >
              <ClipboardPaste className="h-3.5 w-3.5" />
              <span>{t('重新读取剪贴板', 'Read Clipboard')}</span>
            </button>
          </div>
          <textarea
            rows={4}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={t('在此粘贴任意文本（JWT / JSON / 时间戳 / Cron / 手机号 / 金额 / CSV）...', 'Paste anything here (JWT / JSON / timestamp / Cron / URL / amount / CSV)...')}
            className="tb-textarea font-mono text-xs"
          />
        </div>

        <div>
          <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-[var(--text-2)]">
            <Sparkles className="h-3.5 w-3.5 text-[var(--primary-text)]" />
            <span>
              {matches.length > 0
                ? t(`已识别 ${matches.length} 个匹配工具，点击一键直达`, `${matches.length} matched tool(s) — click to launch`)
                : t('等待输入或未匹配到特定格式', 'Paste content to see recommended tools')}
            </span>
          </div>

          {matches.length === 0 ? (
            <div className="rounded-xl bg-[var(--block-2)] px-4 py-6 text-center text-xs text-[var(--text-3)]">
              {t(
                '支持识别：JWT、JSON、Unix 时间戳、Cron、URL、HEX 色值、IPv4 CIDR、手机号/身份证/税号、财务金额、Base64 与 Excel/CSV 表格',
                'Supports JWT, JSON, Unix timestamps, Cron, URLs, HEX colors, IPv4 CIDR, CN IDs/USCC/mobile, amounts, Base64, and CSV/TSV',
              )}
            </div>
          ) : (
            <div className="space-y-2">
              {matches.map((m, i) => {
                const tool = TOOLS_BY_ID[m.toolId]
                const Icon = tool.icon
                return (
                  <button
                    key={`${m.toolId}-${i}`}
                    type="button"
                    onClick={() => {
                      onJump(m)
                      onOpenChange(false)
                    }}
                    className="flex w-full items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-3.5 py-3 text-left transition-colors hover:bg-[var(--primary-soft)]"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                        style={{ backgroundColor: tool.accentBg, color: tool.accentText }}
                      >
                        <Icon className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-semibold text-[var(--text)]">
                            {locale === 'zh' ? tool.nameZh : tool.nameEn}
                          </span>
                          <span className="rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--primary-text)]">
                            {locale === 'zh' ? m.badgeZh : m.badgeEn}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-xs text-[var(--text-2)]">
                          {locale === 'zh' ? m.summaryZh : m.summaryEn}
                        </p>
                      </div>
                    </div>
                    <ArrowRight className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
                  </button>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </Modal>
  )
}
