import { useEffect, useRef, useState } from 'react'
import {
  CheckCircle2,
  GitBranch,
  Link2,
  Plus,
  QrCode,
  RefreshCw,
  Smartphone,
  Trash2,
  Upload,
} from 'lucide-react'
import { Drawer } from './Drawer'
import { AppSelect } from './AppSelect'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type {
  AbVariant,
  DeviceRules,
  LinkMode,
  LinkSavePayload,
  LiveItemDraft,
  RotationMode,
  RoutingMode,
  ShortLinkItem,
} from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import { fromDateTimeLocalValue, toDateTimeLocalValue } from '@/lib/utils'

function makeRandomCode(): string {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789'
  let out = ''
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)]
  }
  return out
}

function emptyLiveItem(isActive = false): LiveItemDraft {
  return {
    id: '',
    label: '',
    subtitle: '',
    qrImageUrl: '',
    targetUrl: '',
    ctaText: '',
    enabled: true,
    isActive,
    maxScans: 0,
    scanCount: 0,
  }
}

function defaultAbVariants(): AbVariant[] {
  return [
    { id: 'var-a', label: 'A', targetUrl: '', weight: 70 },
    { id: 'var-b', label: 'B', targetUrl: '', weight: 30 },
  ]
}

export interface LinkFormPrefill {
  title?: string
  targetUrl?: string
  groupName?: string
  tags?: string[]
  mode?: LinkMode
}

