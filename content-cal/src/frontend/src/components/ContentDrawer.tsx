import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  Archive,
  ArrowUpRight,
  BellRing,
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  FileText,
  GitBranch,
  Heart,
  Image as ImageIcon,
  Layers,
  Link2,
  ListTodo,
  MessageCircle,
  MessageSquare,
  Paperclip,
  RotateCcw,
  Send,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import {
  ChannelChip,
  CountBadge,
  MasterChildBadge,
  StatusPill,
} from '@/components/ContentBadges'
import { Drawer } from '@/components/Drawer'
import { MemberPicker } from '@/components/MemberPicker'
import { UserAvatar } from '@/components/UserAvatar'
import {
  checkCompliance,
  createContent,
  deleteAttachment,
  deleteContent,
  deletePublishLink,
  deriveContents,
  fetchContentDetail,
  remindContent,
  transitionContent,
  updateContent,
  uploadAttachment,
  upsertPublishLink,
  type DeriveTargetPayload,
  type SaveContentPayload,
} from '@/lib/api'
import {
  analyzeCopyLength,
  replaceSensitiveTerm,
  scanLocalCompliance,
  segmentTextBySensitiveWords,
} from '@/lib/compliance'
import {
  confirmAction,
  openHostAddTask,
  previewHostImages,
  showToast,
} from '@/lib/dootask'
import { useLocale, type DictKey } from '@/lib/i18n'
import type {
  AttachmentRecord,
  CampaignRecord,
  ChannelRecord,
  ContentPriority,
  ContentRecord,
  ContentStatus,
  ContentTemplateRecord,
  FamilyMetrics,
  ParentContentSummary,
  ReviewLogRecord,
  SensitiveWordRecord,
  TagRecord,
} from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import {
  formatBytes,
  formatCompactNumber,
  formatShortDateTime,
  formatTimestamp,
  hexToSoftBg,
} from '@/lib/utils'

interface ContentDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  content: ContentRecord | null
  initialDate?: string
  initialStatus?: ContentStatus
  channels: Array<ChannelRecord>
  tags: Array<TagRecord>
  campaigns: Array<CampaignRecord>
  templates: Array<ContentTemplateRecord>
  sensitiveWords: Array<SensitiveWordRecord>
  currentUser: { userid: number; nickname: string; avatar: string } | null
  onChanged: () => void
  onNavigateContent: (contentId: string) => void
  onOpenLibrary: (tab: 'templates' | 'compliance') => void
}

const ALL_STATUSES: Array<ContentStatus> = [
  'idea',
  'drafting',
  'review',
  'scheduled',
  'published',
  'archived',
]

const ALL_PRIORITIES: Array<ContentPriority> = [
  'low',
  'medium',
  'high',
  'urgent',
]

interface DeriveRowDraft {
  checked: boolean
  channelId: string
  titlePrefix: string
  plannedAt: string
  ownerUserid: number
  ownerName: string
  ownerAvatar: string
}

