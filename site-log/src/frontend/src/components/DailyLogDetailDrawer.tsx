import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  CloudLightning,
  FileEdit,
  GitMerge,
  HardHat,
  History,
  ListTodo,
  Lock,
  Package,
  Plus,
  Printer,
  RotateCcw,
  Send,
  ShieldAlert,
  Wrench,
  X,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import {
  CountBadge,
  LogStatusBadge,
  ObstacleStatusBadge,
  SeverityBadge,
  WeatherBadge,
} from '@/components/SiteLogBadges'
import {
  ApiError,
  addCrewApi,
  addEquipmentApi,
  addMaterialApi,
  addObservationApi,
  addObstacleApi,
  addProgressApi,
  amendDailyLogApi,
  authorizeWeatherStopApi,
  createPhotoShortLinkApi,
  enqueueOfflineEvent,
  fetchDailyLogDetailApi,
  fetchPhotoBlobUrlApi,
  getOrCreateDeviceId,
  lockDailyLogApi,
  nextDeviceSeq,
  reorderLogPhotosApi,
  reviewDailyLogApi,
  submitDailyLogApi,
  updateDailyLogApi,
  updateObstacleApi,
  uploadLogPhotoApi,
} from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import {
  confirmAction,
  openHostAddTask,
  previewImagesSafe,
  showToast,
} from '@/lib/dootask'
import { useDrawerZIndex } from '@/lib/drawer-stack'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import {
  useAnimatedPresence,
  useFrozenSnapshot,
} from '@/lib/use-animated-presence'
import type {
  DailyLog,
  DailyLogDetail,
  LogPhoto,
  MeResponse,
  Project,
} from '@/lib/types'

export type DetailTab = 'overview' | 'operations' | 'supervision' | 'photos' | 'audit'

function PhotoThumb({
  photo,
  onPreview,
}: {
  photo: LogPhoto
  onPreview: () => void
}) {
  const [blobUrl, setBlobUrl] = useState<string>('')
  useEffect(() => {
    let active = true
    let createdUrl = ''
    void fetchPhotoBlobUrlApi(photo.id)
      .then((u) => {
        if (!active) {
          URL.revokeObjectURL(u)
          return
        }
        createdUrl = u
        setBlobUrl(u)
      })
      .catch(() => {})
    return () => {
      active = false
      if (createdUrl) URL.revokeObjectURL(createdUrl)
    }
  }, [photo.id])

  return (
    <button
      type="button"
      onClick={onPreview}
      className="relative flex h-24 w-full items-center justify-center overflow-hidden rounded-xl bg-[var(--fill)]"
    >
      {blobUrl ? (
        <img
          src={blobUrl}
          alt={photo.caption || photo.filename}
          className="h-full w-full object-cover"
        />
      ) : (
        <Camera className="size-5 text-[var(--text-3)]" />
      )}
    </button>
  )
}

