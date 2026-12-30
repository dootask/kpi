import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Bot,
  ChevronDown,
  ChevronUp,
  Eye,
  Loader2,
  Plus,
  Trash2,
  Users,
  X,
} from 'lucide-react'
import { AppDrawer } from '#/components/ui/AppDrawer'
import { AppSelect } from '#/components/ui/AppSelect'
import { UserChip } from '#/components/UserChip'
import { apiRequest } from '#/lib/api-client'
import {
  fetchDooTaskUsersSafe,
  pickDooTaskGroup,
  pickDooTaskUsers,
  showToast,
  useDooTask,
} from '#/lib/dootask'
import { useI18n } from '#/lib/i18n'
import { PROVIDER_TEMPLATES } from '#/lib/providers'
import {
  TEMPLATE_VARIABLES,
  buildDooTaskCardContent,
  buildOutboundBodyContent,
  getProviderSampleEvent,
} from '#/lib/template-preview'
import type {
  ConditionOperator,
  ConnectorDto,
  DooTaskDialogLite,
  DooTaskMessageAction,
  DooTaskProjectLite,
  DooTaskTaskAction,
  FieldCondition,
  OutboundWebhookAction,
  OutboundWebhookHeader,
  RoutingRuleRecord,
  RuleAction,
  UserLite,
} from '#/lib/types'

const DEDUP_PRESETS = ['0', '60', '300', '900', '1800'] as const

const OUTBOUND_SAMPLE_JSON = `{
  "connector": "{{connector}}",
  "event": "{{event}}",
  "title": "{{title}}",
  "severity": "{{severity}}",
  "repo": "{{repo}}",
  "actor": "{{actor}}",
  "summary": "{{summary}}",
  "url": "{{url}}",
  "timestamp": "{{timestamp}}"
}`

