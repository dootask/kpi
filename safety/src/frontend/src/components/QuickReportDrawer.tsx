import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  Loader2,
  MapPin,
  ShieldAlert,
  WifiOff,
  X,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import {
  createIncidentApi,
  enqueueOfflineEvent,
  newIdempotencyKey,
  uploadEvidenceApi,
} from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { showToast } from '@/lib/dootask'
import { useDrawerZIndex } from '@/lib/drawer-stack'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type { Incident, Project } from '@/lib/types'

export default function QuickReportDrawer({
  open,
  onClose,
  projects,
  incidents,
  defaultProjectId,
  onCreated,
  onOfflineQueued,
}: {
  open: boolean
  onClose: () => void
  projects: Array<Project>
  incidents: Array<Incident>
  defaultProjectId?: string
  onCreated: (inc: Incident) => void
  onOfflineQueued: () => void
}) {
  const { t } = useLocale()
  const { rendered, state } = useAnimatedPresence(open, 200)
  const zIndex = useDrawerZIndex(open)
  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  const [projectId, setProjectId] = useState('')
  const [title, setTitle] = useState('')
  const [incidentType, setIncidentType] = useState('near_miss')
  const [severity, setSeverity] = useState('moderate')
  const [injuryLevel, setInjuryLevel] = useState('none')
  const [location, setLocation] = useState('')
  const [crewName, setCrewName] = useState('')
  const [peopleCount, setPeopleCount] = useState('1')
  const [occurredAt, setOccurredAt] = useState('')
  const [description, setDescription] = useState('')
  const [immediateAction, setImmediateAction] = useState('')
  const [relatedIncidentId, setRelatedIncidentId] = useState('')
  const [photoFiles, setPhotoFiles] = useState<Array<File>>([])
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open) return
    const firstProj =
      (defaultProjectId && defaultProjectId !== 'all' ? defaultProjectId : '') ||
      projects[0]?.id ||
      ''
    setProjectId(firstProj)
    const now = new Date()
    const pad = (n: number) => String(n).padStart(2, '0')
    setOccurredAt(
      `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`,
    )
    setTitle('')
    setIncidentType('near_miss')
    setSeverity('moderate')
    setInjuryLevel('none')
    setLocation('')
    setCrewName('')
    setPeopleCount('1')
    setDescription('')
    setImmediateAction('')
    setRelatedIncidentId('')
    setPhotoFiles([])
  }, [open, defaultProjectId, projects])

  if (!rendered) return null

  const activeProject = projects.find((p) => p.id === projectId) ?? projects[0]
  const crewOptions = [
    { value: '', label: t('未指定班组', 'Unspecified crew') },
    ...(activeProject?.crews ?? []).map((c) => ({ value: c, label: c })),
  ]

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!title.trim()) {
      void showToast('warning', t('请填写事件标题', 'Incident title is required'))
      return
    }
    if (!location.trim()) {
      void showToast('warning', t('请填写发生地点', 'Location is required'))
      return
    }

    const clientSeq = newIdempotencyKey('mob')
    const occurredIso = occurredAt
      ? new Date(occurredAt).toISOString()
      : new Date().toISOString()

    const payload: Record<string, unknown> = {
      projectId: projectId || projects[0]?.id || '',
      title: title.trim(),
      incidentType,
      severity,
      injuryLevel,
      location: location.trim(),
      crewName: crewName.trim(),
      peopleCount: Math.max(0, Number(peopleCount) || 0),
      occurredAt: occurredIso,
      description: description.trim(),
      immediateAction: immediateAction.trim(),
      relatedIncidentId: relatedIncidentId || '',
      clientSeq,
      deviceId: 'web-field-client',
    }

    setSubmitting(true)
    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        enqueueOfflineEvent({
          clientSeq,
          action: 'quick_report',
          createdAt: new Date().toISOString(),
          payload,
        })
        void showToast(
          'info',
          t(
            '当前离线，事件草稿已存入本地队列，恢复网络后可一键同步',
            'Offline: queued locally for sync once reconnected',
          ),
        )
        onOfflineQueued()
        onClose()
        return
      }

      const res = await createIncidentApi(payload)

      // Upload attached field photos sequentially with deviceSeq dedup
      for (let i = 0; i < photoFiles.length; i += 1) {
        const f = photoFiles[i]
        const form = new FormData()
        form.append('file', f)
        form.append('title', f.name.replace(/\.[^.]+$/, ''))
        form.append('evidenceType', 'photo')
        form.append('deviceSeq', `${clientSeq}-p${i + 1}`)
        form.append('locationNote', location.trim())
        try {
          await uploadEvidenceApi(res.incident.id, form)
        } catch {
          // continue uploading remaining evidence
        }
      }

      if (res.autoIsolationControl) {
        void showToast(
          'warning',
          t(
            '紧急事件已上报，系统已自动派发现场隔离任务并通知安全负责人',
            'Emergency reported: isolation control dispatched automatically',
          ),
        )
      } else {
        void showToast(
          'success',
          t(
            `事件 ${res.incident.incidentNo} 已上报`,
            `Incident ${res.incident.incidentNo} reported`,
          ),
        )
      }
      onCreated(res.incident)
      onClose()
    } catch (err) {
      if (err instanceof TypeError) {
        enqueueOfflineEvent({
          clientSeq,
          action: 'quick_report',
          createdAt: new Date().toISOString(),
          payload,
        })
        void showToast(
          'info',
          t(
            '网络波动，已自动暂存离线队列',
            'Network unavailable: saved to offline queue',
          ),
        )
        onOfflineQueued()
        onClose()
      } else {
        void showToast(
          'error',
          (err as Error)?.message || t('上报失败', 'Report failed'),
        )
      }
    } finally {
      setSubmitting(false)
    }
  }

  return createPortal(
    <div
      className="fixed inset-0 flex justify-end"
      style={{ zIndex }}
      data-drawer-open={open ? 'true' : 'false'}
      data-drawer-z={zIndex}
      data-back-managed="true"
    >
      <div
        className="sf-backdrop fixed inset-0 bg-[var(--mask)]"
        data-state={state}
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        data-state={state}
        className="sf-drawer-panel relative z-10 flex h-[100dvh] w-full max-w-[540px] flex-col bg-[var(--block)]"
        style={{ boxShadow: 'var(--drawer-shadow)' }}
      >
        {/* Header: close button strictly on the LEFT of title */}
        <div className="sf-drawer-header border-b border-[var(--separator)]">
          <button
            type="button"
            onClick={onClose}
            aria-label={t('关闭', 'Close')}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] sf-hover-fill"
          >
            <ArrowLeft className="h-4 w-4 md:hidden" />
            <X className="hidden h-4 w-4 md:block" />
          </button>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[15px] font-semibold leading-tight text-[var(--text)]">
              {t('现场快速上报安全事件', 'Quick Safety Incident Report')}
            </h2>
            <p className="truncate text-[12px] text-[var(--text-3)]">
              {t(
                '支持弱网缓存；紧急等级将立即派发现场隔离任务',
                'Supports weak-network queue; Emergency dispatches isolation immediately',
              )}
            </p>
          </div>
        </div>

        {/* Single-surface flat form body (no nested cards) */}
        <form
          id="sf-quick-report-form"
          onSubmit={(e) => void handleSubmit(e)}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 md:px-5 space-y-4"
        >
          {severity === 'emergency' && (
            <div className="flex items-start gap-2.5 rounded-xl bg-[var(--danger-soft)] px-3.5 py-2.5 text-[12px] text-[var(--danger-text)]">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <div className="font-semibold">
                  {t('紧急响应模式已触发', 'Emergency Dispatch Armed')}
                </div>
                <div className="mt-0.5 opacity-90">
                  {t(
                    '提交后将立即生成加急现场隔离任务并去重推送至安全负责人，调查细节可后续补充。',
                    'Submitting will immediately create an urgent isolation task and notify the safety manager.',
                  )}
                </div>
              </div>
            </div>
          )}

          {typeof navigator !== 'undefined' && !navigator.onLine && (
            <div className="flex items-center gap-2 rounded-xl bg-[var(--warning-soft)] px-3.5 py-2 text-[12px] text-[var(--warning-text)]">
              <WifiOff className="h-4 w-4 shrink-0" />
              <span>
                {t(
                  '当前处于离线状态，提交后将存入待同步队列',
                  'Offline mode: report will be queued for sync',
                )}
              </span>
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('事件简述标题 *', 'Incident Title *')}
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t(
                '例：负二层东区脚手架木跳板断裂未遂',
                'e.g., B2 east zone scaffold plank fracture near-miss',
              )}
              className="sf-input"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('所属项目', 'Project')}
              </label>
              <AppSelect
                value={projectId}
                onValueChange={setProjectId}
                options={projects.map((p) => ({ value: p.id, label: p.name }))}
                placeholder={t('选择项目', 'Select project')}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('责任/涉事班组', 'Crew / Team')}
              </label>
              <AppSelect
                value={crewName}
                onValueChange={setCrewName}
                options={crewOptions}
                placeholder={t('选择班组', 'Select crew')}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('事件类型', 'Incident Type')}
              </label>
              <AppSelect
                value={incidentType}
                onValueChange={setIncidentType}
                options={[
                  { value: 'near_miss', label: t('未遂事件', 'Near Miss') },
                  { value: 'injury', label: t('人身伤害', 'Injury') },
                  { value: 'environmental', label: t('环境事件', 'Environmental') },
                  { value: 'property_damage', label: t('财产损失', 'Property Damage') },
                  { value: 'equipment_failure', label: t('设备故障', 'Equipment Failure') },
                ]}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('严重等级', 'Severity')}
              </label>
              <AppSelect
                value={severity}
                onValueChange={setSeverity}
                options={[
                  { value: 'minor', label: t('轻微 Minor', 'Minor') },
                  { value: 'moderate', label: t('一般 Moderate', 'Moderate') },
                  { value: 'major', label: t('较大 Major', 'Major') },
                  { value: 'critical', label: t('重大 Critical', 'Critical') },
                  { value: 'emergency', label: t('紧急 Emergency（立即隔离）', 'Emergency (Auto-Isolate)') },
                ]}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('发生地点 *', 'Location *')}
              </label>
              <div className="relative">
                <MapPin className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                <input
                  type="text"
                  required
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder={t('例：负二层东区 B-4 轴', 'e.g., B2 East Zone Axis B-4')}
                  className="sf-input with-icon"
                />
              </div>
            </div>
            <div className="min-w-0">
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('发生时间', 'Occurred At')}
              </label>
              <input
                type="datetime-local"
                value={occurredAt}
                onChange={(e) => setOccurredAt(e.target.value)}
                className="sf-input"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('伤害等级（不含个人隐私）', 'Injury Level (Anonymized)')}
              </label>
              <AppSelect
                value={injuryLevel}
                onValueChange={setInjuryLevel}
                options={[
                  { value: 'none', label: t('无伤害', 'None') },
                  { value: 'first_aid', label: t('现场急救', 'First Aid') },
                  { value: 'medical_treatment', label: t('医疗处理（可记录）', 'Medical Treatment') },
                  { value: 'restricted_work', label: t('受限作业（可记录）', 'Restricted Work') },
                  { value: 'lost_time', label: t('损工伤害（可记录）', 'Lost Time') },
                  { value: 'fatality', label: t('工亡（可记录）', 'Fatality') },
                ]}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('涉事人数', 'People Count')}
              </label>
              <input
                type="number"
                min={0}
                value={peopleCount}
                onChange={(e) => setPeopleCount(e.target.value)}
                className="sf-input tabular-nums"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('现场经过描述', 'Incident Description')}
            </label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              placeholder={t(
                '简述经过与现场状态；伤者姓名及医疗隐私请在提交后由授权人员于“受限人员”页单独登记。',
                'Describe facts objectively. Record injured person identities separately in the restricted People tab.',
              )}
              className="sf-textarea"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('已采取的应急/隔离措施', 'Immediate Containment / Action')}
            </label>
            <textarea
              value={immediateAction}
              onChange={(e) => setImmediateAction(e.target.value)}
              rows={2}
              placeholder={t(
                '例：停止作业、拉设警戒带隔离、切断电源或护送就医',
                'e.g., Stopped work, barricaded zone, LOTO power off',
              )}
              className="sf-textarea"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('关联历史重复事件（可选）', 'Link Repeat Incident (Optional)')}
            </label>
            <AppSelect
              value={relatedIncidentId}
              onValueChange={setRelatedIncidentId}
              options={[
                { value: '', label: t('无重复事件关联', 'Not a repeat incident') },
                ...incidents.slice(0, 20).map((i) => ({
                  value: i.id,
                  label: `${i.incidentNo} · ${i.title}`,
                })),
              ]}
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('现场照片证据（支持拍照/多选）', 'Field Photo Evidence')}
            </label>
            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl bg-[var(--fill)] px-4 py-3 text-xs font-medium text-[var(--text-2)] sf-hover-fill">
              <Camera className="h-4 w-4 text-[var(--primary-text)]" />
              <span>
                {photoFiles.length > 0
                  ? t(
                      `已选择 ${photoFiles.length} 张现场照片`,
                      `${photoFiles.length} photo(s) selected`,
                    )
                  : t('点击拍照或选择现场照片', 'Tap to capture or upload photos')}
              </span>
              <input
                type="file"
                accept="image/*"
                multiple
                capture="environment"
                className="hidden"
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? [])
                  if (files.length > 0) setPhotoFiles(files)
                }}
              />
            </label>
          </div>
        </form>

        {/* Sticky footer aligned to DRAWER_RIGHT = 20px on desktop */}
        <div className="flex shrink-0 items-center justify-end gap-2.5 border-t border-[var(--separator)] px-4 pt-3 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-5">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-[13px] font-medium text-[var(--text)] sf-hover-fill"
          >
            {t('取消', 'Cancel')}
          </button>
          <button
            type="submit"
            form="sf-quick-report-form"
            disabled={submitting}
            className={`inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center gap-1.5 rounded-[10px] md:rounded-lg px-4 text-[13px] font-medium text-white disabled:opacity-60 ${
              severity === 'emergency'
                ? 'bg-[var(--danger)] hover:bg-[var(--danger-hover)]'
                : 'bg-[var(--brand)] sf-hover-primary'
            }`}
          >
            {submitting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : severity === 'emergency' ? (
              <AlertTriangle className="h-3.5 w-3.5" />
            ) : null}
            <span>
              {severity === 'emergency'
                ? t('紧急上报并隔离', 'Emergency Report')
                : t('提交上报', 'Submit Report')}
            </span>
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
