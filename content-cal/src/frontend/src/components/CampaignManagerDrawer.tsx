import { useState } from 'react'
import { CalendarRange, Flag, Pencil, Plus, Trash2 } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { CampaignStatusPill } from '@/components/ContentBadges'
import { Drawer } from '@/components/Drawer'
import { MemberPicker } from '@/components/MemberPicker'
import { createCampaign, deleteCampaign, updateCampaign } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useLocale, type DictKey } from '@/lib/i18n'
import type { CampaignRecord, CampaignStatus } from '@/lib/types'
import { formatCompactNumber } from '@/lib/utils'

const CAMPAIGN_COLORS = [
  '#2F7AE5',
  '#347D1A',
  '#E06D3B',
  '#8A63D2',
  '#3FA89A',
  '#F5A524',
  '#FF2442',
  '#0A66C2',
]

const STATUSES: Array<CampaignStatus> = ['planning', 'active', 'completed']

interface CampaignManagerDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  campaigns: Array<CampaignRecord>
  currentUser: { userid: number; nickname: string; avatar: string } | null
  onChanged: () => void
}

export function CampaignManagerDrawer({
  open,
  onOpenChange,
  campaigns,
  currentUser,
  onChanged,
}: CampaignManagerDrawerProps) {
  const { t } = useLocale()
  const [editingId, setEditingId] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [targetCount, setTargetCount] = useState('8')
  const [targetViews, setTargetViews] = useState('80000')
  const [color, setColor] = useState(CAMPAIGN_COLORS[0])
  const [status, setStatus] = useState<CampaignStatus>('active')
  const [owner, setOwner] = useState<{
    userid: number
    name: string
    avatar: string
  }>({
    userid: currentUser?.userid ?? 0,
    name: currentUser?.nickname ?? '',
    avatar: currentUser?.avatar ?? '',
  })
  const [saving, setSaving] = useState(false)

  function resetForm() {
    setEditingId(null)
    setName('')
    setDescription('')
    setStartDate('')
    setEndDate('')
    setTargetCount('8')
    setTargetViews('80000')
    setColor(CAMPAIGN_COLORS[0])
    setStatus('active')
    setOwner({
      userid: currentUser?.userid ?? 0,
      name: currentUser?.nickname ?? '',
      avatar: currentUser?.avatar ?? '',
    })
  }

  function startEdit(cmp: CampaignRecord) {
    setEditingId(cmp.id)
    setName(cmp.name)
    setDescription(cmp.description)
    setStartDate(cmp.startDate)
    setEndDate(cmp.endDate)
    setTargetCount(String(cmp.targetCount))
    setTargetViews(String(cmp.targetViews))
    setColor(cmp.color || CAMPAIGN_COLORS[0])
    setStatus(cmp.status)
    setOwner({
      userid: cmp.ownerUserid,
      name: cmp.ownerName,
      avatar: cmp.ownerAvatar,
    })
  }

  async function handleSave() {
    if (!name.trim()) return
    setSaving(true)
    const payload = {
      name: name.trim(),
      description: description.trim(),
      startDate,
      endDate,
      targetCount: Math.max(1, Number(targetCount) || 1),
      targetViews: Math.max(100, Number(targetViews) || 10000),
      color,
      ownerUserid: owner.userid,
      ownerName: owner.name,
      ownerAvatar: owner.avatar,
      status,
    }
    try {
      if (editingId) {
        await updateCampaign(editingId, payload)
      } else {
        await createCampaign(payload)
      }
      void showToast('success', t('savedSuccess'))
      resetForm()
      onChanged()
    } catch (err) {
      void showToast(
        'error',
        err instanceof Error ? err.message : 'Save failed',
      )
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete(cmp: CampaignRecord) {
    const ok = await confirmAction({
      title: t('confirmDeleteCampaignTitle'),
      content: t('confirmDeleteCampaignBody', { name: cmp.name }),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deleteCampaign(cmp.id)
      if (editingId === cmp.id) resetForm()
      void showToast('success', t('deletedSuccess'))
      onChanged()
    } catch (err) {
      void showToast(
        'error',
        err instanceof Error ? err.message : 'Delete failed',
      )
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={(next) => {
        if (!next) resetForm()
        onOpenChange(next)
      }}
      title={t('campaignManagerTitle')}
      sizeClassName="md:max-w-xl"
    >
      <div className="space-y-5">
        {/* Create / Edit Campaign Form (flat section, no card-in-card borders) */}
        <div className="space-y-3 rounded-xl bg-[var(--block-2)] p-3.5">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t('campaignNamePlaceholder')}
                className="cc-input cc-input-surface"
              />
            </div>
            <AppSelect
              value={status}
              onValueChange={(v) => setStatus(v as CampaignStatus)}
              options={STATUSES.map((s) => ({
                value: s,
                label: t(`campaignStatus_${s}` as DictKey),
              }))}
            />
          </div>

          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t('campaignDescPlaceholder')}
            className="cc-input cc-input-surface"
          />

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div className="min-w-0 space-y-1">
              <label className="block text-[11px] text-[var(--text-3)]">
                {t('campaignStartDate')}
              </label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="cc-input cc-input-surface"
              />
            </div>
            <div className="min-w-0 space-y-1">
              <label className="block text-[11px] text-[var(--text-3)]">
                {t('campaignEndDate')}
              </label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="cc-input cc-input-surface"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <div className="space-y-1">
              <label className="block text-[11px] text-[var(--text-3)]">
                {t('campaignTargetCount')}
              </label>
              <input
                type="number"
                min={1}
                value={targetCount}
                onChange={(e) => setTargetCount(e.target.value)}
                className="cc-input cc-input-surface tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-[11px] text-[var(--text-3)]">
                {t('campaignTargetViews')}
              </label>
              <input
                type="number"
                min={100}
                step={1000}
                value={targetViews}
                onChange={(e) => setTargetViews(e.target.value)}
                className="cc-input cc-input-surface tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-[11px] text-[var(--text-3)]">
                {t('fieldOwner')}
              </label>
              <MemberPicker
                userid={owner.userid}
                name={owner.name}
                avatar={owner.avatar}
                onChange={setOwner}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              {CAMPAIGN_COLORS.map((hex) => {
                const selected = color === hex
                return (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setColor(hex)}
                    aria-label={hex}
                    className={`size-5 rounded-full transition-transform ${
                      selected
                        ? 'scale-110 ring-2 ring-[var(--brand)] ring-offset-2 ring-offset-[var(--block-2)]'
                        : ''
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                )
              })}
            </div>
            <div className="flex items-center gap-2">
              {editingId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] cc-hover-fill"
                >
                  {t('cancel')}
                </button>
              )}
              <button
                type="button"
                disabled={saving || !name.trim()}
                onClick={() => void handleSave()}
                className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white transition-colors cc-hover-primary disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{editingId ? t('updateCampaign') : t('addCampaign')}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Campaign List */}
        <div className="divide-y divide-[var(--separator)]">
          {campaigns.length === 0 ? (
            <p className="py-10 text-center text-xs text-[var(--text-3)]">
              {t('campaignRetroEmpty')}
            </p>
          ) : (
            campaigns.map((cmp) => (
              <div
                key={cmp.id}
                className="flex items-start justify-between gap-3 py-3"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="size-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: cmp.color }}
                    />
                    <span className="truncate text-sm font-semibold text-[var(--text)]">
                      {cmp.name}
                    </span>
                    <CampaignStatusPill status={cmp.status} />
                  </div>
                  {cmp.description && (
                    <p className="line-clamp-2 text-xs text-[var(--text-2)]">
                      {cmp.description}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] tabular-nums text-[var(--text-3)]">
                    {(cmp.startDate || cmp.endDate) && (
                      <span className="inline-flex items-center gap-1">
                        <CalendarRange className="h-3 w-3" />
                        <span>
                          {cmp.startDate || '—'} ~ {cmp.endDate || '—'}
                        </span>
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1">
                      <Flag className="h-3 w-3" />
                      <span>
                        {cmp.targetCount} · {formatCompactNumber(cmp.targetViews)}
                      </span>
                    </span>
                    {cmp.ownerName && <span>{cmp.ownerName}</span>}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => startEdit(cmp)}
                    aria-label="Edit"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] cc-hover-fill hover:text-[var(--text)]"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(cmp)}
                    aria-label={t('delete')}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </Drawer>
  )
}
