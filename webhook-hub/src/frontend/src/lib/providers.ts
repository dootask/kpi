import type { ProviderType } from '#/lib/types'

export interface ProviderSample {
  key: string
  label: { zh: string; en: string }
  eventHeader?: Record<string, string>
  payload: Record<string, unknown>
}

export interface ProviderTemplate {
  id: ProviderType
  name: { zh: string; en: string }
  shortName: string
  description: { zh: string; en: string }
  signatureHeader: string
  signatureMethod: string
  supportedEvents: Array<string>
  setupSteps: { zh: Array<string>; en: Array<string> }
  defaultTitleTemplate: string
  defaultBodyTemplate: string
  samples: Array<ProviderSample>
}

export const PROVIDER_TEMPLATES: Record<ProviderType, ProviderTemplate> = {
  github: {
    id: 'github',
    name: { zh: 'GitHub', en: 'GitHub' },
    shortName: 'GitHub',
    description: {
      zh: '支持 X-Hub-Signature-256 验签，解析 push / pull_request / issues / release / workflow_run 事件',
      en: 'X-Hub-Signature-256 HMAC verification for push, pull_request, issues, release, and workflow_run events',
    },
    signatureHeader: 'X-Hub-Signature-256',
    signatureMethod: 'HMAC-SHA256 (sha256=<hex>)',
    supportedEvents: [
      'push',
      'pull_request',
      'pull_request.opened',
      'pull_request.closed',
      'issues',
      'issues.opened',
      'release',
      'workflow_run',
    ],
    setupSteps: {
      zh: [
        '进入 GitHub 仓库 Settings -> Webhooks -> Add webhook',
        'Payload URL 填入上方入站地址，Content type 选择 application/json',
        'Secret 填入本连接器密钥（系统将校验 X-Hub-Signature-256）',
        '选择需要触发的事件（推荐 Push、Pull requests、Issues、Releases、Workflow runs）',
      ],
      en: [
        'Open your GitHub repo Settings -> Webhooks -> Add webhook',
        'Paste the Inbound URL into Payload URL and select application/json',
        'Paste the connector Secret (verified via X-Hub-Signature-256)',
        'Choose events (Push, Pull requests, Issues, Releases, Workflow runs)',
      ],
    },
    defaultTitleTemplate: '**【GitHub】{{repo}} {{event}}**',
    defaultBodyTemplate:
      '- **标题**：{{title}}\n- **操作人**：{{actor}}\n- **分支**：{{branch}}\n- **摘要**：{{summary}}',
    samples: [
      {
        key: 'github-pr-merged',
        label: { zh: 'PR 合并（pull_request）', en: 'PR Merged (pull_request)' },
        eventHeader: { 'X-GitHub-Event': 'pull_request' },
        payload: {
          action: 'closed',
          number: 418,
          pull_request: {
            title: 'feat(auth): support OIDC SSO login flow',
            merged: true,
            state: 'closed',
            html_url: 'https://github.com/acme/core/pull/418',
            body: '新增 OIDC 单点登录支持，补齐回调校验与单元测试。',
            base: { ref: 'main' },
            head: { ref: 'feat/oidc-sso' },
            user: { login: 'kuaifan' },
          },
          repository: {
            full_name: 'acme/core',
            html_url: 'https://github.com/acme/core',
          },
          sender: { login: 'kuaifan' },
        },
      },
      {
        key: 'github-push-main',
        label: { zh: '主干推送（push）', en: 'Push to main (push)' },
        eventHeader: { 'X-GitHub-Event': 'push' },
        payload: {
          ref: 'refs/heads/main',
          compare: 'https://github.com/acme/core/compare/a1b2c3d...e4f5g6h',
          pusher: { name: 'chenyu' },
          repository: {
            full_name: 'acme/core',
            html_url: 'https://github.com/acme/core',
          },
          head_commit: {
            id: 'e4f5g6h7i8',
            message: 'fix(webhook): optimize retry backoff interval',
            url: 'https://github.com/acme/core/commit/e4f5g6h7i8',
          },
          commits: [
            { id: 'e4f5g6h7i8', message: 'fix(webhook): optimize retry backoff interval' },
            { id: 'd3c2b1a0f9', message: 'chore: update lockfile' },
          ],
        },
      },
      {
        key: 'github-workflow-failed',
        label: { zh: 'CI 构建失败（workflow_run）', en: 'CI Failed (workflow_run)' },
        eventHeader: { 'X-GitHub-Event': 'workflow_run' },
        payload: {
          action: 'completed',
          workflow_run: {
            name: 'Build & Release Docker Image',
            conclusion: 'failure',
            status: 'completed',
            head_branch: 'main',
            html_url: 'https://github.com/acme/core/actions/runs/9823411',
            actor: { login: 'ci-bot' },
          },
          repository: { full_name: 'acme/core' },
          sender: { login: 'ci-bot' },
        },
      },
    ],
  },

  gitlab: {
    id: 'gitlab',
    name: { zh: 'GitLab', en: 'GitLab' },
    shortName: 'GitLab',
    description: {
      zh: '支持 X-Gitlab-Token 验签，解析 Push / Merge Request / Issue / Pipeline 事件',
      en: 'X-Gitlab-Token verification for Push, Merge Request, Issue, and Pipeline hooks',
    },
    signatureHeader: 'X-Gitlab-Token',
    signatureMethod: 'Exact Secret Token Match',
    supportedEvents: ['push', 'merge_request', 'issue', 'pipeline'],
    setupSteps: {
      zh: [
        '进入 GitLab 项目 Settings -> Webhooks',
        'URL 填入上方入站地址，Secret token 填入本连接器密钥',
        '勾选 Push events、Merge request events、Issues events、Pipeline events 后保存',
      ],
      en: [
        'Open GitLab Project Settings -> Webhooks',
        'Paste the Inbound URL into URL and the connector Secret into Secret token',
        'Enable Push, Merge request, Issues, and Pipeline events',
      ],
    },
    defaultTitleTemplate: '**【GitLab】{{repo}} {{event}}**',
    defaultBodyTemplate:
      '- **标题**：{{title}}\n- **操作人**：{{actor}}\n- **分支**：{{branch}}\n- **状态**：{{status}}\n- **摘要**：{{summary}}',
    samples: [
      {
        key: 'gitlab-mr-opened',
        label: { zh: '新建合并请求（merge_request）', en: 'MR Opened (merge_request)' },
        eventHeader: { 'X-Gitlab-Event': 'Merge Request Hook' },
        payload: {
          object_kind: 'merge_request',
          user: { name: '林晨', username: 'linchen' },
          project: { path_with_namespace: 'platform/payment-service' },
          object_attributes: {
            iid: 89,
            title: '修复支付回调并发幂等锁超时问题',
            action: 'open',
            state: 'opened',
            source_branch: 'fix/pay-lock',
            target_branch: 'main',
            url: 'https://gitlab.example.com/platform/payment-service/-/merge_requests/89',
            description: '将分布式锁续期从 5s 调整为 15s，补充重试日志。',
          },
        },
      },
      {
        key: 'gitlab-pipeline-failed',
        label: { zh: '流水线失败（pipeline）', en: 'Pipeline Failed (pipeline)' },
        eventHeader: { 'X-Gitlab-Event': 'Pipeline Hook' },
        payload: {
          object_kind: 'pipeline',
          user: { name: '周敏', username: 'zhoumin' },
          project: {
            path_with_namespace: 'platform/payment-service',
            web_url: 'https://gitlab.example.com/platform/payment-service',
          },
          object_attributes: {
            id: 5021,
            ref: 'release/2.4',
            status: 'failed',
            duration: 184,
          },
        },
      },
    ],
  },

  gitea: {
    id: 'gitea',
    name: { zh: 'Gitea', en: 'Gitea' },
    shortName: 'Gitea',
    description: {
      zh: '支持 X-Gitea-Signature HMAC-SHA256 验签，解析 Push / PR / Issue / Release 事件',
      en: 'X-Gitea-Signature HMAC-SHA256 verification for Push, PR, Issue, and Release events',
    },
    signatureHeader: 'X-Gitea-Signature',
    signatureMethod: 'HMAC-SHA256 (<hex>)',
    supportedEvents: ['push', 'pull_request', 'issues', 'release'],
    setupSteps: {
      zh: [
        '进入 Gitea 仓库 设置 -> Web 钩子 -> 添加 Web 钩子 -> Gitea',
        '目标 URL 填入上方入站地址，HTTP 方法选 POST，内容类型选 application/json',
        '密钥文本填入本连接器密钥（将校验 X-Gitea-Signature）',
      ],
      en: [
        'Open Gitea Repo Settings -> Webhooks -> Add Webhook -> Gitea',
        'Paste Inbound URL, set POST and application/json',
        'Paste the connector Secret (verified via X-Gitea-Signature)',
      ],
    },
    defaultTitleTemplate: '**【Gitea】{{repo}} {{event}}**',
    defaultBodyTemplate:
      '- **标题**：{{title}}\n- **操作人**：{{actor}}\n- **分支**：{{branch}}\n- **摘要**：{{summary}}',
    samples: [
      {
        key: 'gitea-release',
        label: { zh: '发布新版本（release）', en: 'New Release (release)' },
        eventHeader: { 'X-Gitea-Event': 'release' },
        payload: {
          action: 'published',
          release: {
            tag_name: 'v1.4.2',
            name: 'v1.4.2 稳定性与性能更新',
            body: '优化消息队列消费吞吐，修复若干边界告警。',
            html_url: 'https://git.internal/infra/gateway/releases/tag/v1.4.2',
          },
          repository: { full_name: 'infra/gateway' },
          sender: { login: 'ops-bot' },
        },
      },
    ],
  },

  sentry: {
    id: 'sentry',
    name: { zh: 'Sentry', en: 'Sentry' },
    shortName: 'Sentry',
    description: {
      zh: '解析 Sentry 异常/告警事件，自动提取错误级别、项目、触发位置与核心堆栈帧',
      en: 'Parses Sentry error and alert webhooks with severity level, project, culprit, and stacktrace',
    },
    signatureHeader: 'Sentry-Hook-Signature / X-Webhook-Secret',
    signatureMethod: 'HMAC-SHA256 or Secret Header',
    supportedEvents: ['event_alert', 'metric_alert', 'issue', 'error'],
    setupSteps: {
      zh: [
        '在 Sentry 项目 Settings -> Integrations -> Webhooks 中填入上方入站地址',
        '如配置了密钥，可在 Sentry Internal Integration 的 Client Secret 或自定义 Header X-Webhook-Secret 中填写',
        '配置 Alert Rule 触发条件并选择通过 Webhook 通知',
      ],
      en: [
        'Open Sentry Project Settings -> Integrations -> Webhooks and paste the Inbound URL',
        'Configure Client Secret (Sentry-Hook-Signature) or X-Webhook-Secret if secret is enabled',
        'Attach Webhook notification to your Alert Rules',
      ],
    },
    defaultTitleTemplate: '**【Sentry 异常】{{repo}} ({{severity}})**',
    defaultBodyTemplate:
      '- **错误**：{{title}}\n- **级别**：{{severity}}\n- **项目**：{{repo}}\n- **详情**：{{summary}}',
    samples: [
      {
        key: 'sentry-prod-error',
        label: { zh: '线上未捕获异常（error）', en: 'Production Exception (error)' },
        eventHeader: { 'Sentry-Hook-Resource': 'event_alert' },
        payload: {
          action: 'triggered',
          project: 'checkout-api',
          level: 'error',
          culprit: 'src/services/payment.ts in chargeOrder',
          url: 'https://sentry.example.com/organizations/acme/issues/77123/',
          event: {
            event_id: '9f8e7d6c5b4a',
            title: 'TypeError: Cannot read properties of undefined (reading "transactionId")',
            level: 'error',
            environment: 'production',
            release: 'checkout-api@2.18.0',
            exception: {
              values: [
                {
                  type: 'TypeError',
                  value: 'Cannot read properties of undefined (reading "transactionId")',
                  stacktrace: {
                    frames: [
                      {
                        filename: 'src/routes/pay.ts',
                        function: 'handlePayCallback',
                        lineno: 88,
                      },
                      {
                        filename: 'src/services/payment.ts',
                        function: 'chargeOrder',
                        lineno: 142,
                      },
                    ],
                  },
                },
              ],
            },
          },
        },
      },
    ],
  },

  prometheus: {
    id: 'prometheus',
    name: { zh: 'Prometheus / Alertmanager', en: 'Prometheus / Alertmanager' },
    shortName: 'Prometheus',
    description: {
      zh: '解析 Alertmanager firing / resolved 批量告警分组、严重级别与实例摘要',
      en: 'Parses Alertmanager firing / resolved grouped alerts, severities, and instance summaries',
    },
    signatureHeader: 'X-Webhook-Secret / Authorization',
    signatureMethod: 'Secret Header or Bearer Token',
    supportedEvents: ['firing', 'resolved'],
    setupSteps: {
      zh: [
        '在 alertmanager.yml 的 receivers 中新增 webhook_configs',
        'url 填入上方入站地址；若配置了密钥，通过 http_config.authorization.credentials 传递 Bearer 密钥',
        '建议开启 send_resolved: true 以便自动收到告警恢复通知',
      ],
      en: [
        'Add webhook_configs under receivers in alertmanager.yml',
        'Set url to the Inbound URL; if secret is enabled, pass it via http_config.authorization.credentials',
        'Enable send_resolved: true to receive recovery notifications',
      ],
    },
    defaultTitleTemplate: '**【监控告警 {{status}}】{{title}}**',
    defaultBodyTemplate:
      '- **状态**：{{status}}\n- **级别**：{{severity}}\n- **来源**：{{repo}}\n- **告警明细**：\n{{summary}}',
    samples: [
      {
        key: 'prom-cpu-firing',
        label: { zh: '节点 CPU 飙高告警（firing）', en: 'High CPU Alert (firing)' },
        payload: {
          version: '4',
          status: 'firing',
          receiver: 'platform-ops',
          externalURL: 'https://alertmanager.example.com/#/alerts',
          groupLabels: { alertname: 'HighNodeCPU', cluster: 'prod-cn-east' },
          commonLabels: { severity: 'critical', service: 'k8s-node' },
          commonAnnotations: {
            summary: '生产集群 2 台节点 CPU 使用率持续 5 分钟超过 92%',
          },
          alerts: [
            {
              status: 'firing',
              labels: {
                alertname: 'HighNodeCPU',
                instance: '10.0.12.21:9100',
                severity: 'critical',
              },
              annotations: {
                summary: '节点 10.0.12.21 CPU 使用率达到 95.4%',
              },
              startsAt: new Date().toISOString(),
            },
            {
              status: 'firing',
              labels: {
                alertname: 'HighNodeCPU',
                instance: '10.0.12.22:9100',
                severity: 'critical',
              },
              annotations: {
                summary: '节点 10.0.12.22 CPU 使用率达到 93.1%',
              },
              startsAt: new Date().toISOString(),
            },
          ],
        },
      },
      {
        key: 'prom-resolved',
        label: { zh: '告警恢复通知（resolved）', en: 'Alert Resolved (resolved)' },
        payload: {
          version: '4',
          status: 'resolved',
          receiver: 'platform-ops',
          externalURL: 'https://alertmanager.example.com/#/alerts',
          groupLabels: { alertname: 'HighNodeCPU', cluster: 'prod-cn-east' },
          commonLabels: { severity: 'critical', service: 'k8s-node' },
          commonAnnotations: {
            summary: '生产集群节点 CPU 使用率已恢复至正常水位',
          },
          alerts: [
            {
              status: 'resolved',
              labels: {
                alertname: 'HighNodeCPU',
                instance: '10.0.12.21:9100',
                severity: 'critical',
              },
              annotations: {
                summary: '节点 10.0.12.21 CPU 已降至 38.2%',
              },
            },
          ],
        },
      },
    ],
  },

  jenkins: {
    id: 'jenkins',
    name: { zh: 'Jenkins 构建通知', en: 'Jenkins Build Notification' },
    shortName: 'Jenkins',
    description: {
      zh: '支持 X-Jenkins-Token / X-Webhook-Secret / X-Signature-256 验签，解析 Job 构建阶段与状态',
      en: 'X-Jenkins-Token / X-Webhook-Secret / X-Signature-256 verification for Jenkins build notifications',
    },
    signatureHeader: 'X-Jenkins-Token / X-Webhook-Secret / X-Signature-256',
    signatureMethod: 'Token or HMAC-SHA256',
    supportedEvents: ['build.completed', 'build.finalized', 'build.started'],
    setupSteps: {
      zh: [
        '在 Jenkins 中安装 Notification Plugin 或 Generic Webhook Trigger 插件',
        '在 Job 配置中新增 Notification Endpoint，URL 填入上方入站地址，Format 选择 JSON',
        '若配置了密钥，通过请求头 X-Jenkins-Token 或 X-Webhook-Secret 传递密钥',
      ],
      en: [
        'Install Jenkins Notification Plugin or Generic Webhook Trigger',
        'Add a JSON Notification Endpoint pointing to the Inbound URL above',
        'Pass the connector Secret via X-Jenkins-Token or X-Webhook-Secret header',
      ],
    },
    defaultTitleTemplate: '**【Jenkins 构建】{{repo}} {{status}}**',
    defaultBodyTemplate:
      '- **任务**：{{title}}\n- **分支**：{{branch}}\n- **级别**：{{severity}}\n- **详情**：{{summary}}',
    samples: [
      {
        key: 'jenkins-build-failure',
        label: { zh: '构建失败（FAILURE）', en: 'Build Failed (FAILURE)' },
        payload: {
          name: 'acme-backend-prod',
          url: 'job/acme-backend-prod/',
          build: {
            full_url: 'https://jenkins.example.com/job/acme-backend-prod/128/',
            number: 128,
            phase: 'FINALIZED',
            status: 'FAILURE',
            scm: {
              branch: 'origin/main',
              commit: '8f3a91c2',
            },
            notes: 'Unit test suite failed in PaymentServiceTest (2 failed)',
          },
        },
      },
      {
        key: 'jenkins-build-success',
        label: { zh: '构建成功（SUCCESS）', en: 'Build Succeeded (SUCCESS)' },
        payload: {
          name: 'acme-web-release',
          build: {
            full_url: 'https://jenkins.example.com/job/acme-web-release/85/',
            number: 85,
            phase: 'COMPLETED',
            status: 'SUCCESS',
            scm: {
              branch: 'release/3.2',
            },
          },
        },
      },
    ],
  },

  yunxiao: {
    id: 'yunxiao',
    name: { zh: '阿里云效 / Coding DevOps', en: 'Aliyun Yunxiao / Coding' },
    shortName: '云效/Coding',
    description: {
      zh: '支持 X-Yunxiao-Token / X-Coding-Signature (HMAC-SHA1/256) 验签，解析代码推送、MR 与流水线',
      en: 'X-Yunxiao-Token / X-Coding-Signature (HMAC-SHA1/256) verification for push, MR, and pipeline events',
    },
    signatureHeader: 'X-Yunxiao-Token / X-Coding-Signature',
    signatureMethod: 'Token or HMAC-SHA1/SHA256',
    supportedEvents: ['push', 'merge_request', 'pipeline'],
    setupSteps: {
      zh: [
        '进入阿里云效 Codeup/Flow 或 Coding 项目设置 -> Webhooks -> 新建 Webhook',
        'URL 填入上方入站地址，密钥填入本连接器 Secret（云效传 X-Yunxiao-Token，Coding 传 X-Coding-Signature）',
        '勾选代码推送、合并请求或流水线运行通知事件后保存',
      ],
      en: [
        'Open Aliyun Yunxiao / Coding Project Settings -> Webhooks -> Add Webhook',
        'Paste Inbound URL and connector Secret (X-Yunxiao-Token or X-Coding-Signature)',
        'Select Push, Merge Request, or Pipeline events and save',
      ],
    },
    defaultTitleTemplate: '**【云效 DevOps】{{repo}} {{event}}**',
    defaultBodyTemplate:
      '- **标题**：{{title}}\n- **操作人**：{{actor}}\n- **分支**：{{branch}}\n- **状态**：{{status}}\n- **摘要**：{{summary}}',
    samples: [
      {
        key: 'yunxiao-pipeline-fail',
        label: { zh: '流水线运行失败（pipeline）', en: 'Pipeline Failed (pipeline)' },
        eventHeader: { 'X-Yunxiao-Event': 'pipeline' },
        payload: {
          event: 'pipeline',
          pipeline: {
            name: '生产环境灰度发布流水线',
            url: 'https://flow.aliyun.com/pipelines/88231/current',
          },
          task: {
            stageName: '镜像构建与部署',
            status: 'FAILED',
            executorName: '林晨',
            branch: 'main',
            message: '容器健康检查超时（120s）',
          },
        },
      },
      {
        key: 'yunxiao-mr-opened',
        label: { zh: '合并请求创建（merge_request）', en: 'MR Opened (merge_request)' },
        eventHeader: { 'X-Yunxiao-Event': 'merge_request' },
        payload: {
          object_kind: 'merge_request',
          user: { name: '陈宇' },
          repository: { name: 'order-center' },
          object_attributes: {
            iid: 56,
            title: '优化订单分库分表路由性能',
            action: 'open',
            state: 'opened',
            target_branch: 'main',
            url: 'https://codeup.aliyun.com/acme/order-center/change/56',
            description: '减少慢 SQL 查询耗时 45%',
          },
        },
      },
    ],
  },

  aliyun_cms: {
    id: 'aliyun_cms',
    name: { zh: '阿里云监控告警', en: 'Alibaba Cloud Monitor' },
    shortName: '阿里云监控',
    description: {
      zh: '兼容 JSON 与 form-urlencoded 回调体，支持 X-Webhook-Secret / ?token= 验签与级别映射',
      en: 'Supports JSON and application/x-www-form-urlencoded callbacks with X-Webhook-Secret or ?token=',
    },
    signatureHeader: 'X-Webhook-Secret / ?token=',
    signatureMethod: 'Secret Header or Query Token',
    supportedEvents: ['alert', 'ok', 'insufficient_data'],
    setupSteps: {
      zh: [
        '进入阿里云云监控控制台 -> 告警服务 -> 告警规则 -> 回调 URL',
        '回调 URL 填入上方入站地址；若开启密钥，可在 URL 后拼接 ?token=<密钥>（日志已自动脱敏）或使用自定义头 X-Webhook-Secret',
        '同时兼容阿里云默认的 application/x-www-form-urlencoded 与 JSON 回调格式',
      ],
      en: [
        'Open Alibaba Cloud Monitor -> Alert Rules -> Callback URL',
        'Paste Inbound URL; append ?token=<SECRET> (auto-redacted in logs) or pass X-Webhook-Secret',
        'Compatible with both application/x-www-form-urlencoded and JSON payloads',
      ],
    },
    defaultTitleTemplate: '**【阿里云监控 {{status}}】{{title}}**',
    defaultBodyTemplate:
      '- **级别**：{{severity}}\n- **实例**：{{repo}}\n- **详情**：{{summary}}',
    samples: [
      {
        key: 'aliyun-cms-critical',
        label: { zh: 'ECS CPU 严重告警（ALERT）', en: 'ECS High CPU Alert (ALERT)' },
        payload: {
          alertName: 'ECS-生产集群CPU使用率告警',
          alertState: 'ALERT',
          triggerLevel: 'CRITICAL',
          metricName: 'cpu_total',
          instanceName: 'ecs-prod-api-01 (i-bp18x9k2a)',
          curValue: '96.8%',
          expression: '$Average >= 90%',
          namespace: 'acs_ecs_dashboard',
        },
      },
      {
        key: 'aliyun-cms-ok',
        label: { zh: '告警恢复（OK）', en: 'Alert Recovered (OK)' },
        payload: {
          alertName: 'ECS-生产集群CPU使用率告警',
          alertState: 'OK',
          triggerLevel: 'INFO',
          metricName: 'cpu_total',
          instanceName: 'ecs-prod-api-01 (i-bp18x9k2a)',
          curValue: '32.4%',
          expression: '$Average >= 90%',
        },
      },
    ],
  },

  tencent_monitor: {
    id: 'tencent_monitor',
    name: { zh: '腾讯云可观测/云监控告警', en: 'Tencent Cloud Monitor' },
    shortName: '腾讯云监控',
    description: {
      zh: '支持 X-Webhook-Secret / X-Signature-256 / ?token= 验签，解析腾讯云告警触发与恢复事件',
      en: 'X-Webhook-Secret / X-Signature-256 / ?token= verification for Tencent Cloud Monitor alerts',
    },
    signatureHeader: 'X-Webhook-Secret / X-Signature-256 / ?token=',
    signatureMethod: 'Secret Header, HMAC-SHA256, or Query Token',
    supportedEvents: ['firing', 'resolved'],
    setupSteps: {
      zh: [
        '进入腾讯云可观测平台（云监控）-> 通知模板 -> 接口回调',
        '回调地址填入上方入站地址；若开启密钥，可附加 ?token=<密钥> 或在请求头配置 X-Webhook-Secret',
        '将通知模板绑定至对应告警策略即可接收触发（alarmStatus=1）与恢复（alarmStatus=0）通知',
      ],
      en: [
        'Open Tencent Cloud Monitor -> Notification Templates -> Webhook Callback',
        'Paste Inbound URL; append ?token=<SECRET> or pass X-Webhook-Secret header',
        'Bind the template to alert policies to receive firing (1) and resolved (0) events',
      ],
    },
    defaultTitleTemplate: '**【腾讯云监控 {{status}}】{{title}}**',
    defaultBodyTemplate:
      '- **级别**：{{severity}}\n- **对象**：{{repo}}\n- **详情**：{{summary}}',
    samples: [
      {
        key: 'tencent-monitor-firing',
        label: { zh: 'CDB 数据库连接数告警（触发）', en: 'CDB Connections Alert (Firing)' },
        payload: {
          sessionId: 'sess_tc_99201',
          alarmStatus: '1',
          alarmType: 'metric',
          alarmObjInfo: {
            region: 'ap-guangzhou',
            namespace: 'qce/cdb',
            appId: '1251000001',
            dimensions: {
              unInstanceId: 'cdb-prod-01',
              objName: '核心交易主库 (cdb-prod-01)',
            },
          },
          alarmPolicyInfo: {
            policyId: 'policy-8x9k',
            policyName: '核心 MySQL 连接数高水位告警',
            policyTypeCname: '云数据库 MySQL',
            conditions: {
              metricName: 'threads_connected',
              metricShowName: '当前打开连接数',
              calcType: '>',
              calcValue: '1500',
              currentValue: '1842',
              unit: '个',
            },
          },
        },
      },
    ],
  },

  generic: {
    id: 'generic',
    name: { zh: '通用 JSON Webhook', en: 'Generic JSON Webhook' },
    shortName: 'JSON',
    description: {
      zh: '支持 X-Webhook-Secret / X-Signature-256 验签与点路径字段提取，适配任意自研或第三方系统',
      en: 'X-Webhook-Secret / X-Signature-256 verification with dot-path extraction for any custom system',
    },
    signatureHeader: 'X-Webhook-Secret / X-Signature-256',
    signatureMethod: 'Secret Token or HMAC-SHA256',
    supportedEvents: ['custom', 'deploy', 'alert', 'order.paid'],
    setupSteps: {
      zh: [
        '在业务系统或脚本中向入站地址发送 HTTP POST（Content-Type: application/json）',
        '若配置了密钥，可附加请求头 X-Webhook-Secret: <密钥> 或 X-Signature-256: sha256=<HMAC>',
        '可在连接器高级设置中自定义字段提取路径（如 data.title、meta.actor）',
      ],
      en: [
        'Send HTTP POST (Content-Type: application/json) to the Inbound URL',
        'If secret is set, pass X-Webhook-Secret: <secret> or X-Signature-256: sha256=<HMAC>',
        'Customize dot-path field mapping in connector settings if needed',
      ],
    },
    defaultTitleTemplate: '**【系统集成】{{title}}**',
    defaultBodyTemplate:
      '- **事件**：{{event}}\n- **来源**：{{repo}}\n- **触发人**：{{actor}}\n- **摘要**：{{summary}}',
    samples: [
      {
        key: 'generic-deploy',
        label: { zh: '发布完成通知（deploy）', en: 'Deployment Complete (deploy)' },
        payload: {
          event: 'deploy.succeeded',
          title: 'ERP 后端 v3.12.0 已成功发布至生产环境',
          summary: '镜像 sha256:88a9bc 已完成灰度切流，健康检查全部通过（耗时 42s）。',
          actor: 'release-bot',
          repo: 'erp-backend',
          branch: 'main',
          severity: 'info',
          status: 'succeeded',
          url: 'https://deploy.example.com/releases/3120',
        },
      },
    ],
  },
}

