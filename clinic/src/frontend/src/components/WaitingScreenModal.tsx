import { useEffect, useState } from 'react'
import { Copy, ExternalLink, Monitor, QrCode, RefreshCw, ShieldOff } from 'lucide-react'
import { Modal } from '@/components/Modal'
import { AppSelect } from '@/components/AppSelect'
import { QRCodeCanvas } from '@/components/QRCodeCanvas'
import { StatusBadge } from '@/components/StatusBadge'
import { clinicApi, ApiError } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { formatClinicDateTime, useT } from '@/lib/i18n'
import type { KioskToken, WaitingScreenPayload } from '@/lib/types'

export default function WaitingScreenModal({
  open,
  onOpenChange,
  departments,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  departments: string[]
}) {
  const { t, locale } = useT()
  const [tab, setTab] = useState<'preview' | 'share'>('preview')
  const [dept, setDept] = useState('all')
  const [screen, setScreen] = useState<WaitingScreenPayload | null>(null)
  const [tokens, setTokens] = useState<KioskToken[]>([])
  const [ttlHours, setTtlHours] = useState('12')
  const [tokenName, setTokenName] = useState('')
  const [busy, setBusy] = useState(false)

  const refresh = async () => {
    try {
      const [scr, tks] = await Promise.all([
        clinicApi.getWaitingScreen(dept === 'all' ? '' : dept),
        clinicApi.listKioskTokens().catch(() => ({ items: [] })),
      ])
      setScreen(scr)
      setTokens(tks.items || [])
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    if (!open) return
    void refresh()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, dept])

  const activeToken = tokens.find((tk) => !tk.revoked_at && new Date(tk.expires_at).getTime() > Date.now())
  const publicUrl = activeToken?.raw_token
    ? `${window.location.origin}/apps/clinic/screen/${activeToken.raw_token}`
    : ''

  const handleIssueToken = async () => {
    setBusy(true)
    try {
      await clinicApi.createKioskToken({
        name: tokenName.trim() || (locale === 'zh' ? '候诊大厅自助屏' : 'Lobby Waiting Screen'),
        department: dept,
        ttl_hours: Number(ttlHours) || 12,
      })
      void showToast('success', locale === 'zh' ? '已签发短期候诊屏授权令牌' : 'Short-lived waiting screen link issued')
      setTokenName('')
      await refresh()
    } catch (err) {
      void showToast('error', err instanceof ApiError ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const handleRevoke = async (id: string) => {
    const ok = await confirmAction({
      title: locale === 'zh' ? '吊销候诊屏授权？' : 'Revoke Waiting Screen Token?',
      content: locale === 'zh' ? '吊销后对应二维码和大屏链接将立即失效。' : 'The kiosk URL and QR code will stop working immediately.',
      okType: 'danger',
    })
    if (!ok) return
    try {
      await clinicApi.revokeKioskToken(id)
      void showToast('success', locale === 'zh' ? '已吊销令牌' : 'Token revoked')
      await refresh()
    } catch (err) {
      void showToast('error', err instanceof ApiError ? err.message : String(err))
    }
  }

  const copyLink = async () => {
    if (!publicUrl) return
    try {
      await navigator.clipboard.writeText(publicUrl)
      void showToast('success', locale === 'zh' ? '已复制候诊屏链接' : 'Screen URL copied')
    } catch {
      void showToast('info', publicUrl)
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      maxWidthClass="max-w-2xl"
      title={
        <span className="inline-flex items-center gap-2">
          <Monitor className="h-4 w-4 text-[var(--primary-text)]" />
          {t('waitingScreen')}
        </span>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
            <button
              type="button"
              onClick={() => setTab('preview')}
              className={`h-[28px] rounded-[10px] px-3 text-xs font-medium ${
                tab === 'preview'
                  ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                  : 'text-[var(--text-2)]'
              }`}
            >
              {locale === 'zh' ? '匿名大屏预览' : 'Anonymous Board'}
            </button>
            <button
              type="button"
              onClick={() => setTab('share')}
              className={`inline-flex h-[28px] items-center gap-1 rounded-[10px] px-3 text-xs font-medium ${
                tab === 'share'
                  ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                  : 'text-[var(--text-2)]'
              }`}
            >
              <QrCode className="h-3.5 w-3.5" />
              {locale === 'zh' ? '短期二维码授权' : 'Short-Lived QR'}
            </button>
          </div>
          <div className="flex items-center gap-2">
            <AppSelect
              variant="pill"
              value={dept}
              onValueChange={setDept}
              options={[
                { value: 'all', label: t('allDepartments') },
                ...departments.map((d) => ({ value: d, label: d })),
              ]}
            />
            <button
              type="button"
              onClick={refresh}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] cl-hover-fill"
              aria-label={t('refresh')}
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="rounded-xl bg-[var(--primary-soft)] px-3 py-2 text-xs text-[var(--primary-text)]">
          {locale === 'zh'
            ? '隐私保护：候诊自助屏仅输出匿名短号与诊室状态，严禁包含患者姓名、手机号或病种信息。'
            : 'Privacy Guarantee: Anonymous short tickets and room labels only. Never exposes patient names or conditions.'}
        </div>

        {tab === 'preview' ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-2xl bg-[var(--block-2)] p-4">
                <div className="mb-2.5 text-xs font-semibold text-[var(--primary-text)]">
                  {locale === 'zh' ? '正在叫号 / 接诊中' : 'Now Serving'}
                </div>
                {screen && screen.now_serving.length > 0 ? (
                  <div className="space-y-2">
                    {screen.now_serving.map((item) => (
                      <div
                        key={item.queue_ticket}
                        className="flex items-center justify-between rounded-xl bg-[var(--block)] px-3.5 py-2.5"
                      >
                        <span className="text-xl font-bold tracking-wide tabular-nums text-[var(--text)]">
                          {item.queue_ticket}
                        </span>
                        <div className="text-right text-xs">
                          <div className="font-medium text-[var(--text)]">{item.room_label || item.department}</div>
                          <div className="text-[11px] text-[var(--primary-text)]">
                            {item.queue_status === 'in_consultation' ? t('qInConsult') : t('qCalled')}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="py-4 text-center text-xs text-[var(--text-3)]">{t('noData')}</div>
                )}
              </div>

              <div className="rounded-2xl bg-[var(--block-2)] p-4">
                <div className="mb-2.5 text-xs font-semibold text-[var(--text-2)]">
                  {locale === 'zh' ? '候诊队列' : 'Waiting Queue'}
                </div>
                {screen && screen.waiting.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {screen.waiting.map((item) => (
                      <div
                        key={item.queue_ticket}
                        className="rounded-xl bg-[var(--block)] px-3 py-2 text-center"
                      >
                        <div className="text-base font-bold tabular-nums text-[var(--text)]">
                          {item.queue_ticket}
                        </div>
                        <div className="text-[11px] text-[var(--text-3)]">
                          {item.department} · {item.wait_minutes}{t('minutes')}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="py-4 text-center text-xs text-[var(--text-3)]">{t('noData')}</div>
                )}
              </div>
            </div>

            {screen && screen.passed.length > 0 && (
              <div className="rounded-2xl bg-[var(--block-2)] p-3.5">
                <div className="mb-2 text-xs font-semibold text-[var(--danger-text)]">
                  {locale === 'zh' ? '已过号（请至分诊台重新报道）' : 'Passed (Please check in at triage desk)'}
                </div>
                <div className="flex flex-wrap gap-2">
                  {screen.passed.map((item) => (
                    <StatusBadge
                      key={item.queue_ticket}
                      label={`${item.queue_ticket} · ${item.department}`}
                      tone="danger"
                    />
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <input
                type="text"
                value={tokenName}
                onChange={(e) => setTokenName(e.target.value)}
                placeholder={locale === 'zh' ? '屏幕名称（如：一楼候诊大屏）' : 'Display name'}
                className="cl-input"
              />
              <AppSelect
                value={ttlHours}
                onValueChange={setTtlHours}
                options={[
                  { value: '4', label: locale === 'zh' ? '有效期 4 小时' : 'Valid 4 hours' },
                  { value: '12', label: locale === 'zh' ? '有效期 12 小时' : 'Valid 12 hours' },
                  { value: '24', label: locale === 'zh' ? '有效期 24 小时' : 'Valid 24 hours' },
                ]}
              />
              <button
                type="button"
                disabled={busy}
                onClick={handleIssueToken}
                className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white cl-hover-primary disabled:opacity-50"
              >
                {locale === 'zh' ? '签发短期二维码' : 'Issue Short-Lived QR'}
              </button>
            </div>

            {activeToken && publicUrl && (
              <div className="flex flex-col items-center gap-4 rounded-2xl bg-[var(--block-2)] p-4 sm:flex-row">
                <QRCodeCanvas value={publicUrl} size={132} />
                <div className="min-w-0 flex-1 space-y-2 text-xs">
                  <div className="font-semibold text-[var(--text)]">{activeToken.name}</div>
                  <div className="break-all rounded-lg bg-[var(--block)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--text-2)]">
                    {publicUrl}
                  </div>
                  <div className="text-[11px] text-[var(--text-3)]">
                    {locale === 'zh' ? '过期时间：' : 'Expires: '}
                    {formatClinicDateTime(activeToken.expires_at, locale)}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={copyLink}
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)]"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      {locale === 'zh' ? '复制链接' : 'Copy Link'}
                    </button>
                    <a
                      href={publicUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)]"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      {locale === 'zh' ? '新窗口打开' : 'Open'}
                    </a>
                    <button
                      type="button"
                      onClick={() => handleRevoke(activeToken.id)}
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)]"
                    >
                      <ShieldOff className="h-3.5 w-3.5" />
                      {locale === 'zh' ? '立即吊销' : 'Revoke'}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {!activeToken && (
              <div className="rounded-xl bg-[var(--block-2)] p-4 text-center text-xs text-[var(--text-3)]">
                {locale === 'zh'
                  ? '公开候诊屏默认关闭；请点击上方「签发短期二维码」生成限时访问链接。'
                  : 'Public waiting screen is disabled by default. Issue a short-lived token above to enable.'}
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  )
}
