import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  EyeOff,
  FileDown,
  History,
  ListTodo,
  Lock,
  MessageSquare,
  PanelLeft,
  PanelRight,
  Printer,
  RotateCcw,
  Send,
  Share2,
  ShieldAlert,
  Upload,
  UserPlus,
  XCircle,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { PrintChecklistModal } from '@/components/PrintChecklistModal'
import {
  ProofCanvas,
  type CompareMode,
  type DraftShape,
  type DrawTool,
} from '@/components/ProofCanvas'
import { RoundDrawer } from '@/components/RoundDrawer'
import { ShareDrawer } from '@/components/ShareDrawer'
import { StatusBadge } from '@/components/StatusBadge'
import { UploadDrawer } from '@/components/UploadDrawer'
import { api } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { formatBytes, formatTimecode } from '@/lib/coords'
import {
  confirmAction,
  createProofTaskSafe,
  openUserCardSafe,
  pickUsersSafe,
  showToast,
} from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type {
  Annotation,
  Asset,
  Folder,
  Project,
  ReviewRound,
  RoundTemplate,
  User,
  Version,
} from '@/lib/types'

export interface ProofStudioPageProps {
  assetId: string
  initialVersionId?: string
  initialAnnotationId?: string
  currentUser: User | null
  projects: Project[]
  folders: Folder[]
  templates: RoundTemplate[]
  onBack: () => void
  onChanged: () => void
}

