import { useEffect, useRef, useState } from 'react'
import { Loader2, Plus, Search } from 'lucide-react'
import { cn } from '#/lib/utils'
import { segmentClass, segmentListClass } from '#/components/ui/controls'
import { Drawer } from '#/components/ui/drawer.tsx'
import { Button } from '#/components/ui/button.tsx'
import { Input } from '#/components/ui/input.tsx'
import { Field } from '#/components/ui/form-field.tsx'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#/components/ui/select.tsx'
import { api, ApiError } from '#/lib/api'
import { searchDooTaskTasks } from '#/lib/dootask'
import type { DooTaskTaskHit } from '#/lib/dootask'

/** 关联选择结果：关联现有任务 或 创建并关联新任务。 */
export type TaskSelection =
  | { kind: 'existing'; task_id: number; title: string }
  | {
      kind: 'create'
      project_id: number
      column_id: number | null
      name: string
      title: string
    }

interface ProjectLite {
  id: number
  name: string
  columns: Array<{ id: number; name: string }>
}

/**
 * 关联任务选择器右侧抽屉（搜索我的任务 / 创建并关联），客户与商机、详情页与新增抽屉共用。
 * zIndex 设为 z-[60]，支持从新建客户/商机抽屉内嵌套打开。
 */
export function TaskPickerDialog({
  open,
  onOpenChange,
  onPicked,
  defaultName,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  onPicked: (sel: TaskSelection) => Promise<void>
  /** 「创建并关联」时任务标题的默认值（一般为客户/商机名）。 */
  defaultName?: string
}) {
  const [mode, setMode] = useState<'search' | 'create'>('search')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // 搜索态状态
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<Array<DooTaskTaskHit>>([])
  const [searching, setSearching] = useState(false)
  const [standalone, setStandalone] = useState(false)
  const [manualId, setManualId] = useState('')
  const [manualTitle, setManualTitle] = useState('')
  const seq = useRef(0)

  // 创建态状态
  const [projects, setProjects] = useState<Array<ProjectLite> | null>(null)
  const [loadErr, setLoadErr] = useState<string | null>(null)
  const [projectId, setProjectId] = useState('')
  const [columnId, setColumnId] = useState('')
  const [taskName, setTaskName] = useState(defaultName ?? '')

  // 仅在打开时重置，避免关闭退场动画期间内容闪烁或清空
  useEffect(() => {
    if (!open) return
    setMode('search')
    setError(null)
    setBusy(false)
    setQ('')
    setHits([])
    setManualId('')
    setManualTitle('')
    setTaskName(defaultName ?? '')
  }, [open, defaultName])

  // 搜索任务防抖
  useEffect(() => {
    if (!open || mode !== 'search') return
    const key = q.trim()
    if (!key) {
      setHits([])
      setSearching(false)
      return
    }
    const my = ++seq.current
    setSearching(true)
    const t = setTimeout(async () => {
      const res = await searchDooTaskTasks(key)
      if (my !== seq.current) return
      if (res === null) {
        setStandalone(true)
        setHits([])
      } else {
        setHits(res)
      }
      setSearching(false)
    }, 300)
    return () => clearTimeout(t)
  }, [open, mode, q])

  // 切换到「创建并关联」时按需加载项目列表
  useEffect(() => {
    if (!open || mode !== 'create' || projects !== null) return
    let cancelled = false
    setLoadErr(null)
    api<{ items: Array<ProjectLite> }>('/dootask/projects')
      .then((res) => {
        if (!cancelled) setProjects(res.items)
      })
      .catch((e) => {
        if (!cancelled)
          setLoadErr(e instanceof ApiError ? e.message : '加载项目失败')
      })
    return () => {
      cancelled = true
    }
  }, [open, mode, projects])

  async function pick(sel: TaskSelection) {
    setBusy(true)
    setError(null)
    try {
      await onPicked(sel)
      onOpenChange(false)
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '关联失败')
    } finally {
      setBusy(false)
    }
  }

  const project = projects?.find((p) => String(p.id) === projectId)
  const parsedManualId = Number(manualId.trim())
  const canSubmitManual = Number.isFinite(parsedManualId) && parsedManualId > 0
  const canSubmitCreate = Boolean(projectId && taskName.trim())

  const footer = (
    <>
      <Button
        type="button"
        variant="outline"
        className="rounded-full px-4"
        disabled={busy}
        onClick={() => onOpenChange(false)}
      >
        取消
      </Button>
      {mode === 'search' && standalone && (
        <Button
          type="button"
          className="rounded-full px-5"
          disabled={busy || !canSubmitManual}
          onClick={() => {
            if (canSubmitManual) {
              void pick({
                kind: 'existing',
                task_id: parsedManualId,
                title: manualTitle.trim(),
              })
            }
          }}
        >
          {busy ? '关联中…' : '关联任务'}
        </Button>
      )}
      {mode === 'create' && (
        <Button
          type="button"
          className="rounded-full px-5"
          disabled={busy || !canSubmitCreate}
          onClick={() =>
            void pick({
              kind: 'create',
              project_id: Number(projectId),
              column_id: columnId ? Number(columnId) : null,
              name: taskName.trim(),
              title: taskName.trim(),
            })
          }
        >
          <Plus className="size-3.5" />
          {busy ? '创建中…' : '创建并关联'}
        </Button>
      )}
    </>
  )

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title="关联任务"
      sizeClassName="md:max-w-lg"
      zIndexClassName="z-[60]"
      footer={footer}
    >
      <div className="space-y-4">
        <div className={cn(segmentListClass, 'w-full')}>
          <button
            type="button"
            className={cn(segmentClass(mode === 'search'), 'flex-1 px-3')}
            onClick={() => setMode('search')}
          >
            关联现有任务
          </button>
          <button
            type="button"
            className={cn(segmentClass(mode === 'create'), 'flex-1 px-3')}
            onClick={() => setMode('create')}
          >
            创建并关联
          </button>
        </div>

        {mode === 'search' ? (
          standalone ? (
            <div className="space-y-4">
              <p className="text-xs leading-relaxed text-[var(--text-3)]">
                当前不在工作台环境中，无法搜索，请手动输入任务 ID。
              </p>
              <Field label="任务 ID">
                <Input
                  type="number"
                  value={manualId}
                  onChange={(e) => setManualId(e.target.value)}
                  placeholder="任务 ID"
                />
              </Field>
              <Field label="备注（可选）">
                <Input
                  value={manualTitle}
                  onChange={(e) => setManualTitle(e.target.value)}
                  placeholder="便于识别的名称"
                />
              </Field>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[var(--text-3)]" />
                <Input
                  autoFocus
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="搜索我的任务…"
                  className="rounded-full pl-9"
                />
              </div>

              <div className="overflow-hidden rounded-xl bg-[var(--fill-subtle)]">
                {searching ? (
                  <div className="flex items-center justify-center gap-2 py-10 text-sm text-[var(--text-3)]">
                    <Loader2 className="size-4 animate-spin" /> 搜索中…
                  </div>
                ) : q.trim() === '' ? (
                  <p className="py-10 text-center text-sm text-[var(--text-3)]">
                    输入关键词搜索你参与的任务
                  </p>
                ) : hits.length === 0 ? (
                  <p className="py-10 text-center text-sm text-[var(--text-3)]">
                    未找到匹配的任务
                  </p>
                ) : (
                  <ul className="divide-y divide-[var(--separator)]">
                    {hits.map((t) => (
                      <li key={t.task_id}>
                        <button
                          type="button"
                          disabled={busy}
                          className="flex w-full flex-col items-start gap-0.5 px-3.5 py-2.5 text-left transition-colors hover:bg-[var(--fill)] disabled:opacity-60"
                          onClick={() =>
                            void pick({
                              kind: 'existing',
                              task_id: t.task_id,
                              title: t.name,
                            })
                          }
                        >
                          <span className="text-sm font-medium text-foreground">
                            {t.name || `任务 #${t.task_id}`}
                          </span>
                          <span className="text-xs tabular-nums text-[var(--text-3)]">
                            #{t.task_id}
                            {t.project_name ? ` · ${t.project_name}` : ''}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <p className="text-xs text-[var(--text-3)]">
                只能关联你负责的任务（关联时会把 CRM 机器人加入该任务以推送动态）。
              </p>
            </div>
          )
        ) : loadErr ? (
          <p className="py-4 text-sm text-[var(--danger-text)]">{loadErr}</p>
        ) : !projects ? (
          <div className="flex items-center justify-center gap-2 py-8 text-sm text-[var(--text-3)]">
            <Loader2 className="size-4 animate-spin" /> 加载项目…
          </div>
        ) : projects.length === 0 ? (
          <p className="py-4 text-sm text-[var(--text-3)]">
            没有可用的项目，请先创建项目。
          </p>
        ) : (
          <div className="space-y-4">
            <Field label="项目">
              <Select
                value={projectId}
                onValueChange={(v) => {
                  setProjectId(v)
                  setColumnId('')
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="选择项目" />
                </SelectTrigger>
                <SelectContent>
                  {projects.map((p) => (
                    <SelectItem key={p.id} value={String(p.id)}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="列表">
              <Select
                value={columnId}
                onValueChange={setColumnId}
                disabled={!project || project.columns.length === 0}
              >
                <SelectTrigger className="w-full">
                  <SelectValue
                    placeholder={
                      project ? '选择列表（默认第一个）' : '请先选择项目'
                    }
                  />
                </SelectTrigger>
                <SelectContent>
                  {project?.columns.map((c) => (
                    <SelectItem key={c.id} value={String(c.id)}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="任务标题">
              <Input
                value={taskName}
                onChange={(e) => setTaskName(e.target.value)}
                placeholder="任务标题"
              />
            </Field>
          </div>
        )}

        {error && (
          <p className="text-sm text-[var(--danger-text)]">{error}</p>
        )}
      </div>
    </Drawer>
  )
}

export const TaskPickerDrawer = TaskPickerDialog

/**
 * 把一个选择结果落库为任务关联（详情页：实体已存在；新增页：实体刚创建）。
 * 返回可能的 warning（关联成功但机器人未能接入任务聊天时），由调用方提示。
 */
export async function linkTaskSelection(
  entityType: 'customer' | 'opportunity',
  entityId: number,
  sel: TaskSelection,
): Promise<{ warning?: string }> {
  const json =
    sel.kind === 'existing'
      ? {
          entity_type: entityType,
          entity_id: entityId,
          task_id: sel.task_id,
          title: sel.title || undefined,
        }
      : {
          entity_type: entityType,
          entity_id: entityId,
          create: {
            project_id: sel.project_id,
            column_id: sel.column_id,
            name: sel.name,
          },
          title: sel.title || undefined,
        }
  const res = await api<{ warning?: string }>('/task-links', {
    method: 'POST',
    json,
  })
  return { warning: res.warning }
}

/**
 * 逐条落库待关联任务（新增客户/商机后调用）。返回需要提示的文案
 * （失败的错误 + 成功但机器人未接入的 warning）；个别失败不抛出
 * （实体已创建，不应因关联失败而回滚）。
 */
export async function linkPendingTasks(
  entityType: 'customer' | 'opportunity',
  entityId: number,
  selections: Array<TaskSelection>,
): Promise<Array<string>> {
  const notices: Array<string> = []
  for (const sel of selections) {
    try {
      const { warning } = await linkTaskSelection(entityType, entityId, sel)
      if (warning) notices.push(warning)
    } catch (e) {
      notices.push(e instanceof ApiError ? e.message : '关联失败')
    }
  }
  return notices
}
