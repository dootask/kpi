# brand — 项目记忆（Agent 指引）

## 基本信息
- **AppID**：`brand`（品牌素材库 DAM）
- **形态**：前后端自建镜像型（A 型扁平版本目录 `0.1.0/`）
- **后端**：Go 1.25 (`CGO_ENABLED=0`) + `net/http` + `modernc.org/sqlite` (WAL + `PRAGMA foreign_keys=ON`) + 本地安全图像衍生引擎
- **前端**：React 19 + Vite 7 + Tailwind CSS v4 + Radix UI + Lucide Icons + `@dootask/tools` 3.x
- **镜像**：`dootask/brand:0.1.0`（静态目录 `/app/public`，数据目录 `/app/data`）
- **本机应用商店安装名**：`community_kuaifan_brand`

## 核心约束
1. **明确不注册主程序全局搜索协议（`search:`）**：不输出 `search:` 元数据或回调，插件内搜索通过界面筛选和裸 `/` 快捷键完成。
2. **认证与权限**：严格使用 `Authorization: Bearer <app-token>` 反查宿主 `users/info`，绝不信任前端传入的 `x-user-id`。外部公开门户仅暴露 `/public/brand/{token}` 与 `/public/brand/{token}/download`，所有下载强制 `Content-Disposition: attachment` 与 `X-Content-Type-Options: nosniff`。
3. **关键不变量（BR-01..BR-06）**：
   - BR-01：PNG/JPEG 衍生输出精确尺寸，不改原件摘要，同参数摘要去重，超像素预算直接拒绝防 OOM。
   - BR-02：字体受具名内部席位限制（如 5 席，第 6 位拒绝）；禁止匿名外发字体原件，外发预览阻断。
   - BR-03：外链次数在 SQLite 写事务中预留，并发争最后一席仅一份成功；同 `request_key` 幂等重试不重扣；`GET /public/brand/{token}` 预取不计次。
   - BR-04：版权到期/撤销后，即使旧会话或旧打包清单存在，下载均实时重验并拒绝。
   - BR-05：新版本激活后历史下载记录仍指向旧版本；撤回旧版后外链拒绝新请求并提示替代版本，绝不静默替换。
   - BR-06：SVG 严格拒绝对脚本、外链、事件属性、`foreignObject` 等危险载荷；PSD/AI 仅支持原件与独立预览。
4. **UI 规范与门禁**：
   - `src/frontend/src/lib/use-animated-presence.ts` 保持双 `useEffect` + `offsetHeight` 回流 + `!rendered` 守卫。
   - `src/frontend/src/styles.css` 所有自定义控件和 `@media (pointer: coarse)` 规则必须写在 `@layer components { ... }` 内。
   - `src/frontend/index.html` 禁设 `html.light body` / `html.dark body` 背景，保持 `body { background: transparent }`。
   - 禁抢 `⌘/Ctrl+K`，多 `React.lazy` 抽屉各自独立 `<Suspense>`，抽屉关闭按钮在标题左侧并调用 `holdDrawerCapsule()`。
   - 面向用户的界面文案与商店文档保持 OEM 白标中性表述。

## 本地常用命令
- 后端测试：`cd src/backend && go test -v ./...`
- 前端类型检查与构建：`cd src/frontend && pnpm typecheck && pnpm build`
- 构建镜像：`/home/coder/workspaces/dootask-skills/skills/create-plugin/scripts/build_image.sh /home/coder/workspaces/dootask-plugins/brand 0.1.0`
- 上传应用商店：`/home/coder/workspaces/dootask-skills/skills/create-plugin/scripts/upload_to_appstore.sh /home/coder/workspaces/dootask-plugins/brand 0.1.0 kuaifan`
- 刷新 Nginx：`flock /tmp/dootask-nginx-reload.lock bash -c 'sleep 2 && docker exec dootask-nginx-3bed84 nginx -s reload'`
- 自动体检门禁：`python3 /home/coder/.gemini/antigravity-cli/brain/ac616bc7-3ac4-4b5a-a983-c6c5c7b9f7d1/scratch/check_plugin.py brand`
