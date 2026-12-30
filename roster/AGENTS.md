# roster — 花名册插件开发指引

## 仓库定位
- 插件 ID：`roster`，首版：`0.1.0`，分类：`hr`，形态 A（前后端自建镜像 `dootask/roster:0.1.0`）。
- 技术栈：
  - **后端（`src/backend/`）**：100% MoonBit 1.0 Native 单二进制（`moonbitlang/async` + `moonbit-community/sqlite3` WAL 模式 `${DATA_DIR}/roster.db` + `dootask/tools` + `dootask/plugin_kit`），提供预压缩 `.br`/`.gz` 静态 SPA 托管、幂等平滑表结构迁移、组织架构部门与成员自动同步、Excel/CSV 批量导入与冲突合并、员工自助档案变更与 HR 审核回写、汇报关系/部门组织树与人员结构分析、试用期转正/证件资质/劳动合同三重到期预警与定时扫描推送、自定义扩展字段引擎、附件安全上传（`upload_guard`）、司龄/生日/入职周年群聊祝福自动推送、调岗晋升异动台账及自定义证明模板套打留档。
  - **前端（`src/frontend/`）**：React 19 + Vite 7 + TypeScript + Tailwind v4 + `radix-ui` + `lucide-react` + `xlsx`。
  - **共享包（`src/packages/`）**：`plugin-kit` 与 `dootask-tools`（独立拷贝，严禁修改工作区根目录 `_moonbit-kit/`）。

## 前缀与路由一致性（修改时必须同步）
1. `src/frontend/vite.config.ts`：`base: '/apps/roster/'`
2. `0.1.0/nginx.conf`：`location /apps/roster/ { proxy_pass http://roster:3000/; }`
3. `0.1.0/config.yml`：`menu_items[0].url: "apps/roster/?theme={system_theme}&lang={system_lang}"`
4. `src/backend/router.mbt`：同时兼容 `/api/*` 与 `/apps/roster/api/*`；所有除 `/api/health` 与一次性短链 `/api/downloads/:token` 外的 `/api/*` 接口均强制校验 `Authorization: Bearer <token>`。

## 安全、鉴权与白标红线
- 身份认证统一校验宿主应用令牌，普通成员仅可查看本人脱敏档案、本人异动记录及为本人开具常规证明，HR/管理员可管理全员档案、同步组织架构、管理证明模板与配置祝福预警。
- 附件上传强制经 `@plugin_kit.validate_upload` 做扩展名白名单、MIME 与魔数校验，下载走 60 秒一次性短链。
- 面向终端用户的全部文案、报错、配置说明、README、CHANGELOG、AI 知识库与证明模板正文严禁出现特定宿主品牌词，统一使用「系统」「工作台」「组织架构」「本公司」等中性词。

## UI 规范要点
- 严格遵循 `../UI_GUIDELINES.md`：主程序语义 Token 与品牌绿、透明画布、无边框色块分层、禁卡片套卡片、右侧抽屉关闭按钮严格左置、退场冻结内容防闪烁、`host-layout.ts` 动态胶囊对齐与背景防抖动锁、集中式返回栈 `back-intercept.ts`、`AppSelect` 条件哨兵、选人 20×20 头像共心对齐、iOS 日期补丁、分段 Tabs `rounded-[12px] p-0.5` + `rounded-[10px]`、宽屏表格窄屏卡片、A4 纯白打印画布。

## 常用验证命令
- 后端单测：`cd src/backend && PATH="$HOME/.moon/bin:$PATH" moon test --target native`
- 前端校验与构建：`cd src/frontend && pnpm typecheck && pnpm build`
- 镜像构建（仓库根执行）：`docker build -t dootask/roster:0.1.0 -f src/Dockerfile src`
