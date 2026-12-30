import { useState, type Dispatch, type FormEvent, type SetStateAction } from 'react'
import { SlidersHorizontal, Trash2 } from 'lucide-react'
import { announcementsApi } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { AuthUser, Category, PluginSettings } from '@/lib/types'

const CATEGORY_COLORS = [
  '#84c56a',
  '#2f7ae5',
  '#f5a524',
  '#f04a4a',
  '#7c5dfa',
  '#14b8a6',
]

interface SettingsPanelProps {
  user: AuthUser | null
  categories: Array<Category>
  onCategoriesChange: Dispatch<SetStateAction<Array<Category>>>
  settings: PluginSettings
  onSettingsChange: Dispatch<SetStateAction<PluginSettings>>
}

export function SettingsPanel({
  user,
  categories,
  onCategoriesChange,
  settings,
  onSettingsChange,
}: SettingsPanelProps) {
  const { t } = useI18n()
  const [newCatName, setNewCatName] = useState('')
  const [newCatColor, setNewCatColor] = useState(CATEGORY_COLORS[0])
  const [savingSettings, setSavingSettings] = useState(false)

  const handleCreateCategory = async (e: FormEvent) => {
    e.preventDefault()
    if (!newCatName.trim()) return
    try {
      const res = await announcementsApi.createCategory({
        name: newCatName.trim(),
        color: newCatColor,
      })
      onCategoriesChange((prev) => [...prev, res.category])
      setNewCatName('')
      await showToast('success', '分类已新增')
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  const handleDeleteCategory = async (cat: Category) => {
    const ok = await confirmAction({
      title: `删除分类「${cat.name}」`,
      content: '删除后该分类下的公告将自动归入默认分类，是否继续？',
      okType: 'danger',
    })
    if (!ok) return
    try {
      await announcementsApi.deleteCategory(cat.id)
      onCategoriesChange((prev) => prev.filter((c) => c.id !== cat.id))
      await showToast('success', '分类已删除')
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault()
    setSavingSettings(true)
    try {
      const res = await announcementsApi.updateSettings(settings)
      onSettingsChange(res.settings)
      await showToast('success', '设置已保存')
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSavingSettings(false)
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {/* Categories management */}
      <section className="rounded-2xl bg-[var(--block)] p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">{t.categoriesTitle}</h2>
          {!user?.isAdmin && (
            <span className="text-xs text-[var(--text-3)]">
              {t.adminOnlyHint}
            </span>
          )}
        </div>

        {user?.isAdmin && (
          <form
            onSubmit={handleCreateCategory}
            className="flex flex-wrap items-center gap-2"
          >
            <input
              value={newCatName}
              onChange={(e) => setNewCatName(e.target.value)}
              placeholder={t.categoryNamePlaceholder}
              maxLength={40}
              className="ann-input flex-1 min-w-[140px]"
            />
            <div className="flex items-center gap-2">
              {CATEGORY_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setNewCatColor(c)}
                  className={`w-6 h-6 rounded-full transition-transform ${
                    newCatColor === c
                      ? 'scale-110 ring-2 ring-offset-2 ring-offset-[var(--block)] ring-[var(--text-3)]'
                      : ''
                  }`}
                  style={{ backgroundColor: c }}
                  aria-label={c}
                />
              ))}
            </div>
            <button
              type="submit"
              disabled={!newCatName.trim()}
              className="h-10 md:h-8 px-4 rounded-lg bg-[var(--brand)] text-white text-sm md:text-[13px] font-medium ann-hover-primary disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {t.addCategory}
            </button>
          </form>
        )}

        <div className="divide-y divide-[var(--separator)]">
          {categories.map((cat) => (
            <div
              key={cat.id}
              className="py-2.5 flex items-center justify-between gap-2 text-sm"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className="w-3 h-3 rounded-full shrink-0"
                  style={{ backgroundColor: cat.color }}
                />
                <span className="font-medium truncate">{cat.name}</span>
              </div>
              {user?.isAdmin && categories.length > 1 && (
                <button
                  type="button"
                  onClick={() => handleDeleteCategory(cat)}
                  className="p-1.5 rounded-lg text-[var(--danger-text)] ann-hover-fill"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Global settings */}
      <section className="rounded-2xl bg-[var(--block)] p-5 space-y-4">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="w-4 h-4 text-[var(--primary-text)]" />
          <h2 className="text-sm font-semibold">{t.settingsTitle}</h2>
        </div>

        <form onSubmit={handleSaveSettings} className="space-y-4">
          <div>
            <label className="block text-xs text-[var(--text-2)] mb-1.5">
              {t.nudgeCooldownLabel}
            </label>
            <input
              type="number"
              min={1}
              max={1440}
              disabled={!user?.isAdmin}
              value={settings.nudgeCooldownMinutes}
              onChange={(e) =>
                onSettingsChange((prev) => ({
                  ...prev,
                  nudgeCooldownMinutes: Math.max(
                    1,
                    Number.parseInt(e.target.value || '30', 10) || 30,
                  ),
                }))
              }
              className="ann-input !w-36"
            />
          </div>

          <div className="flex items-center justify-between gap-3 text-sm">
            <span>{t.defaultWatermarkLabel}</span>
            <button
              type="button"
              role="switch"
              disabled={!user?.isAdmin}
              aria-checked={settings.defaultWatermark}
              onClick={() =>
                onSettingsChange((prev) => ({
                  ...prev,
                  defaultWatermark: !prev.defaultWatermark,
                }))
              }
              className="ann-switch"
            />
          </div>

          <div className="flex items-center justify-between gap-3 text-sm">
            <span>{t.defaultCommentsLabel}</span>
            <button
              type="button"
              role="switch"
              disabled={!user?.isAdmin}
              aria-checked={settings.defaultCommentsEnabled}
              onClick={() =>
                onSettingsChange((prev) => ({
                  ...prev,
                  defaultCommentsEnabled: !prev.defaultCommentsEnabled,
                }))
              }
              className="ann-switch"
            />
          </div>

          {user?.isAdmin && (
            <button
              type="submit"
              disabled={savingSettings}
              className="h-10 md:h-8 px-4 rounded-lg bg-[var(--brand)] text-white text-sm md:text-[13px] font-medium ann-hover-primary disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {t.saveSettings}
            </button>
          )}
        </form>
      </section>
    </div>
  )
}