export default function DailyLogDetailDrawer({
  open,
  logId,
  initialLog,
  initialTab,
  projects,
  me,
  onClose,
  onChanged,
  onOfflineQueued,
}: {
  open: boolean
  logId: string | null
  initialLog: DailyLog | null
  initialTab?: DetailTab
  projects: Array<Project>
  me: MeResponse | null
  onClose: () => void
  onChanged: () => void
  onOfflineQueued: () => void
}) {
  const { locale, t } = useLocale()
  const { rendered, state } = useAnimatedPresence(open, 200)
  const drawerZ = useDrawerZIndex(open)
  const activeLogId = useFrozenSnapshot(logId, open)
  const fallbackLog = useFrozenSnapshot(initialLog, open)

  const [detail, setDetail] = useState<DailyLogDetail | null>(null)
  const [loading, setLoading] = useState(false)
  const [tab, setTab] = useState<DetailTab>('overview')
  const [busy, setBusy] = useState(false)

  // Draft overview edit state
  const [editSummary, setEditSummary] = useState('')
  const [editSafety, setEditSafety] = useState('')
  const [versionConflict, setVersionConflict] = useState<string | null>(null)

  // Inline forms
  const [showCrewForm, setShowCrewForm] = useState(false)
  const [crewTeam, setCrewTeam] = useState('')
  const [crewTrade, setCrewTrade] = useState('')
  const [crewHeadcount, setCrewHeadcount] = useState('10')
  const [crewHours, setCrewHours] = useState('8.5')
  const [crewAreaId, setCrewAreaId] = useState('')

  const [showEqForm, setShowEqForm] = useState(false)
  const [eqName, setEqName] = useState('')
  const [eqSpec, setEqSpec] = useState('')
  const [eqRunHours, setEqRunHours] = useState('4')
  const [eqAreaId, setEqAreaId] = useState('')

  const [showMatForm, setShowMatForm] = useState(false)
  const [matName, setMatName] = useState('')
  const [matSpec, setMatSpec] = useState('')
  const [matQty, setMatQty] = useState('10')
  const [matUnit, setMatUnit] = useState('t')
  const [matSupplier, setMatSupplier] = useState('')

  const [showProgForm, setShowProgForm] = useState(false)
  const [progItem, setProgItem] = useState('')
  const [progQty, setProgQty] = useState('20')
  const [progPlanned, setProgPlanned] = useState('25')
  const [progUnit, setProgUnit] = useState('m³')
  const [progAreaId, setProgAreaId] = useState('')
  const [progSource, setProgSource] = useState('')

  const [showObsForm, setShowObsForm] = useState(false)
  const [obsType, setObsType] = useState('side_station')
  const [obsTitle, setObsTitle] = useState('')
  const [obsContent, setObsContent] = useState('')
  const [obsConclusion, setObsConclusion] = useState('normal')

  const [showObstacleForm, setShowObstacleForm] = useState(false)
  const [obTitle, setObTitle] = useState('')
  const [obCategory, setObCategory] = useState('weather')
  const [obSeverity, setObSeverity] = useState('high')
  const [obOwner, setObOwner] = useState('')
  const [obDueDate, setObDueDate] = useState('')
  const [obRule, setObRule] = useState('逾期 4 小时自动升级至项目经理')

  // Weather stoppage & Return & Amendment inline panels
  const [showWeatherStop, setShowWeatherStop] = useState(false)
  const [wsCondition, setWsCondition] = useState('heavy_rain')
  const [wsMinutes, setWsMinutes] = useState('60')
  const [wsReason, setWsReason] = useState('')

  const [showReturnBox, setShowReturnBox] = useState(false)
  const [returnComment, setReturnComment] = useState('')

  const [showAmendForm, setShowAmendForm] = useState(false)
  const [amendField, setAmendField] = useState('')
  const [amendOld, setAmendOld] = useState('')
  const [amendNew, setAmendNew] = useState('')
  const [amendReason, setAmendReason] = useState('')
  const [amendDate, setAmendDate] = useState(
    () => new Date().toISOString().slice(0, 10),
  )

  // Photo upload caption & file ref
  const [photoCaption, setPhotoCaption] = useState('')
  const [photoCategory, setPhotoCategory] = useState('progress')
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  const loadDetail = useCallback(async (id: string) => {
    setLoading(true)
    try {
      const data = await fetchDailyLogDetailApi(id)
      setDetail(data)
      setEditSummary(data.log.summary)
      setEditSafety(data.log.safetyNotes)
      setVersionConflict(null)
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!open || !logId) return
    setTab(initialTab ?? 'overview')
    setShowWeatherStop(false)
    setShowReturnBox(false)
    setShowAmendForm(false)
    setShowCrewForm(false)
    setShowEqForm(false)
    setShowMatForm(false)
    setShowProgForm(false)
    setShowObsForm(false)
    setShowObstacleForm(false)
    void loadDetail(logId)
  }, [open, logId, initialTab, loadDetail])

  // Clear local detail ONLY after exit animation finishes unmounting
  useEffect(() => {
    if (!rendered) {
      setDetail(null)
    }
  }, [rendered])

  const log = detail?.log ?? fallbackLog
  const project = projects.find((p) => p.id === log?.projectId)
  const areas = project?.areas ?? []
  const isLocked = log?.status === 'locked'
  const isEditable = log?.status === 'draft' || log?.status === 'returned'
  const canReview = Boolean(
    me &&
      (me.isAdmin ||
        me.isSupervisor ||
        project?.managerId === me.userid ||
        project?.supervisorId === me.userid),
  )
  const canLock = Boolean(
    me && (me.isAdmin || project?.managerId === me.userid),
  )
  const canWeatherStop = Boolean(
    me &&
      (me.isAdmin || me.canWeatherStop || project?.managerId === me.userid),
  )

  async function saveOverview(merge = false) {
    if (!log) return
    setBusy(true)
    setVersionConflict(null)
    try {
      await updateDailyLogApi(log.id, {
        expectedVersion: log.version,
        merge,
        summary: editSummary,
        safetyNotes: editSafety,
      })
      void showToast(
        'success',
        merge
          ? locale === 'zh'
            ? '已协同合并最新草稿'
            : 'Draft merged cleanly'
          : locale === 'zh'
            ? '草稿已保存'
            : 'Draft saved',
      )
      await loadDetail(log.id)
      onChanged()
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && err.code === 'VERSION_CONFLICT') {
        setVersionConflict(err.message)
      } else {
        void showToast('error', err instanceof Error ? err.message : String(err))
      }
    } finally {
      setBusy(false)
    }
  }

  function queueDraftOffline() {
    if (!log) return
    enqueueOfflineEvent(
      'draft_patch',
      log.id,
      `${log.logNo} 草稿暂存`,
      { summary: editSummary, safetyNotes: editSafety },
    )
    onOfflineQueued()
    void showToast(
      'info',
      locale === 'zh'
        ? '已加入本机离线待同步队列（按设备流水排序）'
        : 'Queued in local offline sync buffer',
    )
  }

  async function handleAddCrew() {
    if (!log || !crewTeam.trim()) return
    setBusy(true)
    try {
      await addCrewApi(log.id, {
        areaId: crewAreaId || areas[0]?.id || '',
        areaName:
          areas.find((a) => a.id === crewAreaId)?.name || areas[0]?.name || '',
        teamName: crewTeam.trim(),
        trade: crewTrade.trim(),
        headcount: Number(crewHeadcount),
        workHours: Number(crewHours),
      })
      setCrewTeam('')
      setCrewTrade('')
      setShowCrewForm(false)
      await loadDetail(log.id)
      onChanged()
      void showToast('success', locale === 'zh' ? '班组工时已登记' : 'Crew logged')
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  async function handleAddEquipment() {
    if (!log || !eqName.trim()) return
    setBusy(true)
    try {
      await addEquipmentApi(log.id, {
        areaId: eqAreaId || areas[0]?.id || '',
        areaName:
          areas.find((a) => a.id === eqAreaId)?.name || areas[0]?.name || '',
        equipmentName: eqName.trim(),
        modelSpec: eqSpec.trim(),
        quantity: 1,
        runHours: Number(eqRunHours),
      })
      setEqName('')
      setEqSpec('')
      setShowEqForm(false)
      await loadDetail(log.id)
      onChanged()
      void showToast('success', locale === 'zh' ? '机械台班已登记' : 'Equipment logged')
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  async function handleAddMaterial() {
    if (!log || !matName.trim()) return
    setBusy(true)
    try {
      const res = await addMaterialApi(log.id, {
        areaId: areas[0]?.id || '',
        areaName: areas[0]?.name || '',
        materialName: matName.trim(),
        spec: matSpec.trim(),
        quantity: Number(matQty),
        unit: matUnit,
        supplierName: matSupplier.trim(),
      })
      setMatName('')
      setMatSpec('')
      setShowMatForm(false)
      await loadDetail(log.id)
      onChanged()
      void showToast(
        'success',
        locale === 'zh'
          ? `已登记（换算 ${res.entry.baseQuantity} ${res.entry.baseUnit}）`
          : `Logged (${res.entry.baseQuantity} ${res.entry.baseUnit})`,
      )
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  async function handleAddProgress() {
    if (!log || !progItem.trim()) return
    setBusy(true)
    try {
      const areaObj = areas.find((a) => a.id === progAreaId) ?? areas[0]
      await addProgressApi(log.id, {
        areaId: areaObj?.id || '',
        areaName: areaObj?.name || '现场施工区',
        workItem: progItem.trim(),
        quantity: Number(progQty),
        plannedQuantity: Number(progPlanned),
        unit: progUnit,
        sourceRef: progSource.trim(),
      })
      setProgItem('')
      setProgSource('')
      setShowProgForm(false)
      await loadDetail(log.id)
      onChanged()
      void showToast('success', locale === 'zh' ? '完成量已登记' : 'Progress logged')
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  async function handleAddObservation() {
    if (!log || !obsTitle.trim() || !obsContent.trim()) return
    setBusy(true)
    try {
      await addObservationApi(log.id, {
        areaId: areas[0]?.id || '',
        areaName: areas[0]?.name || '',
        obsType,
        title: obsTitle.trim(),
        content: obsContent.trim(),
        conclusion: obsConclusion,
      })
      setObsTitle('')
      setObsContent('')
      setShowObsForm(false)
      await loadDetail(log.id)
      onChanged()
      void showToast('success', locale === 'zh' ? '监理记录已保存' : 'Observation saved')
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  async function handleAddObstacle() {
    if (!log || !obTitle.trim()) return
    setBusy(true)
    try {
      await addObstacleApi(log.id, {
        areaId: areas[0]?.id || '',
        areaName: areas[0]?.name || '',
        category: obCategory,
        severity: obSeverity,
        title: obTitle.trim(),
        ownerName: obOwner.trim() || me?.nickname || '',
        dueDate: obDueDate || log.logDate,
        escalationRule: obRule.trim(),
      })
      setObTitle('')
      setShowObstacleForm(false)
      await loadDetail(log.id)
      onChanged()
      void showToast('success', locale === 'zh' ? '阻碍事项已登记' : 'Obstacle logged')
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  async function handlePhotoUpload(file: File | null) {
    if (!log || !file) return
    setBusy(true)
    try {
      const fd = new FormData()
      fd.append('file', file)
      fd.append('caption', photoCaption.trim() || file.name)
      fd.append('category', photoCategory)
      fd.append('areaId', areas[0]?.id || '')
      fd.append('areaName', areas[0]?.name || '')
      fd.append('deviceId', getOrCreateDeviceId())
      fd.append('deviceSeq', `SEQ-${nextDeviceSeq()}`)
      fd.append('capturedAt', new Date().toISOString())
      fd.append('geoAccuracyM', '4.2')
      const res = await uploadLogPhotoApi(log.id, fd)
      setPhotoCaption('')
      await loadDetail(log.id)
      onChanged()
      void showToast(
        'success',
        res.deduplicated
          ? locale === 'zh'
            ? '设备序号已去重，未重复上传'
            : 'Deduplicated by device sequence'
          : locale === 'zh'
            ? '现场照片已上传并校验摘要'
            : 'Photo uploaded and verified',
      )
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  async function movePhoto(index: number, delta: -1 | 1) {
    if (!log || !detail) return
    const nextIdx = index + delta
    if (nextIdx < 0 || nextIdx >= detail.photos.length) return
    const list = [...detail.photos]
    const [moved] = list.splice(index, 1)
    list.splice(nextIdx, 0, moved)
    try {
      await reorderLogPhotosApi(
        log.id,
        list.map((p) => p.id),
      )
      await loadDetail(log.id)
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : String(err))
    }
  }

  async function handlePreviewPhoto(index: number) {
    if (!detail) return
    try {
      const links = await Promise.all(
        detail.photos.map((p) => createPhotoShortLinkApi(p.id).then((r) => r.url)),
      )
      const opened = await previewImagesSafe(links, index)
      if (!opened && links[index]) {
        window.open(links[index], '_blank', 'noopener,noreferrer')
      }
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : String(err))
    }
  }

  async function handleSubmitLog() {
    if (!log) return
    const ok = await confirmAction({
      title: locale === 'zh' ? '提交施工日报审核' : 'Submit Daily Log',
      content:
        locale === 'zh'
          ? `确认在线提交 ${log.logNo}（${log.logDate}）进入审核？提交后需审核通过或退回方可修改。`
          : `Submit ${log.logNo} (${log.logDate}) online for review?`,
      okType: 'primary',
    })
    if (!ok) return
    setBusy(true)
    try {
      await submitDailyLogApi(log.id)
      void showToast('success', locale === 'zh' ? '日报已提交审核' : 'Submitted for review')
      await loadDetail(log.id)
      onChanged()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  async function handleApproveLog() {
    if (!log) return
    const ok = await confirmAction({
      title: locale === 'zh' ? '审核通过施工日报' : 'Approve Daily Log',
      content:
        locale === 'zh'
          ? `确认审核通过 ${log.logNo}？通过后项目经理可执行锁定归档。`
          : `Approve ${log.logNo}?`,
      okType: 'primary',
    })
    if (!ok) return
    setBusy(true)
    try {
      await reviewDailyLogApi(log.id, 'approve', '现场记录核对通过')
      void showToast('success', locale === 'zh' ? '日报审核已通过' : 'Log approved')
      await loadDetail(log.id)
      onChanged()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  async function handleReturnLog() {
    if (!log) return
    if (!returnComment.trim()) {
      void showToast('warning', locale === 'zh' ? '请填写退回修订原因' : 'Enter return reason')
      return
    }
    const ok = await confirmAction({
      title: locale === 'zh' ? '退回施工日报' : 'Return Daily Log',
      content:
        locale === 'zh'
          ? `确认将 ${log.logNo} 退回修订并递增版本号？`
          : `Return ${log.logNo} for revision?`,
      okType: 'warning',
    })
    if (!ok) return
    setBusy(true)
    try {
      await reviewDailyLogApi(log.id, 'return', returnComment.trim())
      setReturnComment('')
      setShowReturnBox(false)
      void showToast('info', locale === 'zh' ? '已退回修订' : 'Returned for revision')
      await loadDetail(log.id)
      onChanged()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  async function handleLockLog() {
    if (!log) return
    const ok = await confirmAction({
      title: locale === 'zh' ? '锁定归档施工日报' : 'Lock Daily Log',
      content:
        locale === 'zh'
          ? `锁定 ${log.logNo} 后将生成不可变快照摘要，原始字段永久只读，后续更正仅能通过锁后补录留痕。确认锁定？`
          : `Lock ${log.logNo}? Original fields become immutable and future edits require amendments.`,
      okType: 'danger',
    })
    if (!ok) return
    setBusy(true)
    try {
      await lockDailyLogApi(log.id)
      void showToast('success', locale === 'zh' ? '日报已锁定归档' : 'Log locked')
      await loadDetail(log.id)
      onChanged()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  async function handleAuthorizeWeatherStop() {
    if (!log) return
    if (!wsReason.trim()) {
      void showToast('warning', locale === 'zh' ? '请填写停工原因' : 'Enter stoppage reason')
      return
    }
    const ok = await confirmAction({
      title: locale === 'zh' ? '发布危险天气停工授权' : 'Authorize Severe Weather Stoppage',
      content:
        locale === 'zh'
          ? `确认对 ${log.logNo} 发布 ${wsMinutes} 分钟危险天气停工标记？该操作将记录授权人与审计日志。`
          : `Authorize ${wsMinutes} min severe weather stoppage on ${log.logNo}?`,
      okType: 'warning',
    })
    if (!ok) return
    setBusy(true)
    try {
      await authorizeWeatherStopApi(log.id, {
        weatherCondition: wsCondition,
        stoppageMinutes: Number(wsMinutes),
        stoppageReason: wsReason.trim(),
      })
      setShowWeatherStop(false)
      setWsReason('')
      void showToast('success', locale === 'zh' ? '危险天气停工已授权记录' : 'Weather stoppage authorized')
      await loadDetail(log.id)
      onChanged()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  async function handleAppendAmendment() {
    if (!log) return
    if (!amendField.trim() || !amendNew.trim() || !amendReason.trim()) {
      void showToast(
        'warning',
        locale === 'zh'
          ? '请完整填写补录字段、新值与原因'
          : 'Fill field, new value, and reason',
      )
      return
    }
    const ok = await confirmAction({
      title: locale === 'zh' ? '追加锁后补录记录' : 'Append Post-Lock Amendment',
      content:
        locale === 'zh'
          ? `将以「补录日期 ${amendDate} / 原日期 ${log.logDate}」追加不可删除的审计补录。确认提交？`
          : `Append immutable amendment (${amendDate} for original ${log.logDate})?`,
      okType: 'primary',
    })
    if (!ok) return
    setBusy(true)
    try {
      await amendDailyLogApi(log.id, {
        amendDate,
        fieldName: amendField.trim(),
        oldValue: amendOld.trim(),
        newValue: amendNew.trim(),
        reason: amendReason.trim(),
      })
      setShowAmendForm(false)
      setAmendField('')
      setAmendOld('')
      setAmendNew('')
      setAmendReason('')
      void showToast('success', locale === 'zh' ? '锁后补录已归档' : 'Amendment recorded')
      await loadDetail(log.id)
      onChanged()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  async function handleEscalateObstacle(obstacleId: string, title: string, obsNo: string) {
    const res = await openHostAddTask({
      name: `[工地阻碍 ${obsNo}] ${title}`,
      content: `来源日报：${log?.logNo ?? ''}\n项目：${log?.projectName ?? ''}\n阻碍编号：${obsNo}\n内容：${title}`,
    })
    if (res === 'opened') {
      void showToast('success', locale === 'zh' ? '已打开工作台新建任务弹窗' : 'Opened task dialog')
    } else {
      await updateObstacleApi(obstacleId, { status: 'escalated' })
      if (log) await loadDetail(log.id)
      onChanged()
      void showToast('info', locale === 'zh' ? '已标记阻碍为升级状态' : 'Obstacle marked escalated')
    }
  }

  if (!rendered || !activeLogId) return null

  return (
    <div
      className="fixed inset-0 flex justify-end"
      style={{ zIndex: drawerZ }}
      data-drawer-z={drawerZ}
      data-drawer-open={open ? 'true' : 'false'}
      data-back-managed="true"
    >
      <div
        className="sl-backdrop sl-no-print fixed inset-0 bg-[var(--mask)]"
        data-state={state}
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        data-state={state}
        data-back-managed="true"
        className="sl-drawer-panel sl-print-area relative z-10 flex h-full w-full max-w-[760px] flex-col bg-[var(--block)]"
        style={{ boxShadow: 'var(--drawer-shadow)' }}
      >
        {/* Header: Left-aligned close button, right side leaves space for host capsule */}
        <div className="sl-drawer-header">
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            className="sl-no-print inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] sl-hover-fill hover:text-[var(--text)]"
          >
            <ArrowLeft className="size-4 md:hidden" />
            <X className="hidden size-4 md:block" />
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h2 className="truncate text-[15px] font-semibold text-[var(--text)]">
                {log ? `${log.projectName} · ${log.logDate}` : t('loading')}
              </h2>
              {log && <LogStatusBadge status={log.status} />}
              {log && (
                <span className="shrink-0 rounded-md bg-[var(--fill)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-2)] tabular-nums">
                  v{log.version}
                </span>
              )}
            </div>
            {log && (
              <p className="truncate text-xs text-[var(--text-3)]">
                {log.logNo} · {log.sectionName} · {log.projectTimezone}
              </p>
            )}
          </div>
        </div>

        {/* Sub-tabs: Concentric rounded-[12px] p-0.5 + rounded-[10px] h-[28px] */}
        <div className="sl-no-print shrink-0 px-4 pb-3 md:px-5">
          <div className="sl-no-scrollbar flex items-center gap-0.5 overflow-x-auto rounded-[12px] bg-[var(--fill)] p-0.5">
            {(
              [
                {
                  key: 'overview',
                  label: locale === 'zh' ? '概览天气' : 'Overview',
                },
                {
                  key: 'operations',
                  label: locale === 'zh' ? '人机料进度' : 'Ops & Progress',
                  count:
                    (detail?.crew.length ?? 0) +
                    (detail?.equipment.length ?? 0) +
                    (detail?.materials.length ?? 0) +
                    (detail?.progress.length ?? 0),
                },
                {
                  key: 'supervision',
                  label: locale === 'zh' ? '旁站与阻碍' : 'Supervision',
                  count:
                    (detail?.observations.length ?? 0) +
                    (detail?.obstacles.length ?? 0),
                },
                {
                  key: 'photos',
                  label: locale === 'zh' ? '现场照片' : 'Photos',
                  count: detail?.photos.length ?? log?.photoCount ?? 0,
                },
                {
                  key: 'audit',
                  label: locale === 'zh' ? '审核与补录' : 'Audit & Amend',
                  count: detail?.reviews.length ?? 0,
                },
              ] as Array<{ key: DetailTab; label: string; count?: number }>
            ).map((item) => {
              const active = tab === item.key
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setTab(item.key)}
                  className={`inline-flex h-[28px] shrink-0 items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium whitespace-nowrap transition-colors select-none ${
                    active
                      ? 'bg-[var(--segment)] text-[var(--text)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                  style={
                    active ? { boxShadow: 'var(--segment-shadow)' } : undefined
                  }
                >
                  <span className="leading-none">{item.label}</span>
                  {item.count !== undefined && item.count > 0 && (
                    <CountBadge
                      count={item.count}
                      tone={active ? 'primary' : 'neutral'}
                    />
                  )}
                </button>
              )
            })}
          </div>
        </div>

        {/* Scrollable body — flat single surface, no nested cards */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-6 md:px-5 space-y-5">
          {isLocked && (
            <div className="sl-print-section flex items-start gap-2.5 rounded-xl bg-[var(--primary-soft)] p-3 text-xs text-[var(--primary-text)]">
              <Lock className="mt-0.5 size-4 shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="font-medium">{t('lockedBanner')}</div>
                {log?.pdfSnapshotHash && (
                  <div className="mt-1 font-mono text-[11px] opacity-80 break-all">
                    Snapshot SHA-256: {log.pdfSnapshotHash.slice(0, 32)}…
                  </div>
                )}
              </div>
            </div>
          )}

          {loading && !detail && (
            <div className="py-10 text-center text-xs text-[var(--text-3)]">
              {t('loading')}
            </div>
          )}

          {/* TAB 1: Overview & Weather */}
          {log && tab === 'overview' && (
            <div className="space-y-4">
              <div className="sl-print-section grid grid-cols-2 gap-3 rounded-xl bg-[var(--block-2)] p-3.5 sm:grid-cols-4">
                <div>
                  <div className="text-[11px] text-[var(--text-3)]">
                    {locale === 'zh' ? '天气与气温' : 'Weather'}
                  </div>
                  <div className="mt-1">
                    <WeatherBadge
                      condition={log.weatherCondition}
                      tempMin={log.tempMinC}
                      tempMax={log.tempMaxC}
                    />
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[var(--text-3)]">
                    {locale === 'zh' ? '作业时段 / 风力' : 'Shift / Wind'}
                  </div>
                  <div className="mt-1 text-xs font-medium text-[var(--text)] tabular-nums">
                    {log.workStartTime}–{log.workEndTime} · {log.windLevel}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[var(--text-3)]">
                    {locale === 'zh' ? '班组人数 / 机械' : 'Crew / Equip'}
                  </div>
                  <div className="mt-1 text-xs font-medium text-[var(--text)] tabular-nums">
                    {log.totalHeadcount} {locale === 'zh' ? '人' : 'ppl'} /{' '}
                    {log.totalEquipmentHours} h
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[var(--text-3)]">
                    {locale === 'zh' ? '天气停工' : 'Stoppage'}
                  </div>
                  <div className="mt-1 text-xs font-medium text-[var(--text)] tabular-nums">
                    {log.stoppageMinutes > 0 ? (
                      <span className="text-[var(--danger-text)]">
                        {log.stoppageMinutes} {locale === 'zh' ? '分钟' : 'min'}
                      </span>
                    ) : (
                      <span className="text-[var(--text-3)]">0</span>
                    )}
                  </div>
                </div>
              </div>

              {log.stoppageMinutes > 0 && (
                <div className="sl-print-section rounded-xl bg-[var(--danger-soft)] p-3.5 text-xs text-[var(--danger-text)]">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <CloudLightning className="size-4 shrink-0" />
                    <span>
                      {locale === 'zh'
                        ? `停工 ${log.stoppageMinutes} 分钟`
                        : `Stopped ${log.stoppageMinutes} min`}
                    </span>
                    {log.weatherStopAuthorizedName && (
                      <span className="ml-auto text-[11px] font-normal">
                        {locale === 'zh' ? '授权人：' : 'Authorized by: '}
                        {log.weatherStopAuthorizedName}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-[var(--text)]">{log.stoppageReason}</p>
                </div>
              )}

              {versionConflict && (
                <div className="rounded-xl bg-[var(--warning-soft)] p-3 text-xs text-[var(--warning-text)]">
                  <div>{versionConflict}</div>
                  <button
                    type="button"
                    onClick={() => void saveOverview(true)}
                    className="mt-2 inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white"
                  >
                    <GitMerge className="size-3.5" />
                    <span>
                      {locale === 'zh' ? '保留我的输入并协同合并' : 'Merge Collaboratively'}
                    </span>
                  </button>
                </div>
              )}

              <div className="sl-print-section space-y-3">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                    {locale === 'zh' ? '当日施工摘要' : 'Work Summary'}
                  </label>
                  {isEditable ? (
                    <textarea
                      rows={3}
                      value={editSummary}
                      onChange={(e) => setEditSummary(e.target.value)}
                      className="sl-textarea"
                    />
                  ) : (
                    <p className="rounded-xl bg-[var(--block-2)] p-3 text-xs leading-relaxed text-[var(--text)] whitespace-pre-wrap">
                      {log.summary || '—'}
                    </p>
                  )}
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                    {locale === 'zh' ? '安全文明与交底记录' : 'Safety & Briefing Notes'}
                  </label>
                  {isEditable ? (
                    <textarea
                      rows={3}
                      value={editSafety}
                      onChange={(e) => setEditSafety(e.target.value)}
                      className="sl-textarea"
                    />
                  ) : (
                    <p className="rounded-xl bg-[var(--block-2)] p-3 text-xs leading-relaxed text-[var(--text)] whitespace-pre-wrap">
                      {log.safetyNotes || '—'}
                    </p>
                  )}
                </div>

                {isEditable && (
                  <div className="sl-no-print flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void saveOverview(false)}
                      className="inline-flex h-8 items-center rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white sl-hover-primary disabled:opacity-50"
                    >
                      {locale === 'zh' ? '保存草稿更新' : 'Save Draft'}
                    </button>
                    <button
                      type="button"
                      onClick={queueDraftOffline}
                      className="inline-flex h-8 items-center rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] sl-hover-fill"
                    >
                      {locale === 'zh' ? '弱网暂存离线队列' : 'Queue Offline'}
                    </button>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-3)]">
                <span>
                  {locale === 'zh' ? '主填报人：' : 'Author: '}
                  <strong className="font-medium text-[var(--text-2)]">
                    {log.authorName}
                  </strong>
                </span>
                {log.collaborators.length > 0 && (
                  <span>
                    {locale === 'zh' ? '协同编辑：' : 'Collaborators: '}
                    {log.collaborators.join('、')}
                  </span>
                )}
                {log.reviewedName && (
                  <span>
                    {locale === 'zh' ? '审核人：' : 'Reviewer: '}
                    {log.reviewedName}
                  </span>
                )}
                {log.lockedName && (
                  <span>
                    {locale === 'zh' ? '锁定人：' : 'Locked by: '}
                    {log.lockedName}
                  </span>
                )}
              </div>

              {/* Weather Stoppage inline form */}
              {showWeatherStop && !isLocked && (
                <div className="sl-no-print space-y-3 rounded-xl bg-[var(--block-2)] p-3.5">
                  <div className="text-xs font-semibold text-[var(--text)]">
                    {t('actionWeatherStop')}
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <AppSelect
                      value={wsCondition}
                      onValueChange={setWsCondition}
                      options={[
                        { value: 'heavy_rain', label: t('weatherHeavyRain') },
                        { value: 'storm', label: t('weatherStorm') },
                        { value: 'typhoon', label: t('weatherTyphoon') },
                        { value: 'high_temp', label: t('weatherHighTemp') },
                        { value: 'snow', label: t('weatherSnow') },
                      ]}
                    />
                    <input
                      type="number"
                      min={1}
                      value={wsMinutes}
                      onChange={(e) => setWsMinutes(e.target.value)}
                      placeholder={locale === 'zh' ? '停工分钟数' : 'Stoppage minutes'}
                      className="sl-input"
                    />
                  </div>
                  <input
                    type="text"
                    value={wsReason}
                    onChange={(e) => setWsReason(e.target.value)}
                    placeholder={
                      locale === 'zh'
                        ? '填写停工原因及现场保护措施（如暴雨覆膜、临电断电）'
                        : 'Stoppage reason and protective actions'
                    }
                    className="sl-input"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowWeatherStop(false)}
                      className="h-8 rounded-lg bg-[var(--fill-button)] px-3 text-xs text-[var(--text)]"
                    >
                      {t('cancel')}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleAuthorizeWeatherStop()}
                      className="h-8 rounded-lg bg-[var(--warning)] px-3 text-xs font-medium text-white"
                    >
                      {t('confirm')}
                    </button>
                  </div>
                </div>
              )}

              {/* Return comment inline box */}
              {showReturnBox && (
                <div className="sl-no-print space-y-2.5 rounded-xl bg-[var(--block-2)] p-3.5">
                  <div className="text-xs font-semibold text-[var(--text)]">
                    {locale === 'zh' ? '退回修订意见' : 'Return Remarks'}
                  </div>
                  <textarea
                    rows={2}
                    value={returnComment}
                    onChange={(e) => setReturnComment(e.target.value)}
                    placeholder={
                      locale === 'zh'
                        ? '说明需补充的计量来源、旁站或现场照片…'
                        : 'Specify required corrections...'
                    }
                    className="sl-textarea"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowReturnBox(false)}
                      className="h-8 rounded-lg bg-[var(--fill-button)] px-3 text-xs text-[var(--text)]"
                    >
                      {t('cancel')}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleReturnLog()}
                      className="h-8 rounded-lg bg-[var(--warning)] px-3 text-xs font-medium text-white"
                    >
                      {t('actionReturn')}
                    </button>
                  </div>
                </div>
              )}

              {/* Post-lock amendment inline form */}
              {showAmendForm && isLocked && (
                <div className="sl-no-print space-y-2.5 rounded-xl bg-[var(--block-2)] p-3.5">
                  <div className="text-xs font-semibold text-[var(--text)]">
                    {locale === 'zh'
                      ? `追加锁后补录（原日期：${log.logDate}）`
                      : `Post-Lock Amendment (Original: ${log.logDate})`}
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <input
                      type="date"
                      value={amendDate}
                      onChange={(e) => setAmendDate(e.target.value)}
                      className="sl-input"
                    />
                    <input
                      type="text"
                      value={amendField}
                      onChange={(e) => setAmendField(e.target.value)}
                      placeholder={
                        locale === 'zh'
                          ? '更正字段（如 钢筋进场量）'
                          : 'Field name'
                      }
                      className="sl-input"
                    />
                    <input
                      type="text"
                      value={amendOld}
                      onChange={(e) => setAmendOld(e.target.value)}
                      placeholder={locale === 'zh' ? '原值' : 'Original value'}
                      className="sl-input"
                    />
                    <input
                      type="text"
                      value={amendNew}
                      onChange={(e) => setAmendNew(e.target.value)}
                      placeholder={locale === 'zh' ? '新值 *' : 'New value *'}
                      className="sl-input"
                    />
                  </div>
                  <input
                    type="text"
                    value={amendReason}
                    onChange={(e) => setAmendReason(e.target.value)}
                    placeholder={
                      locale === 'zh'
                        ? '补录原因与凭证单号 *'
                        : 'Amendment reason and evidence ref *'
                    }
                    className="sl-input"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowAmendForm(false)}
                      className="h-8 rounded-lg bg-[var(--fill-button)] px-3 text-xs text-[var(--text)]"
                    >
                      {t('cancel')}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleAppendAmendment()}
                      className="h-8 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white"
                    >
                      {t('confirm')}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: Crew, Equipment, Materials, Progress */}
          {detail && tab === 'operations' && (
            <div className="space-y-5">
              {/* Crew */}
              <section className="sl-print-section space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                    <HardHat className="size-4 text-[var(--primary-text)]" />
                    <span>{locale === 'zh' ? '劳务班组与工时' : 'Labor Crews'}</span>
                    <CountBadge count={detail.crew.length} />
                  </div>
                  {isEditable && (
                    <button
                      type="button"
                      onClick={() => setShowCrewForm((v) => !v)}
                      className="sl-no-print inline-flex items-center gap-1 text-xs font-medium text-[var(--primary-text)]"
                    >
                      <Plus className="size-3.5" />
                      <span>{locale === 'zh' ? '登记班组' : 'Add Crew'}</span>
                    </button>
                  )}
                </div>
                {showCrewForm && (
                  <div className="grid grid-cols-2 gap-2 rounded-xl bg-[var(--block-2)] p-3 sm:grid-cols-3">
                    <input
                      value={crewTeam}
                      onChange={(e) => setCrewTeam(e.target.value)}
                      placeholder={locale === 'zh' ? '班组名 *' : 'Team *'}
                      className="sl-input"
                    />
                    <input
                      value={crewTrade}
                      onChange={(e) => setCrewTrade(e.target.value)}
                      placeholder={locale === 'zh' ? '工种' : 'Trade'}
                      className="sl-input"
                    />
                    <AppSelect
                      value={crewAreaId}
                      onValueChange={setCrewAreaId}
                      placeholder={locale === 'zh' ? '楼栋区域' : 'Area'}
                      options={areas.map((a) => ({ value: a.id, label: a.name }))}
                    />
                    <input
                      type="number"
                      min={0}
                      value={crewHeadcount}
                      onChange={(e) => setCrewHeadcount(e.target.value)}
                      placeholder={locale === 'zh' ? '人数' : 'Headcount'}
                      className="sl-input"
                    />
                    <input
                      type="number"
                      min={0}
                      step="0.5"
                      value={crewHours}
                      onChange={(e) => setCrewHours(e.target.value)}
                      placeholder={locale === 'zh' ? '工时 (h)' : 'Hours'}
                      className="sl-input"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleAddCrew()}
                      className="h-10 md:h-8 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white"
                    >
                      {t('save')}
                    </button>
                  </div>
                )}
                {detail.crew.length === 0 ? (
                  <div className="rounded-xl bg-[var(--block-2)] px-3 py-4 text-center text-xs text-[var(--text-3)]">
                    {locale === 'zh' ? '暂无班组工时记录' : 'No crew entries'}
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
                    {detail.crew.map((c) => (
                      <div
                        key={c.id}
                        className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-[var(--text)]">
                            {c.teamName}
                            {c.trade ? ` · ${c.trade}` : ''}
                            {c.areaName ? (
                              <span className="ml-2 text-[11px] font-normal text-[var(--text-3)]">
                                {c.areaName}
                              </span>
                            ) : null}
                          </div>
                          {c.notes && (
                            <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                              {c.notes}
                            </div>
                          )}
                        </div>
                        <div className="shrink-0 font-medium text-[var(--text)] tabular-nums">
                          {c.headcount} {locale === 'zh' ? '人' : 'ppl'} · {c.workHours}h
                          {c.overtimeHours > 0 ? ` (+${c.overtimeHours}h)` : ''}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Equipment */}
              <section className="sl-print-section space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                    <Wrench className="size-4 text-[var(--info-text)]" />
                    <span>{locale === 'zh' ? '机械设备与台班' : 'Equipment'}</span>
                    <CountBadge count={detail.equipment.length} />
                  </div>
                  {isEditable && (
                    <button
                      type="button"
                      onClick={() => setShowEqForm((v) => !v)}
                      className="sl-no-print inline-flex items-center gap-1 text-xs font-medium text-[var(--primary-text)]"
                    >
                      <Plus className="size-3.5" />
                      <span>{locale === 'zh' ? '登记机械' : 'Add Equipment'}</span>
                    </button>
                  )}
                </div>
                {showEqForm && (
                  <div className="grid grid-cols-2 gap-2 rounded-xl bg-[var(--block-2)] p-3 sm:grid-cols-5">
                    <input
                      value={eqName}
                      onChange={(e) => setEqName(e.target.value)}
                      placeholder={locale === 'zh' ? '机械名 *' : 'Machine *'}
                      className="sl-input"
                    />
                    <input
                      value={eqSpec}
                      onChange={(e) => setEqSpec(e.target.value)}
                      placeholder={locale === 'zh' ? '型号规格' : 'Spec'}
                      className="sl-input"
                    />
                    <AppSelect
                      value={eqAreaId}
                      onValueChange={setEqAreaId}
                      placeholder={locale === 'zh' ? '楼栋区域' : 'Area'}
                      options={areas.map((a) => ({ value: a.id, label: a.name }))}
                    />
                    <input
                      type="number"
                      min={0}
                      step="0.5"
                      value={eqRunHours}
                      onChange={(e) => setEqRunHours(e.target.value)}
                      placeholder={locale === 'zh' ? '运行时长(h)' : 'Run hrs'}
                      className="sl-input"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleAddEquipment()}
                      className="h-10 md:h-8 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white"
                    >
                      {t('save')}
                    </button>
                  </div>
                )}
                {detail.equipment.length === 0 ? (
                  <div className="rounded-xl bg-[var(--block-2)] px-3 py-4 text-center text-xs text-[var(--text-3)]">
                    {locale === 'zh' ? '暂无机械台班记录' : 'No equipment entries'}
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
                    {detail.equipment.map((eq) => (
                      <div
                        key={eq.id}
                        className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-[var(--text)]">
                            {eq.equipmentName}
                            {eq.modelSpec ? ` (${eq.modelSpec})` : ''}
                          </div>
                          {eq.notes && (
                            <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                              {eq.notes}
                            </div>
                          )}
                        </div>
                        <div className="shrink-0 font-medium text-[var(--text)] tabular-nums">
                          {eq.quantity} {locale === 'zh' ? '台' : 'u'} · {eq.runHours}h
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Materials with deterministic unit conversion */}
              <section className="sl-print-section space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                    <Package className="size-4 text-[var(--warning-text)]" />
                    <span>
                      {locale === 'zh'
                        ? '材料到场（含基础单位换算）'
                        : 'Material Deliveries'}
                    </span>
                    <CountBadge count={detail.materials.length} />
                  </div>
                  {isEditable && (
                    <button
                      type="button"
                      onClick={() => setShowMatForm((v) => !v)}
                      className="sl-no-print inline-flex items-center gap-1 text-xs font-medium text-[var(--primary-text)]"
                    >
                      <Plus className="size-3.5" />
                      <span>{locale === 'zh' ? '登记材料' : 'Add Material'}</span>
                    </button>
                  )}
                </div>
                {showMatForm && (
                  <div className="grid grid-cols-2 gap-2 rounded-xl bg-[var(--block-2)] p-3 sm:grid-cols-3">
                    <input
                      value={matName}
                      onChange={(e) => setMatName(e.target.value)}
                      placeholder={locale === 'zh' ? '材料名 *' : 'Material *'}
                      className="sl-input"
                    />
                    <input
                      value={matSpec}
                      onChange={(e) => setMatSpec(e.target.value)}
                      placeholder={locale === 'zh' ? '规格标号' : 'Spec'}
                      className="sl-input"
                    />
                    <input
                      type="number"
                      min={0}
                      step="0.1"
                      value={matQty}
                      onChange={(e) => setMatQty(e.target.value)}
                      placeholder={locale === 'zh' ? '到场数量' : 'Qty'}
                      className="sl-input"
                    />
                    <AppSelect
                      value={matUnit}
                      onValueChange={setMatUnit}
                      options={[
                        { value: 'm3', label: 'm³ (→ L)' },
                        { value: 't', label: 't (→ kg)' },
                        { value: 'kg', label: 'kg' },
                        { value: 'bag', label: '袋 50kg (→ kg)' },
                        { value: 'm', label: 'm (→ mm)' },
                        { value: 'm2', label: 'm²' },
                        { value: 'pcs', label: '件/根' },
                      ]}
                    />
                    <input
                      value={matSupplier}
                      onChange={(e) => setMatSupplier(e.target.value)}
                      placeholder={locale === 'zh' ? '供应商' : 'Supplier'}
                      className="sl-input"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleAddMaterial()}
                      className="h-10 md:h-8 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white"
                    >
                      {t('save')}
                    </button>
                  </div>
                )}
                {detail.materials.length === 0 ? (
                  <div className="rounded-xl bg-[var(--block-2)] px-3 py-4 text-center text-xs text-[var(--text-3)]">
                    {locale === 'zh' ? '暂无材料到场记录' : 'No material deliveries'}
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
                    {detail.materials.map((m) => (
                      <div
                        key={m.id}
                        className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-[var(--text)]">
                            {m.materialName}
                            {m.spec ? ` · ${m.spec}` : ''}
                          </div>
                          <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                            {m.supplierName || '—'}
                            {m.batchNo ? ` · 批次 ${m.batchNo}` : ''}
                          </div>
                        </div>
                        <div className="text-right tabular-nums">
                          <div className="font-medium text-[var(--text)]">
                            {m.quantity} {m.unit}
                          </div>
                          <div className="text-[11px] text-[var(--text-3)]">
                            = {m.baseQuantity} {m.baseUnit}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Verified Progress Entries */}
              <section className="sl-print-section space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                    <ClipboardCheck className="size-4 text-[var(--primary-text)]" />
                    <span>
                      {locale === 'zh'
                        ? '带计量来源的进度完成量'
                        : 'Verified Progress Quantities'}
                    </span>
                    <CountBadge count={detail.progress.length} />
                  </div>
                  {isEditable && (
                    <button
                      type="button"
                      onClick={() => setShowProgForm((v) => !v)}
                      className="sl-no-print inline-flex items-center gap-1 text-xs font-medium text-[var(--primary-text)]"
                    >
                      <Plus className="size-3.5" />
                      <span>{locale === 'zh' ? '登记完成量' : 'Add Progress'}</span>
                    </button>
                  )}
                </div>
                {showProgForm && (
                  <div className="grid grid-cols-2 gap-2 rounded-xl bg-[var(--block-2)] p-3 sm:grid-cols-3">
                    <input
                      value={progItem}
                      onChange={(e) => setProgItem(e.target.value)}
                      placeholder={locale === 'zh' ? '工序/部位 *' : 'Work item *'}
                      className="sl-input"
                    />
                    <AppSelect
                      value={progAreaId}
                      onValueChange={setProgAreaId}
                      placeholder={locale === 'zh' ? '楼栋区域 *' : 'Area *'}
                      options={areas.map((a) => ({ value: a.id, label: a.name }))}
                    />
                    <input
                      value={progUnit}
                      onChange={(e) => setProgUnit(e.target.value)}
                      placeholder={locale === 'zh' ? '计量单位 *' : 'Unit *'}
                      className="sl-input"
                    />
                    <input
                      type="number"
                      min={0}
                      step="0.1"
                      value={progQty}
                      onChange={(e) => setProgQty(e.target.value)}
                      placeholder={locale === 'zh' ? '实际完成量' : 'Actual'}
                      className="sl-input"
                    />
                    <input
                      type="number"
                      min={0}
                      step="0.1"
                      value={progPlanned}
                      onChange={(e) => setProgPlanned(e.target.value)}
                      placeholder={locale === 'zh' ? '当日计划量' : 'Planned'}
                      className="sl-input"
                    />
                    <input
                      value={progSource}
                      onChange={(e) => setProgSource(e.target.value)}
                      placeholder={
                        locale === 'zh'
                          ? '核验来源 *（如过磅单号）'
                          : 'Verification source *'
                      }
                      className="sl-input"
                    />
                    <div className="col-span-2 sm:col-span-3 flex justify-end">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleAddProgress()}
                        className="h-8 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white"
                      >
                        {t('save')}
                      </button>
                    </div>
                  </div>
                )}
                {detail.progress.length === 0 ? (
                  <div className="rounded-xl bg-[var(--block-2)] px-3 py-4 text-center text-xs text-[var(--text-3)]">
                    {locale === 'zh' ? '暂无完成量记录' : 'No progress entries'}
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
                    {detail.progress.map((p) => (
                      <div key={p.id} className="px-3.5 py-2.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-[var(--text)]">
                            {p.areaName} · {p.workItem}
                          </span>
                          <span className="shrink-0 font-semibold text-[var(--primary-text)] tabular-nums">
                            {p.quantity} / {p.plannedQuantity || '—'} {p.unit} (
                            {p.completionPct}%)
                          </span>
                        </div>
                        <div className="mt-1 text-[11px] text-[var(--text-3)]">
                          {locale === 'zh' ? '计量来源：' : 'Source: '}
                          {p.sourceRef}
                          {p.locationDetail ? ` · ${p.locationDetail}` : ''}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}

          {/* TAB 3: Supervision Observations & Obstacles */}
          {detail && tab === 'supervision' && (
            <div className="space-y-5">
              <section className="sl-print-section space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                    <ShieldAlert className="size-4 text-[var(--info-text)]" />
                    <span>
                      {locale === 'zh'
                        ? '监理旁站 / 见证取样 / 隐蔽验收'
                        : 'Supervision Observations'}
                    </span>
                    <CountBadge count={detail.observations.length} />
                  </div>
                  {!isLocked && (
                    <button
                      type="button"
                      onClick={() => setShowObsForm((v) => !v)}
                      className="sl-no-print inline-flex items-center gap-1 text-xs font-medium text-[var(--primary-text)]"
                    >
                      <Plus className="size-3.5" />
                      <span>{locale === 'zh' ? '新增旁站记录' : 'Add Observation'}</span>
                    </button>
                  )}
                </div>
                {showObsForm && (
                  <div className="space-y-2 rounded-xl bg-[var(--block-2)] p-3">
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <AppSelect
                        value={obsType}
                        onValueChange={setObsType}
                        options={[
                          { value: 'side_station', label: t('obsSideStation') },
                          {
                            value: 'witness_sampling',
                            label: t('obsWitnessSampling'),
                          },
                          {
                            value: 'concealed_acceptance',
                            label: t('obsConcealed'),
                          },
                          {
                            value: 'verbal_directive',
                            label: t('obsVerbalDirective'),
                          },
                        ]}
                      />
                      <AppSelect
                        value={obsConclusion}
                        onValueChange={setObsConclusion}
                        options={[
                          { value: 'normal', label: locale === 'zh' ? '正常合格' : 'Normal' },
                          { value: 'follow_up', label: locale === 'zh' ? '持续跟踪' : 'Follow Up' },
                          { value: 'rectify', label: locale === 'zh' ? '限期整改' : 'Rectify' },
                        ]}
                      />
                    </div>
                    <input
                      value={obsTitle}
                      onChange={(e) => setObsTitle(e.target.value)}
                      placeholder={locale === 'zh' ? '旁站/验收标题 *' : 'Title *'}
                      className="sl-input"
                    />
                    <textarea
                      rows={2}
                      value={obsContent}
                      onChange={(e) => setObsContent(e.target.value)}
                      placeholder={locale === 'zh' ? '详细实测数据与结论 *' : 'Details *'}
                      className="sl-textarea"
                    />
                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleAddObservation()}
                        className="h-8 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white"
                      >
                        {t('save')}
                      </button>
                    </div>
                  </div>
                )}
                {detail.observations.length === 0 ? (
                  <div className="rounded-xl bg-[var(--block-2)] px-3 py-4 text-center text-xs text-[var(--text-3)]">
                    {locale === 'zh' ? '暂无监理旁站记录' : 'No supervision records'}
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
                    {detail.observations.map((o) => (
                      <div key={o.id} className="px-3.5 py-3 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-medium text-[var(--text)]">
                            {o.title}
                          </span>
                          <span className="rounded-full bg-[var(--info-soft)] px-2 py-0.5 text-[11px] text-[var(--info-text)]">
                            {o.obsType === 'side_station'
                              ? t('obsSideStation')
                              : o.obsType === 'witness_sampling'
                                ? t('obsWitnessSampling')
                                : o.obsType === 'concealed_acceptance'
                                  ? t('obsConcealed')
                                  : t('obsVerbalDirective')}
                          </span>
                        </div>
                        <p className="mt-1 text-[var(--text-2)]">{o.content}</p>
                        <div className="mt-1 text-[11px] text-[var(--text-3)]">
                          {o.inspectorName} · {o.areaName}
                          {o.directiveRef ? ` · ${o.directiveRef}` : ''}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="sl-print-section space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                    <AlertTriangle className="size-4 text-[var(--danger-text)]" />
                    <span>{locale === 'zh' ? '关联阻碍事项' : 'Site Obstacles'}</span>
                    <CountBadge
                      count={detail.obstacles.length}
                      tone={detail.obstacles.length > 0 ? 'danger' : 'neutral'}
                    />
                  </div>
                  {!isLocked && (
                    <button
                      type="button"
                      onClick={() => setShowObstacleForm((v) => !v)}
                      className="sl-no-print inline-flex items-center gap-1 text-xs font-medium text-[var(--primary-text)]"
                    >
                      <Plus className="size-3.5" />
                      <span>{locale === 'zh' ? '登记阻碍' : 'Add Obstacle'}</span>
                    </button>
                  )}
                </div>
                {showObstacleForm && (
                  <div className="space-y-2 rounded-xl bg-[var(--block-2)] p-3">
                    <input
                      value={obTitle}
                      onChange={(e) => setObTitle(e.target.value)}
                      placeholder={locale === 'zh' ? '阻碍标题 *' : 'Obstacle title *'}
                      className="sl-input"
                    />
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      <AppSelect
                        value={obCategory}
                        onValueChange={setObCategory}
                        options={[
                          { value: 'weather', label: locale === 'zh' ? '天气' : 'Weather' },
                          { value: 'material', label: locale === 'zh' ? '材料' : 'Material' },
                          { value: 'design', label: locale === 'zh' ? '图纸设计' : 'Design' },
                          { value: 'safety', label: locale === 'zh' ? '安全' : 'Safety' },
                          { value: 'equipment', label: locale === 'zh' ? '机械' : 'Equipment' },
                        ]}
                      />
                      <AppSelect
                        value={obSeverity}
                        onValueChange={setObSeverity}
                        options={[
                          { value: 'low', label: t('sevLow') },
                          { value: 'medium', label: t('sevMedium') },
                          { value: 'high', label: t('sevHigh') },
                          { value: 'critical', label: t('sevCritical') },
                        ]}
                      />
                      <input
                        type="date"
                        value={obDueDate}
                        onChange={(e) => setObDueDate(e.target.value)}
                        className="sl-input"
                      />
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <input
                        value={obOwner}
                        onChange={(e) => setObOwner(e.target.value)}
                        placeholder={locale === 'zh' ? '责任人姓名' : 'Owner'}
                        className="sl-input"
                      />
                      <input
                        value={obRule}
                        onChange={(e) => setObRule(e.target.value)}
                        placeholder={locale === 'zh' ? '升级规则' : 'Escalation rule'}
                        className="sl-input"
                      />
                    </div>
                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleAddObstacle()}
                        className="h-8 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white"
                      >
                        {t('save')}
                      </button>
                    </div>
                  </div>
                )}
                {detail.obstacles.length === 0 ? (
                  <div className="rounded-xl bg-[var(--block-2)] px-3 py-4 text-center text-xs text-[var(--text-3)]">
                    {locale === 'zh' ? '本日无阻碍事项' : 'No obstacles'}
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
                    {detail.obstacles.map((ob) => (
                      <div key={ob.id} className="px-3.5 py-3 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 font-medium text-[var(--text)]">
                            <span className="font-mono text-[11px] text-[var(--text-3)]">
                              {ob.obstacleNo}
                            </span>
                            <span>{ob.title}</span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <SeverityBadge severity={ob.severity} />
                            <ObstacleStatusBadge status={ob.status} />
                          </div>
                        </div>
                        {ob.description && (
                          <p className="mt-1 text-[var(--text-2)]">
                            {ob.description}
                          </p>
                        )}
                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-3)]">
                          <span>
                            {locale === 'zh' ? '责任人：' : 'Owner: '}
                            {ob.ownerName} · {locale === 'zh' ? '截止：' : 'Due: '}
                            {ob.dueDate} · {ob.escalationRule}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              void handleEscalateObstacle(
                                ob.id,
                                ob.title,
                                ob.obstacleNo,
                              )
                            }
                            className="sl-no-print inline-flex items-center gap-1 rounded-md bg-[var(--fill)] px-2 py-1 text-[11px] font-medium text-[var(--text)] sl-hover-fill"
                          >
                            <ListTodo className="size-3" />
                            <span>{t('actionEscalateTask')}</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}

          {/* TAB 4: Photos (Evidence with SHA-256 & Device Seq Dedup & Reorder) */}
          {detail && tab === 'photos' && (
            <div className="space-y-4">
              {isEditable && (
                <div className="sl-no-print flex flex-wrap items-center gap-2 rounded-xl bg-[var(--block-2)] p-3">
                  <input
                    value={photoCaption}
                    onChange={(e) => setPhotoCaption(e.target.value)}
                    placeholder={
                      locale === 'zh'
                        ? '照片说明（如：A3 楼 12 层泵送前检查）'
                        : 'Photo caption'
                    }
                    className="sl-input min-w-[180px] flex-1"
                  />
                  <div className="w-28 shrink-0">
                    <AppSelect
                      value={photoCategory}
                      onValueChange={setPhotoCategory}
                      options={[
                        { value: 'progress', label: locale === 'zh' ? '进度' : 'Progress' },
                        { value: 'weather', label: locale === 'zh' ? '天气' : 'Weather' },
                        { value: 'safety', label: locale === 'zh' ? '安全' : 'Safety' },
                        { value: 'material', label: locale === 'zh' ? '材料' : 'Material' },
                        { value: 'concealed', label: locale === 'zh' ? '隐蔽' : 'Concealed' },
                        { value: 'obstacle', label: locale === 'zh' ? '阻碍' : 'Obstacle' },
                      ]}
                    />
                  </div>
                  <label className="inline-flex h-10 md:h-8 cursor-pointer items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white sl-hover-primary">
                    <Camera className="size-3.5" />
                    <span>{locale === 'zh' ? '拍照 / 上传' : 'Capture / Upload'}</span>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      capture="environment"
                      className="hidden"
                      onChange={(e) =>
                        void handlePhotoUpload(e.target.files?.[0] ?? null)
                      }
                    />
                  </label>
                </div>
              )}

              {detail.photos.length === 0 ? (
                <div className="rounded-xl bg-[var(--block-2)] py-8 text-center text-xs text-[var(--text-3)]">
                  {locale === 'zh' ? '暂无现场照片证据' : 'No site photos uploaded'}
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {detail.photos.map((ph, idx) => (
                    <div
                      key={ph.id}
                      className="sl-print-section flex flex-col gap-2 rounded-xl bg-[var(--block-2)] p-3"
                    >
                      <PhotoThumb
                        photo={ph}
                        onPreview={() => void handlePreviewPhoto(idx)}
                      />
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-medium text-[var(--text)]">
                            #{idx + 1} {ph.caption || ph.filename}
                          </div>
                          <div className="mt-0.5 text-[11px] text-[var(--text-3)] tabular-nums">
                            {ph.areaName} · ±{ph.geoAccuracyM}m · {ph.deviceSeq || ph.deviceId}
                          </div>
                          <div className="mt-0.5 font-mono text-[10px] text-[var(--text-3)]">
                            SHA256: {ph.sha256Digest.slice(0, 14)}…
                          </div>
                        </div>
                        {isEditable && detail.photos.length > 1 && (
                          <div className="sl-no-print flex shrink-0 items-center gap-0.5">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => void movePhoto(idx, -1)}
                              aria-label="Move up"
                              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-3)] hover:bg-[var(--fill)] disabled:opacity-30"
                            >
                              <ArrowUp className="size-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === detail.photos.length - 1}
                              onClick={() => void movePhoto(idx, 1)}
                              aria-label="Move down"
                              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-3)] hover:bg-[var(--fill)] disabled:opacity-30"
                            >
                              <ArrowDown className="size-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 5: Reviews, Post-Lock Amendments & Audit Trail */}
          {detail && tab === 'audit' && (
            <div className="space-y-4">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                <History className="size-4 text-[var(--primary-text)]" />
                <span>
                  {locale === 'zh'
                    ? '审核流转与锁后补录轨迹'
                    : 'Review & Post-Lock Amendment Timeline'}
                </span>
              </div>
              {detail.reviews.length === 0 ? (
                <div className="rounded-xl bg-[var(--block-2)] py-6 text-center text-xs text-[var(--text-3)]">
                  {locale === 'zh' ? '暂无审核或补录记录' : 'No review records yet'}
                </div>
              ) : (
                <div className="space-y-2.5">
                  {detail.reviews.map((r) => (
                    <div
                      key={r.id}
                      className={`sl-print-section rounded-xl p-3.5 text-xs ${
                        r.action === 'amend'
                          ? 'bg-[var(--warning-soft)]'
                          : 'bg-[var(--block-2)]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 font-semibold text-[var(--text)]">
                          <span>
                            {r.action === 'amend'
                              ? locale === 'zh'
                                ? `补录日期 ${r.amendDate} / 原日期 ${r.originalLogDate}`
                                : `Amend ${r.amendDate} / Original ${r.originalLogDate}`
                              : r.action.toUpperCase()}
                          </span>
                          <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 text-[10px] font-normal text-[var(--text-2)]">
                            v{r.logVersion}
                          </span>
                        </div>
                        <span className="text-[11px] text-[var(--text-3)] tabular-nums">
                          {r.createdAt.slice(0, 16).replace('T', ' ')}
                        </span>
                      </div>
                      {r.fieldName && (
                        <div className="mt-1.5 rounded-lg bg-[var(--block)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--text)]">
                          {r.fieldName}: {r.oldValue || '∅'} →{' '}
                          <span className="font-semibold text-[var(--primary-text)]">
                            {r.newValue}
                          </span>
                        </div>
                      )}
                      {r.comment && (
                        <p className="mt-1.5 text-[var(--text-2)]">{r.comment}</p>
                      )}
                      {r.reason && (
                        <p className="mt-1 text-[11px] text-[var(--text-2)]">
                          {locale === 'zh' ? '原因：' : 'Reason: '}
                          {r.reason}
                        </p>
                      )}
                      <div className="mt-1.5 text-[11px] text-[var(--text-3)]">
                        {locale === 'zh' ? '操作人：' : 'Actor: '}
                        {r.actorName}
                        {r.approverName
                          ? ` · ${locale === 'zh' ? '审批人：' : 'Approver: '}${r.approverName}`
                          : ''}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Sticky Footer: Workflow actions & Print */}
        {log && (
          <div className="sl-no-print flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[var(--separator)] px-4 pt-3 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-5">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] sl-hover-fill"
              >
                <Printer className="size-3.5" />
                <span>{t('actionPrint')}</span>
              </button>
              {!isLocked && canWeatherStop && (
                <button
                  type="button"
                  onClick={() => {
                    setTab('overview')
                    setShowWeatherStop((v) => !v)
                  }}
                  className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--warning-soft)] px-3 text-xs font-medium text-[var(--warning-text)]"
                >
                  <CloudLightning className="size-3.5" />
                  <span>{t('actionWeatherStop')}</span>
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {isEditable && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSubmitLog()}
                  className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white sl-hover-primary disabled:opacity-50"
                >
                  <Send className="size-3.5" />
                  <span>{t('actionSubmit')}</span>
                </button>
              )}

              {log.status === 'submitted' && canReview && (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setTab('overview')
                      setShowReturnBox((v) => !v)
                    }}
                    className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--warning-soft)] px-3 text-xs font-medium text-[var(--warning-text)]"
                  >
                    <RotateCcw className="size-3.5" />
                    <span>{t('actionReturn')}</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleApproveLog()}
                    className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white sl-hover-primary disabled:opacity-50"
                  >
                    <CheckCircle2 className="size-3.5" />
                    <span>{t('actionApprove')}</span>
                  </button>
                </>
              )}

              {log.status === 'reviewed' && canLock && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleLockLog()}
                  className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white sl-hover-primary disabled:opacity-50"
                >
                  <Lock className="size-3.5" />
                  <span>{t('actionLock')}</span>
                </button>
              )}

              {isLocked && (
                <button
                  type="button"
                  onClick={() => {
                    setTab('overview')
                    setShowAmendForm((v) => !v)
                  }}
                  className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white sl-hover-primary"
                >
                  <FileEdit className="size-3.5" />
                  <span>{t('actionAmend')}</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
