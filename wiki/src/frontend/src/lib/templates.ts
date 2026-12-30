export interface DocTemplate {
  id: string
  name: string
  badge: string
  description: string
  defaultTitle: string
  defaultSummary: string
  requireAck?: boolean
  reviewCycleDays?: number
  contentMd: string
}

export const DOC_TEMPLATES: Array<DocTemplate> = [
  {
    id: 'blank',
    name: '空白文档',
    badge: '通用',
    description: '从零开始编写，输入 / 随时唤起快捷命令菜单。',
    defaultTitle: '未命名文档',
    defaultSummary: '',
    reviewCycleDays: 0,
    contentMd: `## 概述\n\n在这里输入文档正文，行首输入 \`/\` 可快速插入标题、表格、任务清单、提示块或代码块。\n`,
  },
  {
    id: 'sop',
    name: 'SOP 标准作业流程',
    badge: '必读推荐',
    description: '规范团队高频操作步骤、前置检查清单与异常回滚预案。',
    defaultTitle: '标准作业流程（SOP）',
    defaultSummary: '明确执行前提、分步操作清单与风险回滚预案，适合团队必读签收。',
    requireAck: true,
    reviewCycleDays: 90,
    contentMd: `## 1. 适用范围与目标\n\n说明本 SOP 覆盖的业务场景、适用角色及预期产出。\n\n:::warning\n执行前请务必确认已完成前置门禁检查并具备回滚预案。\n:::\n\n## 2. 前置条件检查清单\n\n- [ ] 已获得对应环境操作权限与审批记录\n- [ ] 已完成核心数据备份或快照留存\n- [ ] 已通知上下游协同方操作时间窗口\n\n## 3. 标准执行步骤\n\n1. **步骤一**：核对配置参数与版本号。\n2. **步骤二**：执行变更并观察核心健康指标 10~15 分钟。\n3. **步骤三**：完成验收并在群内同步操作结果。\n\n## 4. 异常处置与回滚方案\n\n| 异常现象 | 触发阈值 | 立即处置动作 |\n| --- | --- | --- |\n| 核心接口 5xx 飙升 | 错误率 > 1% | 立即切回上一稳定版本镜像 |\n| 响应延迟异常 | P95 > 2000ms | 降级非核心特性并通知值班负责人 |\n`,
  },
  {
    id: 'meeting',
    name: '高效会议纪要',
    badge: '协作',
    description: '沉淀会议议题、核心结论与带负责人的 Action Items。',
    defaultTitle: '项目周会 / 专题评审纪要',
    defaultSummary: '记录会议核心结论、争议点与后续行动项（Action Items）。',
    reviewCycleDays: 0,
    contentMd: `## 会议信息\n\n| 字段 | 内容 |\n| --- | --- |\n| 会议主题 | 填写会议主题 |\n| 会议时间 | YYYY-MM-DD HH:mm |\n| 参会人员 | @主持人、@核心成员 |\n\n## 核心议题与结论\n\n### 议题一：\n- **背景**：\n- **最终结论**：\n\n### 议题二：\n- **背景**：\n- **最终结论**：\n\n## 行动项（Action Items）\n\n- [ ] [负责人] 完成需求方案评审并同步排期（DDL：周五）\n- [ ] [负责人] 补充测试验收清单\n\n:::tip\n可将本纪要一键转为跟进任务，确保每条行动项闭环落地。\n:::\n`,
  },
  {
    id: 'api',
    name: 'API 接口设计文档',
    badge: '研发',
    description: '标准 REST 接口契约、请求/响应示例与错误码规范。',
    defaultTitle: 'API 接口规格说明',
    defaultSummary: '定义接口路径、鉴权方式、请求参数、响应示例与错误码。',
    reviewCycleDays: 180,
    contentMd: `## 接口概览\n\n- **请求路径**：\`POST /api/v1/resource\`\n- **鉴权方式**：\`Authorization: Bearer <token>\`\n- **幂等要求**：建议携带 \`Idempotency-Key\` 请求头\n\n## 请求参数\n\n| 参数名 | 类型 | 必填 | 说明 |\n| --- | --- | --- | --- |\n| name | string | 是 | 资源名称 |\n| status | string | 否 | 状态枚举：\`draft\` / \`published\` |\n\n## 响应示例\n\n\`\`\`json\n{\n  "id": "res_001",\n  "name": "示例资源",\n  "status": "published"\n}\n\`\`\`\n\n## 错误码说明\n\n| HTTP 状态码 | 错误码 | 含义 |\n| --- | --- | --- |\n| 400 | INVALID_PARAM | 参数校验失败 |\n| 401 | UNAUTHORIZED | 令牌缺失或已失效 |\n| 403 | FORBIDDEN | 无访问或操作权限 |\n`,
  },
  {
    id: 'onboarding',
    name: '新人入职指南',
    badge: '团队',
    description: '帮助新成员在第一周快速完成环境搭建、权限开通与文化融入。',
    defaultTitle: '团队新人入职指引手册',
    defaultSummary: '涵盖 Day 1 权限开通、工具配置、核心文档导航与第一周里程碑。',
    requireAck: true,
    reviewCycleDays: 180,
    contentMd: `## 欢迎加入团队\n\n这份指南将帮助你高效度过入职第一周，完成后请点击文档底部的「我已阅读并确认」。\n\n:::info\n你的入职导师（Buddy）会全程协助你解答业务与环境问题。\n:::\n\n## Day 1：账号与基础环境\n\n- [ ] 加入团队核心沟通群与文档空间\n- [ ] 开通邮箱、Git 仓库、测试环境与监控平台权限\n- [ ] 本地克隆核心仓库并跑通单元测试\n\n## Day 2 ~ Day 5：业务熟悉与首个产出\n\n- [ ] 通读团队架构图与核心 SOP 文档\n- [ ] 与上下游产品/设计/测试同学完成 1-on-1 熟悉\n- [ ] 完成首个入门任务或 PR 合并\n`,
  },
  {
    id: 'postmortem',
    name: '故障复盘（Postmortem）',
    badge: '复盘',
    description: 'Blameless 根因分析（5 Whys）、完整时间线与防复发改进计划。',
    defaultTitle: '线上故障复盘报告（Postmortem）',
    defaultSummary: '记录故障影响范围、处置时间线、5 Whys 根因与防复发 Action Items。',
    reviewCycleDays: 90,
    contentMd: `## 故障概要\n\n:::danger\n本复盘遵循对事不对人（Blameless）原则，聚焦系统韧性与流程改进。\n:::\n\n| 指标 | 详情 |\n| --- | --- |\n| 故障等级 | P1 / P2 |\n| 持续时长 | XX 分钟（HH:mm ~ HH:mm） |\n| 影响范围 | 受影响接口、用户比例及业务损失 |\n| 指挥官（IC） | 姓名 |\n\n## 完整处置时间线\n\n- **14:02**：监控告警触发 5xx 异常。\n- **14:06**：值班工程师定位到变更版本并启动回滚。\n- **14:15**：核心指标恢复正常，解除告警。\n\n## 根因分析（5 Whys）\n\n1. 直接原因：\n2. 为什么未在测试阶段拦截：\n3. 为什么线上缺乏熔断或告警前置：\n\n## 防复发改进项（Action Items）\n\n- [ ] 补齐回归单元测试与边界用例\n- [ ] 增加核心链路告警与自动降级开关\n`,
  },
]
