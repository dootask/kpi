# PDF 工具箱（pdf-tools）— DooTask 插件

隐私优先的 PDF 一站式处理工作台：前端基于 React 19 + Vite + Tailwind v4 + `pdf-lib` + `pdfjs-dist` 实现本地零上传处理，后端基于 Go 1.25 + 纯 Go 无 CGO `pdfcpu` + `modernc.org/sqlite` 单二进制实现服务端加密/解密/优化/合规校验/大文件合并拆分与水印预设/个人历史持久化。遵循 DooTask 应用协议 v2（主程序 `>= 1.11.0`，`@dootask/tools` 3.x）。

## 本地参考：先读本地，别联网

查 DooTask API / 约定 / 主程序行为时优先读本机源码：

| 代表词 | 用途 | 本机本地路径 |
| --- | --- | --- |
| `ref:dootask` | 主程序源码（`tokens.css`、`base.css`、`microapp/host.ts`） | `/home/coder/workspaces/dootask` |
| `ref:tools` | `@dootask/tools` 3.x 前端库 + Go SDK (`server/go`) | `/home/coder/workspaces/dootask-tools` |
| `ref:academy` | 协议 v2 配置、`openapi.yaml`、`ai-kb`、动效与返回栈标杆 | `/home/coder/workspaces/dootask-plugins/academy` |
| `ref:crm` | 旗舰无边框顶栏、右侧抽屉、设计 Token 标杆 | `/home/coder/workspaces/dootask-plugins/crm` |
| `ref:inspect` | 动态胶囊测量、背景防抖与浮层避让分离标杆 | `/home/coder/workspaces/dootask-plugins/inspect` |
| `ref:expenses` | 统一选择器 `AppSelect` 标杆 | `/home/coder/workspaces/dootask-plugins/expenses` |
| `ref:asset-hub` | Go 1.25 + `modernc.org/sqlite` 单二进制标杆 | `/home/coder/workspaces/dootask-plugins/asset-hub` |

## 关键约定

- **basePath 四处一致**：`/apps/pdf-tools/`（`src/frontend/vite.config.ts`、`0.1.0/nginx.conf`、`0.1.0/config.yml`、`src/backend/internal/static/static.go`）。
- **容器与端口**：监听 `3000`，不对外暴露端口；`nginx.conf` 使用 `proxy_pass http://pdf-tools:3000/;`，并允许 `client_max_body_size 110m`。
- **零重型依赖与隐私底线**：纯 Go `CGO_ENABLED=0` + `pdfcpu`，绝不引入 LibreOffice/Poppler/Ghostscript；服务端临时 PDF 文件按请求建临时目录并在 `defer os.RemoveAll` 立即删除；SQLite 仅保存水印预设和个人操作元信息，绝不存储用户 PDF 原文。
- **鉴权规则**：除 `/api/health` 外，所有 `/api/*` 强制校验 `Authorization: Bearer <dta_>`，通过 `github.com/dootask/tools/server/go` 调用 `users/info` 反查身份并 60s 缓存，绝不信任前端自报 `x-user-id`。
- **静态资源预压缩**：Docker 构建前端后通过 Node `zlib` 预生成 `.br` 和 `.gz`，Go 静态托管按 `Accept-Encoding` 优先返回并附 `Vary: Accept-Encoding` 与 SPA fallback。
- **前端离线安全**：`pdfjs-dist` worker 通过 Vite `?url` 本地打包，零外部 CDN 依赖；中文水印通过高 DPI Offscreen Canvas 栅格化后经 `pdf-lib` 嵌入，避免标准字体缺中文字形。
- **OEM 白标中性文案**：所有面向终端用户的 UI、报错、README、CHANGELOG、ai-kb 不硬编码宿主品牌词。

## 常用命令

```bash
# 后端单元测试（含 pdfcpu 真 PDF 加密/解密/优化/校验/合并/拆分实测）
cd src/backend && go test -v ./...

# 前端类型检查与构建
cd src/frontend && pnpm typecheck && pnpm build

# 构建容器镜像（tag 必须 = 版本号）
/home/coder/workspaces/dootask-skills/skills/create-plugin/scripts/build_image.sh /home/coder/workspaces/dootask-plugins/pdf-tools 0.1.0

# 加锁部署至本机应用商店并安装验证
flock /tmp/dootask-local-deploy.lock bash -c '
  /home/coder/workspaces/dootask-skills/skills/create-plugin/scripts/upload_to_appstore.sh /home/coder/workspaces/dootask-plugins/pdf-tools 0.1.0 kuaifan &&
  doo app install community_kuaifan_pdf-tools &&
  sleep 2 && docker exec dootask-nginx-3bed84 nginx -s reload
'
```
