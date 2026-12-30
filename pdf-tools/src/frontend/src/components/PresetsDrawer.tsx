import { useEffect, useState } from 'react'
import {
  Check,
  Image as ImageIcon,
  Pencil,
  Plus,
  Trash2,
  Type,
  Upload,
  User,
  Users,
} from 'lucide-react'
import { AppSelect } from './AppSelect'
import { Drawer } from './Drawer'
import {
  api,
  type WatermarkLayout,
  type WatermarkPreset,
  type WatermarkPresetInput,
} from '@/lib/api'
import { confirmAction, notify } from '@/lib/host-bridge'
import { useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import { cn } from '@/lib/utils'

const COLOR_SWATCHES = [
  '#646A73',
  '#1F2329',
  '#2F7AE5',
  '#D12C32',
  '#347D1A',
  '#A05E00',
]

export interface PresetsDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  presets: WatermarkPreset[]
  isAdmin: boolean
  currentUserId: number | null
  hostConnected: boolean
  draftFromTool?: WatermarkPresetInput | null
  onApplyPreset: (preset: WatermarkPreset) => void
  onChanged: () => void
}

const DEFAULT_FORM: WatermarkPresetInput = {
  scope: 'personal',
  name: '',
  kind: 'text',
  textContent: '内部资料 · 严禁外传',
  imageDataUrl: '',
  fontSize: 30,
  color: '#646A73',
  opacity: 0.2,
  rotation: -30,
  layout: 'tile',
  scale: 0.25,
  tileGap: 160,
}

