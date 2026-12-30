---
id: vuln-howto-import-and-deduplicate
locale: zh
feature: scan-import
related_tools:
  - previewVulnImport
  - previewImport
  - getVulnScan
last_verified: "2026-12-29"
---

# 多源扫描导入、脱敏预检与误并拆分

## 角色前提
- 预览校验（`previewVulnImport`）可供安全运营、系统责任人及已授权 AI 助手调用；正式提交入库（`commitVulnScan`）仅限授权安全人员经 UI 确认执行。

## 操作步骤
1. 准备 CSV（UTF-8/BOM）、JSON 或 SARIF 2.1.0 静态分析报告，确保每行包含 `system_code`、`asset_external_key`（如 `oms-demo.invalid`）、`rule_key` 与 `component_location`。
2. 在「导入中心」点击「导入扫描」，填写唯一 `external_run_key`（防重幂等键），并诚实声明该扫描为「部分范围」或「完整范围 + 覆盖证明」。
3. 点击「预检解析」（调用 `previewVulnImport`）检查有效行、隔离坏行、敏感令牌脱敏次数与拦截外部 URL 次数。
4. 确认无误后，由安全人员点击「确认提交入库」完成原子归并；若发现同系统不同子模块被误合并，在实例详情中通过「拆分误并观察」按观察勾选拆出并生成审计别名。

## 输入示例
```csv
system_code,asset_external_key,rule_key,component_location,severity,cvss_score
OMS-01,oms-demo.invalid,DEMO-DEP-001,pom.xml:jackson-databind@2.15.2,high,8.1
```

## 预期输出
- 同一指纹的多源行合并为 1 条实例且保留全部观察；重复提交同 `external_run_key` 幂等返回原批次且不新增观察；远程 URL 被替换为 `[EXTERNAL_URL_NOT_FETCHED]` 且零外发请求。

## 失败恢复
- 遇到超深 JSON（嵌套 >32 层）或单文件超 10MB/10,000 行时，系统拒绝解析而不产生半张正式记录，请拆分文件后重新预检。

## 禁止行为与脱敏反例
- **严禁**让系统自动抓取报告中的远程链接，严禁导入明文口令、Bearer 令牌或私钥；AI 不得代人提交 `commitVulnScan` 或执行跨系统合并。
