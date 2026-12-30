import { useEffect, useState } from 'react'
import {
  FileText,
  Pencil,
  Plus,
  ShieldAlert,
  SlidersHorizontal,
  Tag,
  Trash2,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { CountBadge } from '@/components/ContentBadges'
import { Drawer } from '@/components/Drawer'
import {
  createChannel,
  createSensitiveWord,
  createTag,
  createTemplate,
  deleteChannel,
  deleteSensitiveWord,
  deleteTag,
  deleteTemplate,
  updateTemplate,
} from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useLocale, type DictKey } from '@/lib/i18n'
import type {
  ChannelRecord,
  ContentTemplateRecord,
  PlatformType,
  SensitiveCategory,
  SensitiveSeverity,
  SensitiveWordRecord,
  TagRecord,
  TemplateCategory,
} from '@/lib/types'

const COLOR_SWATCHES = [
  '#07C160',
  '#FF2442',
  '#FE2C55',
  '#FA9D3B',
  '#FB7299',
  '#2F7AE5',
  '#0A66C2',
  '#8A63D2',
  '#3FA89A',
  '#E06D3B',
]

const PLATFORM_TYPES: Array<PlatformType> = [
  'wechat_mp',
  'xiaohongshu',
  'douyin',
  'video_account',
  'bilibili',
  'blog',
  'global_social',
  'custom',
]

export type SettingsDrawerTab = 'channels' | 'templates' | 'compliance'

interface ChannelManagerDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  initialTab?: SettingsDrawerTab
  channels: Array<ChannelRecord>
  tags: Array<TagRecord>
  templates: Array<ContentTemplateRecord>
  sensitiveWords: Array<SensitiveWordRecord>
  onChanged: () => void
}

