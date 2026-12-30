import { useEffect, useMemo, useRef, useState } from 'react'
import { Building2, ChevronUp, Flag, Sparkles, Tag } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { RiceScoreBadge, StatusBadge } from '@/components/Badges'
import { Drawer } from '@/components/Drawer'
import { OwnerPicker } from '@/components/OwnerPicker'
import { computeRiceScoreClient, roadmapApi } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type {
  BoardDTO,
  CustomerTier,
  FeedbackCategory,
  FeedbackItemDTO,
  FeedbackPriority,
  FeedbackStatus,
  SimilarFeedbackDTO,
} from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

interface FeedbackFormDrawerProps {
  open: boolean
  item: FeedbackItemDTO | null
  boards: Array<BoardDTO>
  defaultBoardId: string
  isAdmin: boolean
  onOpenChange: (open: boolean) => void
  onSaved: (item: FeedbackItemDTO) => void
  onVotedSimilar?: () => void
}

export function FeedbackFormDrawer({
  open,
  item,
  boards,
  defaultBoardId,
  isAdmin,
  onOpenChange,
  onSaved,
  onVotedSimilar,
}: FeedbackFormDrawerProps) {
  const { t } = useLocale()
  const displayItem = useFrozenSnapshot(item, open)
  const isEditing = Boolean(displayItem)

  const activeBoards = useMemo(
    () => boards.filter((b) => !b.archived),
    [boards],
  )

  const titleRef = useRef<HTMLInputElement | null>(null)
  const [boardId, setBoardId] = useState('')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [category, setCategory] = useState<FeedbackCategory>('feature')
  const [priority, setPriority] = useState<FeedbackPriority>('medium')
  const [customerTier, setCustomerTier] = useState<CustomerTier>('standard')
  const [customerName, setCustomerName] = useState('')
  const [status, setStatus] = useState<FeedbackStatus>('under_review')
  const [milestone, setMilestone] = useState('')
  const [tagsRaw, setTagsRaw] = useState('')
  const [ownerUserid, setOwnerUserid] = useState(0)
  const [ownerName, setOwnerName] = useState('')
  const [ownerAvatar, setOwnerAvatar] = useState('')
  const [officialResponse, setOfficialResponse] = useState('')
  const [pinned, setPinned] = useState(false)

  // RICE & Urgency
  const [reach, setReach] = useState('100')
  const [impact, setImpact] = useState('3')
  const [confidence, setConfidence] = useState('80')
  const [effort, setEffort] = useState('2')
  const [urgency, setUrgency] = useState('3')

  // Real-time similar dedupe suggestions
  const [similarItems, setSimilarItems] = useState<Array<SimilarFeedbackDTO>>([])

  const [submitting, setSubmitting] = useState(false)
  const [titleError, setTitleError] = useState(false)

  useEffect(() => {
    if (!open) return
    setTitleError(false)
    setSimilarItems([])
    if (item) {
      setBoardId(item.boardId)
      setTitle(item.title)
      setDescription(item.description)
      setCategory(item.category)
      setPriority(item.priority)
      setCustomerTier(item.customerTier ?? 'standard')
      setCustomerName(item.customerName ?? '')
      setStatus(item.status)
      setMilestone(item.milestone)
      setTagsRaw(item.tags.join(', '))
      setOwnerUserid(item.ownerUserid)
      setOwnerName(item.ownerName)
      setOwnerAvatar(item.ownerAvatar)
      setOfficialResponse(item.officialResponse)
      setPinned(item.pinned)
      setReach(String(item.reach ?? 100))
      setImpact(String(item.impact ?? 3))
      setConfidence(String(item.confidence ?? 80))
      setEffort(String(item.effort ?? 2))
      setUrgency(String(item.urgency ?? 3))
    } else {
      const fallbackBoard =
        activeBoards.find((b) => b.id === defaultBoardId)?.id ??
        activeBoards[0]?.id ??
        ''
      setBoardId(fallbackBoard)
      setTitle('')
      setDescription('')
      setCategory('feature')
      setPriority('medium')
      setCustomerTier('standard')
      setCustomerName('')
      setStatus('under_review')
      setMilestone('')
      setTagsRaw('')
      setOwnerUserid(0)
      setOwnerName('')
      setOwnerAvatar('')
      setOfficialResponse('')
      setPinned(false)
      setReach('100')
      setImpact('3')
      setConfidence('80')
      setEffort('2')
      setUrgency('3')
    }
  }, [open, item, defaultBoardId, activeBoards])

  // Real-time similar feedback lookup while typing title (creation mode)
  useEffect(() => {
    if (!open || item) {
      setSimilarItems([])
      return
    }
    const q = title.trim()
    if (q.length < 2) {
      setSimilarItems([])
      return
    }
    let cancelled = false
    const timer = setTimeout(() => {
      const targetBoard = activeBoards.find((b) => b.id === boardId)
      const promise =
        targetBoard && targetBoard.isPublic
          ? roadmapApi
              .findPublicSimilar(targetBoard.slug, q, 4)
              .catch(() => roadmapApi.findSimilarItems(boardId, q, 4))
          : roadmapApi.findSimilarItems(boardId, q, 4)
      promise
        .then((res) => {
          if (!cancelled) setSimilarItems(res.items)
        })
        .catch(() => {
          if (!cancelled) setSimilarItems([])
        })
    }, 260)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [open, item, title, boardId, activeBoards])

  const liveRice = useMemo(
    () =>
      computeRiceScoreClient(
        Number(reach) || 100,
        Number(impact) || 3,
        Number(confidence) || 80,
        Number(effort) || 2,
      ),
    [reach, impact, confidence, effort],
  )

  const handleVoteSimilar = async (sim: SimilarFeedbackDTO) => {
    try {
      const res = await roadmapApi.toggleVote(sim.id)
      setSimilarItems((prev) =>
        prev.map((x) =>
          x.id === sim.id
            ? { ...x, votedByMe: res.voted, voteCount: res.voteCount }
            : x,
        ),
      )
      onVotedSimilar?.()
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('loadFailed'),
      )
    }
  }

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault()
    if (!title.trim()) {
      setTitleError(true)
      titleRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      if (window.matchMedia('(pointer: fine)').matches) {
        titleRef.current?.focus({ preventScroll: true })
      }
      return
    }
    setSubmitting(true)
    try {
      const tags = tagsRaw
        .split(/[,，]/)
        .map((s) => s.trim())
        .filter(Boolean)

      if (item) {
        const payload: Parameters<typeof roadmapApi.updateItem>[1] = {
          title: title.trim(),
          description: description.trim(),
          category,
          priority,
          tags,
          customerTier,
          customerName: customerName.trim(),
        }
        if (isAdmin) {
          payload.boardId = boardId || undefined
          payload.status = status
          payload.milestone = milestone.trim()
          payload.ownerUserid = ownerUserid
          payload.ownerName = ownerName
          payload.ownerAvatar = ownerAvatar
          payload.officialResponse = officialResponse.trim()
          payload.pinned = pinned
          payload.reach = Number(reach) || 100
          payload.impact = Number(impact) || 3
          payload.confidence = Number(confidence) || 80
          payload.effort = Math.max(0.5, Number(effort) || 2)
          payload.urgency = Number(urgency) || 3
        }
        const res = await roadmapApi.updateItem(item.id, payload)
        await showToast(
          'success',
          res.notified ? t('shippedNotified') : t('savedSuccess'),
        )
        onSaved(res.item)
        onOpenChange(false)
      } else {
        const res = await roadmapApi.createItem({
          boardId: boardId || undefined,
          title: title.trim(),
          description: description.trim(),
          category,
          priority,
          tags,
          customerTier,
          customerName: customerName.trim(),
          ...(isAdmin
            ? {
                status,
                milestone: milestone.trim(),
                ownerUserid,
                ownerName,
                ownerAvatar,
                officialResponse: officialResponse.trim(),
                pinned,
                reach: Number(reach) || 100,
                impact: Number(impact) || 3,
                confidence: Number(confidence) || 80,
                effort: Math.max(0.5, Number(effort) || 2),
                urgency: Number(urgency) || 3,
              }
            : {}),
        })
        await showToast('success', t('createdSuccess'))
        onSaved(res.item)
        onOpenChange(false)
      }
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('loadFailed'),
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      sizeClassName="md:max-w-[560px]"
      title={isEditing ? t('editFeedbackTitle') : t('createFeedbackTitle')}
      description={displayItem ? displayItem.code : undefined}
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] whitespace-nowrap rm-hover-button"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleSubmit()}
            className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white whitespace-nowrap rm-hover-primary disabled:opacity-50"
          >
            {submitting ? t('saving') : isEditing ? t('save') : t('submit')}
          </button>
        </>
      }
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        {activeBoards.length > 1 && (!isEditing || isAdmin) ? (
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('spaceFieldLabel')}
            </label>
            <AppSelect
              value={boardId}
              onValueChange={setBoardId}
              options={activeBoards.map((b) => ({
                value: b.id,
                label: b.name,
              }))}
            />
          </div>
        ) : null}

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[var(--text-2)]">
            {t('fieldTitle')}{' '}
            <span className="text-[var(--danger-text)]">*</span>
          </label>
          <input
            ref={titleRef}
            type="text"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value)
              if (titleError) setTitleError(false)
            }}
            placeholder={t('fieldTitlePlaceholder')}
            className={`rm-input ${
              titleError ? '!border-[var(--danger)]' : ''
            }`}
          />

          {/* 实时相似需求防重提示 */}
          {!isEditing && similarItems.length > 0 ? (
            <div className="mt-2 rounded-xl bg-[var(--block-2)] p-3 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--primary-text)]">
                <Sparkles className="h-3.5 w-3.5 shrink-0" />
                <span>{t('similarTitle')}</span>
              </div>
              <div className="space-y-1.5">
                {similarItems.map((sim) => (
                  <div
                    key={sim.id}
                    className="flex items-center justify-between gap-2 rounded-lg bg-[var(--block)] px-2.5 py-2"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-1.5 text-xs">
                        <span className="shrink-0 font-mono text-[11px] text-[var(--text-3)]">
                          {sim.code}
                        </span>
                        <span className="truncate font-medium text-[var(--text)]">
                          {sim.title}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <StatusBadge status={sim.status} />
                        <span className="text-[11px] text-[var(--text-3)] tabular-nums">
                          {t('similarMatchLabel')} {sim.similarityScore}%
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleVoteSimilar(sim)}
                      className={`inline-flex h-7 shrink-0 items-center gap-1 rounded-lg px-2 text-xs font-semibold tabular-nums whitespace-nowrap transition-colors ${
                        sim.votedByMe
                          ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                          : 'bg-[var(--fill)] text-[var(--text-2)] rm-hover-fill'
                      }`}
                    >
                      <ChevronUp className="h-3.5 w-3.5 shrink-0" />
                      <span>{sim.voteCount}</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[var(--text-2)]">
            {t('fieldDesc')}
          </label>
          <textarea
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t('fieldDescPlaceholder')}
            className="rm-textarea"
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('fieldCategory')}
            </label>
            <AppSelect
              value={category}
              onValueChange={(v) => setCategory(v as FeedbackCategory)}
              options={[
                { value: 'feature', label: t('catFeature') },
                { value: 'improvement', label: t('catImprovement') },
                { value: 'bug', label: t('catBug') },
                { value: 'integration', label: t('catIntegration') },
                { value: 'ux', label: t('catUx') },
              ]}
            />
          </div>
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('fieldPriority')}
            </label>
            <AppSelect
              value={priority}
              onValueChange={(v) => setPriority(v as FeedbackPriority)}
              options={[
                { value: 'low', label: t('prioLow') },
                { value: 'medium', label: t('prioMedium') },
                { value: 'high', label: t('prioHigh') },
                { value: 'urgent', label: t('prioUrgent') },
              ]}
            />
          </div>
        </div>

        {/* 客户价值等级与关联客户名 */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('fieldCustomerTier')}
            </label>
            <AppSelect
              value={customerTier}
              onValueChange={(v) => setCustomerTier(v as CustomerTier)}
              options={[
                { value: 'standard', label: t('tierStandard') },
                { value: 'core', label: t('tierCore') },
                { value: 'strategic', label: t('tierStrategic') },
              ]}
            />
          </div>
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('fieldCustomerName')}
            </label>
            <div className="flex h-8 pointer-coarse:h-10 items-center gap-2 rounded-lg pointer-coarse:rounded-[10px] border-[1.5px] border-transparent bg-[var(--fill)] px-3 transition-colors focus-within:border-[var(--input-border-focus)] focus-within:bg-[var(--block)] hover:border-[var(--input-border-hover)]">
              <Building2 className="size-4 shrink-0 text-[var(--text-3)]" />
              <input
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder={t('fieldCustomerNamePlaceholder')}
                className="min-w-0 flex-1 bg-transparent text-[14px] pointer-coarse:text-[16px] text-[var(--text)] placeholder:text-[var(--text-3)] focus:outline-none"
              />
            </div>
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[var(--text-2)]">
            {t('fieldTags')}
          </label>
          <div className="flex h-8 pointer-coarse:h-10 items-center gap-2 rounded-lg pointer-coarse:rounded-[10px] border-[1.5px] border-transparent bg-[var(--fill)] px-3 transition-colors focus-within:border-[var(--input-border-focus)] focus-within:bg-[var(--block)] hover:border-[var(--input-border-hover)]">
            <Tag className="size-4 shrink-0 text-[var(--text-3)]" />
            <input
              type="text"
              value={tagsRaw}
              onChange={(e) => setTagsRaw(e.target.value)}
              placeholder={t('fieldTagsPlaceholder')}
              className="min-w-0 flex-1 bg-transparent text-[14px] pointer-coarse:text-[16px] text-[var(--text)] placeholder:text-[var(--text-3)] focus:outline-none"
            />
          </div>
        </div>

        {isAdmin ? (
          <>
            {/* RICE 评分与影响×紧急度 */}
            <div className="border-t border-[var(--separator)] pt-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--text-2)]">
                  {t('riceSectionTitle')}
                </span>
                <RiceScoreBadge score={liveRice} />
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-[var(--text-3)]">
                    {t('riceReach')}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={100000}
                    value={reach}
                    onChange={(e) => setReach(e.target.value)}
                    className="rm-input tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-[var(--text-3)]">
                    {t('riceImpact')}
                  </label>
                  <AppSelect
                    value={impact}
                    onValueChange={setImpact}
                    options={[1, 2, 3, 4, 5].map((n) => ({
                      value: String(n),
                      label: String(n),
                    }))}
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-[var(--text-3)]">
                    {t('riceConfidence')}
                  </label>
                  <input
                    type="number"
                    min={10}
                    max={100}
                    step={5}
                    value={confidence}
                    onChange={(e) => setConfidence(e.target.value)}
                    className="rm-input tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-[var(--text-3)]">
                    {t('riceEffort')}
                  </label>
                  <input
                    type="number"
                    min={0.5}
                    max={1000}
                    step={0.5}
                    value={effort}
                    onChange={(e) => setEffort(e.target.value)}
                    className="rm-input tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-[var(--text-3)]">
                    {t('riceUrgency')}
                  </label>
                  <AppSelect
                    value={urgency}
                    onValueChange={setUrgency}
                    options={[1, 2, 3, 4, 5].map((n) => ({
                      value: String(n),
                      label: String(n),
                    }))}
                  />
                </div>
              </div>
            </div>

            <div className="border-t border-[var(--separator)] pt-4 space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[var(--text-2)]">
                    {t('fieldStatus')}
                  </label>
                  <AppSelect
                    value={status}
                    onValueChange={(v) => setStatus(v as FeedbackStatus)}
                    options={[
                      { value: 'under_review', label: t('statusUnderReview') },
                      { value: 'planned', label: t('statusPlanned') },
                      { value: 'in_progress', label: t('statusInProgress') },
                      { value: 'shipped', label: t('statusShipped') },
                      { value: 'declined', label: t('statusDeclined') },
                    ]}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[var(--text-2)]">
                    {t('fieldMilestone')}
                  </label>
                  <div className="flex h-8 pointer-coarse:h-10 items-center gap-2 rounded-lg pointer-coarse:rounded-[10px] border-[1.5px] border-transparent bg-[var(--fill)] px-3 transition-colors focus-within:border-[var(--input-border-focus)] focus-within:bg-[var(--block)] hover:border-[var(--input-border-hover)]">
                    <Flag className="size-4 shrink-0 text-[var(--text-3)]" />
                    <input
                      type="text"
                      value={milestone}
                      onChange={(e) => setMilestone(e.target.value)}
                      placeholder={t('fieldMilestonePlaceholder')}
                      className="min-w-0 flex-1 bg-transparent text-[14px] pointer-coarse:text-[16px] text-[var(--text)] placeholder:text-[var(--text-3)] focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[var(--text-2)]">
                  {t('fieldOwner')}
                </label>
                <OwnerPicker
                  userid={ownerUserid}
                  name={ownerName}
                  avatar={ownerAvatar}
                  onChange={(u) => {
                    if (u) {
                      setOwnerUserid(u.userid)
                      setOwnerName(u.nickname)
                      setOwnerAvatar(u.avatar || '')
                    } else {
                      setOwnerUserid(0)
                      setOwnerName('')
                      setOwnerAvatar('')
                    }
                  }}
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[var(--text-2)]">
                  {t('fieldOfficialResponse')}
                </label>
                <textarea
                  rows={2}
                  value={officialResponse}
                  onChange={(e) => setOfficialResponse(e.target.value)}
                  placeholder={t('fieldOfficialResponsePlaceholder')}
                  className="rm-textarea"
                />
              </div>

              <div className="flex items-center justify-between gap-3 py-1">
                <span className="text-xs font-medium text-[var(--text)]">
                  {t('fieldPinned')}
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={pinned}
                  onClick={() => setPinned((v) => !v)}
                  className="rm-switch"
                />
              </div>
            </div>
          </>
        ) : null}
      </form>
    </Drawer>
  )
}
