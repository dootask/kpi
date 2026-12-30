import type {
  GenericFieldMapping,
  NormalizedEvent,
  ProviderType,
} from '#/lib/types'

function asObj(val: unknown): Record<string, unknown> {
  return val && typeof val === 'object' && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : {}
}

function asStr(val: unknown, fallback = ''): string {
  if (typeof val === 'string') return val.trim()
  if (typeof val === 'number' || typeof val === 'boolean') return String(val)
  return fallback
}

function getHeader(
  headers: Record<string, string>,
  name: string,
): string | undefined {
  const lower = name.toLowerCase()
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lower) return v.trim()
  }
  return undefined
}

/** 支持 dot-path 与数组下标读取（例如 repository.full_name、alerts.0.labels.severity） */
export function getByPath(obj: unknown, pathStr: string): unknown {
  if (!pathStr || obj === null || obj === undefined) return undefined
  const cleaned = pathStr.trim().replace(/^\$\./, '').replace(/\[(\d+)\]/g, '.$1')
  const parts = cleaned.split('.').filter(Boolean)
  let curr: unknown = obj
  for (const part of parts) {
    if (curr === null || curr === undefined) return undefined
    if (Array.isArray(curr)) {
      const idx = Number.parseInt(part, 10)
      if (!Number.isInteger(idx) || idx < 0 || idx >= curr.length) return undefined
      curr = curr[idx]
    } else if (typeof curr === 'object') {
      curr = (curr as Record<string, unknown>)[part]
    } else {
      return undefined
    }
  }
  return curr
}