export function RuleEditorDrawer({
  open,
  onClose,
  connector,
  rule,
  userMap,
  onSaved,
}: {
  open: boolean
  onClose: () => void
  connector: ConnectorDto | null
  rule: RoutingRuleRecord | null
  userMap: Record<number, UserLite>
  onSaved: () => void
}) {
  const { t, locale } = useI18n()
  const { hosted } = useDooTask()
  const [name, setName] = useState('')
  const [nameError, setNameError] = useState('')
  const [priority, setPriority] = useState(10)
  const [enabled, setEnabled] = useState(true)
  const [eventsText, setEventsText] = useState('')
  const [conditions, setConditions] = useState<Array<FieldCondition>>([])

  // 防风暴与静默窗口
  const [dedupPreset, setDedupPreset] = useState<string>('0')
  const [dedupCustomSec, setDedupCustomSec] = useState<number>(600)
  const [dedupKeyTemplate, setDedupKeyTemplate] = useState('{{event}}:{{title}}')
  const [quietHoursEnabled, setQuietHoursEnabled] = useState(false)
  const [quietHoursStart, setQuietHoursStart] = useState('23:00')
  const [quietHoursEnd, setQuietHoursEnd] = useState('08:00')
  const [quietBypassCritical, setQuietBypassCritical] = useState(true)

  // Action A: DooTask Bot Message
  const [msgEnabled, setMsgEnabled] = useState(true)
  const [targetType, setTargetType] = useState<'user' | 'group'>('group')
  const [targetUserIds, setTargetUserIds] = useState<Array<number>>([])
  const [targetDialogId, setTargetDialogId] = useState<string>('')
  const [targetDialogName, setTargetDialogName] = useState<string>('')
  const [nativeGroupPickerFallback, setNativeGroupPickerFallback] =
    useState(false)
  const [msgTitle, setMsgTitle] = useState('')
  const [msgBody, setMsgBody] = useState('')

  // Action B: DooTask Task
  const [taskEnabled, setTaskEnabled] = useState(false)
  const [projectId, setProjectId] = useState<string>('')
  const [taskTitle, setTaskTitle] = useState('')
  const [taskContent, setTaskContent] = useState('')

  // Action C: Outbound HTTP Webhook
  const [outboundEnabled, setOutboundEnabled] = useState(false)
  const [outboundUrl, setOutboundUrl] = useState('')
  const [outboundUrlError, setOutboundUrlError] = useState('')
  const [outboundMethod, setOutboundMethod] = useState<'POST' | 'PUT'>('POST')
  const [outboundHeaders, setOutboundHeaders] = useState<
    Array<OutboundWebhookHeader>
  >([])
  const [outboundBodyTemplate, setOutboundBodyTemplate] = useState('')
  const [outboundTimeoutMs, setOutboundTimeoutMs] = useState(5000)
  const [outboundMaxRetries, setOutboundMaxRetries] = useState(2)

  const [groups, setGroups] = useState<Array<DooTaskDialogLite>>([])
  const [projects, setProjects] = useState<Array<DooTaskProjectLite>>([])
  const [localUsers, setLocalUsers] = useState<Record<number, UserLite>>({})
  const [saving, setSaving] = useState(false)
  const [activeMsgField, setActiveMsgField] = useState<'title' | 'body'>('body')
  const [mobilePreviewOpen, setMobilePreviewOpen] = useState(false)
  const [outboundPreviewOpen, setOutboundPreviewOpen] = useState(false)

  const nameInputRef = useRef<HTMLInputElement | null>(null)
  const outboundUrlRef = useRef<HTMLInputElement | null>(null)

  const sampleContext = useMemo(() => {
    if (!connector) return null
    return getProviderSampleEvent(connector.provider)
  }, [connector])

  const cardPreview = useMemo(() => {
    if (!connector || !sampleContext) return null
    return buildDooTaskCardContent({
      titleTemplate: msgTitle,
      bodyTemplate: msgBody,
      normalized: sampleContext.normalized,
      rawPayload: sampleContext.rawPayload,
      connectorName: connector.name,
      prevSuppressedCount: dedupPreset !== '0' ? 3 : 0,
    })
  }, [connector, sampleContext, msgTitle, msgBody, dedupPreset])

  const outboundBodyPreview = useMemo(() => {
    if (!connector || !sampleContext || !outboundPreviewOpen) return ''
    const rendered = buildOutboundBodyContent({
      template: outboundBodyTemplate,
      normalized: sampleContext.normalized,
      rawPayload: sampleContext.rawPayload,
      connectorName: connector.name,
    })
    try {
      return JSON.stringify(JSON.parse(rendered), null, 2)
    } catch {
      return rendered
    }
  }, [connector, sampleContext, outboundBodyTemplate, outboundPreviewOpen])

  function insertTemplateVar(variable: string) {
    if (activeMsgField === 'title') {
      setMsgTitle((prev) => `${prev}${variable}`)
    } else {
      setMsgBody((prev) => `${prev}${variable}`)
    }
  }

  useEffect(() => {
    if (!open || !connector) return
    const tpl = PROVIDER_TEMPLATES[connector.provider]

    if (rule) {
      setName(rule.name)
      setPriority(rule.priority)
      setEnabled(rule.enabled)
      setEventsText((rule.conditions.eventTypes ?? []).join(', '))
      setConditions(rule.conditions.fieldConditions ?? [])

      const sec = Number(rule.dedupWindowSec) || 0
      if ((DEDUP_PRESETS as ReadonlyArray<string>).includes(String(sec))) {
        setDedupPreset(String(sec))
      } else {
        setDedupPreset('custom')
        setDedupCustomSec(sec)
      }
      setDedupKeyTemplate(rule.dedupKeyTemplate || '{{event}}:{{title}}')
      setQuietHoursEnabled(Boolean(rule.quietHoursEnabled))
      setQuietHoursStart(rule.quietHoursStart || '23:00')
      setQuietHoursEnd(rule.quietHoursEnd || '08:00')
      setQuietBypassCritical(rule.quietBypassCritical !== false)

      const msgAct = rule.actions.find(
        (a): a is DooTaskMessageAction => a.type === 'dootask_message',
      )
      setMsgEnabled(Boolean(msgAct?.enabled))
      setTargetType(msgAct?.targetType ?? 'group')
      setTargetUserIds(msgAct?.targetUserIds ?? [])
      setTargetDialogId(
        msgAct?.targetDialogId ? String(msgAct.targetDialogId) : '',
      )
      setTargetDialogName(msgAct?.targetDialogName ?? '')
      setMsgTitle(msgAct?.titleTemplate || tpl.defaultTitleTemplate)
      setMsgBody(msgAct?.bodyTemplate || tpl.defaultBodyTemplate)

      const taskAct = rule.actions.find(
        (a): a is DooTaskTaskAction => a.type === 'dootask_task',
      )
      setTaskEnabled(Boolean(taskAct?.enabled))
      setProjectId(taskAct?.projectId ? String(taskAct.projectId) : '')
      setTaskTitle(taskAct?.titleTemplate || `[${tpl.shortName}] {{title}}`)
      setTaskContent(
        taskAct?.contentTemplate ||
          '来源：{{repo}} ({{event}})\n操作人：{{actor}}\n摘要：{{summary}}\n链接：{{url}}',
      )

      const outAct = rule.actions.find(
        (a): a is OutboundWebhookAction => a.type === 'outbound_webhook',
      )
      setOutboundEnabled(Boolean(outAct?.enabled))
      setOutboundUrl(outAct?.url ?? '')
      setOutboundMethod(outAct?.method === 'PUT' ? 'PUT' : 'POST')
      setOutboundHeaders(outAct?.headers ?? [])
      setOutboundBodyTemplate(outAct?.bodyTemplate ?? '')
      setOutboundTimeoutMs(outAct?.timeoutMs ?? 5000)
      setOutboundMaxRetries(outAct?.maxRetries ?? 2)
    } else {
      setName('')
      setPriority(10)
      setEnabled(true)
      setEventsText('')
      setConditions([])

      setDedupPreset('0')
      setDedupCustomSec(600)
      setDedupKeyTemplate('{{event}}:{{title}}')
      setQuietHoursEnabled(false)
      setQuietHoursStart('23:00')
      setQuietHoursEnd('08:00')
      setQuietBypassCritical(true)

      setMsgEnabled(true)
      setTargetType('group')
      setTargetUserIds([])
      setTargetDialogId('')
      setTargetDialogName('')
      setMsgTitle(tpl.defaultTitleTemplate)
      setMsgBody(tpl.defaultBodyTemplate)

      setTaskEnabled(false)
      setProjectId('')
      setTaskTitle(`[${tpl.shortName}] {{title}}`)
      setTaskContent(
        '来源：{{repo}} ({{event}})\n操作人：{{actor}}\n摘要：{{summary}}\n链接：{{url}}',
      )

      setOutboundEnabled(false)
      setOutboundUrl('')
      setOutboundMethod('POST')
      setOutboundHeaders([])
      setOutboundBodyTemplate('')
      setOutboundTimeoutMs(5000)
      setOutboundMaxRetries(2)
    }
    setNameError('')
    setOutboundUrlError('')
    setNativeGroupPickerFallback(false)

    void Promise.all([
      apiRequest<{ items: Array<DooTaskDialogLite> }>('/dialogs').catch(() => ({
        items: [],
      })),
      apiRequest<{ items: Array<DooTaskProjectLite> }>('/projects').catch(
        () => ({ items: [] }),
      ),
    ]).then(([dlgRes, projRes]) => {
      setGroups(dlgRes.items ?? [])
      setProjects(projRes.items ?? [])
    })
  }, [open, connector, rule])

  useEffect(() => {
    if (!open || targetUserIds.length === 0) return
    const missing = targetUserIds.filter((uid) => {
      const existing = localUsers[uid] || userMap[uid]
      return !existing || !existing.avatar
    })
    if (missing.length === 0) return

    let cancelled = false
    void Promise.all([
      fetchDooTaskUsersSafe(missing),
      apiRequest<{ users: Record<number, UserLite> }>('/users/resolve', {
        method: 'POST',
        json: { userIds: missing },
      })
        .then((r) => r.users ?? {})
        .catch(() => ({}) as Record<number, UserLite>),
    ]).then(([hostUsers, apiUsers]) => {
      if (cancelled) return
      const merged: Record<number, UserLite> = {}
      for (const uid of missing) {
        const apiU = apiUsers[uid]
        const hostU = hostUsers[uid]
        if (apiU || hostU) {
          merged[uid] = {
            userid: uid,
            nickname: hostU?.nickname || apiU?.nickname || `用户#${uid}`,
            email: hostU?.email || apiU?.email,
            avatar: hostU?.avatar || apiU?.avatar,
          }
        }
      }
      if (Object.keys(merged).length > 0) {
        setLocalUsers((prev) => ({ ...prev, ...merged }))
      }
    })
    return () => {
      cancelled = true
    }
  }, [open, targetUserIds, userMap])

  async function handlePickGroup() {
    const currentId = targetDialogId ? Number.parseInt(targetDialogId, 10) : 0
    const res = await pickDooTaskGroup({
      selected: currentId > 0 ? [currentId] : [],
      title: t('selectGroup'),
    })
    if (res.status === 'cancelled') return
    if (res.status === 'unsupported') {
      setNativeGroupPickerFallback(true)
      await showToast(
        'info',
        locale === 'zh'
          ? '请在工作台应用内使用群组选择器，已切换为下拉选择'
          : 'Native group picker unavailable; switched to dropdown',
      )
      return
    }
    if (res.groupId && res.groupId > 0) {
      const nextId = res.groupId
      setTargetDialogId(String(nextId))
      const matched = groups.find((g) => g.id === nextId)
      if (matched) {
        setTargetDialogName(matched.name)
      } else {
        setTargetDialogName('')
        void apiRequest<{ items: Array<DooTaskDialogLite> }>('/dialogs')
          .then((dlgRes) => {
            const items = dlgRes.items ?? []
            setGroups(items)
            const found = items.find((g) => g.id === nextId)
            if (found) setTargetDialogName(found.name)
          })
          .catch(() => {})
      }
    } else {
      setTargetDialogId('')
      setTargetDialogName('')
    }
  }

  async function handlePickUsers() {
    const res = await pickDooTaskUsers({
      selected: targetUserIds,
      max: 20,
      title: t('selectUsers'),
    })
    if (res.status === 'cancelled') return
    if (res.status === 'unsupported') {
      await showToast(
        'info',
        locale === 'zh'
          ? '请在工作台应用内选择成员'
          : 'Select users inside your workspace',
      )
      return
    }
    setTargetUserIds(res.users.map((u) => u.userid))
    setLocalUsers((prev) => {
      const next = { ...prev }
      for (const u of res.users) next[u.userid] = u
      return next
    })
  }

  function addCondition() {
    setConditions((prev) => [
      ...prev,
      { path: 'branch', operator: 'equals', value: 'main' },
    ])
  }

  function updateCondition(idx: number, patch: Partial<FieldCondition>) {
    setConditions((prev) =>
      prev.map((c, i) => (i === idx ? { ...c, ...patch } : c)),
    )
  }

  function removeCondition(idx: number) {
    setConditions((prev) => prev.filter((_, i) => i !== idx))
  }

  function addOutboundHeader() {
    setOutboundHeaders((prev) => [...prev, { key: '', value: '' }])
  }

  function updateOutboundHeader(
    idx: number,
    patch: Partial<OutboundWebhookHeader>,
  ) {
    setOutboundHeaders((prev) =>
      prev.map((h, i) => (i === idx ? { ...h, ...patch } : h)),
    )
  }

  function removeOutboundHeader(idx: number) {
    setOutboundHeaders((prev) => prev.filter((_, i) => i !== idx))
  }

  async function handleSave() {
    if (!connector) return
    if (!name.trim()) {
      setNameError(locale === 'zh' ? '请输入规则名称' : 'Rule name is required')
      nameInputRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      })
      if (window.matchMedia('(pointer: fine)').matches) {
        nameInputRef.current?.focus({ preventScroll: true })
      }
      return
    }
    if (!msgEnabled && !taskEnabled && !outboundEnabled) {
      await showToast(
        'warning',
        locale === 'zh'
          ? '请至少启用一个执行动作'
          : 'Enable at least one action',
      )
      return
    }
    if (outboundEnabled && !/^https?:\/\//i.test(outboundUrl.trim())) {
      setOutboundUrlError(
        locale === 'zh'
          ? '请输入有效的 http:// 或 https:// 地址'
          : 'Enter a valid http:// or https:// URL',
      )
      outboundUrlRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      })
      if (window.matchMedia('(pointer: fine)').matches) {
        outboundUrlRef.current?.focus({ preventScroll: true })
      }
      return
    }

    const actions: Array<RuleAction> = []
    if (msgEnabled) {
      const dlgIdNum = targetDialogId
        ? Number.parseInt(targetDialogId, 10)
        : null
      const matchedGroup = groups.find((g) => g.id === dlgIdNum)
      actions.push({
        type: 'dootask_message',
        enabled: true,
        targetType,
        targetUserIds,
        targetDialogId: targetType === 'group' ? dlgIdNum : null,
        targetDialogName:
          targetType === 'group'
            ? matchedGroup?.name || targetDialogName || undefined
            : undefined,
        titleTemplate: msgTitle,
        bodyTemplate: msgBody,
      })
    }
    if (taskEnabled) {
      const projNum = projectId ? Number.parseInt(projectId, 10) : null
      const matchedProj = projects.find((p) => p.id === projNum)
      actions.push({
        type: 'dootask_task',
        enabled: true,
        projectId: projNum,
        projectName: matchedProj?.name,
        titleTemplate: taskTitle,
        contentTemplate: taskContent,
      })
    }
    if (outboundEnabled) {
      actions.push({
        type: 'outbound_webhook',
        enabled: true,
        url: outboundUrl.trim(),
        method: outboundMethod,
        headers: outboundHeaders.filter((h) => h.key.trim()),
        bodyTemplate: outboundBodyTemplate,
        timeoutMs: Math.max(1000, Math.min(15000, Number(outboundTimeoutMs) || 5000)),
        maxRetries: Math.max(0, Math.min(3, Math.round(Number(outboundMaxRetries) || 0))),
      })
    }

    const eventTypes = eventsText
      .split(/[,，\s]+/)
      .map((s) => s.trim())
      .filter(Boolean)

    const dedupWindowSec =
      dedupPreset === 'custom'
        ? Math.max(1, Math.min(86400, Math.round(Number(dedupCustomSec) || 60)))
        : Number.parseInt(dedupPreset, 10) || 0

    const payload = {
      name: name.trim(),
      enabled,
      priority: Number(priority) || 10,
      conditions: {
        eventTypes,
        fieldConditions: conditions.filter((c) => c.path.trim()),
      },
      actions,
      dedupWindowSec,
      dedupKeyTemplate: dedupKeyTemplate.trim() || '{{event}}:{{title}}',
      quietHoursEnabled,
      quietHoursStart: quietHoursStart.trim() || '23:00',
      quietHoursEnd: quietHoursEnd.trim() || '08:00',
      quietBypassCritical,
    }

    setSaving(true)
    try {
      const res = rule
        ? await apiRequest<{
            groupJoinNotices?: Array<{ ok: boolean; message: string }>
          }>(`/rules/${rule.id}`, {
            method: 'PATCH',
            json: payload,
          })
        : await apiRequest<{
            groupJoinNotices?: Array<{ ok: boolean; message: string }>
          }>(`/connectors/${connector.id}/rules`, {
            method: 'POST',
            json: payload,
          })

      const notice = res.groupJoinNotices?.find((n) => !n.ok)
      if (notice) {
        await showToast(
          'warning',
          `规则已保存，但自动拉群提示：${notice.message}`,
        )
      } else {
        await showToast(
          'success',
          locale === 'zh' ? '路由规则已保存' : 'Rule saved',
        )
      }
      onSaved()
      onClose()
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const operatorOptions: Array<{ value: ConditionOperator; label: string }> = [
    { value: 'equals', label: 'equals (==)' },
    { value: 'not_equals', label: 'not_equals (!=)' },
    { value: 'contains', label: 'contains' },
    { value: 'regex', label: 'regex' },
  ]

  const dedupOptions = [
    { value: '0', label: t('dedupOff') },
    { value: '60', label: t('dedup1m') },
    { value: '300', label: t('dedup5m') },
    { value: '900', label: t('dedup15m') },
    { value: '1800', label: t('dedup30m') },
    { value: 'custom', label: t('dedupCustom') },
  ]

  const selectedGroupId = targetDialogId
    ? Number.parseInt(targetDialogId, 10)
    : 0
  const matchedGroup =
    selectedGroupId > 0
      ? groups.find((g) => g.id === selectedGroupId)
      : undefined
  const displayGroupName =
    matchedGroup?.name ||
    targetDialogName ||
    (selectedGroupId > 0
      ? locale === 'zh'
        ? `群组 #${selectedGroupId}`
        : `Group #${selectedGroupId}`
      : '')

  const groupOptions = [
    {
      value: '',
      label: locale === 'zh' ? '请选择目标群组...' : 'Select group...',
    },
    ...(selectedGroupId > 0 && !matchedGroup
      ? [{ value: String(selectedGroupId), label: displayGroupName }]
      : []),
    ...groups.map((g) => ({
      value: String(g.id),
      label: `${g.name}${g.people ? ` (${g.people}人)` : ''}`,
    })),
  ]

  const projectOptions = [
    {
      value: '',
      label: locale === 'zh' ? '请选择目标项目...' : 'Select project...',
    },
    ...projects.map((p) => ({ value: String(p.id), label: p.name })),
  ]

  return (
    <AppDrawer
      open={open}
      onClose={onClose}
      title={
        rule
          ? locale === 'zh'
            ? '编辑路由规则'
            : 'Edit Routing Rule'
          : locale === 'zh'
            ? '新建路由规则'
            : 'New Routing Rule'
      }
      widthClass="md:w-[640px]"
      footer={
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="wh-btn wh-btn-secondary h-10 px-4 text-sm md:h-8 md:text-[13px]"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="wh-btn wh-btn-primary h-10 min-w-[84px] px-4 text-sm md:h-8 md:text-[13px]"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : t('save')}
          </button>
        </div>
      }
    >
      <div className="space-y-5">
        {/* 基本属性 */}
        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div className="space-y-1 md:col-span-2">
              <label className="block text-xs font-medium text-text-2">
                {t('ruleName')} *
              </label>
              <input
                ref={nameInputRef}
                type="text"
                value={name}
                onChange={(e) => {
                  setName(e.target.value)
                  if (nameError) setNameError('')
                }}
                placeholder={
                  locale === 'zh'
                    ? '例如：主干推送通知研发群'
                    : 'e.g. Notify engineering on main push'
                }
                className="wh-input"
              />
              {nameError && (
                <p className="text-xs text-danger-text">{nameError}</p>
              )}
            </div>
            <div className="space-y-1">
              <label className="block text-xs font-medium text-text-2">
                {t('rulePriority')}
              </label>
              <input
                type="number"
                min={1}
                max={999}
                value={priority}
                onChange={(e) => setPriority(Number(e.target.value) || 10)}
                className="wh-input"
              />
            </div>
          </div>

          <div className="flex items-center justify-between pt-1">
            <span className="text-xs font-medium text-text-2">
              {locale === 'zh' ? '启用此规则' : 'Rule Enabled'}
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={enabled}
              onClick={() => setEnabled((v) => !v)}
              className="wh-switch"
            />
          </div>
        </div>

        {/* 条件匹配 */}
        <div className="space-y-3 border-t border-separator pt-4">
          <div className="text-sm font-semibold text-foreground">
            {locale === 'zh' ? '触发条件' : 'Trigger Conditions'}
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-medium text-text-2">
              {t('ruleEvents')}
            </label>
            <input
              type="text"
              value={eventsText}
              onChange={(e) => setEventsText(e.target.value)}
              placeholder="push, pull_request.closed, firing"
              className="wh-input"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-text-2">
                {t('ruleConditions')}
              </span>
              <button
                type="button"
                onClick={addCondition}
                className="wh-btn wh-btn-secondary text-xs"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{t('addCondition')}</span>
              </button>
            </div>

            {conditions.map((cond, idx) => (
              <div
                key={idx}
                className="grid grid-cols-1 gap-2 rounded-xl bg-fill-subtle p-2.5 md:grid-cols-[minmax(0,1fr)_minmax(156px,auto)_minmax(0,1fr)_auto] md:items-center"
              >
                <input
                  type="text"
                  value={cond.path}
                  onChange={(e) =>
                    updateCondition(idx, { path: e.target.value })
                  }
                  placeholder="branch / severity / title"
                  className="wh-input min-w-0"
                />
                <div className="min-w-0">
                  <AppSelect
                    value={cond.operator}
                    onValueChange={(v) =>
                      updateCondition(idx, {
                        operator: v as ConditionOperator,
                      })
                    }
                    options={operatorOptions}
                  />
                </div>
                <input
                  type="text"
                  value={cond.value}
                  onChange={(e) =>
                    updateCondition(idx, { value: e.target.value })
                  }
                  placeholder="main / critical"
                  className="wh-input min-w-0"
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => removeCondition(idx)}
                    className="wh-btn wh-btn-danger wh-btn-icon"
                    aria-label="Remove condition"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* 防风暴与静默窗口 */}
        <div className="space-y-3 border-t border-separator pt-4">
          <div className="text-sm font-semibold text-foreground">
            {t('stormGuardTitle')}
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="space-y-1">
              <label className="block text-xs font-medium text-text-2">
                {t('dedupWindowLabel')}
              </label>
              <AppSelect
                value={dedupPreset}
                onValueChange={setDedupPreset}
                options={dedupOptions}
              />
            </div>

            {dedupPreset === 'custom' && (
              <div className="space-y-1">
                <label className="block text-xs font-medium text-text-2">
                  {t('dedupCustom')}
                </label>
                <input
                  type="number"
                  min={1}
                  max={86400}
                  value={dedupCustomSec}
                  onChange={(e) =>
                    setDedupCustomSec(
                      Math.max(1, Math.min(86400, Number(e.target.value) || 60)),
                    )
                  }
                  className="wh-input"
                />
              </div>
            )}
          </div>

          {dedupPreset !== '0' && (
            <div className="space-y-1">
              <label className="block text-xs font-medium text-text-2">
                {t('dedupKeyLabel')}
              </label>
              <input
                type="text"
                value={dedupKeyTemplate}
                onChange={(e) => setDedupKeyTemplate(e.target.value)}
                placeholder="{{event}}:{{title}}"
                className="wh-input font-mono pointer-fine:text-xs"
              />
            </div>
          )}

          <div className="space-y-3 border-t border-separator pt-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-text-2">
                {t('quietHoursLabel')}
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={quietHoursEnabled}
                onClick={() => setQuietHoursEnabled((v) => !v)}
                className="wh-switch"
              />
            </div>

            {quietHoursEnabled && (
              <div className="space-y-3">
                <div className="grid min-w-0 grid-cols-2 gap-3">
                  <div className="min-w-0 space-y-1">
                    <label className="block text-xs text-text-3">
                      {t('quietStartLabel')}
                    </label>
                    <input
                      type="time"
                      value={quietHoursStart}
                      onChange={(e) => setQuietHoursStart(e.target.value)}
                      className="wh-input"
                    />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <label className="block text-xs text-text-3">
                      {t('quietEndLabel')}
                    </label>
                    <input
                      type="time"
                      value={quietHoursEnd}
                      onChange={(e) => setQuietHoursEnd(e.target.value)}
                      className="wh-input"
                    />
                  </div>
                </div>

                <label className="flex cursor-pointer items-start gap-2.5 text-xs text-text-2">
                  <span className="inline-flex h-5 items-center">
                    <input
                      type="checkbox"
                      checked={quietBypassCritical}
                      onChange={(e) => setQuietBypassCritical(e.target.checked)}
                      className="h-4 w-4 accent-[var(--brand)]"
                    />
                  </span>
                  <span className="leading-5">{t('quietBypassLabel')}</span>
                </label>
              </div>
            )}
          </div>
        </div>

        {/* 动作 A：机器人推送 */}
        <div className="space-y-3 border-t border-separator pt-4">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-foreground">
              {t('actionMessage')}
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={msgEnabled}
              onClick={() => setMsgEnabled((v) => !v)}
              className="wh-switch"
            />
          </div>

          {msgEnabled && (
            <div className="space-y-3 pt-1">
              <div className="inline-flex items-center gap-0.5 rounded-[12px] bg-fill p-0.5">
                <button
                  type="button"
                  onClick={() => setTargetType('group')}
                  className={`inline-flex h-[28px] items-center justify-center rounded-[10px] px-3 text-xs font-medium transition-colors ${
                    targetType === 'group'
                      ? 'bg-segment font-semibold text-foreground shadow-[var(--segment-shadow)]'
                      : 'text-text-2'
                  }`}
                >
                  {t('targetTypeGroup')}
                </button>
                <button
                  type="button"
                  onClick={() => setTargetType('user')}
                  className={`inline-flex h-[28px] items-center justify-center rounded-[10px] px-3 text-xs font-medium transition-colors ${
                    targetType === 'user'
                      ? 'bg-segment font-semibold text-foreground shadow-[var(--segment-shadow)]'
                      : 'text-text-2'
                  }`}
                >
                  {t('targetTypeUser')}
                </button>
              </div>

              {targetType === 'group' ? (
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-text-2">
                    {t('selectGroup')}
                  </label>
                  {hosted && !nativeGroupPickerFallback ? (
                    <div className="flex items-start gap-2">
                      <div className="flex min-h-8 pointer-coarse:min-h-10 min-w-0 flex-1 flex-wrap items-center gap-1.5 rounded-[8px] pointer-coarse:rounded-[10px] bg-fill px-2.5 py-1 pointer-coarse:py-1.5">
                        {selectedGroupId > 0 ? (
                          <span className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-block py-0.5 pl-1 pr-1.5 text-xs font-medium text-foreground shadow-xs">
                            {matchedGroup?.avatar ? (
                              <img
                                src={matchedGroup.avatar}
                                alt={displayGroupName}
                                className="size-5 shrink-0 rounded-full object-cover"
                              />
                            ) : (
                              <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary-text">
                                <Users className="h-3 w-3" />
                              </span>
                            )}
                            <span className="truncate">{displayGroupName}</span>
                            <button
                              type="button"
                              onClick={() => {
                                setTargetDialogId('')
                                setTargetDialogName('')
                              }}
                              className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-text-3 transition-colors hover:bg-fill hover:text-foreground"
                              aria-label={
                                locale === 'zh' ? '清除群组' : 'Clear group'
                              }
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </span>
                        ) : (
                          <span className="truncate text-sm text-text-3 md:text-[13px]">
                            {t('noGroupSelected')}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => void handlePickGroup()}
                        className="wh-btn wh-btn-secondary shrink-0 whitespace-nowrap"
                      >
                        <Users className="h-3.5 w-3.5 shrink-0" />
                        <span>{t('selectGroupBtn')}</span>
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <AppSelect
                        value={targetDialogId}
                        onValueChange={(val) => {
                          setTargetDialogId(val)
                          const idNum = val ? Number.parseInt(val, 10) : 0
                          const found = groups.find((g) => g.id === idNum)
                          setTargetDialogName(found?.name ?? '')
                        }}
                        options={groupOptions}
                      />
                      {selectedGroupId > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-fill py-0.5 pl-1.5 pr-1.5 text-xs font-medium text-foreground">
                            <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary-text">
                              <Users className="h-2.5 w-2.5" />
                            </span>
                            <span className="truncate">{displayGroupName}</span>
                            <button
                              type="button"
                              onClick={() => {
                                setTargetDialogId('')
                                setTargetDialogName('')
                              }}
                              className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-text-3 transition-colors hover:bg-fill-hover hover:text-foreground"
                              aria-label={
                                locale === 'zh' ? '清除群组' : 'Clear group'
                              }
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                  <p className="text-[11px] text-text-3">
                    {locale === 'zh'
                      ? '保存规则时会自动尝试将「集成助手」机器人拉入所选群组。'
                      : 'Saving will automatically invite the Integration Assistant bot to the selected group.'}
                  </p>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-text-2">
                    {t('selectUsers')}
                  </label>
                  <div className="flex items-start gap-2">
                    <div className="flex min-h-10 min-w-0 flex-1 flex-wrap items-center gap-1.5 rounded-[10px] bg-fill px-2.5 py-1.5 md:min-h-8 md:rounded-[8px] md:py-1">
                      {targetUserIds.length > 0 ? (
                        targetUserIds.map((uid) => {
                          const u = localUsers[uid] || userMap[uid]
                          return (
                            <span
                              key={uid}
                              className="inline-flex max-w-full items-center gap-0.5 rounded-full bg-block py-0.5 pl-1 pr-1.5 shadow-xs"
                            >
                              <UserChip
                                userid={uid}
                                name={u?.nickname || `用户#${uid}`}
                                avatar={u?.avatar}
                                size="xs"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  setTargetUserIds((prev) =>
                                    prev.filter((id) => id !== uid),
                                  )
                                }
                                className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-text-3 transition-colors hover:bg-fill hover:text-foreground"
                                aria-label={
                                  locale === 'zh' ? '移除成员' : 'Remove user'
                                }
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </span>
                          )
                        })
                      ) : (
                        <span className="truncate text-sm text-text-3 md:text-[13px]">
                          {t('noUsersSelected')}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => void handlePickUsers()}
                      className="wh-btn wh-btn-secondary shrink-0 whitespace-nowrap"
                    >
                      <Users className="h-3.5 w-3.5 shrink-0" />
                      <span>{t('selectUsers')}</span>
                    </button>
                  </div>
                </div>
              )}

              <div className="space-y-1">
                <label className="block text-xs font-medium text-text-2">
                  {t('msgTitleTemplate')}
                </label>
                <input
                  type="text"
                  value={msgTitle}
                  onFocus={() => setActiveMsgField('title')}
                  onChange={(e) => setMsgTitle(e.target.value)}
                  className="wh-input"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-text-2">
                  {t('msgBodyTemplate')}
                </label>
                <textarea
                  value={msgBody}
                  onFocus={() => setActiveMsgField('body')}
                  onChange={(e) => setMsgBody(e.target.value)}
                  rows={4}
                  className="wh-textarea font-mono text-xs"
                />
              </div>

              {/* 快捷变量芯片 */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-medium text-text-3">
                  {t('quickVarsLabel')}（
                  {activeMsgField === 'title'
                    ? locale === 'zh'
                      ? '插入到标题'
                      : 'into title'
                    : locale === 'zh'
                      ? '插入到正文'
                      : 'into body'}
                  ）
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {TEMPLATE_VARIABLES.map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => insertTemplateVar(v)}
                      className="wh-hover-fill rounded-md bg-fill px-2 py-1 font-mono text-[11px] text-primary-text transition-colors"
                    >
                      {v}
                    </button>
                  ))}
                </div>
              </div>

              {/* DooTask 聊天卡片实时预览（桌面常驻，窄屏可折叠） */}
              {cardPreview && (
                <div className="space-y-2 rounded-xl bg-fill-subtle p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-text-2">
                      <Eye className="h-3.5 w-3.5 text-primary-text" />
                      <span>{t('cardPreviewTitle')}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setMobilePreviewOpen((v) => !v)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-primary-text md:hidden"
                    >
                      <span>
                        {mobilePreviewOpen
                          ? t('cardPreviewHide')
                          : t('cardPreviewShow')}
                      </span>
                      {mobilePreviewOpen ? (
                        <ChevronUp className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>

                  <div
                    className={`${
                      mobilePreviewOpen ? 'block' : 'hidden'
                    } md:block`}
                  >
                    <div className="flex items-start gap-2.5">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary-text">
                        <Bot className="h-4 w-4" />
                      </div>
                      <div className="min-w-0 flex-1 space-y-2 rounded-2xl rounded-tl-md bg-block p-3 text-xs leading-relaxed text-foreground">
                        <div className="font-semibold text-foreground break-words">
                          {cardPreview.title.replace(/\*\*/g, '')}
                        </div>
                        <div className="space-y-1 whitespace-pre-wrap break-words text-text-2">
                          {cardPreview.body.split('\n').map((line, i) => (
                            <div key={i}>{line.replace(/\*\*/g, '')}</div>
                          ))}
                        </div>
                        {cardPreview.url && (
                          <div className="truncate text-[11px] text-link">
                            查看原文: {cardPreview.url}
                          </div>
                        )}
                        {cardPreview.dedupNote && (
                          <div className="rounded-lg bg-warning-soft px-2 py-1 text-[11px] text-warning-text">
                            {cardPreview.dedupNote.replace(/\*/g, '')}
                          </div>
                        )}
                        <div className="pt-1">
                          <span className="inline-flex items-center rounded-lg bg-primary-soft px-2.5 py-1 text-[11px] font-medium text-primary-text">
                            {t('viewDeliveryBtn')}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* 动作 B：自动创建任务 */}
        <div className="space-y-3 border-t border-separator pt-4">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-foreground">
              {t('actionTask')}
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={taskEnabled}
              onClick={() => setTaskEnabled((v) => !v)}
              className="wh-switch"
            />
          </div>

          {taskEnabled && (
            <div className="space-y-3 pt-1">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-text-2">
                  {t('selectProject')}
                </label>
                <AppSelect
                  value={projectId}
                  onValueChange={setProjectId}
                  options={projectOptions}
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-text-2">
                  {t('taskTitleTemplate')}
                </label>
                <input
                  type="text"
                  value={taskTitle}
                  onChange={(e) => setTaskTitle(e.target.value)}
                  className="wh-input"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-text-2">
                  {t('taskContentTemplate')}
                </label>
                <textarea
                  value={taskContent}
                  onChange={(e) => setTaskContent(e.target.value)}
                  rows={3}
                  className="wh-textarea font-mono pointer-fine:text-xs"
                />
              </div>
            </div>
          )}
        </div>

        {/* 动作 C：出站 HTTP Webhook 转发 */}
        <div className="space-y-3 border-t border-separator pt-4">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-foreground">
              {t('actionOutbound')}
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={outboundEnabled}
              onClick={() => setOutboundEnabled((v) => !v)}
              className="wh-switch"
            />
          </div>

          {outboundEnabled && (
            <div className="space-y-3 pt-1">
              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-4">
                <div className="space-y-1 md:col-span-1">
                  <label className="block text-xs font-medium text-text-2">
                    {t('outboundMethodLabel')}
                  </label>
                  <AppSelect
                    value={outboundMethod}
                    onValueChange={(v) =>
                      setOutboundMethod(v === 'PUT' ? 'PUT' : 'POST')
                    }
                    options={[
                      { value: 'POST', label: 'POST' },
                      { value: 'PUT', label: 'PUT' },
                    ]}
                  />
                </div>
                <div className="space-y-1 md:col-span-3">
                  <label className="block text-xs font-medium text-text-2">
                    {t('outboundUrlLabel')} *
                  </label>
                  <input
                    ref={outboundUrlRef}
                    type="url"
                    value={outboundUrl}
                    onChange={(e) => {
                      setOutboundUrl(e.target.value)
                      if (outboundUrlError) setOutboundUrlError('')
                    }}
                    placeholder="https://hooks.example.com/notify"
                    className="wh-input font-mono text-xs"
                  />
                  {outboundUrlError && (
                    <p className="text-xs text-danger-text">
                      {outboundUrlError}
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-text-2">
                    {t('outboundTimeoutLabel')}
                  </label>
                  <input
                    type="number"
                    min={1000}
                    max={15000}
                    step={500}
                    value={outboundTimeoutMs}
                    onChange={(e) =>
                      setOutboundTimeoutMs(Number(e.target.value) || 5000)
                    }
                    className="wh-input"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-text-2">
                    {t('outboundRetriesLabel')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={3}
                    value={outboundMaxRetries}
                    onChange={(e) =>
                      setOutboundMaxRetries(
                        Math.max(0, Math.min(3, Number(e.target.value) || 0)),
                      )
                    }
                    className="wh-input"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-text-2">
                    {t('outboundHeadersLabel')}
                  </span>
                  <button
                    type="button"
                    onClick={addOutboundHeader}
                    className="wh-btn wh-btn-secondary text-xs"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{t('addHeader')}</span>
                  </button>
                </div>
                {outboundHeaders.map((h, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-1 gap-2 rounded-xl bg-fill-subtle p-2 md:grid-cols-12"
                  >
                    <input
                      type="text"
                      value={h.key}
                      onChange={(e) =>
                        updateOutboundHeader(idx, { key: e.target.value })
                      }
                      placeholder="Authorization / X-Token"
                      className="wh-input font-mono pointer-fine:text-xs md:col-span-5"
                    />
                    <input
                      type="text"
                      value={h.value}
                      onChange={(e) =>
                        updateOutboundHeader(idx, { value: e.target.value })
                      }
                      placeholder="Bearer xxx"
                      className="wh-input font-mono pointer-fine:text-xs md:col-span-6"
                    />
                    <div className="flex justify-end md:col-span-1">
                      <button
                        type="button"
                        onClick={() => removeOutboundHeader(idx)}
                        className="wh-btn wh-btn-danger wh-btn-icon"
                        aria-label="Remove header"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-text-2">
                    {t('outboundBodyLabel')}
                  </label>
                  <button
                    type="button"
                    onClick={() => setOutboundBodyTemplate(OUTBOUND_SAMPLE_JSON)}
                    className="text-xs font-medium text-primary-text hover:underline"
                  >
                    {t('fillOutboundSample')}
                  </button>
                </div>
                <textarea
                  value={outboundBodyTemplate}
                  onChange={(e) => setOutboundBodyTemplate(e.target.value)}
                  rows={5}
                  placeholder={OUTBOUND_SAMPLE_JSON}
                  className="wh-textarea font-mono pointer-fine:text-xs"
                />
              </div>

              {/* 出站 JSON Body 实时预览（可折叠） */}
              <div className="rounded-xl bg-fill-subtle p-2.5">
                <button
                  type="button"
                  onClick={() => setOutboundPreviewOpen((v) => !v)}
                  className="flex w-full items-center justify-between text-xs font-medium text-text-2"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <Eye className="h-3.5 w-3.5 text-primary-text" />
                    <span>{t('outboundPreviewTitle')}</span>
                  </span>
                  {outboundPreviewOpen ? (
                    <ChevronUp className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                </button>
                {outboundPreviewOpen && (
                  <pre className="mt-2 max-h-52 overflow-auto rounded-lg bg-block p-2.5 font-mono text-[11px] leading-relaxed text-foreground">
                    {outboundBodyPreview}
                  </pre>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </AppDrawer>
  )
}