export const PROVIDER_LIST: Array<ProviderTemplate> = [
  PROVIDER_TEMPLATES.github,
  PROVIDER_TEMPLATES.gitlab,
  PROVIDER_TEMPLATES.gitea,
  PROVIDER_TEMPLATES.jenkins,
  PROVIDER_TEMPLATES.yunxiao,
  PROVIDER_TEMPLATES.sentry,
  PROVIDER_TEMPLATES.prometheus,
  PROVIDER_TEMPLATES.aliyun_cms,
  PROVIDER_TEMPLATES.tencent_monitor,
  PROVIDER_TEMPLATES.generic,
]

export function buildCurlExample(params: {
  url: string
  provider: ProviderType
  secret: string
}): string {
  const tpl = PROVIDER_TEMPLATES[params.provider]
  const sample = tpl.samples[0]
  const body = JSON.stringify(sample.payload)
  const headers: Array<string> = ['-H "Content-Type: application/json"']

  if (sample.eventHeader) {
    for (const [k, v] of Object.entries(sample.eventHeader)) {
      headers.push(`-H "${k}: ${v}"`)
    }
  }

  if (params.secret) {
    if (params.provider === 'gitlab') {
      headers.push(`-H "X-Gitlab-Token: <YOUR_SECRET>"`)
    } else if (params.provider === 'github') {
      headers.push(`-H "X-Hub-Signature-256: sha256=<HMAC_SHA256_HEX>"`)
    } else if (params.provider === 'gitea') {
      headers.push(`-H "X-Gitea-Signature: <HMAC_SHA256_HEX>"`)
    } else if (params.provider === 'jenkins') {
      headers.push(`-H "X-Jenkins-Token: <YOUR_SECRET>"`)
    } else if (params.provider === 'yunxiao') {
      headers.push(`-H "X-Yunxiao-Token: <YOUR_SECRET>"`)
    } else {
      headers.push(`-H "X-Webhook-Secret: <YOUR_SECRET>"`)
    }
  }

  return `curl -X POST "${params.url}" \\\n  ${headers.join(' \\\n  ')} \\\n  -d '${body.slice(0, 260)}${body.length > 260 ? '...' : ''}'`
}

export function buildInboundUrl(slug: string): string {
  if (typeof window === 'undefined') {
    return `/apps/webhook-hub/hooks/${slug}`
  }
  return `${window.location.origin}/apps/webhook-hub/hooks/${slug}`
}