export function ContentDrawer({
  open,
  onOpenChange,
  content,
  initialDate,
  initialStatus,
  channels,
  tags,
  campaigns,
  templates,
  sensitiveWords,
  currentUser,
  onChanged,
  onNavigateContent,
  onOpenLibrary,
}: ContentDrawerProps) {
  const { t } = useLocale()
  // Strictly freeze only during exit; opening always uses current content (null for create)
  const displayContent = useFrozenSnapshot(content, open)
  const isEditing = Boolean(displayContent)

  const [tab, setTab] = useState<'detail' | 'derived' | 'reviews' | 'publish'>(
    'detail',
  )
  const [title, setTitle] = useState('')
  const [status, setStatus] = useState<ContentStatus>('idea')
  const [priority, setPriority] = useState<ContentPriority>('medium')
  const [campaignId, setCampaignId] = useState('')
  const [plannedAt, setPlannedAt] = useState('')
  const [channelIds, setChannelIds] = useState<Array<string>>([])
  const [selectedTags, setSelectedTags] = useState<Array<string>>([])
  const [summary, setSummary] = useState('')
  const [body, setBody] = useState('')
  const [writer, setWriter] = useState({ userid: 0, name: '', avatar: '' })
  const [reviewer, setReviewer] = useState({ userid: 0, name: '', avatar: '' })
  const [owner, setOwner] = useState({ userid: 0, name: '', avatar: '' })

  const [liveContent, setLiveContent] = useState<ContentRecord | null>(null)
  const [reviews, setReviews] = useState<Array<ReviewLogRecord>>([])
  const [attachments, setAttachments] = useState<Array<AttachmentRecord>>([])
  const [children, setChildren] = useState<Array<ContentRecord>>([])
  const [parentInfo, setParentInfo] = useState<ParentContentSummary | null>(
    null,
  )
  const [familyMetrics, setFamilyMetrics] = useState<FamilyMetrics | null>(null)

  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [reviewText, setReviewText] = useState('')
  const [submittingReview, setSubmittingReview] = useState(false)

  // Compliance self-check state
  const [checkingCompliance, setCheckingCompliance] = useState(false)
  const [showCompliancePreview, setShowCompliancePreview] = useState(false)

  // Multi-channel derive state
  const [deriveFormOpen, setDeriveFormOpen] = useState(false)
  const [deriveRows, setDeriveRows] = useState<Array<DeriveRowDraft>>([])
  const [deriveCopyAttachments, setDeriveCopyAttachments] = useState(true)
  const [deriving, setDeriving] = useState(false)

  // Publish link form state
  const [pubChannelId, setPubChannelId] = useState('')
  const [pubUrl, setPubUrl] = useState('')
  const [pubViews, setPubViews] = useState('0')
  const [pubLikes, setPubLikes] = useState('0')
  const [pubComments, setPubComments] = useState('0')
  const [pubShares, setPubShares] = useState('0')
  const [pubMarkPublished, setPubMarkPublished] = useState(true)
  const [savingLink, setSavingLink] = useState(false)

  const titleInputRef = useRef<HTMLInputElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const channelMap = useMemo(() => {
    const m = new Map<string, ChannelRecord>()
    for (const c of channels) m.set(c.id, c)
    return m
  }, [channels])

  // Real-time local compliance scan as user edits
  const compliance = useMemo(
    () => scanLocalCompliance(title, summary, body, sensitiveWords),
    [title, summary, body, sensitiveWords],
  )

  // Real-time multi-channel copy length & reading time analysis
  const lengthAnalysis = useMemo(
    () => analyzeCopyLength(title, body, channelIds, channels),
    [title, body, channelIds, channels],
  )

  function buildInitialDeriveRows(src: ContentRecord): Array<DeriveRowDraft> {
    const basePlanned = src.plannedAt ? src.plannedAt.slice(0, 16) : ''
    return channels.map((ch) => ({
      checked: !src.channelIds.includes(ch.id) &&
        (ch.platformType === 'xiaohongshu' || ch.platformType === 'douyin'),
      channelId: ch.id,
      titlePrefix: `【${ch.name}】`,
      plannedAt: basePlanned,
      ownerUserid: src.ownerUserid,
      ownerName: src.ownerName,
      ownerAvatar: src.ownerAvatar,
    }))
  }

  useEffect(() => {
    if (!open) return
    setTab('detail')
    setReviewText('')
    setPubUrl('')
    setPubViews('0')
    setPubLikes('0')
    setPubComments('0')
    setPubShares('0')
    setPubMarkPublished(true)
    setDeriveFormOpen(false)
    setShowCompliancePreview(false)

    if (content) {
      setLiveContent(content)
      setTitle(content.title)
      setStatus(content.status)
      setPriority(content.priority)
      setCampaignId(content.campaignId || '')
      setPlannedAt(content.plannedAt ? content.plannedAt.slice(0, 16) : '')
      setChannelIds(content.channelIds)
      setSelectedTags(content.tags)
      setSummary(content.summary)
      setBody(content.body)
      setWriter({
        userid: content.writerUserid,
        name: content.writerName,
        avatar: content.writerAvatar,
      })
      setReviewer({
        userid: content.reviewerUserid,
        name: content.reviewerName,
        avatar: content.reviewerAvatar,
      })
      setOwner({
        userid: content.ownerUserid,
        name: content.ownerName,
        avatar: content.ownerAvatar,
      })
      setPubChannelId(content.channelIds[0] || channels[0]?.id || '')
      setDeriveRows(buildInitialDeriveRows(content))

      let alive = true
      fetchContentDetail(content.id)
        .then((res) => {
          if (!alive) return
          setLiveContent(res.content)
          setReviews(res.reviews)
          setAttachments(res.attachments)
          setChildren(res.children ?? [])
          setParentInfo(res.parent ?? null)
          setFamilyMetrics(res.familyMetrics ?? null)
        })
        .catch(() => {})
      return () => {
        alive = false
      }
    }

    // New content defaults
    setLiveContent(null)
    setReviews([])
    setAttachments([])
    setChildren([])
    setParentInfo(null)
    setFamilyMetrics(null)
    setTitle('')
    setStatus(initialStatus ?? 'idea')
    setPriority('medium')
    setCampaignId('')
    setPlannedAt(initialDate ? `${initialDate}T10:00` : '')
    setChannelIds(channels[0] ? [channels[0].id] : [])
    setSelectedTags([])
    setSummary('')
    setBody('')
    const defUser = currentUser
      ? {
          userid: currentUser.userid,
          name: currentUser.nickname,
          avatar: currentUser.avatar,
        }
      : { userid: 0, name: '', avatar: '' }
    setWriter(defUser)
    setReviewer({ userid: 0, name: '', avatar: '' })
    setOwner(defUser)
    setPubChannelId(channels[0]?.id || '')
  }, [open, content, initialDate, initialStatus, channels, currentUser])

  async function refreshDetail(id: string) {
    try {
      const res = await fetchContentDetail(id)
      setLiveContent(res.content)
      setStatus(res.content.status)
      setReviews(res.reviews)
      setAttachments(res.attachments)
      setChildren(res.children ?? [])
      setParentInfo(res.parent ?? null)
      setFamilyMetrics(res.familyMetrics ?? null)
    } catch {
      // ignore
    }
  }

  function toggleChannel(cid: string) {
    setChannelIds((prev) =>
      prev.includes(cid) ? prev.filter((x) => x !== cid) : [...prev, cid],
    )
  }

  function toggleTag(name: string) {
    setSelectedTags((prev) =>
      prev.includes(name) ? prev.filter((x) => x !== name) : [...prev, name],
    )
  }

  function handleApplyTemplate(tplId: string) {
    const tpl = templates.find((x) => x.id === tplId)
    if (!tpl) return
    if (!title.trim() && tpl.titlePattern) {
      setTitle(tpl.titlePattern)
    }
    if (!summary.trim() && tpl.summaryTemplate) {
      setSummary(tpl.summaryTemplate)
    }
    if (tpl.bodyTemplate) {
      setBody(tpl.bodyTemplate)
    }
    if (tpl.defaultChannelIds.length > 0) {
      setChannelIds(tpl.defaultChannelIds)
    }
    if (tpl.defaultTags.length > 0) {
      setSelectedTags((prev) => {
        const merged = new Set([...prev, ...tpl.defaultTags])
        return Array.from(merged)
      })
    }
    void showToast('success', t('templateApplied', { name: tpl.name }))
  }

  async function handleRunComplianceCheck() {
    setCheckingCompliance(true)
    try {
      const res = await checkCompliance({ title, summary, body })
      setShowCompliancePreview(true)
      if (res.highCount === 0 && res.mediumCount === 0) {
        void showToast('success', t('compliancePassed'))
      } else {
        void showToast(
          res.highCount > 0 ? 'warning' : 'info',
          t('complianceRiskSummary', {
            high: res.highCount,
            medium: res.mediumCount,
          }),
        )
      }
    } catch (err) {
      void showToast(
        'error',
        err instanceof Error ? err.message : 'Check failed',
      )
    } finally {
      setCheckingCompliance(false)
    }
  }

  function handleReplaceSingleWord(word: string, suggestion: string) {
    const repl = suggestion.trim()
    setTitle((prev) => replaceSensitiveTerm(prev, word, repl))
    setSummary((prev) => replaceSensitiveTerm(prev, word, repl))
    setBody((prev) => replaceSensitiveTerm(prev, word, repl))
    void showToast('success', t('complianceReplacedToast'))
  }

  function handleReplaceAllSuggested() {
    let nextTitle = title
    let nextSummary = summary
    let nextBody = body
    for (const m of compliance.matches) {
      if (!m.suggestion.trim()) continue
      nextTitle = replaceSensitiveTerm(nextTitle, m.word, m.suggestion.trim())
      nextSummary = replaceSensitiveTerm(
        nextSummary,
        m.word,
        m.suggestion.trim(),
      )
      nextBody = replaceSensitiveTerm(nextBody, m.word, m.suggestion.trim())
    }
    setTitle(nextTitle)
    setSummary(nextSummary)
    setBody(nextBody)
    void showToast('success', t('complianceReplacedToast'))
  }

  async function handleSave() {
    if (!title.trim()) {
      void showToast('warning', t('titleRequired'))
      titleInputRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      })
      if (!window.matchMedia('(pointer: coarse)').matches) {
        titleInputRef.current?.focus({ preventScroll: true })
      }
      return
    }
    setSaving(true)
    const payload: SaveContentPayload = {
      title: title.trim(),
      status,
      priority,
      channelIds,
      tags: selectedTags,
      plannedAt,
      summary: summary.trim(),
      body,
      writerUserid: writer.userid,
      writerName: writer.name,
      writerAvatar: writer.avatar,
      reviewerUserid: reviewer.userid,
      reviewerName: reviewer.name,
      reviewerAvatar: reviewer.avatar,
      ownerUserid: owner.userid,
      ownerName: owner.name,
      ownerAvatar: owner.avatar,
      campaignId,
    }
    try {
      if (liveContent) {
        const res = await updateContent(liveContent.id, payload)
        setLiveContent(res.content)
        void showToast('success', t('savedSuccess'))
        onChanged()
      } else {
        const res = await createContent(payload)
        setLiveContent(res.content)
        void showToast('success', t('savedSuccess'))
        onChanged()
        onOpenChange(false)
      }
    } catch (err) {
      void showToast(
        'error',
        err instanceof Error ? err.message : 'Save failed',
      )
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete() {
    if (!liveContent) return
    const ok = await confirmAction({
      title: t('confirmDeleteContentTitle'),
      content: t('confirmDeleteContentBody', { title: liveContent.title }),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deleteContent(liveContent.id)
      void showToast('success', t('deletedSuccess'))
      onChanged()
      onOpenChange(false)
    } catch (err) {
      void showToast(
        'error',
        err instanceof Error ? err.message : 'Delete failed',
      )
    }
  }

  async function handleTransition(
    action:
      | 'submit_review'
      | 'approve'
      | 'reject'
      | 'publish'
      | 'archive'
      | 'comment',
    comment?: string,
  ) {
    if (!liveContent) return
    if (action === 'submit_review' && compliance.highCount > 0) {
      setShowCompliancePreview(true)
      const highWords = compliance.matches
        .filter((m) => m.severity === 'high')
        .map((m) => `「${m.word}」`)
        .join('、')
      const ok = await confirmAction({
        title: t('complianceSubmitWarnTitle', { count: compliance.highCount }),
        content: t('complianceSubmitWarnBody', { words: highWords }),
        okType: 'warning',
      })
      if (!ok) return
    }
    if (action === 'archive') {
      const ok = await confirmAction({
        title: t('confirmArchiveTitle'),
        content: t('confirmArchiveBody', { title: liveContent.title }),
        okType: 'warning',
      })
      if (!ok) return
    }
    setSubmittingReview(true)
    try {
      const res = await transitionContent(liveContent.id, {
        action,
        comment: comment ?? reviewText.trim(),
      })
      setLiveContent(res.content)
      setStatus(res.content.status)
      setReviews((prev) => [res.review, ...prev])
      setReviewText('')
      void showToast('success', t('savedSuccess'))
      onChanged()
    } catch (err) {
      void showToast(
        'error',
        err instanceof Error ? err.message : 'Action failed',
      )
    } finally {
      setSubmittingReview(false)
    }
  }

  async function handleSubmitDerive() {
    if (!liveContent) return
    const selected = deriveRows.filter((r) => r.checked)
    if (selected.length === 0) {
      void showToast('warning', t('deriveSelectChannelHint'))
      return
    }
    setDeriving(true)
    try {
      const targets: Array<DeriveTargetPayload> = selected.map((r) => ({
        channelId: r.channelId,
        titlePrefix: r.titlePrefix,
        plannedAt: r.plannedAt,
        ownerUserid: r.ownerUserid,
        ownerName: r.ownerName,
        ownerAvatar: r.ownerAvatar,
      }))
      const res = await deriveContents(liveContent.id, {
        targets,
        copyAttachments: deriveCopyAttachments,
      })
      setLiveContent(res.master)
      setDeriveFormOpen(false)
      void showToast('success', t('deriveSuccess', { n: res.derived.length }))
      await refreshDetail(liveContent.id)
      onChanged()
    } catch (err) {
      void showToast(
        'error',
        err instanceof Error ? err.message : 'Derive failed',
      )
    } finally {
      setDeriving(false)
    }
  }

  async function handleRemind() {
    if (!liveContent) return
    try {
      const res = await remindContent(liveContent.id)
      setLiveContent(res.content)
      setReviews((prev) => [res.review, ...prev])
      void showToast('success', t('remindSuccess'))
      onChanged()
    } catch (err) {
      void showToast(
        'error',
        err instanceof Error ? err.message : 'Remind failed',
      )
    }
  }

  async function handleCreateTask() {
    const chNames = channelIds
      .map((id) => channelMap.get(id)?.name || id)
      .join(' / ')
    const lines = [
      `[${liveContent?.code || 'NEW'}] ${title.trim() || t('appTitle')}`,
      chNames ? `${t('colChannels')}: ${chNames}` : '',
      plannedAt ? `${t('fieldPlannedAt')}: ${plannedAt.replace('T', ' ')}` : '',
      summary.trim() ? `\n${summary.trim()}` : '',
    ].filter(Boolean)
    const owners: Array<number> = []
    if (writer.userid > 0) owners.push(writer.userid)
    if (owner.userid > 0 && !owners.includes(owner.userid)) {
      owners.push(owner.userid)
    }
    const res = await openHostAddTask({
      name: `[内容排期] ${title.trim() || t('appTitle')}`,
      content: lines.join('\n'),
      owner: owners,
    })
    if (res === 'opened') {
      void showToast('info', t('taskCreatedHint'))
    } else {
      void showToast('warning', t('taskUnsupportedHint'))
    }
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || !liveContent) return
    setUploading(true)
    try {
      const res = await uploadAttachment(liveContent.id, file)
      setAttachments((prev) => [res.attachment, ...prev])
      void showToast('success', t('savedSuccess'))
      onChanged()
    } catch (err) {
      void showToast(
        'error',
        err instanceof Error ? err.message : 'Upload failed',
      )
    } finally {
      setUploading(false)
    }
  }

  async function handleDeleteAttachment(att: AttachmentRecord) {
    if (!liveContent) return
    const ok = await confirmAction({
      title: t('confirmDeleteAttachmentTitle'),
      content: t('confirmDeleteAttachmentBody', { name: att.filename }),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deleteAttachment(liveContent.id, att.id)
      setAttachments((prev) => prev.filter((a) => a.id !== att.id))
      onChanged()
    } catch (err) {
      void showToast(
        'error',
        err instanceof Error ? err.message : 'Delete failed',
      )
    }
  }

  async function handlePreviewImage(att: AttachmentRecord) {
    const imgUrls = attachments
      .filter((a) => a.isImage && a.previewUrl)
      .map((a) => a.previewUrl!)
    const idx = imgUrls.indexOf(att.previewUrl || '')
    const handled = await previewHostImages(imgUrls, idx >= 0 ? idx : 0)
    if (!handled && att.previewUrl) {
      window.open(att.previewUrl, '_blank', 'noopener,noreferrer')
    }
  }

  async function handleSavePublishLink() {
    if (!liveContent) return
    const cleanUrl = pubUrl.trim()
    if (!cleanUrl.startsWith('http://') && !cleanUrl.startsWith('https://')) {
      void showToast('warning', t('urlRequired'))
      return
    }
    const targetCh = pubChannelId || channels[0]?.id || ''
    setSavingLink(true)
    try {
      const res = await upsertPublishLink(liveContent.id, {
        channelId: targetCh,
        url: cleanUrl,
        views: Number(pubViews) || 0,
        likes: Number(pubLikes) || 0,
        comments: Number(pubComments) || 0,
        shares: Number(pubShares) || 0,
        markPublished: pubMarkPublished,
      })
      setLiveContent(res.content)
      setStatus(res.content.status)
      setPubUrl('')
      setPubViews('0')
      setPubLikes('0')
      setPubComments('0')
      setPubShares('0')
      void showToast('success', t('savedSuccess'))
      await refreshDetail(liveContent.id)
      onChanged()
    } catch (err) {
      void showToast(
        'error',
        err instanceof Error ? err.message : 'Save link failed',
      )
    } finally {
      setSavingLink(false)
    }
  }

  async function handleRemovePublishLink(linkId: string) {
    if (!liveContent) return
    try {
      await deletePublishLink(liveContent.id, linkId)
      await refreshDetail(liveContent.id)
      onChanged()
    } catch (err) {
      void showToast(
        'error',
        err instanceof Error ? err.message : 'Delete failed',
      )
    }
  }

  const currentObj = liveContent ?? displayContent
  const publishLinks = currentObj?.publishLinks ?? []
  const isChildItem = Boolean(currentObj?.parentId)
  const selectedDeriveCount = deriveRows.filter((r) => r.checked).length

  function renderHighlightedText(text: string) {
    const segs = segmentTextBySensitiveWords(text, sensitiveWords)
    return segs.map((seg, i) =>
      seg.word ? (
        <mark
          key={i}
          className={`rounded px-0.5 font-semibold ${
            seg.word.severity === 'high'
              ? 'bg-[var(--danger-soft)] text-[var(--danger-text)] underline decoration-[var(--danger)]'
              : 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
          }`}
        >
          {seg.text}
        </mark>
      ) : (
        <span key={i}>{seg.text}</span>
      ),
    )
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={
        isEditing
          ? `${currentObj?.code ? `${currentObj.code} · ` : ''}${t('drawerEditTitle')}`
          : t('drawerCreateTitle')
      }
      description={isEditing ? currentObj?.title : undefined}
      sizeClassName="md:max-w-2xl"
      footer={
        <>
          {isEditing && (
            <button
              type="button"
              onClick={() => void handleDelete()}
              className="mr-auto inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-[var(--danger-text)] transition-colors hover:bg-[var(--danger-soft)]"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{t('delete')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill)] px-3.5 text-xs font-medium text-[var(--text)] transition-colors cc-hover-fill"
          >
            {t('cancel')}
          </button>
          {tab === 'detail' && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="inline-flex h-8 pointer-coarse:h-10 min-w-[76px] items-center justify-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white transition-colors cc-hover-primary disabled:opacity-60"
            >
              {saving ? t('saving') : t('save')}
            </button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        {/* Parent topic banner when viewing a derived child schedule */}
        {isEditing && parentInfo && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--cyan-soft)] px-3.5 py-2.5 text-xs text-[var(--cyan-text)]">
            <div className="flex min-w-0 items-center gap-1.5">
              <GitBranch className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate font-medium">
                {t('parentBanner', {
                  code: parentInfo.code,
                  title: parentInfo.title,
                })}
              </span>
            </div>
            <button
              type="button"
              onClick={() => onNavigateContent(parentInfo.id)}
              className="inline-flex h-6 shrink-0 items-center gap-1 rounded-full bg-[var(--block)] px-2.5 text-[11px] font-medium text-[var(--text)] hover:text-[var(--primary-text)]"
            >
              <span>{t('backToMaster')}</span>
              <ArrowUpRight className="h-3 w-3" />
            </button>
          </div>
        )}

        {/* Top workflow action strip & tabs for existing items (single surface, NO nested cards) */}
        {isEditing && currentObj && (
          <div className="space-y-3 border-b border-[var(--separator)] pb-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <StatusPill status={currentObj.status} />
              <MasterChildBadge
                isMaster={currentObj.isMaster}
                parentId={currentObj.parentId}
                childCount={children.length || currentObj.childCount}
              />
              {currentObj.overdue && (
                <span className="inline-flex h-[22px] items-center gap-1 rounded-full bg-[var(--danger-soft)] px-2 text-[11px] font-medium text-[var(--danger-text)]">
                  <AlertCircle className="h-3 w-3" />
                  <span>{t('overdueBadge')}</span>
                </span>
              )}
              <div className="ml-auto flex flex-wrap items-center gap-1.5">
                {!isChildItem && (
                  <button
                    type="button"
                    onClick={() => {
                      setTab('derived')
                      setDeriveFormOpen(true)
                      if (liveContent) {
                        setDeriveRows(buildInitialDeriveRows(liveContent))
                      }
                    }}
                    className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--violet-soft)] px-2.5 text-xs font-medium text-[var(--violet-text)] transition-opacity hover:opacity-85"
                  >
                    <Layers className="h-3 w-3" />
                    <span>{t('deriveBtn')}</span>
                  </button>
                )}
                {(currentObj.status === 'idea' ||
                  currentObj.status === 'drafting') && (
                  <button
                    type="button"
                    onClick={() => void handleTransition('submit_review')}
                    className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] transition-colors cc-hover-fill"
                  >
                    <Send className="h-3 w-3" />
                    <span>{t('submitReview')}</span>
                  </button>
                )}
                {currentObj.status === 'review' && (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleTransition('approve')}
                      className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                    >
                      <CheckCircle2 className="h-3 w-3" />
                      <span>{t('approve')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleTransition('reject')}
                      className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--warning-soft)] px-2.5 text-xs font-medium text-[var(--warning-text)]"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>{t('reject')}</span>
                    </button>
                  </>
                )}
                {currentObj.status !== 'published' &&
                  currentObj.status !== 'archived' && (
                    <button
                      type="button"
                      onClick={() => void handleRemind()}
                      className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--danger-soft)] px-2.5 text-xs font-medium text-[var(--danger-text)]"
                    >
                      <BellRing className="h-3 w-3" />
                      <span>{t('remindNow')}</span>
                    </button>
                  )}
                <button
                  type="button"
                  onClick={() => void handleCreateTask()}
                  className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] transition-colors cc-hover-fill"
                >
                  <ListTodo className="h-3 w-3" />
                  <span>{t('createTask')}</span>
                </button>
                {currentObj.status !== 'archived' && (
                  <button
                    type="button"
                    onClick={() => void handleTransition('archive')}
                    className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)] transition-colors cc-hover-fill"
                  >
                    <Archive className="h-3 w-3" />
                    <span>{t('archive')}</span>
                  </button>
                )}
              </div>
            </div>

            {/* Concentric segmented tabs inside drawer */}
            <div className="inline-flex w-full rounded-[12px] bg-[var(--fill)] p-0.5 select-none">
              <button
                type="button"
                onClick={() => setTab('detail')}
                className={`inline-flex h-[28px] flex-1 items-center justify-center gap-1 rounded-[10px] px-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  tab === 'detail'
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
                style={
                  tab === 'detail'
                    ? { boxShadow: 'var(--segment-shadow)' }
                    : undefined
                }
              >
                <FileText className="h-3.5 w-3.5 shrink-0" />
                <span>{t('tabDetail')}</span>
              </button>
              {!isChildItem && (
                <button
                  type="button"
                  onClick={() => setTab('derived')}
                  className={`inline-flex h-[28px] flex-1 items-center justify-center gap-1 rounded-[10px] px-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    tab === 'derived'
                      ? 'bg-[var(--segment)] text-[var(--text)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                  style={
                    tab === 'derived'
                      ? { boxShadow: 'var(--segment-shadow)' }
                      : undefined
                  }
                >
                  <Layers className="h-3.5 w-3.5 shrink-0" />
                  <span>{t('tabDerived')}</span>
                  <CountBadge
                    count={children.length}
                    tone={children.length > 0 ? 'primary' : 'neutral'}
                  />
                </button>
              )}
              <button
                type="button"
                onClick={() => setTab('reviews')}
                className={`inline-flex h-[28px] flex-1 items-center justify-center gap-1 rounded-[10px] px-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  tab === 'reviews'
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
                style={
                  tab === 'reviews'
                    ? { boxShadow: 'var(--segment-shadow)' }
                    : undefined
                }
              >
                <MessageSquare className="h-3.5 w-3.5 shrink-0" />
                <span>{t('tabReviews')}</span>
                <CountBadge count={reviews.length} />
              </button>
              <button
                type="button"
                onClick={() => setTab('publish')}
                className={`inline-flex h-[28px] flex-1 items-center justify-center gap-1 rounded-[10px] px-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  tab === 'publish'
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
                style={
                  tab === 'publish'
                    ? { boxShadow: 'var(--segment-shadow)' }
                    : undefined
                }
              >
                <Link2 className="h-3.5 w-3.5 shrink-0" />
                <span>{t('tabPublish')}</span>
                <CountBadge
                  count={publishLinks.length}
                  tone={publishLinks.length > 0 ? 'primary' : 'neutral'}
                />
              </button>
            </div>
          </div>
        )}

        {/* TAB 1: CONTENT & SCHEDULE FORM */}
        {tab === 'detail' && (
          <div className="space-y-4">
            {/* Template Quick-Apply Bar */}
            {templates.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 rounded-xl bg-[var(--block-2)] p-2.5">
                <span className="inline-flex shrink-0 items-center gap-1.5 pl-1 text-xs font-medium text-[var(--text-2)]">
                  <Sparkles className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                  <span>{t('applyTemplateLabel')}</span>
                </span>
                <div className="min-w-[180px] flex-1">
                  <AppSelect
                    value=""
                    onValueChange={handleApplyTemplate}
                    placeholder={t('applyTemplatePlaceholder')}
                    options={templates.map((tpl) => ({
                      value: tpl.id,
                      label: tpl.name,
                    }))}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => onOpenLibrary('templates')}
                  className="inline-flex h-8 shrink-0 items-center rounded-lg px-2.5 text-xs font-medium text-[var(--text-2)] transition-colors cc-hover-fill hover:text-[var(--text)]"
                >
                  {t('manageLibrary')}
                </button>
              </div>
            )}

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('fieldTitle')}{' '}
                <span className="text-[var(--danger-text)]">*</span>
              </label>
              <input
                ref={titleInputRef}
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t('fieldTitlePlaceholder')}
                className="cc-input"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[var(--text-2)]">
                  {t('fieldStatus')}
                </label>
                <AppSelect
                  value={status}
                  onValueChange={(v) => setStatus(v as ContentStatus)}
                  options={ALL_STATUSES.map((s) => ({
                    value: s,
                    label: t(`status_${s}` as DictKey),
                  }))}
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[var(--text-2)]">
                  {t('fieldPriority')}
                </label>
                <AppSelect
                  value={priority}
                  onValueChange={(v) => setPriority(v as ContentPriority)}
                  options={ALL_PRIORITIES.map((p) => ({
                    value: p,
                    label: t(`priority_${p}` as DictKey),
                  }))}
                />
              </div>

              <div className="min-w-0 space-y-1.5 sm:col-span-2">
                <label className="block text-xs font-medium text-[var(--text-2)]">
                  {t('fieldPlannedAt')}
                </label>
                <input
                  type="datetime-local"
                  value={plannedAt}
                  onChange={(e) => setPlannedAt(e.target.value)}
                  className="cc-input"
                />
              </div>
            </div>

            {/* Marketing Campaign Assignment */}
            {campaigns.length > 0 && (
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[var(--text-2)]">
                  {t('fieldCampaign')}
                </label>
                <AppSelect
                  value={campaignId}
                  onValueChange={setCampaignId}
                  options={[
                    { value: '', label: t('noCampaign') },
                    ...campaigns.map((c) => ({
                      value: c.id,
                      label: c.name,
                    })),
                  ]}
                />
              </div>
            )}

            {/* Multi-channel selection */}
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('fieldChannels')}
              </label>
              <div className="flex flex-wrap gap-1.5">
                {channels.map((ch) => {
                  const active = channelIds.includes(ch.id)
                  return (
                    <button
                      key={ch.id}
                      type="button"
                      onClick={() => toggleChannel(ch.id)}
                      className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-all select-none ${
                        active
                          ? 'ring-1 ring-inset'
                          : 'bg-[var(--fill)] text-[var(--text-2)] cc-hover-fill'
                      }`}
                      style={
                        active
                          ? {
                              backgroundColor: hexToSoftBg(ch.color, 0.16),
                              color: 'var(--text)',
                              boxShadow: `inset 0 0 0 1px ${ch.color}`,
                            }
                          : undefined
                      }
                    >
                      <span
                        className="size-2 shrink-0 rounded-full"
                        style={{ backgroundColor: ch.color }}
                      />
                      <span>{ch.name}</span>
                      {active && <Check className="h-3 w-3 shrink-0" />}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Tags selection */}
            {tags.length > 0 && (
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[var(--text-2)]">
                  {t('fieldTags')}
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {tags.map((tg) => {
                    const active = selectedTags.includes(tg.name)
                    return (
                      <button
                        key={tg.id}
                        type="button"
                        onClick={() => toggleTag(tg.name)}
                        className={`inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-xs font-medium transition-colors select-none ${
                          active
                            ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                            : 'bg-[var(--fill)] text-[var(--text-2)] cc-hover-fill'
                        }`}
                      >
                        <span>#{tg.name}</span>
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            {/* Writer / Reviewer / Owner pickers (20px avatar coaxial alignment) */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[var(--text-2)]">
                  {t('fieldWriter')}
                </label>
                <MemberPicker
                  userid={writer.userid}
                  name={writer.name}
                  avatar={writer.avatar}
                  onChange={setWriter}
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[var(--text-2)]">
                  {t('fieldReviewer')}
                </label>
                <MemberPicker
                  userid={reviewer.userid}
                  name={reviewer.name}
                  avatar={reviewer.avatar}
                  onChange={setReviewer}
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[var(--text-2)]">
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

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('fieldSummary')}
              </label>
              <textarea
                rows={2}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder={t('fieldSummaryPlaceholder')}
                className="cc-textarea"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="block text-xs font-medium text-[var(--text-2)]">
                  {t('fieldBody')}
                </label>
                <span className="text-[11px] tabular-nums text-[var(--text-3)]">
                  {t('wordCountStats', {
                    chars: lengthAnalysis.bodyCharsNoSpace,
                    cn: lengthAnalysis.cnChars,
                    min: lengthAnalysis.readMinutes,
                  })}
                  {lengthAnalysis.hasVideoChannel &&
                    ` · ${t('speakingTimeStats', { sec: lengthAnalysis.speakSeconds })}`}
                </span>
              </div>
              <textarea
                rows={5}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder={t('fieldBodyPlaceholder')}
                className="cc-textarea"
              />

              {/* Multi-channel copy length guidance strip */}
              {(lengthAnalysis.hasXhsChannel ||
                lengthAnalysis.hasVideoChannel ||
                lengthAnalysis.hasWechatChannel ||
                lengthAnalysis.hasBlogChannel) && (
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  {lengthAnalysis.hasXhsChannel && (
                    <span
                      className={`inline-flex items-center rounded-full px-2 py-0.5 tabular-nums ${
                        lengthAnalysis.xhsTitleOver || lengthAnalysis.xhsBodyOver
                          ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                          : 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                      }`}
                    >
                      {lengthAnalysis.xhsTitleOver
                        ? t('advisorXhsTitleOver', {
                            n: lengthAnalysis.titleLen,
                          })
                        : lengthAnalysis.xhsBodyOver
                          ? t('advisorXhsBodyOver', {
                              n: lengthAnalysis.bodyCharsNoSpace,
                            })
                          : t('advisorXhsOk', {
                              t: lengthAnalysis.titleLen,
                              b: lengthAnalysis.bodyCharsNoSpace,
                            })}
                    </span>
                  )}
                  {lengthAnalysis.hasVideoChannel && (
                    <span className="inline-flex items-center rounded-full bg-[var(--info-soft)] px-2 py-0.5 tabular-nums text-[var(--info-text)]">
                      {t('advisorVideoGuide', {
                        sec: lengthAnalysis.speakSeconds,
                      })}
                    </span>
                  )}
                  {lengthAnalysis.hasWechatChannel && (
                    <span className="inline-flex items-center rounded-full bg-[var(--fill)] px-2 py-0.5 text-[var(--text-2)]">
                      {t('advisorWechatGuide')}
                    </span>
                  )}
                  {lengthAnalysis.hasBlogChannel &&
                    !lengthAnalysis.hasWechatChannel && (
                      <span className="inline-flex items-center rounded-full bg-[var(--fill)] px-2 py-0.5 text-[var(--text-2)]">
                        {t('advisorBlogGuide')}
                      </span>
                    )}
                </div>
              )}
            </div>

            {/* Real-time Compliance & Sensitive Word Self-Check Panel */}
            <div className="space-y-2.5 rounded-xl bg-[var(--block-2)] p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs">
                  {compliance.matches.length === 0 ? (
                    <>
                      <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
                      <span className="font-medium text-[var(--primary-text)]">
                        {t('compliancePassed')}
                      </span>
                    </>
                  ) : (
                    <>
                      <ShieldAlert
                        className={`h-4 w-4 shrink-0 ${
                          compliance.highCount > 0
                            ? 'text-[var(--danger-text)]'
                            : 'text-[var(--warning-text)]'
                        }`}
                      />
                      <span
                        className={`font-medium ${
                          compliance.highCount > 0
                            ? 'text-[var(--danger-text)]'
                            : 'text-[var(--warning-text)]'
                        }`}
                      >
                        {t('complianceRiskSummary', {
                          high: compliance.highCount,
                          medium: compliance.mediumCount,
                        })}
                      </span>
                    </>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {compliance.matches.some((m) => m.suggestion.trim() !== '') && (
                    <button
                      type="button"
                      onClick={handleReplaceAllSuggested}
                      className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2.5 text-[11px] font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                    >
                      <Wand2 className="h-3 w-3" />
                      <span>{t('complianceReplaceAll')}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={checkingCompliance}
                    onClick={() => void handleRunComplianceCheck()}
                    className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--block)] px-2.5 text-[11px] font-medium text-[var(--text)] transition-colors cc-row-hover disabled:opacity-50"
                  >
                    <ShieldAlert className="h-3 w-3" />
                    <span>
                      {checkingCompliance
                        ? t('complianceChecking')
                        : t('complianceCheckBtn')}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenLibrary('compliance')}
                    className="inline-flex h-7 items-center rounded-full px-2 text-[11px] text-[var(--text-3)] hover:text-[var(--text)]"
                  >
                    {t('settingsTabCompliance')}
                  </button>
                </div>
              </div>

              {compliance.matches.length > 0 && (
                <>
                  {/* Hit list with 1-click single replacement buttons */}
                  <div className="flex flex-wrap gap-1.5">
                    {compliance.matches.map((m) => (
                      <div
                        key={m.wordId}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] ${
                          m.severity === 'high'
                            ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                            : 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                        }`}
                      >
                        <span className="font-semibold">
                          {m.word} ×{m.count}
                        </span>
                        {m.suggestion && (
                          <button
                            type="button"
                            onClick={() =>
                              handleReplaceSingleWord(m.word, m.suggestion)
                            }
                            className="inline-flex items-center gap-0.5 rounded bg-[var(--block)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text)] hover:text-[var(--primary-text)]"
                          >
                            <span>
                              {t('complianceReplaceOne', { word: m.suggestion })}
                            </span>
                          </button>
                        )}
                      </div>
                    ))}
                  </div>

                  {/* Visual Highlighted Preview Area */}
                  {(showCompliancePreview || compliance.matches.length > 0) && (
                    <div className="space-y-1.5 rounded-lg bg-[var(--block)] p-3 text-xs leading-relaxed text-[var(--text-2)]">
                      <p className="text-[11px] font-semibold text-[var(--text-3)]">
                        {t('compliancePreviewTitle')}
                      </p>
                      {title && (
                        <p className="font-medium text-[var(--text)]">
                          {renderHighlightedText(title)}
                        </p>
                      )}
                      {summary && <p>{renderHighlightedText(summary)}</p>}
                      {body && (
                        <p className="max-h-36 overflow-y-auto whitespace-pre-wrap">
                          {renderHighlightedText(body)}
                        </p>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Attachments section (available once saved) */}
            {isEditing && liveContent && (
              <div className="space-y-2 border-t border-[var(--separator)] pt-3.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-2)]">
                    <Paperclip className="h-3.5 w-3.5" />
                    <span>{t('fieldAttachments')}</span>
                    <CountBadge count={attachments.length} />
                  </label>
                  <input
                    ref={fileInputRef}
                    type="file"
                    className="hidden"
                    onChange={(e) => void handleFileSelect(e)}
                  />
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex h-7 items-center gap-1.5 rounded-full bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text)] transition-colors cc-hover-fill disabled:opacity-50"
                  >
                    <Upload className="h-3 w-3" />
                    <span>{uploading ? t('uploading') : t('uploadAsset')}</span>
                  </button>
                </div>

                {attachments.length === 0 ? (
                  <p className="py-3 text-xs text-[var(--text-3)]">
                    {t('noAttachments')}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {attachments.map((att) => (
                      <div
                        key={att.id}
                        className="flex items-center gap-3 rounded-xl bg-[var(--block-2)] p-2.5"
                      >
                        {att.isImage && att.previewUrl ? (
                          <button
                            type="button"
                            onClick={() => void handlePreviewImage(att)}
                            className="h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-[var(--fill)]"
                          >
                            <img
                              src={att.previewUrl}
                              alt={att.filename}
                              className="h-full w-full object-cover"
                            />
                          </button>
                        ) : (
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)]">
                            {att.isImage ? (
                              <ImageIcon className="h-4 w-4" />
                            ) : (
                              <FileText className="h-4 w-4" />
                            )}
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-medium text-[var(--text)]">
                            {att.filename}
                          </p>
                          <p className="text-[11px] tabular-nums text-[var(--text-3)]">
                            {formatBytes(att.size)} · {att.uploadedByName}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          {att.isImage && att.previewUrl && (
                            <button
                              type="button"
                              onClick={() => void handlePreviewImage(att)}
                              title={t('preview')}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-2)] cc-hover-fill hover:text-[var(--text)]"
                            >
                              <Eye className="h-3.5 w-3.5" />
                            </button>
                          )}
                          {att.downloadUrl && (
                            <a
                              href={att.downloadUrl}
                              download={att.filename}
                              title={t('download')}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-2)] cc-hover-fill hover:text-[var(--text)]"
                            >
                              <Download className="h-3.5 w-3.5" />
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleDeleteAttachment(att)}
                            title={t('delete')}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: MULTI-CHANNEL REPURPOSING & DERIVED CHILDREN */}
        {tab === 'derived' && liveContent && !isChildItem && (
          <div className="space-y-4">
            {/* Aggregated Family Metrics Banner */}
            {familyMetrics && (
              <div className="rounded-xl bg-[var(--block-2)] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--text)]">
                    {t('deriveFamilySummary')}
                  </span>
                  <span className="text-[11px] tabular-nums text-[var(--primary-text)]">
                    {t('derivePublishedProgress', {
                      pub: familyMetrics.publishedChildren,
                      total: familyMetrics.totalChildren,
                    })}
                  </span>
                </div>
                <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <div className="rounded-lg bg-[var(--block)] px-3 py-2">
                    <div className="flex items-center gap-1 text-[11px] text-[var(--text-3)]">
                      <Eye className="h-3 w-3" />
                      <span>{t('viewsLabel')}</span>
                    </div>
                    <p className="mt-0.5 text-sm font-bold tabular-nums text-[var(--text)]">
                      {formatCompactNumber(familyMetrics.totalViews)}
                    </p>
                  </div>
                  <div className="rounded-lg bg-[var(--block)] px-3 py-2">
                    <div className="flex items-center gap-1 text-[11px] text-[var(--text-3)]">
                      <Heart className="h-3 w-3" />
                      <span>{t('likesLabel')}</span>
                    </div>
                    <p className="mt-0.5 text-sm font-bold tabular-nums text-[var(--text)]">
                      {formatCompactNumber(familyMetrics.totalLikes)}
                    </p>
                  </div>
                  <div className="rounded-lg bg-[var(--block)] px-3 py-2">
                    <div className="flex items-center gap-1 text-[11px] text-[var(--text-3)]">
                      <MessageCircle className="h-3 w-3" />
                      <span>{t('commentsLabel')}</span>
                    </div>
                    <p className="mt-0.5 text-sm font-bold tabular-nums text-[var(--text)]">
                      {formatCompactNumber(familyMetrics.totalComments)}
                    </p>
                  </div>
                  <div className="rounded-lg bg-[var(--block)] px-3 py-2">
                    <div className="flex items-center gap-1 text-[11px] text-[var(--text-3)]">
                      <Share2 className="h-3 w-3" />
                      <span>{t('sharesLabel')}</span>
                    </div>
                    <p className="mt-0.5 text-sm font-bold tabular-nums text-[var(--text)]">
                      {formatCompactNumber(familyMetrics.totalShares)}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Toggleable Batch Multi-Channel Derive Panel */}
            {!deriveFormOpen ? (
              <button
                type="button"
                onClick={() => {
                  setDeriveRows(buildInitialDeriveRows(liveContent))
                  setDeriveFormOpen(true)
                }}
                className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--primary-soft)] text-xs font-semibold text-[var(--primary-text)] transition-colors hover:bg-[var(--primary-soft-hover)]"
              >
                <Layers className="h-3.5 w-3.5" />
                <span>{t('deriveBtn')}</span>
              </button>
            ) : (
              <div className="space-y-3 rounded-xl bg-[var(--block-2)] p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-[var(--text)]">
                    {t('derivePanelTitle')}
                  </p>
                  <button
                    type="button"
                    onClick={() => setDeriveFormOpen(false)}
                    className="text-xs text-[var(--text-3)] hover:text-[var(--text)]"
                  >
                    {t('cancel')}
                  </button>
                </div>

                <div className="space-y-2">
                  {deriveRows.map((row, idx) => {
                    const ch = channelMap.get(row.channelId)
                    if (!ch) return null
                    return (
                      <div
                        key={row.channelId}
                        className={`space-y-2 rounded-xl p-2.5 transition-colors ${
                          row.checked
                            ? 'bg-[var(--block)] ring-1 ring-inset ring-[var(--brand)]/40'
                            : 'bg-[var(--block)]/60'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setDeriveRows((prev) =>
                              prev.map((r, i) =>
                                i === idx ? { ...r, checked: !r.checked } : r,
                              ),
                            )
                          }
                          className="flex w-full items-center gap-2 text-left"
                        >
                          <span
                            className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border transition-colors ${
                              row.checked
                                ? 'border-[var(--brand)] bg-[var(--brand)] text-white'
                                : 'border-[var(--text-4)] bg-transparent'
                            }`}
                          >
                            {row.checked && (
                              <Check className="h-3 w-3 stroke-[2.5]" />
                            )}
                          </span>
                          <ChannelChip channel={ch} />
                          <span className="min-w-0 flex-1 truncate text-xs text-[var(--text-2)]">
                            {row.titlePrefix}
                            {liveContent.title}
                          </span>
                        </button>

                        {row.checked && (
                          <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-3">
                            <input
                              type="text"
                              value={row.titlePrefix}
                              onChange={(e) =>
                                setDeriveRows((prev) =>
                                  prev.map((r, i) =>
                                    i === idx
                                      ? { ...r, titlePrefix: e.target.value }
                                      : r,
                                  ),
                                )
                              }
                              placeholder={t('deriveTitlePrefix')}
                              className="cc-input"
                            />
                            <div className="min-w-0">
                              <input
                                type="datetime-local"
                                value={row.plannedAt}
                                onChange={(e) =>
                                  setDeriveRows((prev) =>
                                    prev.map((r, i) =>
                                      i === idx
                                        ? { ...r, plannedAt: e.target.value }
                                        : r,
                                    ),
                                  )
                                }
                                className="cc-input"
                              />
                            </div>
                            <MemberPicker
                              userid={row.ownerUserid}
                              name={row.ownerName}
                              avatar={row.ownerAvatar}
                              onChange={(m) =>
                                setDeriveRows((prev) =>
                                  prev.map((r, i) =>
                                    i === idx
                                      ? {
                                          ...r,
                                          ownerUserid: m.userid,
                                          ownerName: m.name,
                                          ownerAvatar: m.avatar,
                                        }
                                      : r,
                                  ),
                                )
                              }
                            />
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setDeriveCopyAttachments((v) => !v)}
                    className="flex items-start gap-2 text-left text-xs leading-5 text-[var(--text-2)]"
                  >
                    <span className="flex h-5 shrink-0 items-center">
                      <span
                        className={`inline-flex h-4 w-4 items-center justify-center rounded-[4px] border transition-colors ${
                          deriveCopyAttachments
                            ? 'border-[var(--brand)] bg-[var(--brand)] text-white'
                            : 'border-[var(--text-4)] bg-transparent'
                        }`}
                      >
                        {deriveCopyAttachments && (
                          <Check className="h-3 w-3 stroke-[2.5]" />
                        )}
                      </span>
                    </span>
                    <span>{t('deriveCopyAttachments')}</span>
                  </button>

                  <button
                    type="button"
                    disabled={deriving || selectedDeriveCount === 0}
                    onClick={() => void handleSubmitDerive()}
                    className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white transition-colors cc-hover-primary disabled:opacity-50"
                  >
                    <Layers className="h-3.5 w-3.5" />
                    <span>
                      {deriving
                        ? t('deriving')
                        : t('deriveSubmit', { n: selectedDeriveCount })}
                    </span>
                  </button>
                </div>
              </div>
            )}

            {/* Derived Children List */}
            {children.length === 0 ? (
              <p className="py-8 text-center text-xs text-[var(--text-3)]">
                {t('deriveEmptyHint')}
              </p>
            ) : (
              <div className="space-y-2">
                {children.map((child) => {
                  const childViews = child.publishLinks.reduce(
                    (s, l) => s + l.views,
                    0,
                  )
                  const childLikes = child.publishLinks.reduce(
                    (s, l) => s + l.likes,
                    0,
                  )
                  return (
                    <button
                      key={child.id}
                      type="button"
                      onClick={() => onNavigateContent(child.id)}
                      className="flex w-full flex-col gap-2 rounded-xl bg-[var(--block-2)] p-3 text-left transition-colors cc-row-hover"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-[11px] text-[var(--text-3)]">
                              {child.code}
                            </span>
                            {child.channelIds.map((cid) => {
                              const ch = channelMap.get(cid)
                              return ch ? (
                                <ChannelChip key={cid} channel={ch} compact />
                              ) : null
                            })}
                          </div>
                          <p className="mt-1 truncate text-xs font-semibold text-[var(--text)]">
                            {child.title}
                          </p>
                        </div>
                        <StatusPill status={child.status} />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums text-[var(--text-3)]">
                        <span>
                          {formatShortDateTime(child.plannedAt)} ·{' '}
                          {child.ownerName || t('unassigned')}
                        </span>
                        <div className="flex items-center gap-3">
                          {childViews > 0 && (
                            <span className="inline-flex items-center gap-1 text-[var(--text-2)]">
                              <Eye className="h-3 w-3" />
                              {formatCompactNumber(childViews)}
                            </span>
                          )}
                          {childLikes > 0 && (
                            <span className="inline-flex items-center gap-1 text-[var(--text-2)]">
                              <Heart className="h-3 w-3" />
                              {formatCompactNumber(childLikes)}
                            </span>
                          )}
                          <ArrowUpRight className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                        </div>
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: REVIEW & AUDIT LOGS */}
        {tab === 'reviews' && liveContent && (
          <div className="space-y-4">
            <div className="space-y-2.5">
              <textarea
                rows={3}
                value={reviewText}
                onChange={(e) => setReviewText(e.target.value)}
                placeholder={t('reviewPlaceholder')}
                className="cc-textarea"
              />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={submittingReview || !reviewText.trim()}
                  onClick={() => void handleTransition('comment')}
                  className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text)] transition-colors cc-hover-fill disabled:opacity-50"
                >
                  <MessageSquare className="h-3.5 w-3.5" />
                  <span>{t('addComment')}</span>
                </button>
                <button
                  type="button"
                  disabled={submittingReview}
                  onClick={() => void handleTransition('approve')}
                  className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white transition-colors cc-hover-primary disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>{t('approveAndSchedule')}</span>
                </button>
                <button
                  type="button"
                  disabled={submittingReview}
                  onClick={() => void handleTransition('reject')}
                  className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--warning-soft)] px-3 text-xs font-medium text-[var(--warning-text)] disabled:opacity-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>{t('rejectToDraft')}</span>
                </button>
              </div>
            </div>

            <div className="border-t border-[var(--separator)] pt-3">
              {reviews.length === 0 ? (
                <p className="py-8 text-center text-xs text-[var(--text-3)]">
                  {t('noReviews')}
                </p>
              ) : (
                <div className="space-y-3">
                  {reviews.map((rv) => (
                    <div
                      key={rv.id}
                      className="rounded-xl bg-[var(--block-2)] p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <UserAvatar
                            userid={rv.operatorUserid}
                            name={rv.operatorName}
                            avatar={rv.operatorAvatar}
                            size="picker"
                          />
                          <span className="text-xs font-semibold text-[var(--text)]">
                            {rv.operatorName}
                          </span>
                          <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-2)]">
                            {t(`reviewAction_${rv.action}` as DictKey)}
                          </span>
                        </div>
                        <span className="text-[11px] tabular-nums text-[var(--text-3)]">
                          {formatTimestamp(rv.createdAt)}
                        </span>
                      </div>
                      {rv.comment && (
                        <p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-[var(--text-2)]">
                          {rv.comment}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 4: PUBLISH LINKS & PERFORMANCE SNAPSHOTS */}
        {tab === 'publish' && liveContent && (
          <div className="space-y-4">
            <div className="space-y-3 rounded-xl bg-[var(--block-2)] p-3.5">
              <p className="text-xs font-semibold text-[var(--text)]">
                {t('addPublishLink')}
              </p>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <div className="space-y-1">
                  <label className="block text-[11px] text-[var(--text-3)]">
                    {t('colChannels')}
                  </label>
                  <AppSelect
                    value={pubChannelId}
                    onValueChange={setPubChannelId}
                    options={channels.map((c) => ({
                      value: c.id,
                      label: c.name,
                    }))}
                  />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <label className="block text-[11px] text-[var(--text-3)]">
                    {t('publishUrlLabel')}
                  </label>
                  <input
                    type="url"
                    value={pubUrl}
                    onChange={(e) => setPubUrl(e.target.value)}
                    placeholder={t('publishUrlPlaceholder')}
                    className="cc-input cc-input-surface"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="space-y-1">
                  <label className="block text-[11px] text-[var(--text-3)]">
                    {t('viewsLabel')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={pubViews}
                    onChange={(e) => setPubViews(e.target.value)}
                    className="cc-input cc-input-surface tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[11px] text-[var(--text-3)]">
                    {t('likesLabel')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={pubLikes}
                    onChange={(e) => setPubLikes(e.target.value)}
                    className="cc-input cc-input-surface tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[11px] text-[var(--text-3)]">
                    {t('commentsLabel')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={pubComments}
                    onChange={(e) => setPubComments(e.target.value)}
                    className="cc-input cc-input-surface tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[11px] text-[var(--text-3)]">
                    {t('sharesLabel')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={pubShares}
                    onChange={(e) => setPubShares(e.target.value)}
                    className="cc-input cc-input-surface tabular-nums"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setPubMarkPublished((v) => !v)}
                  className="flex items-start gap-2 text-left text-xs leading-5 text-[var(--text)]"
                >
                  <span className="flex h-5 shrink-0 items-center">
                    <span
                      className={`inline-flex h-4 w-4 items-center justify-center rounded-[4px] border transition-colors ${
                        pubMarkPublished
                          ? 'border-[var(--brand)] bg-[var(--brand)] text-white'
                          : 'border-[var(--text-4)] bg-transparent'
                      }`}
                    >
                      {pubMarkPublished && (
                        <Check className="h-3 w-3 stroke-[2.5]" />
                      )}
                    </span>
                  </span>
                  <span>{t('markPublishedAfterSave')}</span>
                </button>
                <button
                  type="button"
                  disabled={savingLink}
                  onClick={() => void handleSavePublishLink()}
                  className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white transition-colors cc-hover-primary disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>{t('savePublishLink')}</span>
                </button>
              </div>
            </div>

            {publishLinks.length === 0 ? (
              <p className="py-8 text-center text-xs text-[var(--text-3)]">
                {t('noPublishLinks')}
              </p>
            ) : (
              <div className="space-y-2.5">
                {publishLinks.map((lk) => {
                  const ch = channelMap.get(lk.channelId)
                  return (
                    <div
                      key={lk.id}
                      className="flex flex-col gap-2 rounded-xl bg-[var(--block-2)] p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          {ch && <ChannelChip channel={ch} />}
                          <a
                            href={lk.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex min-w-0 items-center gap-1 truncate text-xs font-medium text-[var(--info-text)] hover:underline"
                          >
                            <span className="truncate">{lk.url}</span>
                            <ExternalLink className="h-3 w-3 shrink-0" />
                          </a>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleRemovePublishLink(lk.id)}
                          aria-label={t('delete')}
                          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center gap-4 text-[11px] tabular-nums text-[var(--text-2)]">
                        <span>
                          {t('viewsLabel')}:{' '}
                          <strong>{formatCompactNumber(lk.views)}</strong>
                        </span>
                        <span>
                          {t('likesLabel')}:{' '}
                          <strong>{formatCompactNumber(lk.likes)}</strong>
                        </span>
                        <span>
                          {t('commentsLabel')}:{' '}
                          <strong>{formatCompactNumber(lk.comments)}</strong>
                        </span>
                        <span>
                          {t('sharesLabel')}:{' '}
                          <strong>{formatCompactNumber(lk.shares)}</strong>
                        </span>
                        {lk.snapshotAt && (
                          <span className="ml-auto text-[var(--text-3)]">
                            {lk.snapshotAt}
                          </span>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </Drawer>
  )
}
