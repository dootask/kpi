import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Car, Check, Printer, Users } from 'lucide-react'
import QRCode from 'qrcode'
import { Modal } from '@/components/Modal'
import { buildPublicUrl } from '@/lib/embed'
import { useLocale } from '@/lib/i18n'
import type { VisitRecord } from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

export type BadgePrintMode = 'thermal-60x40' | 'thermal-80x50' | 'a4-4up'

interface BadgePerson {
  key: string
  name: string
  role: 'primary' | 'companion'
  phone: string
}

export function BadgePrintModal({
  open,
  onOpenChange,
  visit,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  visit: VisitRecord | null
}) {
  const { t } = useLocale()
  const v = useFrozenSnapshot(visit, open)
  const [mode, setMode] = useState<BadgePrintMode>('thermal-80x50')
  const [selectedKeys, setSelectedKeys] = useState<Array<string>>([])
  const [qrDataUrl, setQrDataUrl] = useState('')

  const people = useMemo<Array<BadgePerson>>(() => {
    if (!v) return []
    const list: Array<BadgePerson> = [
      {
        key: 'primary',
        name: v.visitorName,
        role: 'primary',
        phone: v.visitorPhone,
      },
    ]
    for (const c of v.companions ?? []) {
      list.push({
        key: c.id,
        name: c.name,
        role: 'companion',
        phone: c.phone,
      })
    }
    return list
  }, [v])

  useEffect(() => {
    if (!open || !v) return
    const allKeys = ['primary', ...(v.companions ?? []).map((c) => c.id)]
    setSelectedKeys(allKeys)
    // Auto-select A4 4-up when printing a group visit with multiple people
    if (allKeys.length > 1) {
      setMode('a4-4up')
    } else {
      setMode('thermal-80x50')
    }
  }, [open, v?.id])

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost:2222'
  const passUrl = v
    ? buildPublicUrl(origin, `/public/pass/${encodeURIComponent(v.passToken)}`)
    : ''

  useEffect(() => {
    let cancelled = false
    if (!passUrl) {
      setQrDataUrl('')
      return
    }
    QRCode.toDataURL(passUrl, {
      width: 280,
      margin: 1,
      color: { dark: '#000000', light: '#FFFFFF' },
      errorCorrectionLevel: 'M',
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url)
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('')
      })
    return () => {
      cancelled = true
    }
  }, [passUrl])

  const activePeople = useMemo(() => {
    const picked = people.filter((p) => selectedKeys.includes(p.key))
    return picked.length > 0 ? picked : people.slice(0, 1)
  }, [people, selectedKeys])

  const togglePerson = (key: string) => {
    setSelectedKeys((prev) => {
      if (prev.includes(key)) {
        if (prev.length === 1) return prev
        return prev.filter((k) => k !== key)
      }
      return [...prev, key]
    })
  }

  const validDate = v ? (v.expectedAt || v.createdAt || '').slice(0, 10) : ''
  const validRange = v
    ? v.expectedEndAt
      ? `${v.expectedAt.replace('T', ' ')} ~ ${v.expectedEndAt.slice(11, 16)}`
      : `${validDate} 当日有效`
    : ''

  const handlePrint = () => {
    if (typeof window === 'undefined') return
    document.documentElement.dataset.vsPrintMode = mode
    window.print()
  }

  const renderBadgeCard = (person: BadgePerson, compact: boolean) => {
    if (!v) return null
    return (
      <div
        key={person.key}
        className={`vs-badge-card relative flex flex-col justify-between overflow-hidden rounded-xl border border-black/15 bg-white text-[#111827] ${
          compact ? 'p-3' : 'p-4'
        }`}
      >
        {/* Top strip */}
        <div className="flex items-center justify-between gap-2 border-b border-black/10 pb-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#2B8A7E]" />
              <span className="text-[11px] font-bold tracking-wider uppercase text-[#111827]">
                {t('badgeHeaderTitle')}
              </span>
            </div>
            <div className="text-[9px] font-medium tracking-widest text-[#6B7280]">
              {t('badgeHeaderSub')}
            </div>
          </div>
          <span className="rounded-md bg-[#111827] px-2 py-0.5 text-[10px] font-semibold text-white whitespace-nowrap">
            {person.role === 'primary'
              ? t('companionPrimaryTag')
              : t('companionMemberTag')}
          </span>
        </div>

        {/* Main body */}
        <div className="my-2.5 flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-1">
            <div
              className={`truncate font-bold leading-tight text-[#111827] ${
                compact ? 'text-xl' : 'text-2xl'
              }`}
            >
              {person.name}
            </div>
            <div className="truncate text-xs font-medium text-[#374151]">
              {v.visitorCompany || person.phone}
            </div>
            <div className="pt-1 space-y-0.5 text-[11px] text-[#4B5563]">
              <div className="truncate">
                <span className="text-[#6B7280]">{t('badgeHostLabel')}：</span>
                <span className="font-semibold text-[#111827]">
                  {v.hostName}
                  {v.hostDept ? ` · ${v.hostDept}` : ''}
                </span>
              </div>
              {v.parkingSpotCode || v.plateNumber ? (
                <div className="flex items-center gap-1 truncate">
                  <Car className="h-3 w-3 shrink-0 text-[#2B8A7E]" />
                  <span className="font-semibold text-[#111827]">
                    {v.parkingSpotCode || v.plateNumber}
                    {v.parkingSpotCode && v.plateNumber
                      ? ` (${v.plateNumber})`
                      : ''}
                  </span>
                </div>
              ) : null}
            </div>
          </div>

          <div className="flex shrink-0 flex-col items-center gap-1">
            <div
              className={`flex items-center justify-center rounded-lg border border-black/10 bg-white p-1 ${
                compact ? 'h-[68px] w-[68px]' : 'h-[84px] w-[84px]'
              }`}
            >
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt="Badge QR"
                  className="h-full w-full object-contain"
                />
              ) : (
                <div className="h-full w-full bg-black/5" />
              )}
            </div>
            <span className="font-mono text-[11px] font-bold tracking-wider text-[#111827]">
              {v.passCode}
            </span>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 border-t border-dashed border-black/15 pt-1.5 text-[10px] text-[#4B5563]">
          <span className="truncate">{v.receptionLocation || '访客接待处'}</span>
          <span className="shrink-0 font-mono tabular-nums">{validRange}</span>
        </div>
      </div>
    )
  }

  return (
    <>
      <Modal
        open={open}
        onOpenChange={onOpenChange}
        title={t('badgeModalTitle')}
        description={t('badgeModalDesc')}
        maxWidthClassName="max-w-3xl"
        footer={
          <div className="flex w-full items-center justify-between gap-2">
            <span className="text-xs text-[var(--text-3)] tabular-nums">
              {t('badgeTotalCount')} {activePeople.length} {t('badgeUnit')}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)]"
              >
                {t('close')}
              </button>
              <button
                type="button"
                disabled={!v || activePeople.length === 0}
                onClick={handlePrint}
                className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white vs-hover-primary disabled:opacity-50"
              >
                <Printer className="h-3.5 w-3.5 shrink-0" />
                <span>{t('badgePrintBtn')}</span>
              </button>
            </div>
          </div>
        }
      >
        {v ? (
          <div className="space-y-4">
            {/* 打印排版切换分段器：严格同心圆角 */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="inline-flex w-full sm:w-auto items-center rounded-[12px] bg-[var(--fill)] p-0.5 select-none">
                {(
                  [
                    ['thermal-60x40', t('badgeModeThermal60')],
                    ['thermal-80x50', t('badgeModeThermal80')],
                    ['a4-4up', t('badgeModeA4')],
                  ] as const
                ).map(([k, label]) => {
                  const active = mode === k
                  return (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setMode(k)}
                      className={`inline-flex h-[28px] flex-1 sm:flex-none items-center justify-center rounded-[10px] px-3 text-xs font-medium leading-none transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-[var(--segment)] text-[var(--text)]'
                          : 'text-[var(--text-2)] hover:text-[var(--text)]'
                      }`}
                      style={
                        active ? { boxShadow: 'var(--segment-shadow)' } : undefined
                      }
                    >
                      {label}
                    </button>
                  )
                })}
              </div>

              {people.length > 1 ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <Users className="h-3.5 w-3.5 text-[var(--text-3)]" />
                  {people.map((p) => {
                    const checked = selectedKeys.includes(p.key)
                    return (
                      <button
                        key={p.key}
                        type="button"
                        onClick={() => togglePerson(p.key)}
                        className={`inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-xs font-medium transition-colors ${
                          checked
                            ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                            : 'bg-[var(--fill)] text-[var(--text-3)]'
                        }`}
                      >
                        {checked ? <Check className="h-3 w-3 shrink-0" /> : null}
                        <span>{p.name}</span>
                      </button>
                    )
                  })}
                </div>
              ) : null}
            </div>

            {/* 预览舞台 */}
            <div className="rounded-2xl bg-[var(--block-2)] p-4 sm:p-5">
              {mode === 'a4-4up' ? (
                <div className="mx-auto max-w-[640px] rounded-xl bg-white p-4 shadow-sm">
                  <div className="mb-2.5 flex items-center justify-between text-[11px] text-[#6B7280]">
                    <span>A4 四联批量打印预览（2 × 2）</span>
                    <span className="tabular-nums">
                      {activePeople.length} / 4
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {activePeople.map((p) => renderBadgeCard(p, true))}
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-3">
                  <div className="text-[11px] text-[var(--text-3)]">
                    {mode === 'thermal-60x40'
                      ? '热敏标签纸预览（60mm × 40mm）'
                      : '热敏标签纸预览（80mm × 50mm）'}
                  </div>
                  <div
                    className={`w-full space-y-3 ${
                      mode === 'thermal-60x40'
                        ? 'max-w-[300px]'
                        : 'max-w-[380px]'
                    }`}
                  >
                    {activePeople.map((p) =>
                      renderBadgeCard(p, mode === 'thermal-60x40'),
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : null}
      </Modal>

      {/* 专属打印出口（仅在 @media print 显示，隔离宿主与抽屉样式） */}
      {open && v && typeof document !== 'undefined'
        ? createPortal(
            <div
              id="vs-print-root"
              data-print-mode={mode}
              className="hidden print:block"
            >
              {mode === 'a4-4up' ? (
                <div className="vs-print-a4-grid">
                  {activePeople.map((p) => (
                    <div key={p.key} className="vs-print-a4-cell">
                      {renderBadgeCard(p, false)}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="vs-print-thermal-stack">
                  {activePeople.map((p) => (
                    <div
                      key={p.key}
                      className={`vs-print-thermal-page ${
                        mode === 'thermal-60x40' ? 'is-60x40' : 'is-80x50'
                      }`}
                    >
                      {renderBadgeCard(p, mode === 'thermal-60x40')}
                    </div>
                  ))}
                </div>
              )}
            </div>,
            document.body,
          )
        : null}
    </>
  )
}
