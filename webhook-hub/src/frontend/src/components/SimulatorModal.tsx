import { useEffect, useState } from 'react'
import { Loader2, Play } from 'lucide-react'
import { DeliveryStatusBadge } from '#/components/StatusBadge'
import { AppModal } from '#/components/ui/AppModal'
import { AppSelect } from '#/components/ui/AppSelect'
import { apiRequest } from '#/lib/api-client'
import { showToast } from '#/lib/dootask'
import { useI18n } from '#/lib/i18n'
import { PROVIDER_TEMPLATES } from '#/lib/providers'
import type { ConnectorDto, DeliveryRecord } from '#/lib/types'

export function SimulatorModal({
  open,
  onClose,
  connector,
  onSimulated,
}: {
  open: boolean
  onClose: () => void
  connector: ConnectorDto | null
  onSimulated: (delivery: DeliveryRecord) => void
}) {
  const { t, locale } = useI18n()
  const [sampleKey, setSampleKey] = useState('')
  const [payloadText, setPayloadText] = useState('')
  const [simulateInvalidSig, setSimulateInvalidSig] = useState(false)
  const [sending, setSending] = useState(false)
  const [result, setResult] = useState<DeliveryRecord | null>(null)
  const [frozenConnector, setFrozenConnector] = useState<ConnectorDto | null>(
    connector,
  )

  useEffect(() => {
    if (connector) setFrozenConnector(connector)
  }, [connector])

  useEffect(() => {
    if (!open || !connector) return
    const tpl = PROVIDER_TEMPLATES[connector.provider]
    const first = tpl.samples[0]
    setSampleKey(first.key)
    setPayloadText(JSON.stringify(first.payload, null, 2))
    setSimulateInvalidSig(false)
    setResult(null)
  }, [open, connector])

  const active = connector ?? frozenConnector
  if (!active) return null
  const tpl = PROVIDER_TEMPLATES[active.provider]

  function handleSelectSample(key: string) {
    setSampleKey(key)
    const found = tpl.samples.find((s) => s.key === key)
    if (found) {
      setPayloadText(JSON.stringify(found.payload, null, 2))
    }
  }

  async function handleSend() {
    if (!connector) return
    setSending(true)
    try {
      const res = await apiRequest<{
        httpStatus: number
        delivery: DeliveryRecord
      }>(`/connectors/${connector.id}/test`, {
        method: 'POST',
        json: {
          sampleKey,
          payload: payloadText,
          simulateInvalidSignature: simulateInvalidSig,
        },
      })
      setResult(res.delivery)
      onSimulated(res.delivery)
      await showToast(
        res.delivery.status === 'success'
          ? 'success'
          : res.delivery.status === 'skipped'
            ? 'info'
            : 'warning',
        `HTTP ${res.httpStatus} · ${res.delivery.status}`,
      )
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setSending(false)
    }
  }

  return (
    <AppModal
      open={open}
      onClose={onClose}
      title={`${t('simulatorTitle')} · ${active.name}`}
      footer={
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="wh-btn wh-btn-secondary h-10 px-4 text-sm md:h-8 md:text-[13px]"
          >
            {t('close')}
          </button>
          <button
            type="button"
            disabled={sending}
            onClick={() => void handleSend()}
            className="wh-btn wh-btn-primary h-10 px-4 text-sm md:h-8 md:text-[13px]"
          >
            {sending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Play className="h-4 w-4" />
            )}
            <span>{t('simulatorSend')}</span>
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-text-2">
            {t('simulatorSample')}
          </label>
          <AppSelect
            value={sampleKey}
            onValueChange={handleSelectSample}
            options={tpl.samples.map((s) => ({
              value: s.key,
              label: s.label[locale],
            }))}
          />
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-text-2">
            JSON Payload
          </label>
          <textarea
            value={payloadText}
            onChange={(e) => setPayloadText(e.target.value)}
            rows={9}
            className="wh-textarea font-mono pointer-fine:text-xs"
          />
        </div>

        {active.hasSecret && (
          <label className="flex cursor-pointer items-start gap-2.5 text-xs text-text-2">
            <span className="inline-flex h-5 items-center">
              <input
                type="checkbox"
                checked={simulateInvalidSig}
                onChange={(e) => setSimulateInvalidSig(e.target.checked)}
                className="h-4 w-4 accent-[var(--brand)]"
              />
            </span>
            <span className="leading-5">{t('simulatorInvalidSig')}</span>
          </label>
        )}

        {result && (
          <div className="space-y-2 rounded-2xl bg-fill-subtle p-3.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-foreground">
                {t('simulatorResult')}
              </span>
              <div className="flex items-center gap-2">
                <span className="font-mono text-text-3">
                  HTTP {result.httpStatus} · {result.durationMs}ms
                </span>
                <DeliveryStatusBadge status={result.status} />
              </div>
            </div>
            {result.normalized && (
              <div className="text-text-2">
                <div>
                  <span className="text-text-3">Event:</span> {result.eventType}
                </div>
                <div className="truncate">
                  <span className="text-text-3">Title:</span>{' '}
                  {result.normalized.title}
                </div>
              </div>
            )}
            {result.errorMessage && (
              <div className="text-danger-text">{result.errorMessage}</div>
            )}
            {result.actionResults.length > 0 && (
              <div className="space-y-1 pt-1">
                {result.actionResults.map((a, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between gap-2 rounded-lg bg-block px-2.5 py-1.5"
                  >
                    <span className="truncate text-foreground">
                      {a.ruleName} → {a.targetLabel}
                    </span>
                    <span
                      className={
                        a.ok ? 'text-primary-text' : 'text-danger-text'
                      }
                    >
                      {a.message}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </AppModal>
  )
}
