# E-Sign (`esign`) 插件项目记忆

## 1. 插件概览
- **AppID**: `esign`（本机社区安装 ID：`community_kuaifan_esign`，作者：`kuaifan`）
- **定位**: 电子签约工作台（PDF 模板制模、串签/并签/抄送/CSV 批发、内签/外签、保管人按摘要授权用章、PDF 叠印合成、SHA-256 哈希链审计证书、Ed25519 分离签名与独立验真）。
- **当前版本**: `0.1.0`
- **边界说明**: 自包含组织 Ed25519 分离签名 + SHA-256 防篡改证书，不冒充商业 CA；成品页与验真结果诚实标注「摘要一致 / 组织签名有效 / 商业 CA 证书信任未知」。

## 2. 技术栈与目录结构
- **后端**: Go 1.25（`GOTOOLCHAIN=local CGO_ENABLED=0 GOOS=linux`）、`net/http`、`crypto/ed25519`、`crypto/sha256`、`archive/zip`、`modernc.org/sqlite`（WAL + busy_timeout=5000 + 短事务）、`github.com/pdfcpu/pdfcpu`、`github.com/dootask/tools/server/go`
- **前端**: React 19 + Vite 7 + Tailwind v4 + `pdfjs-dist`（按需分块禁脚本）+ `radix-ui` + `lucide-react` + `qrcode` + `@dootask/tools`
- **布局**: 扁平布局（`config.yml`, `logo.svg`, `README*.md`, `.build.yml`, `0.1.0/`, `src/`）

## 3. 关键架构约束
- **PDF 坐标校准**: 全部字段以可视化旋转后的 CropBox 左上角归一化坐标 `(x, y, w, h) ∈ [0,1]` 存储；服务端叠印通过 `pdfengine.MapVisualRectToPDFPage` 按 CropBox 偏移与 0°/90°/180°/270° 旋转矩阵转换并直接叠印合成。
- **PDF 安全拒绝**: 拒绝加密 PDF、含 `/JavaScript`/`/JS`/`/OpenAction`/`/AA`/`/Launch`/`/EmbeddedFiles`/`/RichMedia`/`/XFA` 或已有数字签名 `/Sig` 及损坏无法解析的 PDF。
- **严格状态机与幂等**:
  - 串/并签：仅当前最小未完成 `step_order` 的 `pending` 签署人可签；任一签署人拒签立即终结信封为 `declined`，其余签署人全部 `voided`，后续轮次永不放行。
  - 合成幂等：条件更新 `draft/sent/in_progress -> synthesizing` + 进程内按信封互斥锁 + 启动恢复扫描，确保并发触发或重启补偿仅产出一份成品与一份审计证书。
  - 密钥强制校验：未配置或禁用组织 Ed25519 密钥时，合成接口严格拒绝报错，绝不假报完成。
  - 撤回即时失效：撤回后外签链接立即返回 `410 Gone` / `403`。
  - 公开验真零泄露：仅返回校验布尔值与脱敏摘要信息，不提供原件或成品下载。

## 4. 本地构建、测试与部署
```bash
# 后端全量单测与阻断用例
cd src/backend && GOTOOLCHAIN=local go test -v ./...

# 前端类型检查与构建
cd src/frontend && pnpm typecheck && pnpm build

# 构建容器镜像
docker build -t dootask/esign:0.1.0 -f src/Dockerfile src

# 上传与本机安装（须加全局部署锁）
flock /tmp/dootask-local-deploy.lock bash -c '
  /home/coder/workspaces/dootask-skills/skills/create-plugin/scripts/upload_to_appstore.sh /home/coder/workspaces/dootask-plugins/esign 0.1.0 kuaifan &&
  doo app install community_kuaifan_esign --yes &&
  sleep 2 &&
  docker exec dootask-nginx-3bed84 nginx -s reload
'
```