export function LinkFormDrawer({
  open,
  onOpenChange,
  editing,
  prefill,
  onSaved,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  editing: ShortLinkItem | null
  prefill?: LinkFormPrefill | null
  onSaved: (saved: ShortLinkItem, isNew: boolean) => void
}) {
  const { t } = useLocale()
  const displayEditing = useFrozenSnapshot(editing, open)

  const [mode, setMode] = useState<LinkMode>('redirect')
  const [routingMode, setRoutingMode] = useState<RoutingMode>('direct')
  const [title, setTitle] = useState('')
  const [code, setCode] = useState('')
  const [targetUrl, setTargetUrl] = useState('')
  const [deviceRules, setDeviceRules] = useState<DeviceRules>({
    ios: '',
    android: '',
    desktop: '',
  })
  const [abVariants, setAbVariants] = useState<AbVariant[]>(defaultAbVariants)
  const [groupName, setGroupName] = useState('')
  const [tagsText, setTagsText] = useState('')
  const [enabled, setEnabled] = useState(true)
  const [passcode, setPasscode] = useState('')
  const [clearPasscode, setClearPasscode] = useState(false)
  const [startsAt, setStartsAt] = useState('')
  const [expiresAt, setExpiresAt] = useState('')
  const [maxClicks, setMaxClicks] = useState('0')
  const [rotationMode, setRotationMode] = useState<RotationMode>('manual')
  const [announcement, setAnnouncement] = useState('')
  const [note, setNote] = useState('')
  const [liveItems, setLiveItems] = useState<LiveItemDraft[]>([
    emptyLiveItem(true),
  ])
  const [uploadingIdx, setUploadingIdx] = useState<number | null>(null)
  const [saving, setSaving] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const formBodyRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!open) return
    setErrorMsg('')
    if (editing) {
      setMode(editing.mode)
      setRoutingMode(editing.routingMode || 'direct')
      setTitle(editing.title)
      setCode(editing.code)
      setTargetUrl(editing.targetUrl)
      setDeviceRules({
        ios: editing.deviceRules?.ios ?? '',
        android: editing.deviceRules?.android ?? '',
        desktop: editing.deviceRules?.desktop ?? '',
      })
      setAbVariants(
        editing.abVariants && editing.abVariants.length > 0
          ? editing.abVariants.map((v) => ({ ...v }))
          : defaultAbVariants(),
      )
      setGroupName(editing.groupName)
      setTagsText(editing.tags.join(', '))
      setEnabled(editing.enabled)
      setPasscode('')
      setClearPasscode(false)
      setStartsAt(toDateTimeLocalValue(editing.startsAt))
      setExpiresAt(toDateTimeLocalValue(editing.expiresAt))
      setMaxClicks(String(editing.maxClicks || 0))
      setRotationMode(editing.rotationMode)
      setAnnouncement(editing.announcement)
      setNote(editing.note)
      setLiveItems(
        editing.liveItems.length > 0
          ? editing.liveItems.map((it) => ({
              id: it.id,
              label: it.label,
              subtitle: it.subtitle,
              qrImageUrl: it.qrImageUrl,
              targetUrl: it.targetUrl,
              ctaText: it.ctaText,
              enabled: it.enabled,
              isActive: it.isActive,
              maxScans: it.maxScans ?? 0,
              scanCount: it.scanCount ?? 0,
            }))
          : [emptyLiveItem(true)],
      )
    } else {
      setMode(prefill?.mode ?? 'redirect')
      setRoutingMode('direct')
      setTitle(prefill?.title ?? '')
      setCode('')
      setTargetUrl(prefill?.targetUrl ?? '')
      setDeviceRules({ ios: '', android: '', desktop: '' })
      setAbVariants(defaultAbVariants())
      setGroupName(prefill?.groupName ?? '')
      setTagsText((prefill?.tags ?? []).join(', '))
      setEnabled(true)
      setPasscode('')
      setClearPasscode(false)
      setStartsAt('')
      setExpiresAt('')
      setMaxClicks('0')
      setRotationMode('manual')
      setAnnouncement('')
      setNote('')
      setLiveItems([emptyLiveItem(true)])
    }
  }, [open, editing, prefill])

  const handleUploadCardImage = async (idx: number, file: File) => {
    setUploadingIdx(idx)
    try {
      const res = await api.uploadImage(file)
      setLiveItems((prev) =>
        prev.map((item, i) =>
          i === idx ? { ...item, qrImageUrl: res.url } : item,
        ),
      )
      showToast(t.actions.saved, 'success')
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Upload failed',
        'error',
      )
    } finally {
      setUploadingIdx(null)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMsg('')
    const trimmedTitle = title.trim()
    if (!trimmedTitle) {
      setErrorMsg(t.form.titlePlaceholder)
      return
    }
    const validAbVariants = abVariants
      .filter((v) => v.targetUrl.trim())
      .map((v, idx) => ({
        id: v.id.trim() || `var-${idx + 1}`,
        label: v.label.trim() || `Variant ${idx + 1}`,
        targetUrl: v.targetUrl.trim(),
        weight: Math.max(1, Number(v.weight) || 1),
      }))

    if (mode === 'redirect' && routingMode !== 'ab_split' && !targetUrl.trim()) {
      setErrorMsg(t.form.targetUrlPlaceholder)
      return
    }
    if (
      mode === 'redirect' &&
      routingMode === 'ab_split' &&
      validAbVariants.length === 0
    ) {
      setErrorMsg(t.routing.abTitle)
      return
    }

    const tags = tagsText
      .split(/[,，]/)
      .map((s) => s.trim())
      .filter(Boolean)

    const payload: LinkSavePayload = {
      title: trimmedTitle,
      code: code.trim(),
      mode,
      routingMode: mode === 'redirect' ? routingMode : 'direct',
      targetUrl:
        mode === 'redirect' && routingMode === 'ab_split' && !targetUrl.trim()
          ? (validAbVariants[0]?.targetUrl ?? '')
          : targetUrl.trim(),
      deviceRules:
        mode === 'redirect' && routingMode === 'device'
          ? {
              ios: deviceRules.ios.trim(),
              android: deviceRules.android.trim(),
              desktop: deviceRules.desktop.trim(),
            }
          : { ios: '', android: '', desktop: '' },
      abVariants:
        mode === 'redirect' && routingMode === 'ab_split'
          ? validAbVariants
          : [],
      groupName: groupName.trim(),
      tags,
      enabled,
      passcode: passcode.trim() || undefined,
      clearPasscode,
      startsAt: fromDateTimeLocalValue(startsAt),
      expiresAt: fromDateTimeLocalValue(expiresAt),
      maxClicks: Math.max(0, Number.parseInt(maxClicks, 10) || 0),
      rotationMode,
      announcement: announcement.trim(),
      qrStyle: editing?.qrStyle ?? {
        foreground: '#1F2329',
        background: '#FFFFFF',
        dotStyle: 'square',
        ecLevel: 'M',
        labelText: '',
      },
      note: note.trim(),
      liveItems:
        mode === 'live_qr'
          ? liveItems
              .filter(
                (it) =>
                  it.label.trim() ||
                  it.qrImageUrl.trim() ||
                  it.targetUrl.trim(),
              )
              .map((it) => ({
                ...it,
                maxScans: Math.max(0, Number(it.maxScans) || 0),
              }))
          : [],
    }

    setSaving(true)
    try {
      if (editing) {
        const res = await api.updateLink(editing.id, payload)
        showToast(t.actions.saved, 'success')
        onSaved(res.link, false)
        onOpenChange(false)
      } else {
        const res = await api.createLink(payload)
        showToast(t.actions.saved, 'success')
        onSaved(res.link, true)
        onOpenChange(false)
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save'
      setErrorMsg(msg)
      formBodyRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={displayEditing ? t.form.editTitle : t.form.createTitle}
      description={t.form.subtitle}
      sizeClassName="md:max-w-xl"
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--fill-button)] px-4 text-[13px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)]"
          >
            {t.actions.cancel}
          </button>
          <button
            type="submit"
            form="sl-link-form"
            disabled={saving}
            className="inline-flex h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--brand)] px-4 text-[13px] font-medium text-white transition-colors hover:bg-[var(--brand-hover)] active:bg-[var(--brand-pressed)] disabled:opacity-60"
          >
            {saving ? t.actions.saving : t.actions.save}
          </button>
        </>
      }
    >
      <form
        id="sl-link-form"
        onSubmit={(e) => void handleSubmit(e)}
        className="space-y-5"
      >
        <div ref={formBodyRef} />

        {errorMsg && (
          <div className="rounded-xl bg-[var(--danger-soft)] px-3.5 py-2.5 text-xs font-medium text-[var(--danger-text)]">
            {errorMsg}
          </div>
        )}

        {/* Link Mode Segmented Control */}
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-[var(--text-2)]">
            {t.form.modeLabel}
          </label>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setMode('redirect')}
              className={`flex items-start gap-2.5 rounded-xl p-3 text-left transition-colors ${
                mode === 'redirect'
                  ? 'bg-[var(--primary-soft)] text-[var(--primary-text)] ring-1 ring-inset ring-[var(--brand)]'
                  : 'bg-[var(--fill)] text-[var(--text-2)] hover:bg-[var(--fill-hover)]'
              }`}
            >
              <Link2 className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="min-w-0">
                <div className="text-[13px] font-semibold">{t.mode.redirect}</div>
                <div className="mt-0.5 text-[11px] opacity-80">
                  {t.form.modeRedirectDesc}
                </div>
              </div>
            </button>
            <button
              type="button"
              onClick={() => setMode('live_qr')}
              className={`flex items-start gap-2.5 rounded-xl p-3 text-left transition-colors ${
                mode === 'live_qr'
                  ? 'bg-[var(--primary-soft)] text-[var(--primary-text)] ring-1 ring-inset ring-[var(--brand)]'
                  : 'bg-[var(--fill)] text-[var(--text-2)] hover:bg-[var(--fill-hover)]'
              }`}
            >
              <QrCode className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="min-w-0">
                <div className="text-[13px] font-semibold">{t.mode.live_qr}</div>
                <div className="mt-0.5 text-[11px] opacity-80">
                  {t.form.modeLiveQrDesc}
                </div>
              </div>
            </button>
          </div>
        </div>

        {/* Basic Info */}
        <div className="space-y-3.5">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {t.form.titleLabel} *
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t.form.titlePlaceholder}
              className="sl-input"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {t.form.codeLabel}
            </label>
            <div className="flex items-center gap-2">
              <span className="hidden shrink-0 text-xs font-mono text-[var(--text-3)] sm:inline">
                /apps/shortlinks/r/
              </span>
              <input
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder={t.form.codePlaceholder}
                className="sl-input flex-1 font-mono"
              />
              <button
                type="button"
                onClick={() => setCode(makeRandomCode())}
                className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text-2)] transition-colors hover:bg-[var(--fill-button-hover)] hover:text-[var(--text)]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>{t.form.randomCode}</span>
              </button>
            </div>
          </div>

          {/* Smart Routing Mode Selector (Redirect Mode) */}
          {mode === 'redirect' && (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--text-2)]">
                  {t.routing.label}
                </label>
                <div className="inline-flex w-full rounded-[12px] bg-[var(--fill)] p-0.5">
                  {(
                    [
                      ['direct', t.routing.direct, Link2],
                      ['device', t.routing.device, Smartphone],
                      ['ab_split', t.routing.ab_split, GitBranch],
                    ] as const
                  ).map(([rk, rlabel, Icon]) => (
                    <button
                      key={rk}
                      type="button"
                      onClick={() => setRoutingMode(rk)}
                      className={`inline-flex h-[28px] flex-1 items-center justify-center gap-1.5 rounded-[10px] px-2.5 text-xs transition-colors ${
                        routingMode === rk
                          ? 'bg-[var(--segment)] font-semibold text-[var(--text)] shadow-[var(--segment-shadow)]'
                          : 'font-medium text-[var(--text-2)] hover:text-[var(--text)]'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span>{rlabel}</span>
                    </button>
                  ))}
                </div>
              </div>

              {routingMode === 'device' && (
                <div className="space-y-2.5 rounded-xl bg-[var(--block-2)] p-3">
                  <div className="text-xs font-medium text-[var(--text-2)]">
                    {t.routing.deviceTitle}
                  </div>
                  <div className="space-y-2">
                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-[var(--text-3)]">
                        {t.routing.iosUrl}
                      </label>
                      <input
                        type="url"
                        value={deviceRules.ios}
                        onChange={(e) =>
                          setDeviceRules((d) => ({ ...d, ios: e.target.value }))
                        }
                        placeholder="https://apps.apple.com/..."
                        className="sl-input"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-[var(--text-3)]">
                        {t.routing.androidUrl}
                      </label>
                      <input
                        type="url"
                        value={deviceRules.android}
                        onChange={(e) =>
                          setDeviceRules((d) => ({
                            ...d,
                            android: e.target.value,
                          }))
                        }
                        placeholder="https://play.google.com/..."
                        className="sl-input"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-[var(--text-3)]">
                        {t.routing.desktopUrl}
                      </label>
                      <input
                        type="url"
                        value={deviceRules.desktop}
                        onChange={(e) =>
                          setDeviceRules((d) => ({
                            ...d,
                            desktop: e.target.value,
                          }))
                        }
                        placeholder="https://example.com/desktop"
                        className="sl-input"
                      />
                    </div>
                  </div>
                </div>
              )}

              {routingMode === 'ab_split' && (
                <div className="space-y-2.5 rounded-xl bg-[var(--block-2)] p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[var(--text-2)]">
                      {t.routing.abTitle}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setAbVariants((prev) => [
                          ...prev,
                          {
                            id: `var-${prev.length + 1}`,
                            label: String.fromCharCode(
                              65 + (prev.length % 26),
                            ),
                            targetUrl: '',
                            weight: 50,
                          },
                        ])
                      }
                      className="inline-flex h-6 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2 text-[11px] font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                    >
                      <Plus className="h-3 w-3" />
                      <span>{t.routing.addVariant}</span>
                    </button>
                  </div>
                  {(() => {
                    const totalW = abVariants.reduce(
                      (s, v) => s + Math.max(1, Number(v.weight) || 1),
                      0,
                    )
                    return (
                      <div className="space-y-2">
                        {abVariants.map((v, idx) => {
                          const w = Math.max(1, Number(v.weight) || 1)
                          const pct = Math.round((w / Math.max(1, totalW)) * 100)
                          return (
                            <div
                              key={idx}
                              className="space-y-1.5 rounded-lg bg-[var(--block)] p-2.5"
                            >
                              <div className="flex items-center gap-2">
                                <input
                                  type="text"
                                  value={v.label}
                                  onChange={(e) =>
                                    setAbVariants((prev) =>
                                      prev.map((it, i) =>
                                        i === idx
                                          ? { ...it, label: e.target.value }
                                          : it,
                                      ),
                                    )
                                  }
                                  placeholder={t.routing.variantLabel}
                                  className="sl-input flex-1"
                                />
                                <div className="flex items-center gap-1.5">
                                  <input
                                    type="number"
                                    min={1}
                                    max={1000}
                                    value={v.weight}
                                    onChange={(e) =>
                                      setAbVariants((prev) =>
                                        prev.map((it, i) =>
                                          i === idx
                                            ? {
                                                ...it,
                                                weight: Math.max(
                                                  1,
                                                  Number.parseInt(
                                                    e.target.value,
                                                    10,
                                                  ) || 1,
                                                ),
                                              }
                                            : it,
                                        ),
                                      )
                                    }
                                    className="sl-input w-20 text-right tabular-nums"
                                    aria-label={t.routing.variantWeight}
                                  />
                                  <span className="w-9 text-right text-[11px] font-semibold tabular-nums text-[var(--primary-text)]">
                                    {pct}%
                                  </span>
                                </div>
                                {abVariants.length > 2 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setAbVariants((prev) =>
                                        prev.filter((_, i) => i !== idx),
                                      )
                                    }
                                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                              <input
                                type="url"
                                required
                                value={v.targetUrl}
                                onChange={(e) =>
                                  setAbVariants((prev) =>
                                    prev.map((it, i) =>
                                      i === idx
                                        ? { ...it, targetUrl: e.target.value }
                                        : it,
                                    ),
                                  )
                                }
                                placeholder={t.routing.variantUrl}
                                className="sl-input"
                              />
                            </div>
                          )
                        })}
                      </div>
                    )
                  })()}
                </div>
              )}
            </div>
          )}

          {(mode !== 'redirect' || routingMode !== 'ab_split') && (
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--text-2)]">
                {mode === 'redirect'
                  ? routingMode === 'device'
                    ? `${t.routing.fallbackUrl} *`
                    : `${t.form.targetUrlLabel} *`
                  : t.form.targetUrlFallback}
              </label>
              <input
                type="url"
                required={mode === 'redirect' && routingMode !== 'ab_split'}
                value={targetUrl}
                onChange={(e) => setTargetUrl(e.target.value)}
                placeholder={t.form.targetUrlPlaceholder}
                className="sl-input"
              />
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--text-2)]">
                {t.form.groupLabel}
              </label>
              <input
                type="text"
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                placeholder={t.form.groupPlaceholder}
                className="sl-input"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--text-2)]">
                {t.form.tagsLabel}
              </label>
              <input
                type="text"
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                placeholder={t.form.tagsPlaceholder}
                className="sl-input"
              />
            </div>
          </div>
        </div>

        {/* Dynamic Live QR Section (flat sections inside drawer — NO nested white cards) */}
        {mode === 'live_qr' && (
          <div className="space-y-3.5 border-t border-[var(--separator)] pt-4">
            <h3 className="text-[13px] font-semibold text-[var(--text)]">
              {t.form.liveSectionTitle}
            </h3>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--text-2)]">
                {t.form.rotationModeLabel}
              </label>
              <AppSelect
                value={rotationMode}
                onValueChange={(v) => setRotationMode(v as RotationMode)}
                options={[
                  { value: 'manual', label: t.form.rotationManual },
                  { value: 'round_robin', label: t.form.rotationRoundRobin },
                ]}
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--text-2)]">
                {t.form.announcementLabel}
              </label>
              <textarea
                rows={2}
                value={announcement}
                onChange={(e) => setAnnouncement(e.target.value)}
                placeholder={t.form.announcementPlaceholder}
                className="sl-textarea"
              />
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-[var(--text-2)]">
                  {t.form.liveCardsLabel}
                </label>
                <button
                  type="button"
                  onClick={() =>
                    setLiveItems((prev) => [...prev, emptyLiveItem(false)])
                  }
                  className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] transition-colors hover:bg-[var(--primary-soft-hover)]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{t.form.addCard}</span>
                </button>
              </div>

              <div className="space-y-3">
                {liveItems.map((item, idx) => (
                  <div
                    key={idx}
                    className="space-y-2.5 rounded-xl bg-[var(--block-2)] p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[var(--text)]">
                        #{idx + 1} {item.label || t.form.cardTitle}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {rotationMode === 'manual' && (
                          <button
                            type="button"
                            onClick={() =>
                              setLiveItems((prev) =>
                                prev.map((it, i) => ({
                                  ...it,
                                  isActive: i === idx,
                                })),
                              )
                            }
                            className={`inline-flex h-6 items-center gap-1 rounded-full px-2 text-[11px] font-medium transition-colors ${
                              item.isActive
                                ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                                : 'bg-[var(--fill)] text-[var(--text-2)] hover:text-[var(--text)]'
                            }`}
                          >
                            <CheckCircle2 className="h-3 w-3" />
                            <span>
                              {item.isActive
                                ? t.form.activeBadge
                                : t.form.setAsActive}
                            </span>
                          </button>
                        )}
                        {liveItems.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setLiveItems((prev) =>
                                prev.filter((_, i) => i !== idx),
                              )
                            }
                            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                            title={t.form.removeCard}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <input
                        type="text"
                        value={item.label}
                        onChange={(e) =>
                          setLiveItems((prev) =>
                            prev.map((it, i) =>
                              i === idx ? { ...it, label: e.target.value } : it,
                            ),
                          )
                        }
                        placeholder={t.form.cardTitlePlaceholder}
                        className="sl-input"
                      />
                      <input
                        type="text"
                        value={item.subtitle}
                        onChange={(e) =>
                          setLiveItems((prev) =>
                            prev.map((it, i) =>
                              i === idx
                                ? { ...it, subtitle: e.target.value }
                                : it,
                            ),
                          )
                        }
                        placeholder={t.form.cardSubtitlePlaceholder}
                        className="sl-input"
                      />
                    </div>

                    <div className="flex items-center gap-2">
                      {item.qrImageUrl && (
                        <img
                          src={item.qrImageUrl}
                          alt={item.label}
                          className="h-10 w-10 shrink-0 rounded-lg bg-white object-cover p-0.5"
                        />
                      )}
                      <input
                        type="text"
                        value={item.qrImageUrl}
                        onChange={(e) =>
                          setLiveItems((prev) =>
                            prev.map((it, i) =>
                              i === idx
                                ? { ...it, qrImageUrl: e.target.value }
                                : it,
                            ),
                          )
                        }
                        placeholder={t.form.cardQrImage}
                        className="sl-input flex-1"
                      />
                      <label className="inline-flex h-8 pointer-coarse:h-10 shrink-0 cursor-pointer items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]">
                        <Upload className="h-3.5 w-3.5" />
                        <span>
                          {uploadingIdx === idx
                            ? t.form.uploading
                            : t.form.uploadImage}
                        </span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/gif"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0]
                            if (f) void handleUploadCardImage(idx, f)
                            e.target.value = ''
                          }}
                        />
                      </label>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <input
                        type="url"
                        value={item.targetUrl}
                        onChange={(e) =>
                          setLiveItems((prev) =>
                            prev.map((it, i) =>
                              i === idx
                                ? { ...it, targetUrl: e.target.value }
                                : it,
                            ),
                          )
                        }
                        placeholder={t.form.cardTargetUrl}
                        className="sl-input"
                      />
                      <input
                        type="text"
                        value={item.ctaText}
                        onChange={(e) =>
                          setLiveItems((prev) =>
                            prev.map((it, i) =>
                              i === idx
                                ? { ...it, ctaText: e.target.value }
                                : it,
                            ),
                          )
                        }
                        placeholder={t.form.cardCtaPlaceholder}
                        className="sl-input"
                      />
                      <input
                        type="number"
                        min={0}
                        value={item.maxScans}
                        onChange={(e) =>
                          setLiveItems((prev) =>
                            prev.map((it, i) =>
                              i === idx
                                ? {
                                    ...it,
                                    maxScans: Math.max(
                                      0,
                                      Number.parseInt(e.target.value, 10) || 0,
                                    ),
                                  }
                                : it,
                            ),
                          )
                        }
                        placeholder={t.form.cardMaxScans}
                        title={t.form.cardMaxScans}
                        className="sl-input tabular-nums"
                      />
                    </div>

                    {item.maxScans > 0 && (
                      <div className="space-y-1 pt-0.5">
                        <div className="flex items-center justify-between text-[11px] tabular-nums">
                          <span className="text-[var(--text-3)]">
                            {t.form.cardProgress
                              .replace('{used}', String(item.scanCount ?? 0))
                              .replace('{max}', String(item.maxScans))}
                          </span>
                          {(item.scanCount ?? 0) >= item.maxScans && (
                            <span className="rounded-full bg-[var(--danger-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--danger-text)]">
                              {t.form.cardFullBadge}
                            </span>
                          )}
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                          <div
                            className={`h-full rounded-full ${
                              (item.scanCount ?? 0) >= item.maxScans
                                ? 'bg-[var(--danger)]'
                                : 'bg-[var(--brand)]'
                            }`}
                            style={{
                              width: `${Math.min(100, Math.round(((item.scanCount ?? 0) / Math.max(1, item.maxScans)) * 100))}%`,
                            }}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Access Policy Section */}
        <div className="space-y-3.5 border-t border-[var(--separator)] pt-4">
          <h3 className="text-[13px] font-semibold text-[var(--text)]">
            {t.form.policySectionTitle}
          </h3>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--text-2)]">
                {t.form.passcodeLabel}
              </label>
              <input
                type="text"
                value={passcode}
                onChange={(e) => {
                  setPasscode(e.target.value)
                  if (e.target.value) setClearPasscode(false)
                }}
                placeholder={
                  displayEditing?.hasPasscode
                    ? t.form.passcodeKeepPlaceholder
                    : t.form.passcodePlaceholder
                }
                className="sl-input"
              />
              {displayEditing?.hasPasscode && (
                <label className="flex items-center gap-1.5 pt-0.5 text-xs text-[var(--text-2)] select-none">
                  <input
                    type="checkbox"
                    checked={clearPasscode}
                    onChange={(e) => {
                      setClearPasscode(e.target.checked)
                      if (e.target.checked) setPasscode('')
                    }}
                    className="h-3.5 w-3.5 accent-[var(--brand)]"
                  />
                  <span>{t.form.clearPasscode}</span>
                </label>
              )}
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--text-2)]">
                {t.form.maxClicksLabel}
              </label>
              <input
                type="number"
                min={0}
                value={maxClicks}
                onChange={(e) => setMaxClicks(e.target.value)}
                className="sl-input tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="min-w-0 space-y-1.5">
              <label className="text-xs font-medium text-[var(--text-2)]">
                {t.form.startsAtLabel}
              </label>
              <input
                type="datetime-local"
                value={startsAt}
                onChange={(e) => setStartsAt(e.target.value)}
                className="sl-input"
              />
            </div>
            <div className="min-w-0 space-y-1.5">
              <label className="text-xs font-medium text-[var(--text-2)]">
                {t.form.expiresAtLabel}
              </label>
              <input
                type="datetime-local"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
                className="sl-input"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {t.form.noteLabel}
            </label>
            <textarea
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t.form.notePlaceholder}
              className="sl-textarea"
            />
          </div>

          <label className="flex cursor-pointer items-center gap-2 text-[13px] font-medium text-[var(--text)] select-none">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              className="h-4 w-4 accent-[var(--brand)]"
            />
            <span>{t.form.enabledLabel}</span>
          </label>
        </div>
      </form>
    </Drawer>
  )
}
