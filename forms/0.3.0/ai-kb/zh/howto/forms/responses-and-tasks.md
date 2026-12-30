---
id: forms-responses-and-tasks.howto
title: 如何查看统计图表、导出 CSV 与一键转 DooTask 任务
type: howto
feature: forms
scope: end-user
locale: zh
aliases:
  - 怎么看问卷统计图表
  - 如何导出表单回复为 CSV
  - 怎么把表单提交转成 DooTask 任务
  - 表单回复转任务怎么操作
related_tools: []
related_pages: [application]
prerequisites:
  - 应用市场已安装 forms 插件
  - 转任务需要当前用户在目标 DooTask 项目内具备创建任务权限
negative:
  - 单条回复最多关联一个 DooTask 任务，已关联后可直接点击打开任务详情
  - 导出仅支持 CSV 格式（UTF-8 BOM，Excel 可直接打开），暂不支持原生 xlsx
last_verified: "0.1.0"
---

# 如何查看统计图表、导出 CSV 与一键转 DooTask 任务

## 入口
在「表单与问卷」工作台点击目标表单的「回复与统计」按钮。

## 操作步骤
1. 在「统计看板」页签查看总回收数、今日新增、近 7 天 / 近 14 天提交趋势图，以及各单选/多选（含「其他」具体填写）/下拉/条款/评分题的分布统计
2. 切换到「回复列表」页签，可按提交人或内容关键词搜索回复，点击右上角「导出 CSV」下载完整数据表
3. 点击任意一条回复打开右侧详情抽屉，可预览图片、查看手写签名或通过短时安全链接下载文件附件
4. 点击底部「转为 DooTask 任务」按钮，直接调起 DooTask 原生「新建任务」弹窗并自动预填任务标题与结构化问答内容，用户自由选择项目、负责人与截止时间后确认保存即可

## 不支持
- 单条回复仅绑定一个关联任务
- 导出仅支持带 UTF-8 BOM 的 CSV 文件，暂不支持导出原生 Excel（.xlsx）