export function ProofStudioPage({
  assetId,
  initialVersionId,
  initialAnnotationId,
  currentUser,
  projects,
  folders,
  templates,
  onBack,
  onChanged,
}: ProofStudioPageProps) {
  const { t } = useI18n()
  const [asset, setAsset] = useState<Asset | null>(null)
  const [project, setProject] = useState<Project | null>(null)
  const [rounds, setRounds] = useState<ReviewRound[]>([])
  const [activeVersionId, setActiveVersionId] = useState(initialVersionId || '')
  const [compareVersionId, setCompareVersionId] = useState('')
  const [compareMode, setCompareMode] = useState<CompareMode>('single')
  const [annotations, setAnnotations] = useState<Annotation[]>([])
  const [selectedAnnId, setSelectedAnnId] = useState<string | null>(initialAnnotationId || null)
  const [focusedInitialAnn, setFocusedInitialAnn] = useState(false)
  const [loading, setLoading] = useState(true)

  // Rail & mobile sheet toggles
  const [showLeftRail, setShowLeftRail] = useState(true)
  const [showRightRail, setShowRightRail] = useState(true)
  const [mobileCommentsOpen, setMobileCommentsOpen] = useState(false)

  // Filters & batch selection
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'resolved'>('all')
  const [visFilter, setVisFilter] = useState<'all' | 'internal' | 'external'>('all')
  const [onlyMineAssigned, setOnlyMineAssigned] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())

  // Canvas state
  const [activeTool, setActiveTool] = useState<DrawTool>('point')
  const [pageNum, setPageNum] = useState(1)
  const [videoTimeMS, setVideoTimeMS] = useState(0)
  const [rangeStartMS, setRangeStartMS] = useState<number | null>(null)
  const [rangeEndMS, setRangeEndMS] = useState<number | null>(null)

  // Draft annotation composer
  const [draftShape, setDraftShape] = useState<DraftShape | null>(null)
  const [draftBody, setDraftBody] = useState('')
  const [draftVis, setDraftVis] = useState<'external' | 'internal'>('external')
  const [draftBlocking, setDraftBlocking] = useState(false)
  const [submittingAnn, setSubmittingAnn] = useState(false)

  // Replies
  const [replyTexts, setReplyTexts] = useState<Record<string, string>>({})

  // Drawers & modals
  const [uploadOpen, setUploadOpen] = useState(false)
  const [roundOpen, setRoundOpen] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const [printOpen, setPrintOpen] = useState(false)

  useBackLayer(true, onBack, { escape: false })

  const loadAsset = useCallback(async () => {
    try {
      const res = await api.getAsset(assetId)
      setAsset(res.asset)
      setProject(res.project)
      setRounds(res.rounds)
      const versions = res.asset.versions || []
      setActiveVersionId((prev) => {
        if (prev && versions.some((v) => v.id === prev)) return prev
        return versions[0]?.id || ''
      })
      if (versions.length >= 2) {
        setCompareVersionId((prev) => prev || versions[1].id)
      }
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : 'Failed to load asset')
    } finally {
      setLoading(false)
    }
  }, [assetId])

  useEffect(() => {
    void loadAsset()
  }, [loadAsset])

  const loadAnnotations = useCallback(async (verId: string) => {
    if (!verId) return
    try {
      const res = await api.listAnnotations(verId)
      setAnnotations(res.annotations)
    } catch {
      // ignore
    }
  }, [])

  useEffect(() => {
    if (activeVersionId) {
      void loadAnnotations(activeVersionId)
    }
  }, [activeVersionId, loadAnnotations])

  const versions = asset?.versions || []
  const activeVersion = useMemo<Version | null>(
    () => versions.find((v) => v.id === activeVersionId) || versions[0] || null,
    [versions, activeVersionId],
  )
  const compareVersion = useMemo<Version | null>(
    () =>
      versions.find(
        (v) => v.id === compareVersionId && v.id !== activeVersion?.id,
      ) ||
      versions.find((v) => v.id !== activeVersion?.id) ||
      null,
    [versions, compareVersionId, activeVersion],
  )

  const activeRound = useMemo<ReviewRound | null>(() => {
    if (!activeVersion) return null
    return (
      rounds.find((r) => r.version_id === activeVersion.id && r.status !== 'archived') ||
      rounds[0] ||
      null
    )
  }, [rounds, activeVersion])

  const filteredAnnotations = useMemo(() => {
    return annotations.filter((a) => {
      if (statusFilter !== 'all' && a.status !== statusFilter) return false
      if (visFilter !== 'all' && a.visibility !== visFilter) return false
      if (onlyMineAssigned && currentUser && a.assignee_id !== currentUser.id) {
        return false
      }
      return true
    })
  }, [annotations, statusFilter, visFilter, onlyMineAssigned, currentUser])

  const selectAndFocusAnnotation = useCallback((ann: Annotation) => {
    setSelectedAnnId(ann.id)
    if (ann.page_num > 0) setPageNum(ann.page_num)
    if (ann.time_start_ms !== null && ann.time_start_ms !== undefined) {
      setVideoTimeMS(ann.time_start_ms)
    }
  }, [])

  useEffect(() => {
    if (!initialAnnotationId || focusedInitialAnn || annotations.length === 0) return
    const target = annotations.find((a) => a.id === initialAnnotationId)
    if (target) {
      selectAndFocusAnnotation(target)
      setFocusedInitialAnn(true)
    }
  }, [initialAnnotationId, focusedInitialAnn, annotations, selectAndFocusAnnotation])

  // Keyboard shortcuts: `[` previous annotation, `]` next annotation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      if (filteredAnnotations.length === 0) return
      if (e.key === '[' || e.key === ']') {
        e.preventDefault()
        const idx = filteredAnnotations.findIndex((a) => a.id === selectedAnnId)
        const nextIdx =
          e.key === ']'
            ? (idx + 1) % filteredAnnotations.length
            : (idx - 1 + filteredAnnotations.length) % filteredAnnotations.length
        selectAndFocusAnnotation(filteredAnnotations[nextIdx])
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [filteredAnnotations, selectedAnnId, selectAndFocusAnnotation])

  const handleSubmitDraft = async () => {
    if (!activeVersion || !draftShape || !draftBody.trim()) return
    setSubmittingAnn(true)
    try {
      const res = await api.createAnnotation(activeVersion.id, {
        round_id: activeRound?.id || '',
        visibility: draftVis,
        shape_type: draftShape.shape_type,
        page_num: draftShape.page_num,
        x: draftShape.x,
        y: draftShape.y,
        w: draftShape.w,
        h: draftShape.h,
        points: draftShape.points,
        pdf_rotation: draftShape.pdf_rotation,
        pdf_crop_box: draftShape.pdf_crop_box,
        time_start_ms: draftShape.time_start_ms,
        time_end_ms: draftShape.time_end_ms,
        body: draftBody.trim(),
        is_blocking: draftBlocking,
      })
      setAnnotations((prev) => [...prev, res.annotation])
      setSelectedAnnId(res.annotation.id)
      setDraftShape(null)
      setDraftBody('')
      setDraftBlocking(false)
      setRangeStartMS(null)
      setRangeEndMS(null)
      await loadAsset()
      onChanged()
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : 'Failed to create annotation')
    } finally {
      setSubmittingAnn(false)
    }
  }

  const handleToggleResolve = async (ann: Annotation) => {
    const nextStatus = ann.status === 'resolved' ? 'open' : 'resolved'
    try {
      const res = await api.updateAnnotation(ann.id, { status: nextStatus })
      setAnnotations((prev) =>
        prev.map((item) => (item.id === ann.id ? res.annotation : item)),
      )
      await loadAsset()
      onChanged()
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : 'Update failed')
    }
  }

  const handleConfirmRepositioned = async (ann: Annotation) => {
    try {
      const res = await api.updateAnnotation(ann.id, { needs_reposition: false })
      setAnnotations((prev) =>
        prev.map((item) => (item.id === ann.id ? res.annotation : item)),
      )
      await showToast('success', t('confirmRepositioned'))
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : 'Update failed')
    }
  }

  const handleSendReply = async (ann: Annotation) => {
    const text = (replyTexts[ann.id] || '').trim()
    if (!text) return
    try {
      const res = await api.addReply(ann.id, text)
      setAnnotations((prev) =>
        prev.map((item) =>
          item.id === ann.id
            ? { ...item, replies: [...item.replies, res.reply] }
            : item,
        ),
      )
      setReplyTexts((prev) => ({ ...prev, [ann.id]: '' }))
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : 'Reply failed')
    }
  }

  const handleBatchAssign = async () => {
    if (selectedIds.size === 0) return
    const res = await pickUsersSafe({ max: 1, title: t('batchAssign') })
    if (res.status !== 'picked' || res.users.length === 0) return
    const u = res.users[0]
    try {
      await api.batchAssignAnnotations(Array.from(selectedIds), u.userid, u.nickname)
      setSelectedIds(new Set())
      if (activeVersion) await loadAnnotations(activeVersion.id)
      await showToast('success', `${t('batchAssign')} -> ${u.nickname}`)
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : 'Assign failed')
    }
  }

  const handleConvertToTask = async (ann: Annotation) => {
    if (!asset || !activeVersion) return
    const anchorLabel =
      activeVersion.media_kind === 'video'
        ? `Timecode ${formatTimecode(ann.time_start_ms)}`
        : activeVersion.media_kind === 'pdf'
          ? `Page ${ann.page_num} (${Math.round(ann.x * 100)}%, ${Math.round(ann.y * 100)}%)`
          : `Position (${Math.round(ann.x * 100)}%, ${Math.round(ann.y * 100)}%)`
    const deepLink = `${window.location.origin}/apps/proof/?asset=${asset.id}&version=${activeVersion.id}&ann=${ann.id}`
    // Never leak internal-only commentary into shared task body
    const publicSummary =
      ann.visibility === 'internal'
        ? `Proofing item #${ann.number} requires follow-up (see internal review studio for restricted details).`
        : ann.body
    const created = await createProofTaskSafe({
      name: `[${asset.code} v${activeVersion.version_num}] #${ann.number} Proofing Follow-up`,
      assetCode: asset.code,
      versionNum: activeVersion.version_num,
      anchorLabel,
      deepLink,
      publicSummary,
      owner: ann.assignee_id ? [ann.assignee_id] : undefined,
    })
    if (created) {
      try {
        const updated = await api.updateAnnotation(ann.id, {
          linked_task_id: created.taskId,
        })
        setAnnotations((prev) =>
          prev.map((item) => (item.id === ann.id ? updated.annotation : item)),
        )
        await showToast('success', `${t('linkedTask')} #${created.taskId}`)
      } catch {
        // ignore
      }
    } else {
      await showToast('info', t('taskCancelledOrUnavailable'))
    }
  }

  const handleDecision = async (
    action: 'approved' | 'changes_requested' | 'revoked',
  ) => {
    if (!activeRound || !activeVersion) return
    if (action === 'changes_requested' || action === 'revoked') {
      const ok = await confirmAction({
        title: action === 'revoked' ? t('revokeDecision') : t('requestChanges'),
        content: t('decisionConfirmDesc'),
        okType: action === 'revoked' ? 'warning' : 'primary',
      })
      if (!ok) return
    }
    try {
      await api.submitDecision(activeRound.id, {
        version_id: activeVersion.id,
        action,
      })
      await loadAsset()
      onChanged()
      await showToast('success', t('decisionSaved'))
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : 'Decision failed')
    }
  }

  const handleLock = async () => {
    if (!activeRound) return
    const ok = await confirmAction({
      title: t('lockVersion'),
      content: t('lockConfirmDesc'),
      okType: 'primary',
    })
    if (!ok) return
    try {
      await api.lockRound(activeRound.id, 'Final approved & locked')
      await loadAsset()
      onChanged()
      await showToast('success', t('statusLocked'))
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : 'Lock failed')
    }
  }

  const handleCarryOver = async () => {
    if (!activeVersion || !compareVersion) return
    const ok = await confirmAction({
      title: t('carryOver'),
      content: t('carryOverConfirmDesc'),
    })
    if (!ok) return
    try {
      const res = await api.carryOverAnnotations(
        activeVersion.id,
        compareVersion.id,
      )
      setAnnotations(res.annotations)
      await loadAsset()
      await showToast('success', t('carryOver'))
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : 'Carry-over failed')
    }
  }

  if (loading || !asset || !activeVersion) {
    return (
      <div className="flex h-full flex-col">
        <header className="pf-app-header">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1.5 rounded-lg bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--text)]"
          >
            <ArrowLeft className="h-4 w-4" />
            {t('back')}
          </button>
        </header>
        <div className="flex flex-1 items-center justify-center text-sm text-[var(--text-3)]">
          {t('loadingStudio')}
        </div>
      </div>
    )
  }

  const isLocked = activeVersion.status === 'locked'

  const renderAnnotationRail = () => (
    <div className="flex h-full flex-col overflow-hidden rounded-2xl bg-[var(--block)]">
      <div className="shrink-0 space-y-2 border-b border-[var(--separator)] p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <MessageSquare className="h-4 w-4 text-[var(--primary-text)]" />
            <span className="text-sm font-semibold text-[var(--text)]">
              {t('annotations')}
            </span>
            <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[var(--fill)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--text-2)]">
              <span>{filteredAnnotations.length}</span>
            </span>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={filteredAnnotations.length === 0}
              onClick={() => {
                const idx = filteredAnnotations.findIndex((a) => a.id === selectedAnnId)
                const next = (idx - 1 + filteredAnnotations.length) % filteredAnnotations.length
                selectAndFocusAnnotation(filteredAnnotations[next])
              }}
              title={t('prevAnnotation')}
              className="inline-flex h-6 w-6 items-center justify-center rounded bg-[var(--fill)] text-[var(--text-2)] pf-hover-fill disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={filteredAnnotations.length === 0}
              onClick={() => {
                const idx = filteredAnnotations.findIndex((a) => a.id === selectedAnnId)
                const next = (idx + 1) % filteredAnnotations.length
                selectAndFocusAnnotation(filteredAnnotations[next])
              }}
              title={t('nextAnnotation')}
              className="inline-flex h-6 w-6 items-center justify-center rounded bg-[var(--fill)] text-[var(--text-2)] pf-hover-fill disabled:opacity-40"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <AppSelect
            variant="pill"
            value={statusFilter}
            onValueChange={(v) => setStatusFilter(v as 'all' | 'open' | 'resolved')}
            options={[
              { value: 'all', label: t('filterAll') },
              { value: 'open', label: t('filterOpen') },
              { value: 'resolved', label: t('filterResolved') },
            ]}
          />
          <AppSelect
            variant="pill"
            value={visFilter}
            onValueChange={(v) => setVisFilter(v as 'all' | 'internal' | 'external')}
            options={[
              { value: 'all', label: t('filterAll') },
              { value: 'internal', label: t('filterInternal') },
              { value: 'external', label: t('filterExternal') },
            ]}
          />
          <button
            type="button"
            onClick={() => setOnlyMineAssigned((v) => !v)}
            className={`inline-flex h-8 items-center rounded-full px-2.5 text-xs font-medium ${
              onlyMineAssigned
                ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                : 'bg-[var(--fill)] text-[var(--text-2)]'
            }`}
          >
            {t('assignedToMe')}
          </button>
        </div>

        {selectedIds.size > 0 && (
          <div className="flex items-center justify-between rounded-lg bg-[var(--primary-soft)] px-2.5 py-1.5 text-xs">
            <span className="font-medium text-[var(--primary-text)]">
              {selectedIds.size} {t('selectedUnit')}
            </span>
            <button
              type="button"
              onClick={() => void handleBatchAssign()}
              className="inline-flex items-center gap-1 font-medium text-[var(--primary-text)] underline"
            >
              <UserPlus className="h-3.5 w-3.5" />
              {t('batchAssign')}
            </button>
          </div>
        )}
      </div>

      {/* Inline Draft Composer when user places a shape on canvas */}
      {draftShape && !isLocked && (
        <div className="shrink-0 space-y-2 border-b border-[var(--separator)] bg-[var(--primary-soft)]/50 p-3">
          <div className="flex items-center justify-between text-xs font-medium text-[var(--primary-text)]">
            <span>
              {t('addAnnotation')} ({draftShape.shape_type}
              {draftShape.time_start_ms !== null
                ? ` · ${formatTimecode(draftShape.time_start_ms)}`
                : ''}
              )
            </span>
            <button
              type="button"
              onClick={() => setDraftShape(null)}
              className="text-[var(--text-3)] hover:text-[var(--text)]"
            >
              {t('cancel')}
            </button>
          </div>
          <textarea
            value={draftBody}
            onChange={(e) => setDraftBody(e.target.value)}
            placeholder={t('draftBodyPlaceholder')}
            rows={2}
            className="pf-textarea"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setDraftVis('external')}
                className={`h-[26px] rounded-[10px] px-2 font-medium ${
                  draftVis === 'external'
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)]'
                }`}
              >
                {t('visExternal')}
              </button>
              <button
                type="button"
                onClick={() => setDraftVis('internal')}
                className={`h-[26px] rounded-[10px] px-2 font-medium ${
                  draftVis === 'internal'
                    ? 'bg-[var(--segment)] text-[var(--warning-text)]'
                    : 'text-[var(--text-2)]'
                }`}
              >
                {t('visInternal')}
              </button>
            </div>
            <label className="inline-flex items-center gap-1.5 text-xs text-[var(--text-2)] cursor-pointer">
              <input
                type="checkbox"
                checked={draftBlocking}
                onChange={(e) => setDraftBlocking(e.target.checked)}
                className="accent-[var(--danger)]"
              />
              <span>{t('blockingBadge')}</span>
            </label>
          </div>
          <button
            type="button"
            disabled={submittingAnn || !draftBody.trim()}
            onClick={() => void handleSubmitDraft()}
            className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--brand)] text-xs font-medium text-white pf-hover-primary disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            {t('addAnnotation')}
          </button>
        </div>
      )}

      {/* Annotations List */}
      <div className="min-h-0 flex-1 divide-y divide-[var(--separator)] overflow-y-auto overscroll-contain">
        {filteredAnnotations.length === 0 ? (
          <div className="p-6 text-center text-xs text-[var(--text-3)]">
            {t('emptyAnnotationsHint')}
          </div>
        ) : (
          filteredAnnotations.map((ann) => {
            const selected = ann.id === selectedAnnId
            const checked = selectedIds.has(ann.id)
            return (
              <div
                key={ann.id}
                onClick={() => selectAndFocusAnnotation(ann)}
                className={`cursor-pointer p-3 transition-colors ${
                  selected ? 'bg-[var(--primary-soft)]/50' : 'pf-hover-block'
                }`}
              >
                <div className="flex items-start gap-2">
                  <span
                    className="flex h-5 items-center"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => {
                        setSelectedIds((prev) => {
                          const next = new Set(prev)
                          if (e.target.checked) next.add(ann.id)
                          else next.delete(ann.id)
                          return next
                        })
                      }}
                      className="accent-[var(--brand)]"
                    />
                  </span>
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[var(--info)] px-1 text-[10px] font-semibold leading-none tabular-nums text-white">
                        <span>{ann.number}</span>
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          if (ann.author_id > 0) void openUserCardSafe(ann.author_id)
                        }}
                        className="truncate text-xs font-medium text-[var(--text)] hover:underline"
                      >
                        {ann.author_name}
                      </button>
                      {ann.visibility === 'internal' && (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--warning-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--warning-text)]">
                          <EyeOff className="h-2.5 w-2.5" />
                          {t('internalBadge')}
                        </span>
                      )}
                      {ann.is_blocking && ann.status === 'open' && (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--danger-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--danger-text)]">
                          <ShieldAlert className="h-2.5 w-2.5" />
                          {t('blockingBadge')}
                        </span>
                      )}
                      {ann.time_start_ms !== null &&
                        ann.time_start_ms !== undefined && (
                          <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[var(--text-2)]">
                            {formatTimecode(ann.time_start_ms)}
                            {ann.time_end_ms ? `–${formatTimecode(ann.time_end_ms)}` : ''}
                          </span>
                        )}
                      {activeVersion.media_kind === 'pdf' && (
                        <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 text-[10px] tabular-nums text-[var(--text-2)]">
                          P{ann.page_num}
                        </span>
                      )}
                    </div>

                    {ann.needs_reposition && (
                      <div className="flex items-center justify-between gap-2 rounded-lg bg-[var(--warning-soft)] px-2 py-1 text-[11px] text-[var(--warning-text)]">
                        <span className="inline-flex items-center gap-1">
                          <AlertTriangle className="h-3 w-3 shrink-0" />
                          {t('repositionBadge')}
                          {ann.reposition_reason
                            ? ` (${
                                ann.reposition_reason === 'duration_shorter'
                                  ? t('reasonDurationShorter')
                                  : ann.reposition_reason === 'duration_changed'
                                    ? t('reasonDurationChanged')
                                    : ann.reposition_reason === 'page_out_of_range'
                                      ? t('reasonPageOutOfRange')
                                      : t('reasonDimensionsChanged')
                              })`
                            : ''}
                        </span>
                        {!isLocked && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              void handleConfirmRepositioned(ann)
                            }}
                            className="font-semibold underline whitespace-nowrap"
                          >
                            {t('confirmRepositioned')}
                          </button>
                        )}
                      </div>
                    )}

                    <p
                      className={`text-xs leading-relaxed ${
                        ann.status === 'resolved'
                          ? 'text-[var(--text-3)] line-through'
                          : 'text-[var(--text)]'
                      }`}
                    >
                      {ann.body}
                    </p>

                    <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px] text-[var(--text-3)]">
                      {!isLocked && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            void handleToggleResolve(ann)
                          }}
                          className="inline-flex items-center gap-1 font-medium text-[var(--primary-text)] hover:underline"
                        >
                          <Check className="h-3 w-3" />
                          {ann.status === 'resolved' ? t('reopen') : t('resolve')}
                        </button>
                      )}
                      {ann.assignee_name && <span>@{ann.assignee_name}</span>}
                      {ann.linked_task_id ? (
                        <span className="inline-flex items-center gap-0.5 text-[var(--info-text)]">
                          <ExternalLink className="h-3 w-3" />
                          #{ann.linked_task_id}
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            void handleConvertToTask(ann)
                          }}
                          className="inline-flex items-center gap-0.5 text-[var(--text-2)] hover:text-[var(--text)]"
                        >
                          <ListTodo className="h-3 w-3" />
                          {t('convertToTask')}
                        </button>
                      )}
                    </div>

                    {/* Replies */}
                    {ann.replies.length > 0 && (
                      <div className="mt-2 space-y-1.5 border-l-2 border-[var(--separator)] pl-2.5">
                        {ann.replies.map((rep) => (
                          <div key={rep.id} className="text-[11px]">
                            <span className="font-medium text-[var(--text)]">
                              {rep.author_name}
                            </span>
                            <p className="text-[var(--text-2)]">{rep.body}</p>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Quick reply input when selected */}
                    {selected && !isLocked && (
                      <div
                        className="mt-2 flex items-center gap-1.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="text"
                          value={replyTexts[ann.id] || ''}
                          onChange={(e) =>
                            setReplyTexts((prev) => ({
                              ...prev,
                              [ann.id]: e.target.value,
                            }))
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void handleSendReply(ann)
                          }}
                          placeholder={t('replyPlaceholder')}
                          className="pf-input"
                        />
                        <button
                          type="button"
                          onClick={() => void handleSendReply(ann)}
                          className="inline-flex h-8 shrink-0 items-center rounded-lg bg-[var(--brand)] px-2.5 text-xs font-medium text-white pf-hover-primary"
                        >
                          {t('sendReply')}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )
          })
        )}
      </div>
    </div>
  )

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Compact Sub-Page Header aligned to capsule */}
      <header className="pf-app-header justify-between">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-1 rounded-lg bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--text)] pf-hover-block"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{t('back')}</span>
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1
                className="truncate text-sm font-semibold text-[var(--text)]"
                title={asset.name}
              >
                {asset.name}
              </h1>
              <span className="hidden rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] font-medium tabular-nums text-[var(--text-2)] sm:inline-flex">
                v{activeVersion.version_num}
              </span>
              <StatusBadge status={activeVersion.status} />
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowLeftRail((v) => !v)}
            className="hidden h-[var(--capsule-height,30px)] w-8 items-center justify-center rounded-lg bg-[var(--block)] text-[var(--text-2)] pf-hover-block lg:inline-flex"
            title={t('toggleVersionsRail')}
          >
            <PanelLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setUploadOpen(true)}
            className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1 rounded-lg bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--text)] pf-hover-block whitespace-nowrap"
          >
            <Upload className="h-3.5 w-3.5" />
            <span className="hidden md:inline">v{asset.latest_version_num + 1}</span>
          </button>
          <button
            type="button"
            onClick={() => setRoundOpen(true)}
            className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1 rounded-lg bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--text)] pf-hover-block whitespace-nowrap"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span className="hidden md:inline">{t('newRound')}</span>
          </button>
          {activeRound && (
            <button
              type="button"
              onClick={() => setShareOpen(true)}
              className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1 rounded-lg bg-[var(--brand)] px-2.5 text-xs font-medium text-white pf-hover-primary whitespace-nowrap"
            >
              <Share2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t('shareGovernance')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setPrintOpen(true)}
            className="hidden h-[var(--capsule-height,30px)] w-8 items-center justify-center rounded-lg bg-[var(--block)] text-[var(--text-2)] pf-hover-block sm:inline-flex"
            title={t('printChecklist')}
          >
            <Printer className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() =>
              void api.downloadWithAuth(
                `/versions/${activeVersion.id}/annotations/export`,
                `${asset.code}-v${activeVersion.version_num}-annotations.csv`,
              )
            }
            className="hidden h-[var(--capsule-height,30px)] w-8 items-center justify-center rounded-lg bg-[var(--block)] text-[var(--text-2)] pf-hover-block sm:inline-flex"
            title={t('exportCsv')}
          >
            <FileDown className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setShowRightRail((v) => !v)}
            className="hidden h-[var(--capsule-height,30px)] w-8 items-center justify-center rounded-lg bg-[var(--block)] text-[var(--text-2)] pf-hover-block lg:inline-flex"
            title={t('toggleAnnotationsRail')}
          >
            <PanelRight className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setMobileCommentsOpen((v) => !v)}
            className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1 rounded-lg bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--text)] lg:hidden"
          >
            <MessageSquare className="h-3.5 w-3.5" />
            <span>{annotations.length}</span>
          </button>
        </div>
      </header>

      {/* Main 3-Pane Studio Workspace */}
      <div className="flex min-h-0 flex-1 gap-3 px-4 pt-0 pb-[calc(16px+var(--safe-area-bottom,0px))] md:px-6 md:pt-2">
        {/* Collapsible Left Version & Review Decision Rail */}
        {showLeftRail && (
          <aside className="hidden w-[250px] shrink-0 flex-col gap-3 overflow-y-auto overscroll-contain lg:flex">
            {/* Version History */}
            <div className="rounded-2xl bg-[var(--block)] p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-2)]">
                  <History className="h-3.5 w-3.5" />
                  {t('version')} ({versions.length})
                </span>
                {compareVersion && !isLocked && (
                  <button
                    type="button"
                    onClick={() => void handleCarryOver()}
                    className="text-[11px] font-medium text-[var(--primary-text)] hover:underline"
                  >
                    {t('carryOver')}
                  </button>
                )}
              </div>
              <div className="space-y-1.5">
                {versions.map((v) => {
                  const isAct = v.id === activeVersion.id
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => {
                        setActiveVersionId(v.id)
                        setPageNum(1)
                      }}
                      className={`w-full rounded-xl p-2 text-left transition-colors ${
                        isAct
                          ? 'bg-[var(--primary-soft)] text-[var(--text)]'
                          : 'bg-[var(--block-2)] text-[var(--text-2)] pf-hover-block'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-semibold tabular-nums">
                          v{v.version_num}
                        </span>
                        <StatusBadge status={v.status} />
                      </div>
                      <p className="mt-1 truncate text-[11px] text-[var(--text-3)]">
                        {v.original_filename}
                      </p>
                      <p className="text-[10px] text-[var(--text-3)] tabular-nums">
                        {formatBytes(v.size_bytes)} · {v.open_annotations} {t('openShort')}
                      </p>
                    </button>
                  )
                })}
              </div>
              {project && project.download_policy !== 'disabled' && (
                <button
                  type="button"
                  onClick={() =>
                    void api.downloadWithAuth(
                      `/versions/${activeVersion.id}/media?download=1`,
                      activeVersion.original_filename,
                    )
                  }
                  className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--fill)] text-xs font-medium text-[var(--text)] pf-hover-fill"
                >
                  <Download className="h-3.5 w-3.5" />
                  {t('downloadOriginal')}
                </button>
              )}
            </div>

            {/* Active Review Round & Decision Controls */}
            {activeRound && (
              <div className="rounded-2xl bg-[var(--block)] p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-semibold text-[var(--text)] truncate">
                    {activeRound.name}
                  </span>
                  <StatusBadge status={activeRound.status} />
                </div>
                <p className="text-[11px] text-[var(--text-3)]">
                  {activeRound.code} ·{' '}
                  {activeRound.stage === 'external'
                    ? t('stageExternal')
                    : t('stageInternal')}{' '}
                  · {t('requiredReviewers')}: {activeRound.required_approved}/
                  {activeRound.required_total}
                </p>

                {activeRound.blocking_count > 0 && (
                  <p className="rounded-lg bg-[var(--danger-soft)] px-2 py-1 text-[11px] font-medium text-[var(--danger-text)]">
                    {t('blockingRemains')} ({activeRound.blocking_count})
                  </p>
                )}

                {activeRound.status !== 'locked' && (
                  <div className="grid grid-cols-2 gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => void handleDecision('approved')}
                      className="inline-flex h-8 items-center justify-center gap-1 rounded-lg bg-[var(--brand)] text-xs font-medium text-white pf-hover-primary"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {t('approve')}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDecision('changes_requested')}
                      className="inline-flex h-8 items-center justify-center gap-1 rounded-lg bg-[var(--warning-soft)] text-xs font-medium text-[var(--warning-text)]"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      {t('requestChanges')}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDecision('revoked')}
                      className="inline-flex h-8 items-center justify-center gap-1 rounded-lg bg-[var(--fill)] text-xs font-medium text-[var(--text-2)] pf-hover-fill"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      {t('revokeDecision')}
                    </button>
                    <button
                      type="button"
                      disabled={!activeRound.can_lock}
                      onClick={() => void handleLock()}
                      className="inline-flex h-8 items-center justify-center gap-1 rounded-lg bg-[var(--primary-soft)] text-xs font-medium text-[var(--primary-text)] disabled:opacity-45"
                    >
                      <Lock className="h-3.5 w-3.5" />
                      {t('lockVersion')}
                    </button>
                  </div>
                )}

                {activeRound.reviewers && activeRound.reviewers.length > 0 && (
                  <div className="space-y-1 pt-1">
                    {activeRound.reviewers.map((rv) => (
                      <div
                        key={rv.id}
                        className="flex items-center justify-between text-[11px]"
                      >
                        <span className="truncate text-[var(--text-2)]">
                          {rv.nickname || rv.guest_name}
                          {rv.is_required ? ' *' : ''}
                        </span>
                        <StatusBadge status={rv.decision === 'pending' ? 'ready' : rv.decision} />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </aside>
        )}

        {/* Central Proof Canvas (Always Pinned) */}
        <div className="flex min-w-0 flex-1 flex-col">
          <ProofCanvas
            version={activeVersion}
            compareVersion={compareVersion}
            compareMode={compareMode}
            onCompareModeChange={setCompareMode}
            annotations={filteredAnnotations}
            selectedAnnotationId={selectedAnnId}
            onSelectAnnotation={selectAndFocusAnnotation}
            activeTool={activeTool}
            onToolChange={setActiveTool}
            canAnnotate={!isLocked}
            onDraftShape={(shape) => {
              setDraftShape(shape)
              setShowRightRail(true)
              setMobileCommentsOpen(true)
            }}
            watermarkEnabled={project?.watermark_enabled}
            watermarkText={project?.watermark_text}
            pageNum={pageNum}
            onPageChange={setPageNum}
            videoTimeMS={videoTimeMS}
            onVideoTimeChange={setVideoTimeMS}
            rangeStartMS={rangeStartMS}
            rangeEndMS={rangeEndMS}
            onRangeChange={(s, e) => {
              setRangeStartMS(s)
              setRangeEndMS(e)
            }}
          />
        </div>

        {/* Desktop Right Annotation Rail */}
        {showRightRail && (
          <aside className="hidden w-[320px] shrink-0 lg:block">
            {renderAnnotationRail()}
          </aside>
        )}
      </div>

      {/* Mobile Comments Drawer Layer */}
      {mobileCommentsOpen && (
        <div className="fixed inset-x-0 bottom-0 top-24 z-40 flex flex-col bg-[var(--canvas)] p-3 lg:hidden">
          <div className="mb-2 flex justify-end">
            <button
              type="button"
              onClick={() => setMobileCommentsOpen(false)}
              className="rounded-lg bg-[var(--block)] px-3 py-1.5 text-xs font-medium text-[var(--text)]"
            >
              {t('cancel')}
            </button>
          </div>
          <div className="min-h-0 flex-1">{renderAnnotationRail()}</div>
        </div>
      )}

      {/* Drawers & Print Modal */}
      <UploadDrawer
        open={uploadOpen}
        onOpenChange={setUploadOpen}
        projects={projects}
        defaultProjectId={asset.project_id}
        folders={folders}
        explicitAsset={asset}
        onUploaded={(_, v) => {
          setActiveVersionId(v.id)
          void loadAsset()
          onChanged()
        }}
      />

      <RoundDrawer
        open={roundOpen}
        onOpenChange={setRoundOpen}
        version={activeVersion}
        assetName={asset.name}
        templates={templates}
        onCreated={() => {
          void loadAsset()
          onChanged()
        }}
      />

      {project && activeRound && (
        <ShareDrawer
          open={shareOpen}
          onOpenChange={setShareOpen}
          project={project}
          round={activeRound}
        />
      )}

      <PrintChecklistModal
        open={printOpen}
        onOpenChange={setPrintOpen}
        projectName={project?.name || ''}
        assetName={asset.name}
        version={activeVersion}
        annotations={annotations}
      />
    </div>
  )
}