export function PresetsDrawer({
  open,
  onOpenChange,
  presets,
  isAdmin,
  currentUserId,
  hostConnected,
  draftFromTool,
  onApplyPreset,
  onChanged,
}: PresetsDrawerProps) {
  const { t } = useI18n()
  const [filterScope, setFilterScope] = useState<'all' | 'team' | 'personal'>(
    'all',
  )
  const [mode, setMode] = useState<'list' | 'form'>('list')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState<WatermarkPresetInput>(DEFAULT_FORM)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    if (draftFromTool) {
      setEditingId(null)
      setForm({
        ...draftFromTool,
        scope: isAdmin ? draftFromTool.scope : 'personal',
      })
      setMode('form')
    } else {
      setMode('list')
      setEditingId(null)
    }
  }, [open, draftFromTool, isAdmin])

  const displayMode = useFrozenSnapshot(mode, open) ?? 'list'

  const filtered = presets.filter((p) =>
    filterScope === 'all' ? true : p.scope === filterScope,
  )

  const canModify = (p: WatermarkPreset) => {
    if (!hostConnected) return false
    if (p.scope === 'team') return isAdmin
    return currentUserId !== null && p.ownerUserId === currentUserId
  }

  const startCreate = () => {
    setEditingId(null)
    setForm({ ...DEFAULT_FORM, scope: 'personal' })
    setMode('form')
  }

  const startEdit = (p: WatermarkPreset) => {
    setEditingId(p.id)
    setForm({
      scope: p.scope,
      name: p.name,
      kind: p.kind,
      textContent: p.textContent,
      imageDataUrl: p.imageDataUrl,
      fontSize: p.fontSize,
      color: p.color,
      opacity: p.opacity,
      rotation: p.rotation,
      layout: p.layout,
      scale: p.scale,
      tileGap: p.tileGap,
    })
    setMode('form')
  }

  const handleImagePick = (file: File | undefined) => {
    if (!file) return
    if (file.size > 360 * 1024) {
      notify.error(t('errFileTooLarge', { mb: '0.35' }))
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setForm((prev) => ({ ...prev, imageDataUrl: reader.result as string }))
      }
    }
    reader.readAsDataURL(file)
  }

  const handleSave = async () => {
    if (!form.name.trim()) {
      notify.error(t('presetsNamePlaceholder'))
      return
    }
    if (form.kind === 'text' && !form.textContent.trim()) {
      notify.error(t('wmNeedTextOrImage'))
      return
    }
    if (form.kind === 'image' && !form.imageDataUrl) {
      notify.error(t('wmNeedTextOrImage'))
      return
    }
    setSaving(true)
    try {
      if (editingId) {
        await api.updatePreset(editingId, form)
      } else {
        await api.createPreset(form)
      }
      notify.success(t('presetsSaved'))
      onChanged()
      setMode('list')
      setEditingId(null)
    } catch (err) {
      notify.error(err instanceof Error ? err.message : t('errGeneric'))
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (p: WatermarkPreset) => {
    const ok = await confirmAction({
      title: t('presetsDeleteConfirmTitle'),
      message: t('presetsDeleteConfirmMsg', { name: p.name }),
      danger: true,
      confirmText: t('delete'),
      cancelText: t('cancel'),
    })
    if (!ok) return
    try {
      await api.deletePreset(p.id)
      notify.success(t('presetsDeleted'))
      onChanged()
    } catch (err) {
      notify.error(err instanceof Error ? err.message : t('errGeneric'))
    }
  }

  const layoutOptions: Array<{ value: WatermarkLayout; label: string }> = [
    { value: 'tile', label: t('wmLayoutTile') },
    { value: 'center', label: t('wmLayoutCenter') },
    { value: 'top-left', label: t('wmLayoutTopLeft') },
    { value: 'top-center', label: t('wmLayoutTopCenter') },
    { value: 'top-right', label: t('wmLayoutTopRight') },
    { value: 'middle-left', label: t('wmLayoutMiddleLeft') },
    { value: 'middle-right', label: t('wmLayoutMiddleRight') },
    { value: 'bottom-left', label: t('wmLayoutBottomLeft') },
    { value: 'bottom-center', label: t('wmLayoutBottomCenter') },
    { value: 'bottom-right', label: t('wmLayoutBottomRight') },
  ]

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={
        displayMode === 'form'
          ? editingId
            ? t('presetsEditTitle')
            : t('presetsCreateTitle')
          : t('presetsDrawerTitle')
      }
      description={
        displayMode === 'list' ? t('presetsDrawerDesc') : undefined
      }
      footer={
        displayMode === 'form' ? (
          <>
            <button
              type="button"
              onClick={() => setMode('list')}
              className="pt-btn-secondary"
              disabled={saving}
            >
              {t('cancel')}
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="pt-btn-primary"
              disabled={saving || !hostConnected}
            >
              {saving ? t('processing') : t('save')}
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={startCreate}
            disabled={!hostConnected}
            className="pt-btn-primary"
          >
            <Plus className="h-4 w-4" />
            {t('presetsNew')}
          </button>
        )
      }
    >
      {displayMode === 'list' ? (
        <div className="space-y-4">
          <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
            {(['all', 'team', 'personal'] as const).map((sc) => (
              <button
                key={sc}
                type="button"
                onClick={() => setFilterScope(sc)}
                className={cn(
                  'h-[28px] rounded-[10px] px-3 text-xs font-medium transition-colors',
                  filterScope === sc
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)] hover:text-[var(--text)]',
                )}
                style={
                  filterScope === sc
                    ? { boxShadow: 'var(--segment-shadow)' }
                    : undefined
                }
              >
                {sc === 'all'
                  ? t('presetsTabAll')
                  : sc === 'team'
                    ? t('presetsTabTeam')
                    : t('presetsTabPersonal')}
              </button>
            ))}
          </div>

          {filtered.length === 0 ? (
            <div className="py-12 text-center text-sm text-[var(--text-3)]">
              {t('presetsEmpty')}
            </div>
          ) : (
            <div className="divide-y divide-[var(--separator)]">
              {filtered.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-3 py-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-medium text-[var(--text)]">
                        {p.name}
                      </span>
                      <span
                        className={cn(
                          'inline-flex h-5 shrink-0 items-center gap-1 rounded-full px-2 text-[11px] font-medium',
                          p.scope === 'team'
                            ? 'bg-[var(--info-soft)] text-[var(--info-text)]'
                            : 'bg-[var(--fill)] text-[var(--text-2)]',
                        )}
                      >
                        {p.scope === 'team' ? (
                          <Users className="h-3 w-3" />
                        ) : (
                          <User className="h-3 w-3" />
                        )}
                        {p.scope === 'team'
                          ? t('presetsTabTeam')
                          : t('presetsTabPersonal')}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-3)]">
                      <span className="inline-flex items-center gap-1">
                        {p.kind === 'image' ? (
                          <ImageIcon className="h-3.5 w-3.5" />
                        ) : (
                          <Type className="h-3.5 w-3.5" />
                        )}
                        {p.kind === 'image' ? t('wmKindImage') : p.textContent}
                      </span>
                      <span className="tabular-nums">
                        {Math.round(p.opacity * 100)}%
                      </span>
                      <span className="tabular-nums">{p.rotation}°</span>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        onApplyPreset(p)
                        onOpenChange(false)
                      }}
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] transition-colors hover:bg-[var(--primary-soft-hover)]"
                    >
                      <Check className="h-3.5 w-3.5" />
                      {t('apply')}
                    </button>
                    {canModify(p) && (
                      <>
                        <button
                          type="button"
                          onClick={() => startEdit(p)}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-2)] hover:bg-[var(--fill)] hover:text-[var(--text)]"
                          aria-label={t('edit')}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(p)}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--danger-text)] hover:bg-[var(--danger-soft)]"
                          aria-label={t('delete')}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('presetsName')}
            </label>
            <input
              type="text"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder={t('presetsNamePlaceholder')}
              className="pt-input"
              maxLength={60}
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('presetsScope')}
            </label>
            <AppSelect
              value={form.scope}
              onValueChange={(v) =>
                setForm({ ...form, scope: v as 'team' | 'personal' })
              }
              disabled={!isAdmin}
              options={[
                { value: 'personal', label: t('presetsScopePersonal') },
                { value: 'team', label: t('presetsScopeTeam') },
              ]}
            />
            {!isAdmin && (
              <p className="mt-1 text-xs text-[var(--text-3)]">
                {t('presetsTeamAdminOnly')}
              </p>
            )}
          </div>

          <div>
            <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
              {(['text', 'image'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setForm({ ...form, kind: k })}
                  className={cn(
                    'h-[28px] rounded-[10px] px-3 text-xs font-medium transition-colors',
                    form.kind === k
                      ? 'bg-[var(--segment)] text-[var(--text)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]',
                  )}
                  style={
                    form.kind === k
                      ? { boxShadow: 'var(--segment-shadow)' }
                      : undefined
                  }
                >
                  {k === 'text' ? t('wmKindText') : t('wmKindImage')}
                </button>
              ))}
            </div>
          </div>

          {form.kind === 'text' ? (
            <>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('wmTextLabel')}
                </label>
                <input
                  type="text"
                  value={form.textContent}
                  onChange={(e) =>
                    setForm({ ...form, textContent: e.target.value })
                  }
                  placeholder={t('wmTextPlaceholder')}
                  className="pt-input"
                  maxLength={120}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1.5 flex justify-between text-xs font-medium text-[var(--text-2)]">
                    <span>{t('wmFontSize')}</span>
                    <span className="tabular-nums">{form.fontSize} px</span>
                  </label>
                  <input
                    type="range"
                    min={12}
                    max={96}
                    value={form.fontSize}
                    onChange={(e) =>
                      setForm({ ...form, fontSize: Number(e.target.value) })
                    }
                    className="pt-range w-full"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                    {t('wmColor')}
                  </label>
                  <div className="flex items-center gap-2 pt-1">
                    {COLOR_SWATCHES.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setForm({ ...form, color: c })}
                        className={cn(
                          'h-6 w-6 rounded-full transition-transform',
                          form.color.toLowerCase() === c.toLowerCase() &&
                            'ring-2 ring-[var(--brand)] ring-offset-2 ring-offset-[var(--block)]',
                        )}
                        style={{ backgroundColor: c }}
                        aria-label={c}
                      />
                    ))}
                  </div>
                </div>
              </div>
            </>
          ) : (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('wmImageLabel')}
              </label>
              <label className="pt-btn-secondary w-full cursor-pointer justify-center">
                <Upload className="h-4 w-4" />
                {form.imageDataUrl ? t('wmImageLoaded') : t('wmUploadImage')}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => handleImagePick(e.target.files?.[0])}
                />
              </label>
              {form.imageDataUrl && (
                <div className="mt-2 flex items-center justify-center rounded-xl bg-[var(--fill)] p-3">
                  <img
                    src={form.imageDataUrl}
                    alt="Watermark stamp"
                    className="max-h-20 max-w-full object-contain"
                  />
                </div>
              )}
              <div className="mt-3">
                <label className="mb-1.5 flex justify-between text-xs font-medium text-[var(--text-2)]">
                  <span>{t('wmImageScale')}</span>
                  <span className="tabular-nums">
                    {Math.round(form.scale * 100)}%
                  </span>
                </label>
                <input
                  type="range"
                  min={8}
                  max={70}
                  value={Math.round(form.scale * 100)}
                  onChange={(e) =>
                    setForm({ ...form, scale: Number(e.target.value) / 100 })
                  }
                  className="pt-range w-full"
                />
              </div>
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('wmLayout')}
            </label>
            <AppSelect
              value={form.layout}
              onValueChange={(v) =>
                setForm({ ...form, layout: v as WatermarkLayout })
              }
              options={layoutOptions}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1.5 flex justify-between text-xs font-medium text-[var(--text-2)]">
                <span>{t('wmOpacity')}</span>
                <span className="tabular-nums">
                  {Math.round(form.opacity * 100)}%
                </span>
              </label>
              <input
                type="range"
                min={5}
                max={100}
                value={Math.round(form.opacity * 100)}
                onChange={(e) =>
                  setForm({ ...form, opacity: Number(e.target.value) / 100 })
                }
                className="pt-range w-full"
              />
            </div>
            <div>
              <label className="mb-1.5 flex justify-between text-xs font-medium text-[var(--text-2)]">
                <span>{t('wmRotation')}</span>
                <span className="tabular-nums">{form.rotation}°</span>
              </label>
              <input
                type="range"
                min={-90}
                max={90}
                value={form.rotation}
                onChange={(e) =>
                  setForm({ ...form, rotation: Number(e.target.value) })
                }
                className="pt-range w-full"
              />
            </div>
          </div>

          {form.layout === 'tile' && (
            <div>
              <label className="mb-1.5 flex justify-between text-xs font-medium text-[var(--text-2)]">
                <span>{t('wmTileGap')}</span>
                <span className="tabular-nums">{form.tileGap} pt</span>
              </label>
              <input
                type="range"
                min={80}
                max={340}
                step={10}
                value={form.tileGap}
                onChange={(e) =>
                  setForm({ ...form, tileGap: Number(e.target.value) })
                }
                className="pt-range w-full"
              />
            </div>
          )}
        </div>
      )}
    </Drawer>
  )
}