function stripRefPrefix(ref: string): string {
  return ref.replace(/^refs\/(heads|tags)\//, '')
}

function parseGitHub(
  payload: Record<string, unknown>,
  headers: Record<string, string>,
): NormalizedEvent {
  const headerEvent = getHeader(headers, 'x-github-event') || ''
  const action = asStr(payload.action)
  const repoObj = asObj(payload.repository)
  const repo = asStr(repoObj.full_name) || asStr(repoObj.name) || 'unknown/repo'
  const sender = asStr(asObj(payload.sender).login)
  const now = new Date().toISOString()

  let event = headerEvent || 'unknown'
  if (!headerEvent) {
    if (payload.pull_request) event = 'pull_request'
    else if (payload.issue) event = 'issues'
    else if (payload.release) event = 'release'
    else if (payload.workflow_run) event = 'workflow_run'
    else if (payload.commits || payload.ref) event = 'push'
  }
  const fullEvent = action ? `${event}.${action}` : event

  if (event === 'push') {
    const branch = stripRefPrefix(asStr(payload.ref))
    const commits = Array.isArray(payload.commits) ? payload.commits : []
    const headCommit = asObj(payload.head_commit)
    const headMsg = asStr(headCommit.message).split('\n')[0]
    const actor = asStr(asObj(payload.pusher).name) || sender || 'unknown'
    return {
      provider: 'github',
      event: 'push',
      title: headMsg || `Push to ${branch || 'repository'}`,
      summary:
        commits.length > 0
          ? `共推送 ${commits.length} 个提交：${headMsg || '(无提交说明)'}`
          : headMsg || `推送至分支 ${branch}`,
      actor,
      repo,
      branch,
      severity: 'info',
      status: 'pushed',
      url: asStr(payload.compare) || asStr(headCommit.url) || asStr(repoObj.html_url),
      timestamp: now,
      extra: { commitCount: commits.length },
    }
  }

  if (event === 'pull_request') {
    const pr = asObj(payload.pull_request)
    const num = asStr(payload.number) || asStr(pr.number)
    const merged = Boolean(pr.merged)
    const state = merged ? 'merged' : asStr(pr.state) || action || 'open'
    const branch = asStr(asObj(pr.base).ref) || asStr(asObj(pr.head).ref)
    return {
      provider: 'github',
      event: fullEvent,
      action,
      title: `PR #${num} ${asStr(pr.title) || '(无标题)'}`,
      summary: asStr(pr.body).slice(0, 240) || `PR 状态：${state}`,
      actor: sender || asStr(asObj(pr.user).login) || 'unknown',
      repo,
      branch,
      severity: 'info',
      status: state,
      url: asStr(pr.html_url) || asStr(repoObj.html_url),
      timestamp: now,
      extra: { number: num, merged },
    }
  }

  if (event === 'issues') {
    const issue = asObj(payload.issue)
    const num = asStr(issue.number)
    return {
      provider: 'github',
      event: fullEvent,
      action,
      title: `Issue #${num} ${asStr(issue.title) || '(无标题)'}`,
      summary: asStr(issue.body).slice(0, 240) || `Issue 动作：${action || 'updated'}`,
      actor: sender || asStr(asObj(issue.user).login) || 'unknown',
      repo,
      branch: '',
      severity: 'info',
      status: asStr(issue.state) || action || 'open',
      url: asStr(issue.html_url) || asStr(repoObj.html_url),
      timestamp: now,
      extra: { number: num },
    }
  }

  if (event === 'release') {
    const rel = asObj(payload.release)
    const tag = asStr(rel.tag_name)
    return {
      provider: 'github',
      event: fullEvent,
      action,
      title: `Release ${tag} ${asStr(rel.name)}`.trim(),
      summary: asStr(rel.body).slice(0, 240) || `版本 ${tag} 已发布`,
      actor: sender || asStr(asObj(rel.author).login) || 'unknown',
      repo,
      branch: tag,
      severity: 'info',
      status: action || 'published',
      url: asStr(rel.html_url) || asStr(repoObj.html_url),
      timestamp: now,
      extra: { tag },
    }
  }

  if (event === 'workflow_run') {
    const wf = asObj(payload.workflow_run)
    const conclusion = asStr(wf.conclusion) || asStr(wf.status) || action
    const isFail = /fail|cancel|timed_out/i.test(conclusion)
    return {
      provider: 'github',
      event: fullEvent,
      action,
      title: `Workflow ${asStr(wf.name) || 'CI'} (${conclusion})`,
      summary: `工作流在分支 ${asStr(wf.head_branch) || '-'} 执行结果：${conclusion}`,
      actor: sender || asStr(asObj(wf.actor).login) || 'unknown',
      repo,
      branch: asStr(wf.head_branch),
      severity: isFail ? 'error' : 'info',
      status: conclusion,
      url: asStr(wf.html_url) || asStr(repoObj.html_url),
      timestamp: now,
      extra: { conclusion },
    }
  }

  return {
    provider: 'github',
    event: fullEvent,
    action,
    title: `${repo} ${fullEvent}`,
    summary: `收到 GitHub ${fullEvent} 事件`,
    actor: sender || 'unknown',
    repo,
    branch: stripRefPrefix(asStr(payload.ref)),
    severity: 'info',
    status: action || 'received',
    url: asStr(repoObj.html_url),
    timestamp: now,
    extra: {},
  }
}

function parseGitLab(
  payload: Record<string, unknown>,
  headers: Record<string, string>,
): NormalizedEvent {
  const kind =
    asStr(payload.object_kind) ||
    asStr(getHeader(headers, 'x-gitlab-event')).toLowerCase().replace(/\s+hook$/i, '').replace(/\s+/g, '_') ||
    'unknown'
  const project = asObj(payload.project)
  const repo =
    asStr(project.path_with_namespace) || asStr(project.name) || 'gitlab/project'
  const user = asObj(payload.user)
  const actor =
    asStr(user.name) ||
    asStr(user.username) ||
    asStr(payload.user_name) ||
    asStr(payload.user_username) ||
    'unknown'
  const attrs = asObj(payload.object_attributes)
  const now = new Date().toISOString()

  if (kind === 'push' || kind === 'tag_push') {
    const branch = stripRefPrefix(asStr(payload.ref))
    const commits = Array.isArray(payload.commits) ? payload.commits : []
    const lastCommit = commits.length > 0 ? asObj(commits[commits.length - 1]) : {}
    const msg = asStr(lastCommit.message).split('\n')[0]
    return {
      provider: 'gitlab',
      event: kind,
      title: msg || `Push to ${branch}`,
      summary: `共 ${commits.length || asStr(payload.total_commits_count, '0')} 个提交：${msg || '(无说明)'}`,
      actor,
      repo,
      branch,
      severity: 'info',
      status: 'pushed',
      url: asStr(lastCommit.url) || asStr(project.web_url),
      timestamp: now,
      extra: { commitCount: commits.length },
    }
  }

  if (kind === 'merge_request') {
    const action = asStr(attrs.action) || asStr(attrs.state)
    const iid = asStr(attrs.iid)
    return {
      provider: 'gitlab',
      event: action ? `merge_request.${action}` : 'merge_request',
      action,
      title: `MR !${iid} ${asStr(attrs.title) || '(无标题)'}`,
      summary: asStr(attrs.description).slice(0, 240) || `状态：${asStr(attrs.state)}`,
      actor,
      repo,
      branch: asStr(attrs.target_branch) || asStr(attrs.source_branch),
      severity: 'info',
      status: asStr(attrs.state) || action,
      url: asStr(attrs.url) || asStr(project.web_url),
      timestamp: now,
      extra: { iid },
    }
  }

  if (kind === 'issue') {
    const action = asStr(attrs.action) || asStr(attrs.state)
    const iid = asStr(attrs.iid)
    return {
      provider: 'gitlab',
      event: action ? `issue.${action}` : 'issue',
      action,
      title: `Issue #${iid} ${asStr(attrs.title) || '(无标题)'}`,
      summary: asStr(attrs.description).slice(0, 240) || `状态：${asStr(attrs.state)}`,
      actor,
      repo,
      branch: '',
      severity: 'info',
      status: asStr(attrs.state) || action,
      url: asStr(attrs.url) || asStr(project.web_url),
      timestamp: now,
      extra: { iid },
    }
  }

  if (kind === 'pipeline') {
    const status = asStr(attrs.status) || 'unknown'
    const ref = asStr(attrs.ref)
    const isFail = /fail|cancel/i.test(status)
    return {
      provider: 'gitlab',
      event: `pipeline.${status}`,
      title: `Pipeline #${asStr(attrs.id)} (${status})`,
      summary: `分支 ${ref} 流水线状态：${status}${attrs.duration ? `（耗时 ${attrs.duration}s）` : ''}`,
      actor,
      repo,
      branch: ref,
      severity: isFail ? 'error' : 'info',
      status,
      url: asStr(project.web_url) ? `${asStr(project.web_url)}/-/pipelines/${asStr(attrs.id)}` : '',
      timestamp: now,
      extra: { pipelineId: attrs.id },
    }
  }

  return {
    provider: 'gitlab',
    event: kind,
    title: `${repo} ${kind}`,
    summary: `收到 GitLab ${kind} 事件`,
    actor,
    repo,
    branch: stripRefPrefix(asStr(payload.ref)),
    severity: 'info',
    status: asStr(attrs.status) || 'received',
    url: asStr(project.web_url),
    timestamp: now,
    extra: {},
  }
}

function parseGitea(
  payload: Record<string, unknown>,
  headers: Record<string, string>,
): NormalizedEvent {
  // Gitea payload structure is largely compatible with GitHub
  const giteaEvent = getHeader(headers, 'x-gitea-event') || ''
  const ghHeaders = giteaEvent
    ? { ...headers, 'x-github-event': giteaEvent }
    : headers
  const parsed = parseGitHub(payload, ghHeaders)
  return { ...parsed, provider: 'gitea' }
}

function parseSentry(
  payload: Record<string, unknown>,
  headers: Record<string, string>,
): NormalizedEvent {
  const resource = getHeader(headers, 'sentry-hook-resource') || ''
  const data = asObj(payload.data)
  const evt = asObj(payload.event || data.event || data.issue || payload)
  const level = asStr(payload.level) || asStr(evt.level) || 'error'
  const project =
    asStr(payload.project) ||
    asStr(payload.project_name) ||
    asStr(asObj(data.issue).project && asObj(asObj(data.issue).project).slug) ||
    'sentry-project'
  const title =
    asStr(evt.title) ||
    asStr(payload.message) ||
    asStr(asObj(data.issue).title) ||
    'Sentry Alert'
  const culprit = asStr(payload.culprit) || asStr(evt.culprit)
  const env = asStr(evt.environment)
  const release = asStr(evt.release)

  // Extract top stack frames if present
  const exceptionVals = Array.isArray(asObj(evt.exception).values)
    ? (asObj(evt.exception).values as Array<unknown>)
    : []
  let stackSnippet = ''
  if (exceptionVals.length > 0) {
    const firstEx = asObj(exceptionVals[0])
    const frames = Array.isArray(asObj(firstEx.stacktrace).frames)
      ? (asObj(firstEx.stacktrace).frames as Array<unknown>)
      : []
    const topFrames = frames.slice(-3).reverse().map((f) => {
      const fo = asObj(f)
      return `${asStr(fo.filename)}:${asStr(fo.lineno)} (${asStr(fo.function, 'anonymous')})`
    })
    if (topFrames.length > 0) {
      stackSnippet = `堆栈：${topFrames.join(' <- ')}`
    }
  }

  const summaryParts = [
    culprit ? `位置：${culprit}` : '',
    env ? `环境：${env}` : '',
    release ? `版本：${release}` : '',
    stackSnippet,
  ].filter(Boolean)

  return {
    provider: 'sentry',
    event: resource || asStr(payload.action) || 'error',
    action: asStr(payload.action),
    title,
    summary: summaryParts.join(' | ') || title,
    actor: 'Sentry',
    repo: project,
    branch: env || release,
    severity: level,
    status: asStr(payload.action) || 'triggered',
    url: asStr(payload.url) || asStr(evt.web_url) || asStr(asObj(data.issue).permalink),
    timestamp: new Date().toISOString(),
    extra: { culprit, environment: env, release },
  }
}

function parsePrometheus(payload: Record<string, unknown>): NormalizedEvent {
  const status = asStr(payload.status) || 'firing'
  const groupLabels = asObj(payload.groupLabels)
  const commonLabels = asObj(payload.commonLabels)
  const commonAnnotations = asObj(payload.commonAnnotations)
  const alerts = Array.isArray(payload.alerts) ? payload.alerts : []

  const alertname =
    asStr(groupLabels.alertname) ||
    asStr(commonLabels.alertname) ||
    (alerts.length > 0 ? asStr(asObj(asObj(alerts[0]).labels).alertname) : '') ||
    'Prometheus Alert'

  const severity =
    asStr(commonLabels.severity) ||
    (alerts.length > 0 ? asStr(asObj(asObj(alerts[0]).labels).severity) : '') ||
    (status === 'resolved' ? 'info' : 'warning')

  const cluster =
    asStr(groupLabels.cluster) ||
    asStr(commonLabels.cluster) ||
    asStr(commonLabels.service) ||
    asStr(payload.receiver) ||
    'alertmanager'

  const alertLines = alerts.slice(0, 6).map((a) => {
    const ao = asObj(a)
    const labels = asObj(ao.labels)
    const ann = asObj(ao.annotations)
    const inst = asStr(labels.instance) || asStr(labels.pod) || asStr(labels.job) || '-'
    const desc = asStr(ann.summary) || asStr(ann.description) || asStr(labels.alertname)
    return `- [${asStr(ao.status, status)}] ${inst}: ${desc}`
  })
  if (alerts.length > 6) {
    alertLines.push(`- ... 其余 ${alerts.length - 6} 条告警已折叠`)
  }

  const summary =
    alertLines.length > 0
      ? alertLines.join('\n')
      : asStr(commonAnnotations.summary) || asStr(commonAnnotations.description) || `${alertname} (${status})`

  return {
    provider: 'prometheus',
    event: status,
    title: `${alertname} (${alerts.length || 1} 条${status === 'resolved' ? '已恢复' : '触发中'})`,
    summary,
    actor: asStr(payload.receiver) || 'Alertmanager',
    repo: cluster,
    branch: asStr(groupLabels.env) || asStr(commonLabels.env),
    severity,
    status,
    url: asStr(payload.externalURL),
    timestamp: new Date().toISOString(),
    extra: { alertCount: alerts.length, alertname },
  }
}

function parseGeneric(
  payload: Record<string, unknown>,
  mapping?: GenericFieldMapping,
): NormalizedEvent {
  const m = mapping ?? {}
  const pick = (customPath: string | undefined, fallbacks: Array<string>): string => {
    if (customPath) {
      const v = asStr(getByPath(payload, customPath))
      if (v) return v
    }
    for (const p of fallbacks) {
      const v = asStr(getByPath(payload, p))
      if (v) return v
    }
    return ''
  }

  const event = pick(m.eventPath, ['event', 'type', 'action', 'event_type']) || 'custom'
  const title = pick(m.titlePath, ['title', 'subject', 'name', 'message']) || `Webhook ${event}`
  const summary =
    pick(m.summaryPath, ['summary', 'description', 'message', 'text', 'body']) || title
  const actor = pick(m.actorPath, ['actor', 'sender', 'user', 'author', 'operator']) || 'webhook'
  const repo = pick(m.repoPath, ['repo', 'repository', 'project', 'service', 'source']) || 'generic'
  const branch = pick(m.branchPath, ['branch', 'ref', 'env', 'environment'])
  const severity = pick(m.severityPath, ['severity', 'level', 'priority']) || 'info'
  const status = asStr(getByPath(payload, 'status')) || 'received'
  const url = pick(m.urlPath, ['url', 'link', 'html_url', 'web_url'])

  return {
    provider: 'generic',
    event,
    title,
    summary,
    actor,
    repo,
    branch,
    severity,
    status,
    url,
    timestamp: new Date().toISOString(),
    extra: {},
  }
}

/**
 * 兼容解析 JSON 与 application/x-www-form-urlencoded 回调体（阿里云监控常用 form-urlencoded）。
 */
export function parseWebhookBody(
  rawBody: string,
  contentType?: string,
): { ok: true; data: unknown } | { ok: false; error: string } {
  const trimmed = rawBody.trim()
  if (!trimmed) return { ok: true, data: {} }

  const ct = (contentType ?? '').toLowerCase()
  const looksFormUrlEncoded =
    ct.includes('application/x-www-form-urlencoded') ||
    (!trimmed.startsWith('{') && !trimmed.startsWith('[') && trimmed.includes('='))

  if (looksFormUrlEncoded) {
    const params = new URLSearchParams(trimmed)
    const obj: Record<string, string> = {}
    let count = 0
    for (const [k, v] of params.entries()) {
      obj[k] = v
      count += 1
    }
    if (count > 0) {
      return { ok: true, data: obj }
    }
  }

  try {
    return { ok: true, data: JSON.parse(trimmed) }
  } catch {
    return { ok: false, error: '请求体不是合法的 JSON 或表单编码格式' }
  }
}

function parseJenkins(payload: Record<string, unknown>): NormalizedEvent {
  const jobName = asStr(payload.name) || asStr(payload.display_name) || 'jenkins-job'
  const build = asObj(payload.build)
  const scm = asObj(build.scm)
  const buildNum = asStr(build.number)
  const phase = asStr(build.phase).toUpperCase() || 'COMPLETED'
  const status = asStr(build.status).toUpperCase() || (phase === 'STARTED' ? 'STARTED' : 'UNKNOWN')
  const branch = asStr(scm.branch).replace(/^origin\//, '')
  const url = asStr(build.full_url) || asStr(build.url) || asStr(payload.url)
  const notes = asStr(build.notes) || asStr(build.log)

  let severity = 'info'
  if (status === 'FAILURE' || status === 'FAILED') severity = 'critical'
  else if (status === 'UNSTABLE' || status === 'ABORTED') severity = 'warning'

  const event = `build.${phase.toLowerCase()}`
  const title = `${jobName}${buildNum ? ` #${buildNum}` : ''} (${status})`
  const summaryParts = [
    `阶段：${phase}`,
    `状态：${status}`,
    branch ? `分支：${branch}` : '',
    asStr(scm.commit) ? `提交：${asStr(scm.commit).slice(0, 10)}` : '',
    notes ? `备注：${notes.slice(0, 200)}` : '',
  ].filter(Boolean)

  return {
    provider: 'jenkins',
    event,
    title,
    summary: summaryParts.join(' | '),
    actor: asStr(build.user) || 'Jenkins',
    repo: jobName,
    branch,
    severity,
    status,
    url,
    timestamp: new Date().toISOString(),
    extra: { buildNumber: buildNum, phase },
  }
}

function parseYunxiao(
  payload: Record<string, unknown>,
  headers: Record<string, string>,
): NormalizedEvent {
  const headerEvent =
    getHeader(headers, 'x-yunxiao-event') ||
    getHeader(headers, 'x-coding-event') ||
    ''
  const kind =
    asStr(payload.object_kind) ||
    asStr(payload.event) ||
    headerEvent.toLowerCase() ||
    (payload.pipeline || payload.task ? 'pipeline' : payload.commits ? 'push' : 'custom')

  const now = new Date().toISOString()

  if (kind.includes('pipeline') || payload.pipeline || payload.task) {
    const pipeline = asObj(payload.pipeline)
    const task = asObj(payload.task)
    const pipeName =
      asStr(pipeline.name) || asStr(payload.pipelineName) || '云效流水线'
    const status =
      asStr(task.status) || asStr(payload.status) || asStr(pipeline.status) || 'UNKNOWN'
    const stageName = asStr(task.stageName)
    const branch = asStr(task.branch) || stripRefPrefix(asStr(payload.ref))
    const actor =
      asStr(task.executorName) ||
      asStr(asObj(payload.user).name) ||
      asStr(payload.operator) ||
      '云效'
    const isFail = /fail|error|cancel/i.test(status)
    const url =
      asStr(pipeline.url) || asStr(task.url) || asStr(payload.pipelineUrl)
    const msg = asStr(task.message) || asStr(payload.message)

    return {
      provider: 'yunxiao',
      event: `pipeline.${status.toLowerCase()}`,
      title: `${pipeName}${stageName ? ` · ${stageName}` : ''} (${status})`,
      summary: msg || `流水线 ${pipeName} 当前状态：${status}`,
      actor,
      repo: pipeName,
      branch,
      severity: isFail ? 'critical' : 'info',
      status,
      url,
      timestamp: now,
      extra: { stageName },
    }
  }

  // Merge Request / Push (兼容云效 Codeup 与 Coding DevOps 结构)
  const repoObj = asObj(payload.repository || payload.project)
  const repo =
    asStr(repoObj.path_with_namespace) ||
    asStr(repoObj.full_name) ||
    asStr(repoObj.name) ||
    'yunxiao/repo'
  const userObj = asObj(payload.user || payload.sender)
  const actor =
    asStr(userObj.name) ||
    asStr(userObj.username) ||
    asStr(userObj.login) ||
    asStr(payload.user_name) ||
    'unknown'

  if (kind.includes('merge') || payload.merge_request || payload.object_attributes) {
    const attrs = asObj(payload.object_attributes || payload.merge_request)
    const action = asStr(attrs.action) || asStr(payload.action) || asStr(attrs.state)
    const iid = asStr(attrs.iid) || asStr(attrs.number)
    return {
      provider: 'yunxiao',
      event: action ? `merge_request.${action}` : 'merge_request',
      action,
      title: `MR ${iid ? `#${iid} ` : ''}${asStr(attrs.title) || '(无标题)'}`,
      summary: asStr(attrs.description).slice(0, 240) || `合并请求状态：${asStr(attrs.state) || action}`,
      actor,
      repo,
      branch: asStr(attrs.target_branch) || asStr(attrs.source_branch),
      severity: 'info',
      status: asStr(attrs.state) || action || 'open',
      url: asStr(attrs.url) || asStr(attrs.html_url) || asStr(repoObj.web_url),
      timestamp: now,
      extra: { iid },
    }
  }

  // Push fallback
  const branch = stripRefPrefix(asStr(payload.ref))
  const commits = Array.isArray(payload.commits) ? payload.commits : []
  const lastCommit = commits.length > 0 ? asObj(commits[commits.length - 1]) : {}
  const msg = asStr(lastCommit.message).split('\n')[0]
  return {
    provider: 'yunxiao',
    event: 'push',
    title: msg || `Push to ${branch || repo}`,
    summary: commits.length > 0 ? `共推送 ${commits.length} 个提交：${msg}` : `推送至分支 ${branch}`,
    actor,
    repo,
    branch,
    severity: 'info',
    status: 'pushed',
    url: asStr(lastCommit.url) || asStr(repoObj.web_url) || asStr(repoObj.html_url),
    timestamp: now,
    extra: { commitCount: commits.length },
  }
}

function parseAliyunCms(payload: Record<string, unknown>): NormalizedEvent {
  const alertName = asStr(payload.alertName) || asStr(payload.ruleName) || '阿里云监控告警'
  const alertState = asStr(payload.alertState).toUpperCase() || 'ALERT'
  const triggerLevel = asStr(payload.triggerLevel).toUpperCase() || (alertState === 'OK' ? 'INFO' : 'WARN')
  const metricName = asStr(payload.metricName)
  const instanceName = asStr(payload.instanceName) || asStr(payload.dimensions) || asStr(payload.namespace) || 'aliyun'
  const curValue = asStr(payload.curValue)
  const expression = asStr(payload.expression)

  let severity = 'info'
  if (alertState === 'OK') {
    severity = 'info'
  } else if (triggerLevel === 'CRITICAL') {
    severity = 'critical'
  } else if (triggerLevel === 'WARN' || triggerLevel === 'WARNING') {
    severity = 'warning'
  }

  const stateZh = alertState === 'OK' ? '已恢复' : alertState === 'ALERT' ? '触发中' : alertState
  const title = `${alertName} (${stateZh})`
  const summaryParts = [
    metricName ? `指标：${metricName}` : '',
    curValue ? `当前值：${curValue}` : '',
    expression ? `触发条件：${expression}` : '',
    instanceName ? `实例：${instanceName}` : '',
  ].filter(Boolean)

  return {
    provider: 'aliyun_cms',
    event: alertState.toLowerCase(),
    title,
    summary: summaryParts.join(' | ') || title,
    actor: '阿里云云监控',
    repo: instanceName,
    branch: asStr(payload.namespace),
    severity,
    status: alertState,
    url: asStr(payload.url),
    timestamp: new Date().toISOString(),
    extra: { metricName, curValue, triggerLevel },
  }
}

function parseTencentMonitor(payload: Record<string, unknown>): NormalizedEvent {
  const alarmStatusRaw = asStr(payload.alarmStatus)
  const isFiring = alarmStatusRaw === '1' || alarmStatusRaw.toLowerCase() === 'firing'
  const status = isFiring ? 'firing' : 'resolved'
  const statusZh = isFiring ? '触发' : '恢复'

  const objInfo = asObj(payload.alarmObjInfo)
  const dims = asObj(objInfo.dimensions)
  const policyInfo = asObj(payload.alarmPolicyInfo)
  const cond = asObj(policyInfo.conditions)

  const policyName =
    asStr(policyInfo.policyName) || asStr(payload.alarmType) || '腾讯云监控告警'
  const objName =
    asStr(dims.objName) ||
    asStr(dims.unInstanceId) ||
    asStr(objInfo.namespace) ||
    'tencent-cloud'
  const metricShow = asStr(cond.metricShowName) || asStr(cond.metricName)
  const curVal = asStr(cond.currentValue)
  const unit = asStr(cond.unit)
  const calcType = asStr(cond.calcType)
  const calcVal = asStr(cond.calcValue)
  const region = asStr(objInfo.region)

  const severity = isFiring ? 'critical' : 'info'
  const title = `${policyName}（${statusZh}）`
  const summaryParts = [
    metricShow ? `指标：${metricShow}` : '',
    curVal ? `当前值：${curVal}${unit}` : '',
    calcVal ? `阈值：${calcType} ${calcVal}${unit}` : '',
    region ? `地域：${region}` : '',
    `对象：${objName}`,
  ].filter(Boolean)

  return {
    provider: 'tencent_monitor',
    event: status,
    title,
    summary: summaryParts.join(' | '),
    actor: '腾讯云监控',
    repo: objName,
    branch: region,
    severity,
    status,
    url: asStr(payload.url),
    timestamp: new Date().toISOString(),
    extra: {
      alarmType: asStr(payload.alarmType),
      namespace: asStr(objInfo.namespace),
      metricName: asStr(cond.metricName),
    },
  }
}

export function normalizeWebhookEvent(params: {
  provider: ProviderType
  payload: unknown
  headers: Record<string, string>
  fieldMapping?: GenericFieldMapping
}): NormalizedEvent {
  const obj = asObj(params.payload)
  switch (params.provider) {
    case 'github':
      return parseGitHub(obj, params.headers)
    case 'gitlab':
      return parseGitLab(obj, params.headers)
    case 'gitea':
      return parseGitea(obj, params.headers)
    case 'sentry':
      return parseSentry(obj, params.headers)
    case 'prometheus':
      return parsePrometheus(obj)
    case 'jenkins':
      return parseJenkins(obj)
    case 'yunxiao':
      return parseYunxiao(obj, params.headers)
    case 'aliyun_cms':
      return parseAliyunCms(obj)
    case 'tencent_monitor':
      return parseTencentMonitor(obj)
    case 'generic':
    default:
      return parseGeneric(obj, params.fieldMapping)
  }
}
