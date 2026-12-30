import { useEffect, useState } from 'react'
import { Save } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import type { SMTPChannel, Segment, SenderIdentity, Template } from '@/lib/types'

export default function CampaignFormDrawer({
  open,
  onOpenChange,
  segments,
  senders,
  channels,
  initialTemplate,
  onCreated,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  segments: Segment[]
  senders: SenderIdentity[]
  channels: SMTPChannel[]
  initialTemplate?: Template | null
  onCreated: () => void
}) {
  const [title, setTitle] = useState('')
  const [subject, setSubject] = useState('您好，{{name|朋友}}｜青杉设计周刊新一期')
  const [previewText, setPreviewText] = useState('本期精选 3 组视觉与排版实践观察')
  const [segmentId, setSegmentId] = useState(segments[0]?.id ?? '')
  const [senderId, setSenderId] = useState(senders[0]?.id ?? '')
  const [channelId, setChannelId] = useState(channels[0]?.id ?? '')
  const [html, setHtml] = useState(
    '<h2>您好，{{name|朋友}}</h2>\n<p>欢迎阅读新一期《{{publication|青杉设计周刊}}》。</p>\n<p>如需退订，请点击 <a href="{{unsubscribe_url}}">一键退订</a>。</p>',
  )
  const [text, setText] = useState(
    '您好，{{name|朋友}}\n\n欢迎阅读新一期《{{publication|青杉设计周刊}}》。\n退订链接：{{unsubscribe_url}}',
  )
  const [trackingEnabled, setTrackingEnabled] = useState(false)
  const [trackingDisclosure, setTrackingDisclosure] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open || !initialTemplate) return
    const latest = initialTemplate.versions?.[0]
    setTitle(initialTemplate.name)
    if (initialTemplate.description) {
      setPreviewText(initialTemplate.description)
    }
    if (latest) {
      if (latest.subject) setSubject(latest.subject)
      if (latest.html) setHtml(latest.html)
      if (latest.text) setText(latest.text)
    }
  }, [open, initialTemplate])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!title.trim() || !subject.trim()) {
      void showToast('warning', '请填写活动标题和邮件主题')
      return
    }
    setBusy(true)
    try {
      await api.createCampaign({
        title: title.trim(),
        subject: subject.trim(),
        preview_text: previewText.trim(),
        segment_id: segmentId || segments[0]?.id,
        sender_identity_id: senderId || senders[0]?.id,
        smtp_channel_id: channelId || channels[0]?.id,
        html,
        text,
        tracking_enabled: trackingEnabled,
        tracking_disclosure: trackingDisclosure.trim(),
      })
      void showToast('success', '已创建活动草稿')
      setTitle('')
      onOpenChange(false)
      onCreated()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : '创建失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title="新建邮件活动草稿"
      description="支持 HTML + 纯文本双格式编辑与白名单变量回退（如 {{name|朋友}}），默认关闭像素追踪"
      sizeClassName="md:max-w-[680px]"
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-10 md:h-8 items-center rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)] nl-hover-fill"
          >
            取消
          </button>
          <button
            type="submit"
            form="nl-create-campaign-form"
            disabled={busy}
            className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white nl-hover-primary disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            <span>保存草稿</span>
          </button>
        </>
      }
    >
      <form id="nl-create-campaign-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">活动名称 *</label>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例如：夏季视觉系统观察"
              className="nl-input"
              required
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">目标分群</label>
            <AppSelect
              value={segmentId || segments[0]?.id || ''}
              onValueChange={setSegmentId}
              options={segments.map((s) => ({
                value: s.id,
                label: `${s.name} (v${s.version_no})`,
              }))}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">发件身份</label>
            <AppSelect
              value={senderId || senders[0]?.id || ''}
              onValueChange={setSenderId}
              options={senders.map((s) => ({ value: s.id, label: `${s.name} <${s.address}>` }))}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">发信通道</label>
            <AppSelect
              value={channelId || channels[0]?.id || ''}
              onValueChange={setChannelId}
              options={channels.map((c) => ({ value: c.id, label: c.name }))}
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
            邮件主题（支持变量白名单与回退，如 &#123;&#123;name|朋友&#125;&#125;）*
          </label>
          <input
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            className="nl-input"
            required
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">预览摘要文案</label>
          <input
            value={previewText}
            onChange={(e) => setPreviewText(e.target.value)}
            className="nl-input"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
            HTML 正文（自动剥离脚本、表单与不安全外链）
          </label>
          <textarea
            value={html}
            onChange={(e) => setHtml(e.target.value)}
            rows={5}
            className="nl-textarea font-mono text-xs"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
            纯文本正文（Text/Plain 双格式同步投递）
          </label>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={4}
            className="nl-textarea font-mono text-xs"
          />
        </div>

        <div className="space-y-2 border-t border-[var(--separator)] pt-3">
          <label className="flex items-start gap-2 text-xs text-[var(--text)] cursor-pointer">
            <span className="flex h-5 items-center">
              <input
                type="checkbox"
                checked={trackingEnabled}
                onChange={(e) => setTrackingEnabled(e.target.checked)}
                className="h-4 w-4 accent-[var(--brand)]"
              />
            </span>
            <span className="leading-5">
              开启可选打开/点击统计（默认关闭；开启须说明统计目的并接受机器预取误差提示）
            </span>
          </label>
          {trackingEnabled && (
            <input
              value={trackingDisclosure}
              onChange={(e) => setTrackingDisclosure(e.target.value)}
              placeholder="必填：说明统计目的、隐私授权依据及机器预取误差说明"
              className="nl-input"
            />
          )}
        </div>
      </form>
    </Drawer>
  )
}
