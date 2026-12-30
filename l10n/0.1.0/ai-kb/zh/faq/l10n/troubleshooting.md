---
id: l10n.troubleshooting.faq
title: 常见阻断与异常排查（变量保护、复数回退、冲突与不支持格式）
type: faq
feature: l10n
scope: end-user
locale: zh
aliases:
  - 为什么审核通过失败或提示变量缺失
  - 为什么提示 409 并发冲突
  - 缺译和复数形态怎么回退
  - 哪些文件格式不支持导入
  - 为什么导出语言包提示 403 无权限
related_tools: [checkTranslation, listMissingUnits, getReleaseCoverage]
related_pages: [application]
prerequisites: []
negative:
  - 不支持带 DOCTYPE 或外部实体（XXE）的 XLIFF 文件
  - 不支持超过 64 层嵌套或大于 10 MB 的语言包文件
  - 不支持 Android XML、iOS .strings、ARB 等未列入支持的格式
last_verified: v0.1.0
---

# 常见阻断与异常排查

## 1. 源文“你好 {name}”漏写变量被阻断怎么办？

占位符（`{name}`、`{{var}}`、ICU plural、`%s`、`%1$s`）与 HTML 成对标签属于**硬错质检项**，不可豁免。请在翻译台按实时质检提示补全缺失变量或修正标签闭合，再重新提交校对与审核。

## 2. 为什么审核或保存返回 409 冲突？

当你在编辑或审核期间，开发更新了源文案（`source_rev` 递增），或另一位成员修改了同一条译文（`version` 递增），系统会触发乐观锁保护并返回三方差异（旧源文、当前最新源文、服务端当前译文与你的输入）。请核对差异后选择「载入服务端最新」或「基于最新版保留我的输入」。

## 3. 复数回退与缺译处理规则是什么？

- 带复数的 PO 词条会按目标语言 CLDR 规则检查必需复数槽位（例如英语必须同时提供 `one` 和 `other`，缺失将作为硬错阻断）。
- 发布时默认禁止存在任何缺译；若管理员显式启用「按模板回源」，未译或未通过条目在导出时会回退为源语言文本，系统绝不会写入空字符串 `""` 伪装为已翻译。

## 4. 哪些格式或文件会被拒绝导入？

当前原生无损支持 **JSON、YAML、GNU gettext PO 与 XLIFF 1.2 常用子集**。以下文件将被直接拒绝：
- 包含 `<!DOCTYPE` 或 `<!ENTITY` 的 XLIFF（防止 XXE 安全风险）；
- 嵌套深度超过 64 层或单文件超过 10 MB；
- 未在支持列表中的格式（如 `.strings`、`.arb`、`.docx`、`.xlsx`），请先转换为 JSON / YAML / PO / XLIFF 后再导入。

## 5. 为什么导出语言包返回 403？

译员与校对者只能编辑与导出管理员为其配置的「授权语言列表」。若请求包含未授权语种（或尝试无过滤全量 ZIP 导出），服务端将返回 `403 Forbidden`。请联系项目管理员在「成员与权限」中补充授权语种。
