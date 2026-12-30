import { useEffect, useState } from 'react'
import { Loader2, Printer, Send } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'
import { api } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { Channel, DigestRun } from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

export function DigestDrawer({
  open,
  onOpenChange,
  editing,
  channels,
  onSaved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  editing: DigestRun | null
  channels: Channel[]
  onSaved: () => void
}) {
  const { t, locale } = useI18n()
  const displayEditing = useFrozenSnapshot(editing, open)

  const [channelId, setChannelId] = useState('')
  const [title, setTitle] = useState('')
  const [mode, setMode] = useState<'daily' | 'weekly' | 'manual'>('daily')
  const [markdown, setMarkdown] = useState('')
  const [saving, setSaving] = useState(false)
  const [sending, setSending] = useState(false)

  useEffect(() => {
    if (!open) return
    if (editing) {
      setChannelId(editing.channel_id)
      setTitle(editing.title)
      setMode(editing.mode === 'weekly' || editing.mode === 'manual' ? editing.mode : 'daily')
      setMarkdown(editing.summary_markdown)
    } else {
      const ch = channels.find((c) => c.visibility !== 'personal') ?? channels[0]
      setChannelId(ch?.id ?? '')
      setTitle('')
      setMode('daily')
      setMarkdown('')
    }
  }, [open, editing, channels])

  const isSent = displayEditing?.status === 'sent'

  const handleSave = async () => {
    if (!channelId) return
    setSaving(true)
    try {
      if (editing) {
        await api.updateDigest(editing.id, {
          title: title.trim(),
          summary_markdown: markdown,
          target_group_id: editing.target_group_id,
          target_group_name: editing.target_group_name,
        })
        void showToast('success', locale === 'zh' ? '简报草稿已保存' : 'Digest draft saved')
      } else {
        await api.draftDigest({
          channel_id: channelId,
          title: title.trim(),
          mode,
          summary_markdown: markdown,
        })
        void showToast('success', locale === 'zh' ? '简报草稿已生成' : 'Digest draft generated')
      }
      onOpenChange(false)
      onSaved()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Save failed')
    } finally {
      setSaving(false)
    }
  }

  const handleSend = async () => {
    if (!editing) return
    const ok = await confirmAction({
      title: t('sendDigest'),
      content:
        locale === 'zh'
          ? `确认将简报「${title || editing.title}」推送至目标群（${editing.target_group_name || '频道默认群'}）？推送后不可撤回。`
          : `Send digest "${title || editing.title}" to target group? This cannot be undone.`,
      okType: 'primary',
    })
    if (!ok) return
    setSending(true)
    try {
      await api.updateDigest(editing.id, {
        title: title.trim() || editing.title,
        summary_markdown: markdown,
        target_group_id: editing.target_group_id,
        target_group_name: editing.target_group_name,
      })
      const sent = await api.sendDigest(editing.id, true)
      if (sent.status === 'sent') {
        void showToast('success', locale === 'zh' ? '简报已推送' : 'Digest sent')
      } else {
        void showToast('warning', sent.suppressed_reason || 'Suppressed')
      }
      onOpenChange(false)
      onSaved()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Send failed')
    } finally {
      setSending(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={displayEditing ? displayEditing.title : t('newDigest')}
      description={
        isSent
          ? locale === 'zh'
            ? '已推送简报（只读，可打印归档）'
            : 'Sent digest (read-only, printable)'
          : locale === 'zh'
            ? '留空正文将按聚类去重自动汇总本频道最新公开条目，可手工编辑后再推送'
            : 'Leave empty to auto-summarize deduplicated stories, then edit before sending'
      }
      sizeClassName="md:max-w-[600px]"
      footer={
        <>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] fd-hover-fill"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>{t('printDigest')}</span>
          </button>
          <div className="flex-1" />
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg bg-[var(--fill)] px-3.5 text-xs font-medium text-[var(--text-2)] fd-hover-fill"
          >
            {t('close')}
          </button>
          {!isSent && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)] fd-hover-fill disabled:opacity-50"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>{t('save')}</span>
            </button>
          )}
          {displayEditing && !isSent && (
            <button
              type="button"
              disabled={sending}
              onClick={() => void handleSend()}
              className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white fd-hover-primary disabled:opacity-50"
            >
              {sending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              <span>{t('sendDigest')}</span>
            </button>
          )}
        </>
      }
    >
      <div className="fd-print-area space-y-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 fd-no-print">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '所属频道' : 'Channel'}
            </label>
            <AppSelect
              value={channelId}
              disabled={Boolean(displayEditing)}
              onValueChange={setChannelId}
              options={channels.map((c) => ({ value: c.id, label: c.name }))}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '简报周期' : 'Mode'}
            </label>
            <AppSelect
              value={mode}
              disabled={Boolean(displayEditing)}
              onValueChange={(v) => setMode(v as 'daily' | 'weekly' | 'manual')}
              options={[
                { value: 'daily', label: locale === 'zh' ? '每日简报' : 'Daily Digest' },
                { value: 'weekly', label: locale === 'zh' ? '每周简报' : 'Weekly Digest' },
                { value: 'manual', label: locale === 'zh' ? '手工专题' : 'Manual Curated' },
              ]}
            />
          </div>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)] fd-no-print">
            {locale === 'zh' ? '简报标题' : 'Digest Title'}
          </label>
          <input
            type="text"
            disabled={isSent}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={locale === 'zh' ? '留空将按日期自动命名' : 'Auto-named by date if blank'}
            className="fd-input"
          />
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)] fd-no-print">
            {locale === 'zh' ? '人工编辑摘要正文（Markdown / 纯文本）' : 'Editable Summary'}
          </label>
          {isSent ? (
            <pre className="whitespace-pre-wrap rounded-xl bg-[var(--block-2)] p-4 font-sans text-xs leading-relaxed text-[var(--text)]">
              {markdown}
            </pre>
          ) : (
            <textarea
              value={markdown}
              onChange={(e) => setMarkdown(e.target.value)}
              rows={14}
              placeholder={
                locale === 'zh'
                  ? '留空点击「保存」将自动抓取频道内聚类去重后的最新公开条目生成草稿…'
                  : 'Leave blank to auto-generate a deduplicated summary from recent channel entries…'
              }
              className="fd-textarea font-mono text-xs leading-relaxed"
            />
          )}
        </div>
      </div>
    </Drawer>
  )
}
