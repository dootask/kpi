import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  CheckSquare,
  Search,
  Send,
  Square,
  UserPlus,
  Users,
  X,
} from 'lucide-react'
import { UserAvatar, VerdictBadge } from '#/components/TestBadges'
import { fetchDooTaskGroups, notifyPlanReportApi } from '#/lib/api'
import { useBackLayer } from '#/lib/back-intercept'
import {
  pickDooTaskGroups,
  pickDooTaskUsers,
  showToast,
  useDooTask,
} from '#/lib/dootask'
import { useLocale } from '#/lib/i18n'
import { useAnimatedPresence } from '#/lib/use-animated-presence'
import type { DooTaskDialogLite, TestPlan, UserLite } from '#/lib/types'

interface NotifyReportModalProps {
  open: boolean
  plan: TestPlan | null
  onClose: () => void
}

const groupMetaCache = new Map<number, DooTaskDialogLite>()

function GroupAvatar({ group }: { group?: DooTaskDialogLite }) {
  const [imgFailed, setImgFailed] = useState(false)
  if (group?.avatar && !imgFailed) {
    return (
      <img
        src={group.avatar}
        alt={group.name}
        onError={() => setImgFailed(true)}
        className="h-5 w-5 shrink-0 rounded-full object-cover"
      />
    )
  }
  return (
    <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] text-[var(--primary-text)]">
      <Users className="h-3 w-3" />
    </span>
  )
}

