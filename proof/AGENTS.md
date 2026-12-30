# Creative Proofing (`proof`) — 项目 Agent 指引

## 概览

- **插件 ID**：`proof`（本地社区安装 ID：`community_kuaifan_proof`）
- **版本**：`0.1.0`
- **镜像**：`dootask/proof:0.1.0`（Go 1.25 单二进制 + React 19 Vite SPA + Alpine 3.20）
- **路径**：`/apps/proof/`
- **数据卷**：`/app/data`（SQLite WAL 数据库 `proof.db` + 隔离存储 `blobs/` + 临时分片 `uploads/`）

## 架构约定

1. **后端（`src/backend/`）**：
   - Go 1.25（`GOTOOLCHAIN=local CGO_ENABLED=0 GOOS=linux`），`modernc.org/sqlite`（WAL + `busy_timeout=5000` + `foreign_keys=ON`），标准库 `net/http`（`http.ServeContent` 支持 Range 分段播放与每次鉴权）。
   - 严禁依赖外部转码集群/LibreOffice/Redis/ES；严禁服务端拉取任意远程 URL（防 SSRF）；严格校验魔数与 MIME 并拒绝 HTML/SVG 等主动脚本内容。
   - 批注坐标使用 `internal/coords` 的旋转与 CropBox 归一化坐标；视频批注存毫秒区间 `time_start_ms`/`time_end_ms`。
   - 外审接口（`/api/public/share/{token}/*`）每次请求均重新校验链接有效性与撤销状态，且所有 SQL 查询与统计严格限定 `visibility = 'external'`，零内审信息泄漏。
2. **前端（`src/frontend/`）**：
   - React 19 + Vite 7 + Tailwind v4 + `radix-ui` + `lucide-react` + `pdfjs-dist`（按需懒加载、禁用脚本）+ `qrcode`。
   - 严格遵循工作区 `../UI_GUIDELINES.md`：语义 Token、品牌绿主色、透明 `body`、动态胶囊避让与背景防抖、右抽屉关闭按钮左置且退场冻结内容、集中返回栈、`AppSelect` 碰撞避让、宽屏表格窄屏卡片、A4 打印批注样式、OEM 白标中性文案。
3. **测试与交付**：
   - 后端测试：`cd src/backend && GOTOOLCHAIN=local go test -v ./...`
   - 前端检查：`cd src/frontend && pnpm typecheck && pnpm build`
   - 镜像构建：`docker build -t dootask/proof:0.1.0 -f src/Dockerfile src`
   - 本地部署必须走全局锁 `flock /tmp/dootask-local-deploy.lock`。
