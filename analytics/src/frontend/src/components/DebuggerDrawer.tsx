import { useState } from 'react'
import { Check, Copy, Play, ShieldCheck } from 'lucide-react'
import { Drawer } from './Drawer'
import { api } from '@/lib/api'
import { showToast } from '@/lib/host'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { IngestResult, Site } from '@/lib/types'
import type { Dict } from '@/lib/i18n'

export function DebuggerDrawer({
  open,
  onOpenChange,
  site,
  dict,
  onEventSent,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  site: Site | null
  dict: Dict
  onEventSent: () => void
}) {
  const snapSite = useFrozenSnapshot(site, open)
  const [copied, setCopied] = useState(false)
  const [eventName, setEventName] = useState('order_paid')
  const [pathVal, setPathVal] = useState('/orders/908812?utm_source=debug&secret_token=abc123')
  const [consent, setConsent] = useState(true)
  const [simulateBot, setSimulateBot] = useState(false)
  const [includeNoise, setIncludeNoise] = useState(true)
  const [sending, setSending] = useState(false)
  const [lastResult, setLastResult] = useState<IngestResult | null>(null)

  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const scriptSnippet = snapSite
    ? `<script defer src="${origin}/apps/analytics/sdk/pa.js" data-site-key="${snapSite.siteKey}" data-endpoint="${origin}/apps/analytics/collect/v1/events" data-consent="false"></script>\n<script>\n  // Call when user accepts analytics consent:\n  window.pa && window.pa('consent', true);\n  window.pa && window.pa('track', 'add_to_cart', { category: 'electronics' });\n</script>`
    : ''

  const copySnippet = async () => {
    try {
      await navigator.clipboard.writeText(scriptSnippet)
      setCopied(true)
      showToast('success', dict.common.copied)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      showToast('error', 'Copy failed')
    }
  }

  const runSimulation = async () => {
    if (!snapSite) return
    setSending(true)
    try {
      const host = snapSite.domainAllowlist[0] || 'shop.example.com'
      const payload: Record<string, unknown> = {
        eventId: `dbg_${Date.now()}`,
        eventName: eventName.trim() || 'page_view',
        visitorToken: 'debugger-demo-visitor',
        consent,
        url: `https://${host}${pathVal.startsWith('/') ? pathVal : '/' + pathVal}`,
        referrer: 'https://search.example.com/search?q=sensitive_term',
        props: includeNoise
          ? { category: 'electronics', email: 'private@example.com', unlisted_tag: 'drop_me' }
          : { category: 'electronics' },
      }
      if (includeNoise) {
        payload.ip = '198.51.100.77'
        payload.query = 'secret_token=abc123'
        payload.formValues = { password: 'hidden' }
      }
      const res = await api.sendDebugEvent(snapSite.id, {
        payload,
        originHost: host,
        userAgent: simulateBot
          ? 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'
          : navigator.userAgent,
      })
      setLastResult(res)
      onEventSent()
      showToast('success', res.stored ? 'Event ingested & sanitized' : `Filtered: ${res.filterReason || res.consentApplied}`)
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Test failed')
    } finally {
      setSending(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={dict.debugger.title}
      description={snapSite?.name}
      sizeClassName="md:max-w-xl"
      closeLabel={dict.common.close}
      footer={
        <button
          type="button"
          onClick={() => onOpenChange(false)}
          className="inline-flex h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)] pa-hover-button"
        >
          {dict.common.close}
        </button>
      }
    >
      {snapSite && (
        <div className="space-y-5">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-[var(--text)]">
                {dict.debugger.snippetTitle}
              </h3>
              <button
                type="button"
                onClick={copySnippet}
                className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)] pa-hover-fill"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-[var(--primary-text)]" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? dict.common.copied : dict.common.copy}
              </button>
            </div>
            <pre className="overflow-x-auto rounded-xl bg-[var(--block-2)] p-3 font-mono text-[11px] leading-relaxed text-[var(--text)]">
              {scriptSnippet}
            </pre>
            <div className="flex flex-wrap gap-2 text-[11px] text-[var(--text-3)]">
              <span>Site Key: <code className="text-[var(--text)]">{snapSite.siteKey}</code></span>
              <span>·</span>
              <span>Mode: {snapSite.consentMode === 'consent_required' ? dict.common.consentRequired : dict.common.anonymousPv}</span>
            </div>
          </div>

          <div className="space-y-3 border-t border-[var(--separator)] pt-4">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
              <ShieldCheck className="h-4 w-4 text-[var(--primary-text)]" />
              {dict.debugger.simulatorTitle}
            </h3>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="text-xs text-[var(--text-2)]">{dict.events.eventName}</span>
                <input
                  className="pa-input"
                  value={eventName}
                  onChange={(e) => setEventName(e.target.value)}
                />
              </label>
              <label className="space-y-1">
                <span className="text-xs text-[var(--text-2)]">URL Path (with raw query)</span>
                <input
                  className="pa-input font-mono text-xs"
                  value={pathVal}
                  onChange={(e) => setPathVal(e.target.value)}
                />
              </label>
            </div>

            <div className="space-y-2 text-xs text-[var(--text)]">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <span className="flex h-5 items-center">
                  <input
                    type="checkbox"
                    checked={consent}
                    onChange={(e) => setConsent(e.target.checked)}
                    className="h-4 w-4 accent-[var(--brand)]"
                  />
                </span>
                <span className="leading-5">{dict.debugger.consentToggle}</span>
              </label>
              <label className="flex items-start gap-2.5 cursor-pointer">
                <span className="flex h-5 items-center">
                  <input
                    type="checkbox"
                    checked={simulateBot}
                    onChange={(e) => setSimulateBot(e.target.checked)}
                    className="h-4 w-4 accent-[var(--brand)]"
                  />
                </span>
                <span className="leading-5">{dict.debugger.botToggle}</span>
              </label>
              <label className="flex items-start gap-2.5 cursor-pointer">
                <span className="flex h-5 items-center">
                  <input
                    type="checkbox"
                    checked={includeNoise}
                    onChange={(e) => setIncludeNoise(e.target.checked)}
                    className="h-4 w-4 accent-[var(--brand)]"
                  />
                </span>
                <span className="leading-5">{dict.debugger.includePrivacyNoise}</span>
              </label>
            </div>

            <button
              type="button"
              disabled={sending}
              onClick={runSimulation}
              className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white pa-hover-primary disabled:opacity-60"
            >
              <Play className="h-3.5 w-3.5" />
              {sending ? dict.common.loading : dict.debugger.sendTest}
            </button>

            {lastResult && (
              <div className="space-y-1.5">
                <div className="text-xs font-medium text-[var(--text-2)]">
                  {dict.debugger.resultTitle}
                </div>
                <pre className="overflow-x-auto rounded-xl bg-[var(--block-2)] p-3 font-mono text-[11px] leading-relaxed text-[var(--text)]">
                  {JSON.stringify(lastResult, null, 2)}
                </pre>
              </div>
            )}
          </div>
        </div>
      )}
    </Drawer>
  )
}
