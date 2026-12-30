import { useCallback, useEffect, useRef, useState } from 'react'
import {
  BellRing,
  RefreshCw,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
} from 'lucide-react'
import { API_BASE, api, ApiError } from '@/lib/api'
import { isEmbedMode, isHideHeaderMode, useEmbedResize } from '@/lib/embed'
import { useI18n } from '@/lib/i18n'
import type { PublicCallCard, PublicScreenSnapshot } from '@/lib/types'

function playChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    const playTone = (freq: number, start: number, dur: number) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.value = freq
      gain.gain.setValueAtTime(0.001, start)
      gain.gain.exponentialRampToValueAtTime(0.16, start + 0.03)
      gain.gain.exponentialRampToValueAtTime(0.001, start + dur)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(start)
      osc.stop(start + dur)
    }
    const now = ctx.currentTime
    playTone(880, now, 0.22)
    playTone(1174.66, now + 0.2, 0.35)
    window.setTimeout(() => void ctx.close().catch(() => {}), 900)
  } catch {
    // ignore audio block
  }
}

function speakAnnouncement(ticketNo: string, windowName: string, locale: 'zh' | 'en') {
  playChime()
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return
  try {
    window.speechSynthesis.cancel()
    const spacedNo = ticketNo.split('').join(' ')
    const text =
      locale === 'en'
        ? `Ticket ${spacedNo}, please proceed to ${windowName}.`
        : `请 ${spacedNo} 号顾客，到 ${windowName} 办理业务。`
    const utter = new SpeechSynthesisUtterance(text)
    utter.lang = locale === 'en' ? 'en-US' : 'zh-CN'
    utter.rate = 0.95
    window.speechSynthesis.speak(utter)
  } catch {
    // ignore
  }
}

