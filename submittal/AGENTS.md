# Technical Submittal 插件开发记忆 (`submittal`)

- **应用 ID**：`submittal`（本机安装前缀 `community_kuaifan_submittal`）
- **访问路径**：`/apps/submittal/`，后端 API 前缀 `/apps/submittal/api`
- **技术栈**：Go 1.25（单二进制 + 静态产物 `.br`/`.gz` 预压缩 + `modernc.org/sqlite` WAL 模式）+ React 19 + Vite + Tailwind v4 SPA
- **镜像**：`dootask/submittal:${APP_VERSION}`（多阶段构建：Node 22 Alpine → Go 1.25 Bookworm `CGO_ENABLED=0` → Alpine 3.20 轻镜像）

## 业务契约与不变量

- **不实现主程序全局 `search:` 协议**：台账筛选仅通过显式参数（`project`、`type`、`discipline`、`status`、`revision`、`date_from`、`date_to`）。
- **核心 10 表**：`submittals`、`submittal_revisions`、`review_routes`、`review_steps`、`comments`、`conditions`、`distribution_sets`、`acknowledgements`、`document_files`、`review_events`（另含 `idempotency_keys`、`share_links`、`outbox_events`）。
- **状态机**：`draft → precheck → under_review → revise_required → approved_with_conditions / approved → distributed → superseded`。
- **关键不变量**：
  1. 同一报审版本号严格递增（`R1 → R2 → R3`），已分发或已替代版本不可删除；
  2. 资料员预检缺项退回停留在 `precheck`，不增加 `formal_round_count`；
  3. 串行步骤前置未完成禁入下一步；并行步骤任一审查人退回立即进入 `revise_required`；
  4. 逐页批注页码不得超过所引文件 `page_count`；
  5. 关闭条件项必须引用证据文件或现场记录编号，存在未闭条件禁止发行；
  6. 新版分发生成带水印 PDF 包并自动将旧版标为 `superseded`，下载失效旧版返回 `410 Gone` 中性提示；
  7. 工作日时钟自动剔除周末与带原因暂停时段。

## 本地开发与验证

```bash
# 后端单测
cd src/backend && go test -v ./...

# 前端校验与构建
cd src/frontend && pnpm typecheck && pnpm build

# 镜像构建与本机商店上传
/home/coder/.gemini/config/plugins/dootask/skills/create-plugin/scripts/build_image.sh . 0.1.0
/home/coder/.gemini/config/plugins/dootask/skills/create-plugin/scripts/upload_to_appstore.sh . 0.1.0 kuaifan
```