export function ChannelManagerDrawer({
  open,
  onOpenChange,
  initialTab = 'channels',
  channels,
  tags,
  templates,
  sensitiveWords,
  onChanged,
}: ChannelManagerDrawerProps) {
  const { t } = useLocale()
  const [tab, setTab] = useState<SettingsDrawerTab>(initialTab)

  // Channels & Tags state
  const [chName, setChName] = useState('')
  const [chPlatform, setChPlatform] = useState<PlatformType>('custom')
  const [chColor, setChColor] = useState(COLOR_SWATCHES[5])
  const [addingCh, setAddingCh] = useState(false)
  const [tagName, setTagName] = useState('')
  const [addingTag, setAddingTag] = useState(false)

  // Templates state
  const [editingTplId, setEditingTplId] = useState<string | null>(null)
  const [tplName, setTplName] = useState('')
  const [tplCategory, setTplCategory] = useState<TemplateCategory>('general')
  const [tplDesc, setTplDesc] = useState('')
  const [tplChannelId, setTplChannelId] = useState('')
  const [tplTitlePattern, setTplTitlePattern] = useState('')
  const [tplBody, setTplBody] = useState('')
  const [savingTpl, setSavingTpl] = useState(false)

  // Sensitive words state
  const [wordText, setWordText] = useState('')
  const [wordSeverity, setWordSeverity] = useState<SensitiveSeverity>('high')
  const [wordCategory, setWordCategory] = useState<SensitiveCategory>('brand')
  const [wordSuggestion, setWordSuggestion] = useState('')
  const [savingWord, setSavingWord] = useState(false)

  useEffect(() => {
    if (open) {
      setTab(initialTab)
    }
  }, [open, initialTab])

  function resetTplForm() {
    setEditingTplId(null)
    setTplName('')
    setTplCategory('general')
    setTplDesc('')
    setTplChannelId('')
    setTplTitlePattern('')
    setTplBody('')
  }

  function startEditTemplate(tpl: ContentTemplateRecord) {
    setEditingTplId(tpl.id)
    setTplName(tpl.name)
    setTplCategory(tpl.category)
    setTplDesc(tpl.description)
    setTplChannelId(tpl.defaultChannelIds[0] || '')
    setTplTitlePattern(tpl.titlePattern)
    setTplBody(tpl.bodyTemplate)
  }

  async function handleAddChannel() {
    if (!chName.trim()) return
    setAddingCh(true)
    try {
      await createChannel({
        name: chName.trim(),
        platformType: chPlatform,
        color: chColor,
      })
      setChName('')
      void showToast('success', t('savedSuccess'))
      onChanged()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Failed')
    } finally {
      setAddingCh(false)
    }
  }

  async function handleDeleteChannel(ch: ChannelRecord) {
    const ok = await confirmAction({
      title: t('confirmDeleteChannelTitle'),
      content: t('confirmDeleteChannelBody', { name: ch.name }),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deleteChannel(ch.id)
      void showToast('success', t('deletedSuccess'))
      onChanged()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Delete failed')
    }
  }

  async function handleAddTag() {
    if (!tagName.trim()) return
    setAddingTag(true)
    try {
      await createTag({ name: tagName.trim(), color: '#2F7AE5' })
      setTagName('')
      void showToast('success', t('savedSuccess'))
      onChanged()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Failed')
    } finally {
      setAddingTag(false)
    }
  }

  async function handleDeleteTag(id: string) {
    try {
      await deleteTag(id)
      onChanged()
    } catch {
      // ignore
    }
  }

  async function handleSaveTemplate() {
    if (!tplName.trim()) return
    setSavingTpl(true)
    const payload = {
      name: tplName.trim(),
      category: tplCategory,
      description: tplDesc.trim(),
      defaultChannelIds: tplChannelId ? [tplChannelId] : [],
      defaultTags: [],
      titlePattern: tplTitlePattern.trim(),
      summaryTemplate: '',
      bodyTemplate: tplBody,
    }
    try {
      if (editingTplId) {
        await updateTemplate(editingTplId, payload)
      } else {
        await createTemplate(payload)
      }
      void showToast('success', t('savedSuccess'))
      resetTplForm()
      onChanged()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Save failed')
    } finally {
      setSavingTpl(false)
    }
  }

  async function handleDeleteTemplate(tpl: ContentTemplateRecord) {
    const ok = await confirmAction({
      title: t('confirmDeleteTemplateTitle'),
      content: t('confirmDeleteTemplateBody', { name: tpl.name }),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deleteTemplate(tpl.id)
      if (editingTplId === tpl.id) resetTplForm()
      void showToast('success', t('deletedSuccess'))
      onChanged()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Delete failed')
    }
  }

  async function handleAddWord() {
    if (!wordText.trim()) return
    setSavingWord(true)
    try {
      await createSensitiveWord({
        word: wordText.trim(),
        severity: wordSeverity,
        category: wordCategory,
        suggestion: wordSuggestion.trim(),
      })
      setWordText('')
      setWordSuggestion('')
      void showToast('success', t('savedSuccess'))
      onChanged()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Save failed')
    } finally {
      setSavingWord(false)
    }
  }

  async function handleDeleteWord(w: SensitiveWordRecord) {
    const ok = await confirmAction({
      title: t('confirmDeleteWordTitle'),
      content: t('confirmDeleteWordBody', { word: w.word }),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deleteSensitiveWord(w.id)
      void showToast('success', t('deletedSuccess'))
      onChanged()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Delete failed')
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={(next) => {
        if (!next) resetTplForm()
        onOpenChange(next)
      }}
      title={t('channelsAndTags')}
      sizeClassName="md:max-w-xl"
    >
      <div className="space-y-5">
        {/* Concentric Segmented Tabs: rounded-[12px] p-0.5 + rounded-[10px] h-[28px] */}
        <div className="inline-flex w-full rounded-[12px] bg-[var(--fill)] p-0.5 select-none">
          <button
            type="button"
            onClick={() => setTab('channels')}
            className={`inline-flex h-[28px] flex-1 items-center justify-center gap-1.5 rounded-[10px] px-2 text-xs font-medium whitespace-nowrap transition-colors ${
              tab === 'channels'
                ? 'bg-[var(--segment)] text-[var(--text)]'
                : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
            style={
              tab === 'channels' ? { boxShadow: 'var(--segment-shadow)' } : undefined
            }
          >
            <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
            <span>{t('settingsTabChannels')}</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('templates')}
            className={`inline-flex h-[28px] flex-1 items-center justify-center gap-1.5 rounded-[10px] px-2 text-xs font-medium whitespace-nowrap transition-colors ${
              tab === 'templates'
                ? 'bg-[var(--segment)] text-[var(--text)]'
                : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
            style={
              tab === 'templates'
                ? { boxShadow: 'var(--segment-shadow)' }
                : undefined
            }
          >
            <FileText className="h-3.5 w-3.5 shrink-0" />
            <span>{t('settingsTabTemplates')}</span>
            <CountBadge count={templates.length} />
          </button>
          <button
            type="button"
            onClick={() => setTab('compliance')}
            className={`inline-flex h-[28px] flex-1 items-center justify-center gap-1.5 rounded-[10px] px-2 text-xs font-medium whitespace-nowrap transition-colors ${
              tab === 'compliance'
                ? 'bg-[var(--segment)] text-[var(--text)]'
                : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
            style={
              tab === 'compliance'
                ? { boxShadow: 'var(--segment-shadow)' }
                : undefined
            }
          >
            <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
            <span>{t('settingsTabCompliance')}</span>
            <CountBadge count={sensitiveWords.length} />
          </button>
        </div>

        {/* TAB 1: CHANNELS & TAGS */}
        {tab === 'channels' && (
          <div className="space-y-6">
            <section className="space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-3)]">
                {t('channelSection')}
              </h3>

              <div className="space-y-2.5 rounded-xl bg-[var(--block-2)] p-3">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    value={chName}
                    onChange={(e) => setChName(e.target.value)}
                    placeholder={t('channelNamePlaceholder')}
                    className="cc-input cc-input-surface"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        void handleAddChannel()
                      }
                    }}
                  />
                  <AppSelect
                    value={chPlatform}
                    onValueChange={(v) => setChPlatform(v as PlatformType)}
                    options={PLATFORM_TYPES.map((p) => ({
                      value: p,
                      label: t(`platform_${p}` as DictKey),
                    }))}
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {COLOR_SWATCHES.map((hex) => {
                      const selected = chColor === hex
                      return (
                        <button
                          key={hex}
                          type="button"
                          onClick={() => setChColor(hex)}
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
                  <button
                    type="button"
                    disabled={addingCh || !chName.trim()}
                    onClick={() => void handleAddChannel()}
                    className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white transition-colors cc-hover-primary disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{t('addChannel')}</span>
                  </button>
                </div>
              </div>

              <div className="divide-y divide-[var(--separator)]">
                {channels.map((ch) => (
                  <div
                    key={ch.id}
                    className="flex items-center justify-between gap-2 py-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        className="size-3 shrink-0 rounded-full"
                        style={{ backgroundColor: ch.color }}
                      />
                      <span className="truncate text-sm font-medium text-[var(--text)]">
                        {ch.name}
                      </span>
                      <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] text-[var(--text-3)]">
                        {t(`platform_${ch.platformType}` as DictKey)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDeleteChannel(ch)}
                      aria-label={t('delete')}
                      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--text-3)] transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </section>

            <section className="space-y-3 border-t border-[var(--separator)] pt-5">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-3)]">
                {t('tagSection')}
              </h3>

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={tagName}
                  onChange={(e) => setTagName(e.target.value)}
                  placeholder={t('tagNamePlaceholder')}
                  className="cc-input flex-1"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      void handleAddTag()
                    }
                  }}
                />
                <button
                  type="button"
                  disabled={addingTag || !tagName.trim()}
                  onClick={() => void handleAddTag()}
                  className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white transition-colors cc-hover-primary disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{t('addTag')}</span>
                </button>
              </div>

              <div className="flex flex-wrap gap-2">
                {tags.map((tg) => (
                  <span
                    key={tg.id}
                    className="inline-flex h-7 items-center gap-1.5 rounded-full bg-[var(--fill)] pl-2.5 pr-1.5 text-xs font-medium text-[var(--text)]"
                  >
                    <Tag className="h-3 w-3 text-[var(--text-3)]" />
                    <span>{tg.name}</span>
                    <button
                      type="button"
                      onClick={() => void handleDeleteTag(tg.id)}
                      aria-label={t('delete')}
                      className="inline-flex h-4 w-4 items-center justify-center rounded-full text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            </section>
          </div>
        )}

        {/* TAB 2: CONTENT TEMPLATES */}
        {tab === 'templates' && (
          <div className="space-y-4">
            <div className="space-y-2.5 rounded-xl bg-[var(--block-2)] p-3.5">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input
                  type="text"
                  value={tplName}
                  onChange={(e) => setTplName(e.target.value)}
                  placeholder={t('templateNamePlaceholder')}
                  className="cc-input cc-input-surface"
                />
                <AppSelect
                  value={tplChannelId}
                  onValueChange={setTplChannelId}
                  placeholder={t('allChannels')}
                  options={[
                    { value: '', label: t('allChannels') },
                    ...channels.map((c) => ({ value: c.id, label: c.name })),
                  ]}
                />
              </div>
              <input
                type="text"
                value={tplDesc}
                onChange={(e) => setTplDesc(e.target.value)}
                placeholder={t('templateDescPlaceholder')}
                className="cc-input cc-input-surface"
              />
              <input
                type="text"
                value={tplTitlePattern}
                onChange={(e) => setTplTitlePattern(e.target.value)}
                placeholder={t('templateTitlePatternPlaceholder')}
                className="cc-input cc-input-surface"
              />
              <textarea
                rows={4}
                value={tplBody}
                onChange={(e) => setTplBody(e.target.value)}
                placeholder={t('templateBodyPlaceholder')}
                className="cc-textarea !bg-[var(--block)]"
              />
              <div className="flex items-center justify-end gap-2">
                {editingTplId && (
                  <button
                    type="button"
                    onClick={resetTplForm}
                    className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] cc-hover-fill"
                  >
                    {t('cancel')}
                  </button>
                )}
                <button
                  type="button"
                  disabled={savingTpl || !tplName.trim()}
                  onClick={() => void handleSaveTemplate()}
                  className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white transition-colors cc-hover-primary disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{editingTplId ? t('updateTemplate') : t('addTemplate')}</span>
                </button>
              </div>
            </div>

            <div className="divide-y divide-[var(--separator)]">
              {templates.map((tpl) => (
                <div
                  key={tpl.id}
                  className="flex items-start justify-between gap-3 py-3"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-medium text-[var(--text)]">
                        {tpl.name}
                      </span>
                      <span
                        className={`inline-flex h-[18px] items-center rounded-full px-1.5 text-[10px] font-medium ${
                          tpl.isBuiltin
                            ? 'bg-[var(--info-soft)] text-[var(--info-text)]'
                            : 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                        }`}
                      >
                        {tpl.isBuiltin ? t('builtinTag') : t('customTag')}
                      </span>
                    </div>
                    {tpl.description && (
                      <p className="text-xs text-[var(--text-2)]">
                        {tpl.description}
                      </p>
                    )}
                    <p className="line-clamp-2 text-[11px] text-[var(--text-3)]">
                      {tpl.bodyTemplate}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => startEditTemplate(tpl)}
                      aria-label="Edit"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] cc-hover-fill hover:text-[var(--text)]"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteTemplate(tpl)}
                      aria-label={t('delete')}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 3: SENSITIVE WORDS LIBRARY */}
        {tab === 'compliance' && (
          <div className="space-y-4">
            <div className="space-y-2.5 rounded-xl bg-[var(--block-2)] p-3.5">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input
                  type="text"
                  value={wordText}
                  onChange={(e) => setWordText(e.target.value)}
                  placeholder={t('wordInputPlaceholder')}
                  className="cc-input cc-input-surface"
                />
                <input
                  type="text"
                  value={wordSuggestion}
                  onChange={(e) => setWordSuggestion(e.target.value)}
                  placeholder={t('wordSuggestionPlaceholder')}
                  className="cc-input cc-input-surface"
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="w-32">
                  <AppSelect
                    value={wordSeverity}
                    onValueChange={(v) => setWordSeverity(v as SensitiveSeverity)}
                    options={[
                      { value: 'high', label: t('severity_high') },
                      { value: 'medium', label: t('severity_medium') },
                    ]}
                  />
                </div>
                <div className="w-36">
                  <AppSelect
                    value={wordCategory}
                    onValueChange={(v) => setWordCategory(v as SensitiveCategory)}
                    options={[
                      { value: 'brand', label: t('wordCat_brand') },
                      { value: 'advertising', label: t('wordCat_advertising') },
                      { value: 'platform', label: t('wordCat_platform') },
                    ]}
                  />
                </div>
                <button
                  type="button"
                  disabled={savingWord || !wordText.trim()}
                  onClick={() => void handleAddWord()}
                  className="ml-auto inline-flex h-8 pointer-coarse:h-10 items-center gap-1 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white transition-colors cc-hover-primary disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{t('addSensitiveWord')}</span>
                </button>
              </div>
            </div>

            <div className="divide-y divide-[var(--separator)]">
              {sensitiveWords.map((w) => (
                <div
                  key={w.id}
                  className="flex items-center justify-between gap-2 py-2.5"
                >
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex h-5 items-center rounded-full px-2 text-[11px] font-medium ${
                        w.severity === 'high'
                          ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                          : 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                      }`}
                    >
                      {w.severity === 'high'
                        ? t('severity_high')
                        : t('severity_medium')}
                    </span>
                    <span className="text-sm font-semibold text-[var(--text)]">
                      {w.word}
                    </span>
                    {w.suggestion && (
                      <span className="text-xs text-[var(--primary-text)]">
                        → {w.suggestion}
                      </span>
                    )}
                    <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[10px] text-[var(--text-3)]">
                      {t(`wordCat_${w.category}` as DictKey)}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeleteWord(w)}
                    aria-label={t('delete')}
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </Drawer>
  )
}
