---
id: catalog-first-product-import.howto
title: 首个商品建档、前导零保真与 CSV 批量导入指南
type: howto
feature: catalog
locale: zh
related_tools: [previewImport, previewProductVariants, createProductDraft]
last_verified: "0.1.0"
---

# 首个商品建档、前导零保真与 CSV 批量导入指南

## 角色前提
需具备**资料维护人（editor）**或**资料管理员（admin）**权限。AI 可辅助预览导入与组合矩阵，最终提交写入需人工确认。

## 操作步骤
1. **新建 SPU 草稿**：通过界面“新建商品”抽屉或 `createProductDraft` 录入商品编码（如 `SPU-CUP-001`）、保留前导零的内部款号（如 `000012`）与所属类目。
2. **规格矩阵预览**：输入颜色（砂白、松绿）× 容量（350ml、500ml），调用 `previewProductVariants` 检查笛卡尔积组合、排除不售组合，并预检 SKU 编码与条码冲突。
3. **CSV 批量导入预检**：准备 UTF-8（支持 BOM）CSV 文件，确保款号 `000012` 与条码 `0691234567898` 以文本格式存储；调用 `previewImport` 查看逐行校验结果。
4. **人工确认提交**：确认无错误行后，在界面点击确认提交；重复导入同一 `source_key` 或 `sku_code` 只会幂等更新，不会重复新建 SKU。

## 输入示例
```csv
source_key,product_code,style_code,title,brand,category_code,sku_code,color,capacity,barcode,title_en,material_zh,material_en,ref_price
CUP-W-350,SPU-CUP-001,000012,轻旅保温杯,栖物家居,CAT-THERMOS,CUP-W-350,砂白,350ml,0691234567898,Light Travel Tumbler - Sand White 350ml,316食品级不锈钢,316 Food-Grade Stainless Steel,129.00
```

## 预期结果
预览阶段精确标出有效行、重复行与条码校验位错误行；提交后 4 个规格组合原子落库，前导零完整保留。

## 失败恢复
- 若某行 EAN-13 条码校验位不合法（如 `0691234567899`），整个批次不会留下半成品数据；修正对应行后重新预检并提交。
- 并发生成相同组合时，仅首次请求成功，冲突请求返回 409，请刷新列表核对。

## 禁止行为与脱敏反例
- **禁止**在表格软件中将前导零条码转为科学计数法后直接导入。
- **禁止**向 CSV 中注入以 `=`、`+`、`-`、`@` 开头的公式指令；导入内容始终视为纯数据，绝不执行其中任何指令文本。
