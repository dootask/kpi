---
id: tables-formulas-and-excel.howto
title: 如何编写公式列以及导入导出 Excel
type: howto
feature: tables
scope: end-user
locale: zh
aliases:
  - 多维表格公式怎么写
  - 支持哪些公式函数
  - 怎么导入 CSV 或导出 Excel xlsx
related_tools: [validate-formula, list-formula-functions, create-field, create-table, batch-create-records]
related_pages: [application]
prerequisites:
  - 已打开任意工作簿中的数据表
last_verified: "0.1.0"
---

# 如何编写公式列以及导入导出 Excel

## 编写实时公式列
1. 在数据表表头点击「+ 新增字段」，将类型选择为 **公式（formula）**。
2. 在表达式输入框中用 `{字段名}` 引用同表其他字段，例如：
   - 含税总价：`ROUND({单价} * {数量} * (1 - {折扣}) * 1.13, 2)`
   - 预算审批分级：`IF({含税总价} > 20000, "需总监审批", "常规审批")`
   - 库存安全预警：`IF({当前库存} <= 0, "缺货停售", IF({当前库存} < {安全库存}, "低于安全库存", "库存健康"))`
   - 交付倒计时：`IF(EMPTY({期望交付日}), "-", CONCAT(DATEDIF(TODAY(), {期望交付日}, "D"), " 天"))`
3. 常用函数覆盖 4 大类共 50 个函数：
   - **数学**：`SUM`、`AVG`/`AVERAGE`、`MIN`、`MAX`、`ROUND`、`FLOOR`、`CEIL`、`ABS`、`INT`、`MOD`、`POWER`、`SQRT`、`COUNT`、`COUNTA`
   - **逻辑**：`IF`、`IFS`、`AND`、`OR`、`NOT`、`EMPTY`/`ISBLANK`、`COALESCE`/`IFBLANK`、`IFERROR`、`SWITCH`
   - **文本**：`CONCAT`、`LEN`、`LEFT`、`RIGHT`、`MID`、`UPPER`、`LOWER`、`TRIM`、`CONTAINS`、`REPLACE`、`SUBSTITUTE`、`SPLIT`、`TEXT`、`VALUE`
   - **日期**：`TODAY`、`NOW`、`YEAR`、`MONTH`、`DAY`、`DATEDIF`、`DATEADD`、`FORMAT_DATE`
4. 保存时服务端会自动校验语法、字段存在性与循环引用；单选字段在公式中自动解析为选项展示文本，便于直接用 `IF({内容状态} == "已发布", ...)` 判断。

## Excel / CSV 导入与真 `.xlsx` 导出
- **导入**：支持将本地 `.xlsx` 或 `.csv` 解析为新数据表（自动建列并批量写入记录），或向已有数据表追加导入行数据。
- **导出**：点击顶部导出按钮生成标准 `.xlsx` 文件（包含实时公式计算结果），通过 60 秒一次性短链中转并调用 DooTask 宿主下载能力，在 Web、Electron 桌面端与移动端 App 中均可直接保存。