export function PublicScreenPage({ token }: { token: string }) {
  const { t, locale } = useI18n()
  const rootRef = useRef<HTMLDivElement>(null)
  useEmbedResize(rootRef)

  const embed = isEmbedMode()
  const hideHeader = isHideHeaderMode()

  const [snap, setSnap] = useState<PublicScreenSnapshot | null>(null)
  const [error, setError] = useState('')
  const [passcodeNeeded, setPasscodeNeeded] = useState(false)
  const [passcode, setPasscode] = useState('')
  const [audioUnlocked, setAudioUnlocked] = useState(false)
  const [connMode, setConnMode] = useState<'live' | 'polling' | 'offline'>('live')
  const [flashCall, setFlashCall] = useState<PublicCallCard | null>(null)

  const lastSeqRef = useRef(0)
  const lastAnnouncedSeqRef = useRef(0)
  const audioUnlockedRef = useRef(false)
  audioUnlockedRef.current = audioUnlocked

  const loadSnapshot = useCallback(
    async (pc?: string) => {
      try {
        const data = await api.getPublicScreen(token, pc)
        setSnap(data)
        setError('')
        setPasscodeNeeded(false)
        // Initialize lastSeq & lastAnnouncedSeq on first load so initial snapshot never replays old voice calls!
        if (lastSeqRef.current === 0) {
          lastSeqRef.current = data.last_event_seq
          lastAnnouncedSeqRef.current = data.last_event_seq
        } else if (data.last_event_seq > lastSeqRef.current) {
          lastSeqRef.current = data.last_event_seq
        }
      } catch (err) {
        if (err instanceof ApiError && err.code === 'passcode_required') {
          setPasscodeNeeded(true)
        } else {
          setError(t('invalidPublicLink'))
        }
      }
    },
    [token, t],
  )

  useEffect(() => {
    void loadSnapshot(passcode || undefined)
  }, [token])

  // SSE stream with Last-Event-ID / since_seq catch-up + polling fallback
  useEffect(() => {
    if (!snap || passcodeNeeded || error) return
    let closed = false
    let es: EventSource | null = null
    let pollTimer = 0

    const handleIncomingEvent = (ev: {
      seq: number
      ticket_no: string
      queue_name: string
      window_name: string
      zone: string
      event_type: string
      created_at: string
    }) => {
      if (ev.seq <= lastSeqRef.current) return
      lastSeqRef.current = ev.seq
      if (
        (ev.event_type === 'called' ||
          ev.event_type === 'recalled' ||
          ev.event_type === 'recalled_missed') &&
        ev.seq > lastAnnouncedSeqRef.current
      ) {
        lastAnnouncedSeqRef.current = ev.seq
        setFlashCall({
          event_seq: ev.seq,
          ticket_no: ev.ticket_no,
          queue_name: ev.queue_name,
          window_name: ev.window_name,
          zone: ev.zone,
          status: 'called',
          event_type: ev.event_type,
          called_at: ev.created_at,
        })
        if (audioUnlockedRef.current) {
          speakAnnouncement(ev.ticket_no, ev.window_name, locale)
        }
      }
      void loadSnapshot(passcode || undefined)
    }

    const startPolling = () => {
      if (pollTimer) return
      setConnMode('polling')
      pollTimer = window.setInterval(async () => {
        try {
          const evRes = await api.getPublicScreenEvents(
            token,
            lastSeqRef.current,
            passcode || undefined,
          )
          for (const ev of evRes.events || []) {
            handleIncomingEvent(ev)
          }
          await loadSnapshot(passcode || undefined)
        } catch {
          setConnMode('offline')
        }
      }, 5000)
    }

    const stopPolling = () => {
      if (pollTimer) {
        window.clearInterval(pollTimer)
        pollTimer = 0
      }
    }

    const qs = new URLSearchParams()
    if (lastSeqRef.current > 0) qs.set('since_seq', String(lastSeqRef.current))
    if (passcode) qs.set('passcode', passcode)
    const streamUrl = `${API_BASE}/public/screen/${encodeURIComponent(token)}/stream?${qs.toString()}`

    try {
      es = new EventSource(streamUrl)
      es.onopen = () => {
        if (closed) return
        setConnMode('live')
        stopPolling()
      }
      es.addEventListener('call', (e) => {
        if (closed) return
        try {
          const parsed = JSON.parse((e as MessageEvent).data)
          handleIncomingEvent(parsed)
        } catch {
          // ignore
        }
      })
      es.onerror = () => {
        if (closed) return
        startPolling()
      }
    } catch {
      startPolling()
    }

    return () => {
      closed = true
      stopPolling()
      es?.close()
    }
  }, [Boolean(snap), passcodeNeeded, error, token, passcode, locale, loadSnapshot])

  const latestCall = flashCall ?? snap?.active_calls[0] ?? snap?.recent_calls[0] ?? null

  const handleUnlockAudio = () => {
    setAudioUnlocked(true)
    playChime()
    if (latestCall) {
      speakAnnouncement(latestCall.ticket_no, latestCall.window_name, locale)
    }
  }

  if (passcodeNeeded) {
    return (
      <div className="flex min-h-full items-center justify-center p-4">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void loadSnapshot(passcode)
          }}
          className="w-full max-w-sm space-y-4 rounded-2xl bg-[var(--block)] p-6"
        >
          <h1 className="text-base font-semibold text-[var(--text)]">
            {t('screenTitle')}
          </h1>
          <input
            type="password"
            value={passcode}
            onChange={(e) => setPasscode(e.target.value)}
            placeholder={t('grantPasscodeLabel')}
            className="qd-input"
            required
          />
          <button
            type="submit"
            className="h-10 w-full rounded-xl bg-[var(--brand)] text-sm font-medium text-white"
          >
            {t('confirm')}
          </button>
        </form>
      </div>
    )
  }

  if (error) {
    return (
      <div className="flex min-h-full items-center justify-center p-6 text-center text-sm text-[var(--text-2)]">
        {error}
      </div>
    )
  }

  if (!snap) {
    return (
      <div className="flex min-h-full items-center justify-center p-6 text-sm text-[var(--text-3)]">
        {t('loading')}
      </div>
    )
  }

  return (
    <div
      ref={rootRef}
      className={`min-h-full w-full ${embed ? 'bg-transparent p-2 sm:p-3' : 'p-4 sm:p-6'}`}
    >
      {!hideHeader && (
        <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#0F766E] text-white">
              <BellRing className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-[var(--text)] sm:text-xl">
                {snap.site_name}
                {snap.zone ? ` · ${snap.zone}` : ''}
              </h1>
              <div className="text-xs text-[var(--text-3)]">
                {snap.service_date} · {t('screenReadOnlyNotice')}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium ${
                connMode === 'live'
                  ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                  : connMode === 'polling'
                    ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                    : 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
              }`}
            >
              {connMode === 'offline' ? (
                <WifiOff className="h-3.5 w-3.5" />
              ) : (
                <Wifi className="h-3.5 w-3.5" />
              )}
              <span>
                {connMode === 'live'
                  ? t('screenLive')
                  : connMode === 'polling'
                    ? t('screenPolling')
                    : t('screenOffline')}
              </span>
            </span>

            <button
              type="button"
              onClick={
                audioUnlocked
                  ? () => setAudioUnlocked(false)
                  : handleUnlockAudio
              }
              className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium ${
                audioUnlocked
                  ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                  : 'bg-[var(--brand)] text-white'
              }`}
            >
              {audioUnlocked ? (
                <Volume2 className="h-3.5 w-3.5" />
              ) : (
                <VolumeX className="h-3.5 w-3.5" />
              )}
              <span>
                {audioUnlocked ? t('screenAudioOn') : t('screenUnlockAudio')}
              </span>
            </button>

            {latestCall && (
              <button
                type="button"
                onClick={() =>
                  speakAnnouncement(
                    latestCall.ticket_no,
                    latestCall.window_name,
                    locale,
                  )
                }
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>{t('screenReplayVoice')}</span>
              </button>
            )}
          </div>
        </header>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Hero Now Calling Area */}
        <div className="space-y-4 lg:col-span-8">
          <div className="rounded-2xl bg-[var(--block)] p-6 sm:p-8">
            <div className="text-sm font-medium text-[var(--text-3)]">
              {t('screenNowCalling')}
            </div>
            {latestCall ? (
              <div className="mt-4 flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
                <div>
                  <div className="text-6xl font-extrabold tracking-tight text-[var(--primary-text)] tabular-nums sm:text-8xl">
                    {latestCall.ticket_no}
                  </div>
                  <div className="mt-2 text-base font-medium text-[var(--text-2)]">
                    {latestCall.queue_name}
                  </div>
                </div>
                <div className="rounded-2xl bg-[var(--primary-soft)] px-6 py-4 text-left sm:text-right">
                  <div className="text-xs font-medium text-[var(--primary-text)]">
                    {t('colWindow')}
                  </div>
                  <div className="mt-1 text-3xl font-bold text-[var(--primary-text)] sm:text-4xl">
                    {latestCall.window_name}
                  </div>
                </div>
              </div>
            ) : (
              <div className="py-12 text-center text-base text-[var(--text-3)]">
                {t('screenNoCalls')}
              </div>
            )}
          </div>

          {/* Active & Recent Calls Grid */}
          <div className="rounded-2xl bg-[var(--block)] p-5">
            <div className="mb-3 text-sm font-semibold text-[var(--text)]">
              {t('screenRecentCalls')}
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {(snap.active_calls.length > 0
                ? snap.active_calls
                : snap.recent_calls
              )
                .slice(0, 6)
                .map((c, idx) => (
                  <div
                    key={`${c.ticket_no}-${c.window_name}-${idx}`}
                    className="flex items-center justify-between rounded-xl bg-[var(--block-2)] px-4 py-3"
                  >
                    <div>
                      <span className="text-2xl font-bold text-[var(--text)] tabular-nums">
                        {c.ticket_no}
                      </span>
                      <div className="text-xs text-[var(--text-3)]">
                        {c.queue_name}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-sm font-semibold text-[var(--primary-text)]">
                        {c.window_name}
                      </div>
                      <div className="text-[11px] text-[var(--text-3)]">
                        {c.zone}
                      </div>
                    </div>
                  </div>
                ))}
            </div>
          </div>
        </div>

        {/* Right: Waiting Queue Summaries */}
        <div className="rounded-2xl bg-[var(--block)] p-5 lg:col-span-4">
          <div className="mb-3 text-sm font-semibold text-[var(--text)]">
            {t('screenWaitingQueues')}
          </div>
          <div className="space-y-3">
            {snap.queue_summaries.map((q) => (
              <div key={q.queue_id} className="rounded-xl bg-[var(--block-2)] p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-[var(--text)]">
                    [{q.prefix}] {q.name}
                  </span>
                  <span className="text-xl font-bold text-[var(--text)] tabular-nums">
                    {q.waiting_count}
                  </span>
                </div>
                <div className="mt-1.5 text-xs text-[var(--text-2)]">
                  {q.estimate_status === 'paused'
                    ? t('estPaused')
                    : q.estimate_status === 'ok' &&
                        q.estimated_min_minutes !== null &&
                        q.estimated_max_minutes !== null
                      ? t('estRange', {
                          min: q.estimated_min_minutes,
                          max: q.estimated_max_minutes,
                        })
                      : t('estUnknown')}
                </div>
                {q.next_ticket_nos.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {q.next_ticket_nos.map((no) => (
                      <span
                        key={no}
                        className="rounded-lg bg-[var(--fill)] px-2 py-0.5 font-mono text-xs font-semibold text-[var(--text)]"
                      >
                        {no}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className="mt-4 text-right text-[11px] text-[var(--text-3)] tabular-nums">
            {t('ticketLastSync')}:{' '}
            {new Date(snap.synced_at).toLocaleTimeString()}
          </div>
        </div>
      </div>
    </div>
  )
}
