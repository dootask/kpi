---
id: tables-formulas-and-excel.howto
title: 如何编写公式、条件格式、多视图以及导入导出与粘贴 Excel
type: howto
feature: tables
scope: end-user
locale: zh
aliases:
  - 多维表格公式怎么写
  - 条件格式怎么配置
  - 怎么从 Excel 或飞书批量粘贴数据
  - 怎么创建多个自定义视图和隐藏列
  - 怎么添加图片字段
related_tools: [validate-formula, list-formula-functions, create-field, update-table, create-table, batch-create-records]
related_pages: [application]
prerequisites:
  - 已打开任意工作簿中的数据表
last_verified: "0.2.1"
---

# 如何编写公式、条件格式、多视图以及导入导出与粘贴 Excel

## 编写实时公式列
1. 在数据表表头点击「+ 新增字段」，将类型选择为 **公式（`formula`）**；也可在公式编辑器中点击 **「AI 帮写公式」** 让 DooTask AI 助手按需求生成表达式。
2. 在表达式输入框中用 `{字段名}` 引用同表其他字段，例如：
   - 含税总价：`ROUND({单价} * {数量} * (1 - {折扣}) * 1.13, 2)`
   - 预算审批分级：`IF({含税总价} > 20000, "需总监审批", "常规审批")`
   - 库存安全预警：`IF({当前库存} <= 0, "缺货停售", IF({当前库存} < {安全库存}, "低于安全库存", "库存健康"))`
   - 交付倒计时：`IF(EMPTY({期望交付日}), "-", CONCAT(DATEDIF(TODAY(), {期望交付日}, "D"), " 天"))`
   - 图片校验：`IF(EMPTY({凭证图片}), "待上传", "已附凭证")`
3. 内置 4 大类共 50 个函数：
   - **数学**：`SUM`、`AVG`/`AVERAGE`、`MIN`、`MAX`、`ROUND`、`FLOOR`、`CEIL`、`ABS`、`INT`、`MOD`、`POWER`、`SQRT`、`COUNT`、`COUNTA`
   - **逻辑**：`IF`、`IFS`、`AND`、`OR`、`NOT`、`EMPTY`/`ISBLANK`、`COALESCE`/`IFBLANK`、`IFERROR`、`SWITCH`
   - **文本**：`CONCAT`、`LEN`、`LEFT`、`RIGHT`、`MID`、`UPPER`、`LOWER`、`TRIM`、`CONTAINS`、`REPLACE`、`SUBSTITUTE`、`SPLIT`、`TEXT`、`VALUE`
   - **日期**：`TODAY`、`NOW`、`YEAR`、`MONTH`、`DAY`、`DATEDIF`、`DATEADD`、`FORMAT_DATE`
4. 保存时服务端会自动校验语法、字段存在性与循环引用；单选字段在公式中自动解析为选项展示文本，图片字段自动解析为图片 URL（空数组视作 `EMPTY`）。

## 配置条件格式（`format_rules`）
1. 在顶部工具栏打开「条件格式」，新建规则并填写返回布尔值的 MoonBit 公式表达式，例如：
   - 采购台账高额预警：`{含税总价} > 20000` → 琥珀色（`amber`）
   - 进销存低库存预警：`{当前库存} < {安全库存}` → 红色（`red`）
2. 选择作用范围（`target_field_id: null` 高亮整行，或指定单列高亮）与配色（`amber`、`red`、`green`、`blue`、`purple`），保存后经 `PATCH /api/tables/{id}` 持久化并通过 Wasm-GC 零延迟渲染。

## 多自定义视图（`views`）与图片字段（`image`）
- **多视图管理**：在视图栏新建多套表格或看板视图（如采购表的「全部采购」「待审批」「审批看板」），每个视图独立保存筛选条件、排序、分组和隐藏列列表（`hidden_field_ids`）。
- **图片字段**：新增类型为 `image` 的列后，点击单元格即可调用 DooTask 原生选图上传（脱离宿主时支持直接粘贴图片 URL），点击缩略图调用 `previewImage` 大图浏览；通过 API 写入时自动归一化为 `[{ url, path?, name? }]`。

## Excel / 飞书多行粘贴与导入导出
- **多行多列粘贴（`Ctrl+V`）与键盘导航**：在表格视图选中任意起始单元格，直接粘贴从 Excel、WPS 或飞书复制的制表符分隔多行多列区域，系统自动按行列对齐批量写入并实时重算公式；同时支持 `Tab`、`Shift+Tab`、`Enter` 与方向键连续移动编辑。
- **文件导入**：支持将本地 `.xlsx` 或 `.csv` 解析为新数据表或向已有数据表追加导入。
- **真 `.xlsx` 导出**：点击导出生成包含公式计算结果的 `.xlsx` 文件，经 60 秒短链中转调用宿主下载能力，Web / Electron / 移动端 App 均稳定保存。
