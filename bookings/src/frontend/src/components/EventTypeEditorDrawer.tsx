import { useEffect, useState } from 'react'
import { ArrowLeft, Plus, Trash2, Users, X } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { UserAvatar } from '@/components/UserAvatar'
import { bookingsApi } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import {
  fetchDooTaskUsersByIds,
  pickDooTaskUsers,
  showToast,
  useDooTask,
} from '@/lib/dootask'
import { holdDrawerCapsule } from '@/lib/host-layout'
import {
  ALLOWED_DURATIONS,
  DEFAULT_TIMEZONE,
  SUPPORTED_TIMEZONES,
  normalizeSlug,
} from '@/lib/slots'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type {
  AssignmentMode,
  AuthUser,
  CustomQuestion,
  EventType,
  MeetingType,
  QuestionType,
  UserLite,
} from '@/lib/types'

const COLOR_SWATCHES = [
  '#84c56a',
  '#2f7ae5',
  '#f5a524',
  '#7c5dfa',
  '#14b8a6',
  '#f04a4a',
]

interface EventTypeEditorDrawerProps {
  open: boolean
  eventType: EventType | null
  currentUser: AuthUser | null
  onClose: () => void
  onSaved: (ev: EventType) => void
}

export function EventTypeEditorDrawer({
  open,
  eventType,
  currentUser,
  onClose,
  onSaved,
}: EventTypeEditorDrawerProps) {
  const { hosted } = useDooTask()
  const { mounted, state: animState } = useAnimatedPresence(open, 200)
  const [renderedEditing, setRenderedEditing] = useState<EventType | null>(
    eventType,
  )

  const [title, setTitle] = useState('')
  const [slug, setSlug] = useState('')
  const [description, setDescription] = useState('')
  const [durationMinutes, setDurationMinutes] = useState('30')
  const [bufferBeforeMinutes, setBufferBeforeMinutes] = useState('0')
  const [bufferAfterMinutes, setBufferAfterMinutes] = useState('10')
  const [dailyLimit, setDailyLimit] = useState('8')
  const [minNoticeHours, setMinNoticeHours] = useState('2')
  const [maxAdvanceDays, setMaxAdvanceDays] = useState('30')
  const [meetingType, setMeetingType] = useState<MeetingType>('online')
  const [meetingLocation, setMeetingLocation] = useState('')
  const [assignmentMode, setAssignmentMode] =
    useState<AssignmentMode>('individual')
  const [hostUsers, setHostUsers] = useState<Array<UserLite>>([])
  const [questions, setQuestions] = useState<Array<CustomQuestion>>([])
  const [color, setColor] = useState(COLOR_SWATCHES[0])
  const [timezone, setTimezone] = useState(DEFAULT_TIMEZONE)
  const [isActive, setIsActive] = useState(true)
  const [saving, setSaving] = useState(false)

  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  useEffect(() => {
    if (!open) return
    setRenderedEditing(eventType)
    if (eventType) {
      setTitle(eventType.title)
      setSlug(eventType.slug)
      setDescription(eventType.description)
      setDurationMinutes(String(eventType.durationMinutes))
      setBufferBeforeMinutes(String(eventType.bufferBeforeMinutes))
      setBufferAfterMinutes(String(eventType.bufferAfterMinutes))
      setDailyLimit(String(eventType.dailyLimit))
      setMinNoticeHours(String(eventType.minNoticeHours))
      setMaxAdvanceDays(String(eventType.maxAdvanceDays))
      setMeetingType(eventType.meetingType)
      setMeetingLocation(eventType.meetingLocation)
      setAssignmentMode(eventType.assignmentMode)
      setHostUsers(eventType.hostUsers)
      setQuestions(eventType.customQuestions)
      setColor(eventType.color || COLOR_SWATCHES[0])
      setTimezone(eventType.timezone || DEFAULT_TIMEZONE)
      setIsActive(eventType.isActive)
    } else {
      setTitle('')
      setSlug('')
      setDescription('')
      setDurationMinutes('30')
      setBufferBeforeMinutes('0')
      setBufferAfterMinutes('10')
      setDailyLimit('8')
      setMinNoticeHours('2')
      setMaxAdvanceDays('30')
      setMeetingType('online')
      setMeetingLocation('')
      setAssignmentMode('individual')
      setHostUsers(
        currentUser
          ? [
              {
                userid: currentUser.userid,
                nickname: currentUser.nickname,
                email: currentUser.email,
                avatar: currentUser.avatar,
              },
            ]
          : [],
      )
      setQuestions([])
      setColor(COLOR_SWATCHES[0])
      setTimezone(DEFAULT_TIMEZONE)
      setIsActive(true)
    }
  }, [open, eventType, currentUser])

  const hostUserIdsKey = hostUsers
    .map((h) => h.userid)
    .filter((id) => id > 0)
    .sort((a, b) => a - b)
    .join(',')

  useEffect(() => {
    if (!open || !hostUserIdsKey) return
    let cancelled = false
    const ids = hostUserIdsKey.split(',').map((s) => Number(s))
    void fetchDooTaskUsersByIds(ids).then((map) => {
      if (cancelled || map.size === 0) return
      setHostUsers((prev) => {
        let changed = false
        const next = prev.map((h) => {
          const p = map.get(h.userid)
          if (!p) return h
          const nextAvatar = p.avatar || h.avatar
          const nextNickname =
            (!h.nickname || /^用户#\d+$/.test(h.nickname)) && p.nickname
              ? p.nickname
              : h.nickname || p.nickname
          const nextEmail = h.email || p.email
          if (
            nextAvatar !== h.avatar ||
            nextNickname !== h.nickname ||
            nextEmail !== h.email
          ) {
            changed = true
            return {
              ...h,
              nickname: nextNickname,
              email: nextEmail,
              avatar: nextAvatar,
            }
          }
          return h
        })
        return changed ? next : prev
      })
    })
    return () => {
      cancelled = true
    }
  }, [open, hostUserIdsKey])

  if (!mounted) return null

  const activeTarget = open ? eventType : renderedEditing

  const handleSelectHosts = async () => {
    if (!hosted) {
      await showToast('info', '请在工作台内使用选人器选择团队成员')
      return
    }
    const picked = await pickDooTaskUsers({
      selected: hostUsers.map((h) => h.userid),
      max: 20,
    })
    if (picked === null) return
    if (picked.length === 0) {
      await showToast('warning', '请至少保留 1 位接待成员')
      return
    }
    setHostUsers(picked)
  }

  const addQuestion = () => {
    setQuestions((prev) => [
      ...prev,
      {
        id: `q_${Date.now().toString(36)}_${prev.length + 1}`,
        label: '',
        type: 'text',
        required: false,
        placeholder: '',
      },
    ])
  }

  const updateQuestion = (idx: number, patch: Partial<CustomQuestion>) => {
    setQuestions((prev) =>
      prev.map((q, i) => (i === idx ? { ...q, ...patch } : q)),
    )
  }

  const removeQuestion = (idx: number) => {
    setQuestions((prev) => prev.filter((_, i) => i !== idx))
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!title.trim()) {
      await showToast('warning', '请填写预约类型名称')
      return
    }
    const cleanSlug = normalizeSlug(slug || `meeting-${Date.now().toString(36)}`)
    if (!cleanSlug || cleanSlug.length < 2) {
      await showToast('warning', '公开链接标识 slug 至少需要 2 个字母或数字')
      return
    }

    const cleanQuestions = questions
      .filter((q) => q.label.trim())
      .map((q) => ({
        ...q,
        label: q.label.trim(),
        placeholder: q.placeholder?.trim() || undefined,
        options:
          q.type === 'select'
            ? (q.options ?? []).map((o) => o.trim()).filter(Boolean)
            : undefined,
      }))

    const payload = {
      title: title.trim(),
      slug: cleanSlug,
      description: description.trim(),
      durationMinutes: Number(durationMinutes) || 30,
      bufferBeforeMinutes: Math.max(0, Number(bufferBeforeMinutes) || 0),
      bufferAfterMinutes: Math.max(0, Number(bufferAfterMinutes) || 0),
      dailyLimit: Math.max(0, Number(dailyLimit) || 0),
      minNoticeHours: Math.max(0, Number(minNoticeHours) || 0),
      maxAdvanceDays: Math.max(1, Number(maxAdvanceDays) || 30),
      meetingType,
      meetingLocation: meetingLocation.trim(),
      assignmentMode,
      hostUsers:
        assignmentMode === 'round_robin' && hostUsers.length > 0
          ? hostUsers
          : currentUser
            ? [
                {
                  userid: currentUser.userid,
                  nickname: currentUser.nickname,
                  avatar: currentUser.avatar,
                },
              ]
            : hostUsers,
      customQuestions: cleanQuestions,
      color,
      timezone,
      isActive,
    }

    setSaving(true)
    try {
      const res = activeTarget
        ? await bookingsApi.updateEventType(activeTarget.id, payload)
        : await bookingsApi.createEventType(payload)
      await showToast(
        'success',
        activeTarget ? '预约类型已更新' : '预约类型已创建',
      )
      onSaved(res.eventType)
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      data-state={animState}
      className="bk-backdrop fixed inset-0 z-50 flex justify-end"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        data-state={animState}
        className="bk-drawer-panel w-full md:w-[580px] h-full bg-[var(--block)] flex flex-col shadow-[var(--drawer-shadow)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bk-drawer-header border-b border-[var(--separator)]">
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--text-2)] bk-hover-fill shrink-0"
            aria-label="关闭"
          >
            <ArrowLeft className="w-4 h-4 md:hidden" />
            <X className="w-4 h-4 hidden md:block" />
          </button>
          <h2 className="text-[15px] font-semibold truncate flex-1">
            {activeTarget ? '编辑预约类型' : '新建预约类型'}
          </h2>
        </div>

        <form
          onSubmit={handleSubmit}
          className="flex-1 flex flex-col min-h-0"
        >
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 md:px-5 space-y-5">
            {/* 基本信息 */}
            <section className="space-y-3.5">
              <div className="text-xs font-semibold text-[var(--text-2)]">
                基础信息
              </div>
              <div className="space-y-1">
                <label className="text-xs text-[var(--text-2)]">
                  预约名称 *
                </label>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="例如：30分钟产品演示"
                  className="bk-input"
                  required
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs text-[var(--text-2)]">
                  公开链接标识（slug）*
                </label>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-[var(--text-3)] font-mono shrink-0">
                    /b/
                  </span>
                  <input
                    value={slug}
                    onChange={(e) => setSlug(e.target.value)}
                    onBlur={() => setSlug((s) => normalizeSlug(s))}
                    placeholder="product-demo-30m"
                    className="bk-input font-mono"
                    required
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs text-[var(--text-2)]">
                  预约说明（展示在公开预约页）
                </label>
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="说明会议内容、参会准备事项等"
                  className="bk-textarea"
                  rows={3}
                />
              </div>

              <div className="flex items-center justify-between pt-1">
                <span className="text-xs text-[var(--text-2)]">卡片色标</span>
                <div className="flex items-center gap-2">
                  {COLOR_SWATCHES.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setColor(c)}
                      className={`w-6 h-6 rounded-full transition-transform ${
                        color === c
                          ? 'scale-110 ring-2 ring-offset-2 ring-offset-[var(--block)] ring-[var(--text-3)]'
                          : ''
                      }`}
                      style={{ backgroundColor: c }}
                      aria-label={c}
                    />
                  ))}
                </div>
              </div>
            </section>

            {/* 时长、缓冲与限制 */}
            <section className="pt-4 border-t border-[var(--separator)] space-y-3.5">
              <div className="text-xs font-semibold text-[var(--text-2)]">
                排期规则与防过载限制
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs text-[var(--text-2)]">
                    单次时长
                  </label>
                  <AppSelect
                    variant="field"
                    value={durationMinutes}
                    onValueChange={setDurationMinutes}
                    options={ALLOWED_DURATIONS.map((d) => ({
                      value: String(d),
                      label: `${d} 分钟`,
                    }))}
                    aria-label="单次时长"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-[var(--text-2)]">时区</label>
                  <AppSelect
                    variant="field"
                    value={timezone}
                    onValueChange={setTimezone}
                    options={SUPPORTED_TIMEZONES.map((tz) => ({
                      value: tz,
                      label: tz,
                    }))}
                    aria-label="时区"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-[var(--text-2)]">
                    会前缓冲（分钟）
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={120}
                    value={bufferBeforeMinutes}
                    onChange={(e) => setBufferBeforeMinutes(e.target.value)}
                    className="bk-input"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-[var(--text-2)]">
                    会后缓冲（分钟）
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={120}
                    value={bufferAfterMinutes}
                    onChange={(e) => setBufferAfterMinutes(e.target.value)}
                    className="bk-input"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-[var(--text-2)]">
                    单日预约上限（0=不限）
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={dailyLimit}
                    onChange={(e) => setDailyLimit(e.target.value)}
                    className="bk-input"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-[var(--text-2)]">
                    最少提前预约（小时）
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={168}
                    value={minNoticeHours}
                    onChange={(e) => setMinNoticeHours(e.target.value)}
                    className="bk-input"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <label className="text-xs text-[var(--text-2)]">
                  最多可提前预约天数
                </label>
                <input
                  type="number"
                  min={1}
                  max={180}
                  value={maxAdvanceDays}
                  onChange={(e) => setMaxAdvanceDays(e.target.value)}
                  className="bk-input"
                />
              </div>
            </section>

            {/* 会议方式与团队轮询 */}
            <section className="pt-4 border-t border-[var(--separator)] space-y-3.5">
              <div className="text-xs font-semibold text-[var(--text-2)]">
                会议方式与接待人分配
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs text-[var(--text-2)]">
                    会议方式
                  </label>
                  <AppSelect
                    variant="field"
                    value={meetingType}
                    onValueChange={(v) => setMeetingType(v as MeetingType)}
                    options={[
                      { value: 'online', label: '线上会议链接' },
                      { value: 'phone', label: '电话沟通' },
                      { value: 'in_person', label: '线下面谈' },
                    ]}
                    aria-label="会议方式"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-[var(--text-2)]">
                    分配模式
                  </label>
                  <AppSelect
                    variant="field"
                    value={assignmentMode}
                    onValueChange={(v) =>
                      setAssignmentMode(v as AssignmentMode)
                    }
                    options={[
                      { value: 'individual', label: '个人预约' },
                      {
                        value: 'round_robin',
                        label: '团队轮询分配 (Round-Robin)',
                      },
                    ]}
                    aria-label="分配模式"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs text-[var(--text-2)]">
                  {meetingType === 'online'
                    ? '会议链接 / 房间说明'
                    : meetingType === 'phone'
                      ? '联系电话 / 回拨说明'
                      : '线下面谈地点'}
                </label>
                <input
                  value={meetingLocation}
                  onChange={(e) => setMeetingLocation(e.target.value)}
                  placeholder={
                    meetingType === 'online'
                      ? 'https://meet.example.com/demo-room'
                      : meetingType === 'phone'
                        ? '400-820-6688（预约成功后致电）'
                        : '公司总部 B 座 6 层会议室 A'
                  }
                  className="bk-input"
                />
              </div>

              {assignmentMode === 'round_robin' && (
                <div className="space-y-2 pt-1">
                  <div className="flex items-start justify-between gap-3">
                    <span className="text-xs text-[var(--text-2)] leading-relaxed min-w-0">
                      轮询接待成员（优先分配给近期接单最少且空闲成员）
                    </span>
                    <button
                      type="button"
                      onClick={handleSelectHosts}
                      className="h-8 px-3 rounded-lg bg-[var(--primary-soft)] text-[var(--primary-text)] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 hover:bg-[var(--primary-soft-hover)] transition-colors"
                    >
                      <Users className="w-3.5 h-3.5 shrink-0" />
                      <span>选择成员</span>
                    </button>
                  </div>
                  <div className="min-h-10 md:min-h-8 rounded-[10px] md:rounded-lg bg-[var(--fill)] px-2.5 py-1.5 flex flex-wrap items-center gap-1.5">
                    {hostUsers.length === 0 ? (
                      <span className="text-xs text-[var(--text-3)]">
                        暂未选择接待成员
                      </span>
                    ) : (
                      hostUsers.map((h) => (
                        <span
                          key={h.userid}
                          className="inline-flex items-center gap-1.5 pl-1 pr-2 py-0.5 rounded-full bg-[var(--block)] border border-[var(--separator)] text-xs font-medium text-[var(--text)] max-w-full"
                        >
                          <UserAvatar
                            userid={h.userid}
                            name={h.nickname}
                            avatar={h.avatar}
                            size={18}
                          />
                          <span className="truncate max-w-[140px]">
                            {h.nickname}
                          </span>
                          {hostUsers.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                setHostUsers((prev) =>
                                  prev.filter((x) => x.userid !== h.userid),
                                )
                              }
                              className="text-[var(--text-3)] hover:text-[var(--danger-text)] shrink-0 inline-flex items-center justify-center"
                              aria-label={`移除 ${h.nickname}`}
                            >
                              <X className="w-3 h-3" />
                            </button>
                          )}
                        </span>
                      ))
                    )}
                  </div>
                </div>
              )}

              <label className="flex items-center justify-between pt-1 cursor-pointer">
                <span className="text-xs text-[var(--text-2)]">
                  启用对外公开预约
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={isActive}
                  onClick={() => setIsActive((v) => !v)}
                  className="bk-switch"
                />
              </label>
            </section>

            {/* 自定义补充问题 */}
            <section className="pt-4 border-t border-[var(--separator)] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--text-2)] min-w-0">
                  访客自定义补充问题（{questions.length}）
                </span>
                <button
                  type="button"
                  onClick={addQuestion}
                  className="h-8 px-3 rounded-lg bg-[var(--fill-button)] text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap shrink-0 bk-hover-fill"
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  <span>添加问题</span>
                </button>
              </div>

              {questions.length === 0 ? (
                <p className="text-xs text-[var(--text-3)]">
                  默认收集访客姓名、邮箱/手机与备注；可按需添加公司名称、岗位方向等补充问题。
                </p>
              ) : (
                <div className="space-y-2.5">
                  {questions.map((q, idx) => (
                    <div
                      key={q.id}
                      className="p-3 rounded-xl bg-[var(--block-2)] space-y-2"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <input
                          value={q.label}
                          onChange={(e) =>
                            updateQuestion(idx, { label: e.target.value })
                          }
                          placeholder="问题标题（如：公司名称）"
                          className="bk-input flex-1 min-w-0"
                        />
                        <AppSelect
                          variant="field"
                          className="!w-[126px] md:!w-[116px] !px-2.5 shrink-0"
                          value={q.type}
                          onValueChange={(v) =>
                            updateQuestion(idx, {
                              type: v as QuestionType,
                              options:
                                v === 'select' && !q.options?.length
                                  ? ['选项 A', '选项 B']
                                  : q.options,
                            })
                          }
                          options={[
                            { value: 'text', label: '单行文本' },
                            { value: 'textarea', label: '多行文本' },
                            { value: 'select', label: '下拉选择' },
                          ]}
                          aria-label="问题类型"
                        />
                        <button
                          type="button"
                          onClick={() => removeQuestion(idx)}
                          className="w-9 h-10 md:w-8 md:h-8 rounded-lg flex items-center justify-center text-[var(--text-3)] hover:text-[var(--danger-text)] bk-hover-fill shrink-0"
                          aria-label="删除问题"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {q.type === 'select' ? (
                        <input
                          value={(q.options ?? []).join('，')}
                          onChange={(e) =>
                            updateQuestion(idx, {
                              options: e.target.value
                                .split(/[,，]/)
                                .map((s) => s.trim()),
                            })
                          }
                          placeholder="选项列表，用逗号分隔（如：50人以内，50-200人）"
                          className="bk-input"
                        />
                      ) : (
                        <input
                          value={q.placeholder ?? ''}
                          onChange={(e) =>
                            updateQuestion(idx, { placeholder: e.target.value })
                          }
                          placeholder="输入提示文案（选填）"
                          className="bk-input"
                        />
                      )}

                      <label className="inline-flex items-center gap-2 text-xs text-[var(--text-2)] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={q.required}
                          onChange={(e) =>
                            updateQuestion(idx, { required: e.target.checked })
                          }
                          className="rounded accent-[var(--brand)]"
                        />
                        设为必填项
                      </label>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          <div
            className="px-4 md:px-5 pt-3 border-t border-[var(--separator)] flex items-center justify-end gap-2.5 shrink-0"
            style={{
              paddingBottom: 'calc(20px + var(--safe-area-bottom))',
            }}
          >
            <button
              type="button"
              onClick={onClose}
              className="h-10 md:h-8 px-4 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] text-sm md:text-[13px] font-medium whitespace-nowrap bk-hover-fill"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={saving}
              className="h-10 md:h-8 px-4 rounded-[10px] md:rounded-lg bg-[var(--brand)] text-white text-sm md:text-[13px] font-medium whitespace-nowrap bk-hover-primary disabled:opacity-50"
            >
              {saving ? '保存中…' : activeTarget ? '保存修改' : '立即创建'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
