import { useEffect, useState } from 'react'
import { AlertTriangle, FlaskConical, Loader2, MessageSquare } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'
import { api } from '@/lib/api'
import { pickGroupSafe, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { Channel, FilterRule, RulePreviewResult } from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

export function RuleDrawer({
  open,
  onOpenChange,
  editing,
  channels,
  onSaved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  editing: FilterRule | null
  channels: Channel[]
  onSaved: () => void
}) {
  const { t, locale } = useI18n()
  const displayEditing = useFrozenSnapshot(editing, open)

  const [channelId, setChannelId] = useState('')
  const [name, setName] = useState('')
  const [enabled, setEnabled] = useState(true)
  const [priority, setPriority] = useState<'high' | 'normal'>('high')
  const [action, setAction] = useState<'push_now' | 'digest' | 'highlight' | 'ignore'>('push_now')
  const [keywordsText, setKeywordsText] = useState('')
  const [phrasesText, setPhrasesText] = useState('')
  const [excludeText, setExcludeText] = useState('')
  const [lang, setLang] = useState('all')
  const [groupId, setGroupId] = useState(0)
  const [groupName, setGroupName] = useState('')
  const [maxDaily, setMaxDaily] = useState('20')
  const [previewing, setPreviewing] = useState(false)
  const [preview, setPreview] = useState<RulePreviewResult | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    setPreview(null)
    if (editing) {
      setChannelId(editing.channel_id)
      setName(editing.name)
      setEnabled(editing.enabled)
      setPriority(editing.priority)
      setAction(editing.action)
      setKeywordsText((editing.keywords || []).join(', '))
      setPhrasesText((editing.phrases || []).join('\n'))
      setExcludeText((editing.exclude_words || []).join(', '))
      setLang(editing.languages?.[0] || 'all')
      setGroupId(editing.target_group_id || 0)
      setGroupName(editing.target_group_name || '')
      setMaxDaily(String(editing.max_daily_pushes || 20))
    } else {
      const teamCh = channels.find((c) => c.visibility !== 'personal') ?? channels[0]
      setChannelId(teamCh?.id ?? '')
      setName('')
      setEnabled(true)
      setPriority('high')
      setAction('push_now')
      setKeywordsText('')
      setPhrasesText('')
      setExcludeText('')
      setLang('all')
      setGroupId(teamCh?.target_group_id || 0)
      setGroupName(teamCh?.target_group_name || '')
      setMaxDaily('20')
    }
  }, [open, editing, channels])

  const buildPayload = () => ({
    channel_id: channelId,
    name: name.trim(),
    enabled,
    priority,
    action,
    keywords: keywordsText
      .split(/[,，\n]/)
      .map((s) => s.trim())
      .filter(Boolean),
    phrases: phrasesText
      .split(/\n/)
      .map((s) => s.trim())
      .filter(Boolean),
    exclude_words: excludeText
      .split(/[,，\n]/)
      .map((s) => s.trim())
      .filter(Boolean),
    languages: lang === 'all' ? [] : [lang],
    target_group_id: groupId,
    target_group_name: groupName,
    max_daily_pushes: Number(maxDaily) || 20,
  })

  const runDryRun = async () => {
    setPreviewing(true)
    try {
      const res = await api.previewRule(buildPayload())
      setPreview(res)
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Preview failed')
    } finally {
      setPreviewing(false)
    }
  }

  const pickGroup = async () => {
    const res = await pickGroupSafe({
      selected: groupId ? [groupId] : [],
      title: locale === 'zh' ? '选择告警推送群' : 'Select Alert Group',
    })
    if (res.status === 'picked') {
      setGroupId(res.group?.id ?? 0)
      setGroupName(res.group?.name ?? '')
    } else if (res.status === 'standalone') {
      void showToast('info', t('standaloneBanner'))
    }
  }

  const handleSave = async () => {
    if (!channelId || !name.trim()) {
      void showToast('warning', locale === 'zh' ? '请填写规则名称与频道' : 'Name and channel required')
      return
    }
    setSaving(true)
    try {
      if (editing) {
        await api.updateRule(editing.id, buildPayload())
        void showToast('success', locale === 'zh' ? '规则已更新' : 'Rule updated')
      } else {
        await api.createRule(buildPayload())
        void showToast('success', locale === 'zh' ? '规则已创建' : 'Rule created')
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
            ? '编辑规则与试跑'
            : 'Edit Rule & Dry-Run'
          : t('newRule')
      }
      sizeClassName="md:max-w-[580px]"
      footer={
        <>
          <button
            type="button"
            disabled={previewing}
            onClick={() => void runDryRun()}
            className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] fd-hover-fill disabled:opacity-50"
          >
            {previewing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FlaskConical className="h-3.5 w-3.5" />
            )}
            <span>{t('ruleDryRun')}</span>
          </button>
          <div className="flex-1" />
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
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '规则名称 *' : 'Rule Name *'}
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={locale === 'zh' ? '例如：高危 CVE 即时预警' : 'e.g. Critical CVE Alert'}
              className="fd-input"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '适用频道' : 'Channel'}
            </label>
            <AppSelect
              value={channelId}
              onValueChange={setChannelId}
              options={channels.map((c) => ({ value: c.id, label: c.name }))}
            />
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '触发动作' : 'Action'}
            </label>
            <AppSelect
              value={action}
              onValueChange={(v) => setAction(v as typeof action)}
              options={[
                { value: 'push_now', label: locale === 'zh' ? '高优即时群推' : 'Instant Push' },
                { value: 'digest', label: locale === 'zh' ? '纳入日报/周报' : 'Digest' },
                { value: 'highlight', label: locale === 'zh' ? '标记高优研判' : 'Highlight' },
                { value: 'ignore', label: locale === 'zh' ? '自动忽略降噪' : 'Auto Ignore' },
              ]}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '优先级' : 'Priority'}
            </label>
            <AppSelect
              value={priority}
              onValueChange={(v) => setPriority(v as 'high' | 'normal')}
              options={[
                { value: 'high', label: t('priorityHigh') },
                { value: 'normal', label: t('priorityNormal') },
              ]}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '语言限定' : 'Language'}
            </label>
            <AppSelect
              value={lang}
              onValueChange={setLang}
              options={[
                { value: 'all', label: locale === 'zh' ? '全部语言' : 'Any' },
                { value: 'zh', label: '中文 (zh)' },
                { value: 'en', label: 'English (en)' },
              ]}
            />
          </div>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {locale === 'zh' ? '命中关键词（任意命中，逗号分隔）' : 'Keywords (match any, comma separated)'}
          </label>
          <input
            type="text"
            value={keywordsText}
            onChange={(e) => setKeywordsText(e.target.value)}
            placeholder="CVE, Kubernetes, WebAssembly, 漏洞"
            className="fd-input"
          />
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '精确短语（每行一条，全部满足）' : 'Exact Phrases (one per line)'}
            </label>
            <textarea
              value={phrasesText}
              onChange={(e) => setPhrasesText(e.target.value)}
              rows={2}
              className="fd-textarea"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '排除词（命中任一即跳过）' : 'Exclude Words (comma separated)'}
            </label>
            <textarea
              value={excludeText}
              onChange={(e) => setExcludeText(e.target.value)}
              rows={2}
              placeholder={locale === 'zh' ? '广告, 演练, 软文' : 'sponsored, ad, drill'}
              className="fd-textarea"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '目标推送群' : 'Target Group'}
            </label>
            <button
              type="button"
              onClick={() => void pickGroup()}
              className="inline-flex h-10 md:h-8 w-full items-center gap-2 rounded-[10px] md:rounded-lg bg-[var(--fill)] px-3 text-xs text-[var(--text)] fd-hover-fill"
            >
              <MessageSquare className="h-4 w-4 shrink-0 text-[var(--text-3)]" />
              <span className="min-w-0 flex-1 truncate text-left">
                {groupName || (locale === 'zh' ? '沿用频道默认群' : 'Use channel default group')}
              </span>
            </button>
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '每群每日推送上限' : 'Max Daily Pushes'}
            </label>
            <input
              type="number"
              min={1}
              max={200}
              value={maxDaily}
              onChange={(e) => setMaxDaily(e.target.value)}
              className="fd-input tabular-nums"
            />
          </div>
        </div>

        <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--text-2)]">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
            className="h-4 w-4 accent-[var(--brand)]"
          />
          <span>{locale === 'zh' ? '启用此规则' : 'Enable this rule'}</span>
        </label>

        {preview && (
          <div className="space-y-2 border-t border-[var(--separator)] pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[var(--text)]">
                {locale === 'zh' ? '历史试跑结果' : 'Historical Dry-Run Result'}
              </span>
              <span className="tabular-nums text-[var(--text-2)]">
                {preview.matched_count} / {preview.total_scanned} ({preview.hit_rate_percent}%)
              </span>
            </div>
            {preview.false_positive_hint && (
              <div className="flex items-start gap-2 rounded-xl bg-[var(--warning-soft)] px-3 py-2 text-xs text-[var(--warning-text)]">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{preview.false_positive_hint}</span>
              </div>
            )}
            {preview.matches.length === 0 ? (
              <p className="text-xs text-[var(--text-3)]">
                {locale === 'zh' ? '历史样本中无命中条目' : 'No matching entries in recent history'}
              </p>
            ) : (
              <div className="max-h-52 divide-y divide-[var(--separator)] overflow-y-auto rounded-xl bg-[var(--block-2)]">
                {preview.matches.slice(0, 12).map((m) => (
                  <div key={m.entry_id} className="px-3 py-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium text-[var(--text)]">{m.title}</span>
                      {m.potential_noise && (
                        <span className="shrink-0 rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[10px] text-[var(--warning-text)]">
                          {locale === 'zh' ? '疑似误命中' : 'Possible noise'}
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 flex flex-wrap gap-1.5 text-[11px] text-[var(--text-3)]">
                      <span>{m.source_title}</span>
                      <span>·</span>
                      <span>{m.matched_terms.join(', ')}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </Drawer>
  )
}