export function NotifyReportModal({
  open,
  plan,
  onClose,
}: NotifyReportModalProps) {
  const { t } = useLocale()
  const { hosted } = useDooTask()
  const { rendered, state: animState } = useAnimatedPresence(open, 180)
  useBackLayer(open, onClose)

  const [groups, setGroups] = useState<Array<DooTaskDialogLite>>(() =>
    Array.from(groupMetaCache.values()),
  )
  const [loadingGroups, setLoadingGroups] = useState(false)
  const [groupQuery, setGroupQuery] = useState('')
  const [selectedGroupIds, setSelectedGroupIds] = useState<Array<number>>([])
  const [selectedUsers, setSelectedUsers] = useState<Array<UserLite>>([])
  const [note, setNote] = useState('')
  const [sending, setSending] = useState(false)
  const [nativeGroupUnsupported, setNativeGroupUnsupported] = useState(false)
  // 退出动画期间保留最后一份 plan，避免关闭时内容瞬间塌陷
  const [retainedPlan, setRetainedPlan] = useState<TestPlan | null>(plan)

  useEffect(() => {
    if (plan) {
      setRetainedPlan(plan)
    }
  }, [plan])

  useEffect(() => {
    if (!open) return
    setSelectedGroupIds([])
    setSelectedUsers([])
    setNote('')
    setGroupQuery('')
    setNativeGroupUnsupported(false)
    let cancelled = false
    setLoadingGroups(true)
    void fetchDooTaskGroups()
      .then((res) => {
        if (cancelled) return
        const list = res.items ?? []
        for (const item of list) {
          groupMetaCache.set(item.id, item)
        }
        setGroups(list)
      })
      .catch(() => {
        if (!cancelled) setGroups(Array.from(groupMetaCache.values()))
      })
      .finally(() => {
        if (!cancelled) setLoadingGroups(false)
      })
    return () => {
      cancelled = true
    }
  }, [open])

  const displayPlan = open ? plan : retainedPlan
  if (!rendered || !displayPlan) return null

  const useNativeGroupPicker = hosted && !nativeGroupUnsupported
  const groupById = new Map<number, DooTaskDialogLite>(groupMetaCache)
  for (const g of groups) {
    groupById.set(g.id, g)
  }

  const filteredGroups = groupQuery.trim()
    ? groups.filter((g) =>
        g.name.toLowerCase().includes(groupQuery.trim().toLowerCase()),
      )
    : groups

  function toggleGroup(id: number) {
    setSelectedGroupIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    )
  }

  async function handlePickGroups() {
    const res = await pickDooTaskGroups({
      selected: selectedGroupIds,
      title: '选择推送的项目群',
    })
    if (res.status === 'unsupported') {
      setNativeGroupUnsupported(true)
      return
    }
    if (res.status === 'picked') {
      setSelectedGroupIds(res.groupIds)
      const hasUnknown = res.groupIds.some((id) => !groupById.has(id))
      if (hasUnknown) {
        void fetchDooTaskGroups()
          .then((fresh) => {
            const list = fresh.items ?? []
            for (const item of list) {
              groupMetaCache.set(item.id, item)
            }
            if (list.length > 0) setGroups(list)
          })
          .catch(() => {})
      }
    }
  }

  async function handlePickUsers() {
    const picked = await pickDooTaskUsers({
      selected: selectedUsers.map((u) => u.userid),
      max: 20,
    })
    if (picked) {
      setSelectedUsers(picked)
    }
  }

  async function handleSend() {
    if (!displayPlan) return
    if (selectedGroupIds.length === 0 && selectedUsers.length === 0) {
      await showToast('warning', '请至少选择一个群组或接收成员')
      return
    }
    setSending(true)
    try {
      const res = await notifyPlanReportApi(displayPlan.id, {
        dialogIds: selectedGroupIds,
        userIds: selectedUsers.map((u) => u.userid),
        note: note.trim() || undefined,
      })
      if (res.ok) {
        await showToast(
          'success',
          `已推送质检报告（${res.sentGroups} 个群组，${res.sentUsers} 位成员）`,
        )
        onClose()
      } else {
        await showToast(
          'error',
          res.errors[0] || '推送失败，请确认机器人权限或群组状态',
        )
      }
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSending(false)
    }
  }

  const s = displayPlan.stats

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center px-4 pt-[calc(var(--overlay-top,0px)+12px)] pb-[calc(var(--safe-area-bottom,0px)+12px)]">
      <div
        data-state={animState}
        onClick={onClose}
        className="th-backdrop fixed inset-0 bg-[var(--mask)]"
      />
      <div
        role="dialog"
        aria-modal="true"
        data-state={animState}
        className="th-modal-panel relative z-10 flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-[var(--block)]"
        style={{ boxShadow: 'var(--overlay-shadow)' }}
      >
        <div className="flex shrink-0 items-center gap-2 border-b border-[var(--separator)] px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] transition th-hover-fill"
          >
            <X className="h-4 w-4" />
          </button>
          <Send className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
          <h3 className="truncate text-[15px] font-semibold text-[var(--text)]">
            推送发版质检验收报告
          </h3>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4">
          {/* 卡片摘要预览 */}
          <div className="rounded-2xl bg-[var(--block-2)] p-3.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-[var(--text)]">
                {displayPlan.title}（{displayPlan.version}）
              </span>
              <VerdictBadge verdict={s.verdict} />
            </div>
            <div className="mt-1.5 text-[var(--text-2)]">{s.verdictReason}</div>
            <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[var(--text-3)]">
              <span>通过率 {s.passRate}%</span>
              <span>
                已执行 {s.executed}/{s.total}
              </span>
              <span>失败 {s.failed}</span>
              <span>阻塞 {s.blocked}</span>
              <span>未关闭 Bug {s.unresolvedBugCount}</span>
            </div>
            <div className="mt-2 inline-flex rounded-md bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--primary-text)]">
              附带「打开测试计划查看明细」快捷入口按钮
            </div>
          </div>

          {/* 选择项目群（宿主内原生选群，非宿主环境降级显示列表） */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                <Users className="h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" />
                <span className="truncate">推送至项目群</span>
                {selectedGroupIds.length > 0 && (
                  <span className="inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] px-1 text-[10px] font-semibold leading-none tabular-nums text-[var(--primary-text)]">
                    <span>{selectedGroupIds.length}</span>
                  </span>
                )}
              </span>
              {useNativeGroupPicker ? (
                <button
                  type="button"
                  onClick={() => void handlePickGroups()}
                  className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)] transition hover:bg-[var(--primary-soft-hover)] md:h-7"
                >
                  <Users className="h-3.5 w-3.5 shrink-0" />
                  <span>选择群组</span>
                </button>
              ) : (
                <span className="shrink-0 text-[11px] text-[var(--text-3)]">
                  已选 {selectedGroupIds.length} 个群
                </span>
              )}
            </div>

            {selectedGroupIds.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {selectedGroupIds.map((gid) => {
                  const meta = groupById.get(gid)
                  const name = meta?.name || `群组 #${gid}`
                  return (
                    <span
                      key={gid}
                      className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-[var(--fill)] py-1 pl-1.5 pr-2 text-xs text-[var(--text)]"
                    >
                      <GroupAvatar group={meta} />
                      <span className="max-w-[200px] truncate font-medium">
                        {name}
                      </span>
                      <button
                        type="button"
                        aria-label={`移除 ${name}`}
                        onClick={() =>
                          setSelectedGroupIds((prev) =>
                            prev.filter((x) => x !== gid),
                          )
                        }
                        className="shrink-0 text-[var(--text-3)] transition hover:text-[var(--danger-text)]"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  )
                })}
              </div>
            ) : useNativeGroupPicker ? (
              <button
                type="button"
                onClick={() => void handlePickGroups()}
                className="flex min-h-10 w-full items-center justify-between gap-2 rounded-[10px] bg-[var(--fill)] px-3 py-1.5 text-left text-xs text-[var(--text-3)] transition hover:bg-[var(--fill-hover)] md:min-h-8 md:rounded-lg"
              >
                <span className="truncate">
                  点击选择要接收质检卡片的群组（支持多选）
                </span>
              </button>
            ) : null}

            {/* 非宿主环境或旧版客户端降级保留群列表筛选 */}
            {!useNativeGroupPicker && (
              <>
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-3)]" />
                  <input
                    type="text"
                    value={groupQuery}
                    onChange={(e) => setGroupQuery(e.target.value)}
                    placeholder="筛选项目群名称..."
                    className="th-input with-icon"
                  />
                </div>

                <div className="max-h-36 space-y-1 overflow-y-auto rounded-xl bg-[var(--block-2)] p-2">
                  {loadingGroups ? (
                    <div className="py-4 text-center text-xs text-[var(--text-3)]">
                      正在拉取群组列表...
                    </div>
                  ) : filteredGroups.length === 0 ? (
                    <div className="py-4 text-center text-xs text-[var(--text-3)]">
                      暂无可选群组（可直接选择下方指定成员推送）
                    </div>
                  ) : (
                    filteredGroups.map((g) => {
                      const on = selectedGroupIds.includes(g.id)
                      return (
                        <button
                          key={g.id}
                          type="button"
                          onClick={() => toggleGroup(g.id)}
                          className="flex w-full items-center justify-between rounded-lg bg-[var(--block)] px-3 py-2 text-left text-xs transition th-hover-block"
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            {on ? (
                              <CheckSquare className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
                            ) : (
                              <Square className="h-4 w-4 shrink-0 text-[var(--text-4)]" />
                            )}
                            <span className="truncate font-medium text-[var(--text)]">
                              {g.name}
                            </span>
                          </span>
                          {g.people !== undefined && (
                            <span className="shrink-0 text-[11px] text-[var(--text-3)]">
                              {g.people} 人
                            </span>
                          )}
                        </button>
                      )
                    })
                  )}
                </div>
              </>
            )}
          </div>

          {/* 选择接收成员 */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                <span className="truncate">推送至指定成员（私聊机器人卡片）</span>
                {selectedUsers.length > 0 && (
                  <span className="inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] px-1 text-[10px] font-semibold leading-none tabular-nums text-[var(--primary-text)]">
                    <span>{selectedUsers.length}</span>
                  </span>
                )}
              </span>
              <button
                type="button"
                onClick={() => void handlePickUsers()}
                className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)] transition hover:bg-[var(--primary-soft-hover)] md:h-7"
              >
                <UserPlus className="h-3.5 w-3.5 shrink-0" />
                <span>选择成员</span>
              </button>
            </div>
            {selectedUsers.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {selectedUsers.map((u) => (
                  <span
                    key={u.userid}
                    className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-[var(--fill)] py-1 pl-1.5 pr-2 text-xs text-[var(--text)]"
                  >
                    <UserAvatar
                      userid={u.userid}
                      name={u.nickname}
                      avatar={u.avatar}
                      size="sm"
                    />
                    <span className="max-w-[160px] truncate font-medium">
                      {u.nickname}
                    </span>
                    <button
                      type="button"
                      aria-label={`移除 ${u.nickname}`}
                      onClick={() =>
                        setSelectedUsers((prev) =>
                          prev.filter((x) => x.userid !== u.userid),
                        )
                      }
                      className="shrink-0 text-[var(--text-3)] transition hover:text-[var(--danger-text)]"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => void handlePickUsers()}
                className="flex min-h-10 w-full items-center justify-between gap-2 rounded-[10px] bg-[var(--fill)] px-3 py-1.5 text-left text-xs text-[var(--text-3)] transition hover:bg-[var(--fill-hover)] md:min-h-8 md:rounded-lg"
              >
                <span className="truncate">
                  可选：点击选择成员私聊发送质检报告卡片
                </span>
              </button>
            )}
          </div>

          {/* 附加发版说明 */}
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              附加发版备注（可选）
            </label>
            <textarea
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="例如：请相关研发优先修复 #8801 后复测发版..."
              className="th-textarea min-h-[60px]"
            />
          </div>
        </div>

        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--separator)] px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 pointer-coarse:h-10 items-center justify-center whitespace-nowrap rounded-[10px] md:rounded-lg pointer-coarse:rounded-[10px] bg-[var(--fill-button)] px-4 text-sm font-medium text-[var(--text)] transition hover:bg-[var(--fill-button-hover)] md:h-8 md:text-[13px]"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            disabled={
              sending ||
              (selectedGroupIds.length === 0 && selectedUsers.length === 0)
            }
            onClick={handleSend}
            className="inline-flex h-10 pointer-coarse:h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] md:rounded-lg pointer-coarse:rounded-[10px] bg-primary px-4 text-sm font-semibold text-primary-foreground transition th-hover-primary disabled:opacity-50 md:h-8 md:text-[13px]"
          >
            <Send className="h-3.5 w-3.5 shrink-0" />
            <span>{sending ? '推送中...' : '立即推送'}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
