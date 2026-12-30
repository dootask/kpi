import { useEffect, useState } from 'react'
import { CheckCircle2, Globe, Loader2, ShieldAlert } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { Channel, PreflightResult, Source } from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

export function SourceDrawer({
  open,
  onOpenChange,
  editing,
  channels,
  defaultChannelId,
  onSaved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  editing: Source | null
  channels: Channel[]
  defaultChannelId?: string
  onSaved: () => void
}) {
  const { t, locale } = useI18n()
  const displayEditing = useFrozenSnapshot(editing, open)

  const [channelId, setChannelId] = useState('')
  const [scope, setScope] = useState<'public_team' | 'private_personal'>('public_team')
  const [feedUrl, setFeedUrl] = useState('')
  const [title, setTitle] = useState('')
  const [siteUrl, setSiteUrl] = useState('')
  const [feedType, setFeedType] = useState<'rss' | 'atom' | 'json'>('rss')
  const [language, setLanguage] = useState('zh')
  const [tagsText, setTagsText] = useState('')
  const [pollMin, setPollMin] = useState('30')
  const [preflighting, setPreflighting] = useState(false)
  const [preflight, setPreflight] = useState<PreflightResult | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    setPreflight(null)
    if (editing) {
      setChannelId(editing.channel_id)
      setScope(editing.scope)
      setFeedUrl(editing.feed_url)
      setTitle(editing.title)
      setSiteUrl(editing.site_url)
      setFeedType(editing.feed_type)
      setLanguage(editing.language || 'zh')
      setTagsText((editing.tags || []).join(', '))
      setPollMin(String(editing.poll_interval_min || 30))
    } else {
      const ch =
        channels.find((c) => c.id === defaultChannelId) ?? channels[0] ?? null
      setChannelId(ch?.id ?? '')
      setScope(ch?.visibility === 'personal' ? 'private_personal' : 'public_team')
      setFeedUrl('')
      setTitle('')
      setSiteUrl('')
      setFeedType('rss')
      setLanguage('zh')
      setTagsText('')
      setPollMin('30')
    }
  }, [open, editing, channels, defaultChannelId])

  const selectedCh = channels.find((c) => c.id === channelId)
  const isPersonalCh = selectedCh?.visibility === 'personal'

  const runPreflight = async () => {
    if (!feedUrl.trim()) {
      void showToast('warning', locale === 'zh' ? '请先输入订阅地址' : 'Enter feed URL first')
      return
    }
    setPreflighting(true)
    try {
      const res = await api.preflightSource(feedUrl.trim())
      setPreflight(res)
      if (res.valid) {
        if (!title.trim() && res.title) setTitle(res.title)
        if (!siteUrl.trim() && res.site_url) setSiteUrl(res.site_url)
        if (res.feed_type === 'rss' || res.feed_type === 'atom' || res.feed_type === 'json') {
          setFeedType(res.feed_type)
        }
        if (res.language) setLanguage(res.language)
        void showToast('success', t('preflightSuccess', { n: res.item_count }))
      } else {
        void showToast('error', res.error || 'Preflight failed')
      }
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Preflight failed')
    } finally {
      setPreflighting(false)
    }
  }

  const handleSave = async () => {
    if (!channelId || !feedUrl.trim()) {
      void showToast('warning', locale === 'zh' ? '请选择频道并填写订阅地址' : 'Channel and feed URL are required')
      return
    }
    setSaving(true)
    try {
      const tags = tagsText
        .split(/[,，\n]/)
        .map((s) => s.trim())
        .filter(Boolean)
      const payload = {
        channel_id: channelId,
        scope: isPersonalCh ? 'private_personal' : scope,
        title: title.trim(),
        feed_url: feedUrl.trim(),
        site_url: siteUrl.trim(),
        feed_type: feedType,
        language,
        tags,
        poll_interval_min: Number(pollMin) || 30,
      }
      if (editing) {
        await api.updateSource(editing.id, payload)
        void showToast('success', locale === 'zh' ? '订阅源已更新' : 'Feed source updated')
      } else {
        await api.createSource(payload)
        void showToast('success', locale === 'zh' ? '订阅源已添加' : 'Feed source added')
      }
      onOpenChange(false)
      onSaved()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Save failed')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={
        displayEditing
          ? locale === 'zh'
            ? '编辑订阅源'
            : 'Edit Feed Source'
          : t('addSource')
      }
      description={
        locale === 'zh'
          ? '仅支持公共 HTTP(S) 标准 RSS / Atom / JSON Feed，自动执行 SSRF 安全校验'
          : 'Public HTTP(S) RSS / Atom / JSON Feeds with automatic SSRF protection'
      }
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg bg-[var(--fill)] px-3.5 text-xs font-medium text-[var(--text-2)] fd-hover-fill"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white fd-hover-primary disabled:opacity-50"
          >
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{saving ? t('saving') : t('save')}</span>
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {locale === 'zh' ? '订阅源地址 (RSS / Atom / JSON Feed) *' : 'Feed URL *'}
          </label>
          <div className="flex items-center gap-2">
            <input
              type="url"
              value={feedUrl}
              onChange={(e) => setFeedUrl(e.target.value)}
              placeholder="https://example.org/feed.xml"
              className="fd-input flex-1"
            />
            <button
              type="button"
              disabled={preflighting}
              onClick={() => void runPreflight()}
              className="inline-flex h-10 md:h-8 shrink-0 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] fd-hover-fill disabled:opacity-50"
            >
              {preflighting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Globe className="h-3.5 w-3.5" />
              )}
              <span>{t('preflight')}</span>
            </button>
          </div>
        </div>

        {preflight && (
          <div
            className={`rounded-xl px-3.5 py-3 text-xs ${
              preflight.valid
                ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                : 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
            }`}
          >
            <div className="flex items-center gap-1.5 font-medium">
              {preflight.valid ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              ) : (
                <ShieldAlert className="h-4 w-4 shrink-0" />
              )}
              <span>
                {preflight.valid
                  ? t('preflightSuccess', { n: preflight.item_count })
                  : preflight.error}
              </span>
            </div>
            {preflight.valid && preflight.sample_items.length > 0 && (
              <ul className="mt-2 space-y-1 text-[var(--text-2)]">
                {preflight.sample_items.slice(0, 3).map((it, idx) => (
                  <li key={idx} className="truncate">
                    · {it.title}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '所属频道 *' : 'Channel *'}
            </label>
            <AppSelect
              value={channelId}
              onValueChange={(val) => {
                setChannelId(val)
                const ch = channels.find((c) => c.id === val)
                if (ch?.visibility === 'personal') setScope('private_personal')
              }}
              options={channels.map((c) => ({
                value: c.id,
                label:
                  c.visibility === 'personal'
                    ? `${c.name} (${t('privateSourceBadge')})`
                    : c.name,
              }))}
              placeholder={locale === 'zh' ? '选择频道' : 'Select channel'}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '可见范围' : 'Scope'}
            </label>
            <AppSelect
              value={isPersonalCh ? 'private_personal' : scope}
              disabled={isPersonalCh || Boolean(displayEditing)}
              onValueChange={(v) => setScope(v as 'public_team' | 'private_personal')}
              options={[
                {
                  value: 'public_team',
                  label: locale === 'zh' ? '团队公共源' : 'Team Public Feed',
                },
                {
                  value: 'private_personal',
                  label: locale === 'zh' ? '个人私有源（仅本人可见）' : 'Personal Private Feed',
                },
              ]}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '源名称' : 'Title'}
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={locale === 'zh' ? '例如：Cloud Native Weekly' : 'e.g. Cloud Native Weekly'}
              className="fd-input"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '源站首页' : 'Site URL'}
            </label>
            <input
              type="url"
              value={siteUrl}
              onChange={(e) => setSiteUrl(e.target.value)}
              placeholder="https://example.org"
              className="fd-input"
            />
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '协议格式' : 'Format'}
            </label>
            <AppSelect
              value={feedType}
              onValueChange={(v) => setFeedType(v as 'rss' | 'atom' | 'json')}
              options={[
                { value: 'rss', label: 'RSS 2.0' },
                { value: 'atom', label: 'Atom 1.0' },
                { value: 'json', label: 'JSON Feed' },
              ]}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '语言' : 'Language'}
            </label>
            <AppSelect
              value={language}
              onValueChange={setLanguage}
              options={[
                { value: 'zh', label: '中文 (zh)' },
                { value: 'en', label: 'English (en)' },
                { value: 'ja', label: '日本語 (ja)' },
              ]}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '更新间隔' : 'Poll Interval'}
            </label>
            <AppSelect
              value={pollMin}
              onValueChange={setPollMin}
              options={[
                { value: '15', label: '15 min' },
                { value: '30', label: '30 min' },
                { value: '60', label: '60 min' },
                { value: '180', label: '180 min' },
              ]}
            />
          </div>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {locale === 'zh' ? '来源标签（逗号分隔）' : 'Tags (comma separated)'}
          </label>
          <input
            type="text"
            value={tagsText}
            onChange={(e) => setTagsText(e.target.value)}
            placeholder={locale === 'zh' ? '云原生, 安全, 开源' : 'Cloud, Security, OSS'}
            className="fd-input"
          />
        </div>
      </div>
    </Drawer>
  )
}
