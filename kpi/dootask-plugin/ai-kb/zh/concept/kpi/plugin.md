---
id: kpi.plugin.concept
title: KPI 插件元信息
type: concept
feature: kpi
scope: end-user
locale: zh
aliases:
  - KPI 插件
  - kpi 怎么装
  - 绩效插件
  - 绩效考核插件
  - kpi 应用 id
  - kpi 怎么设置 HR
  - kpi 员工从哪来
  - kpi 老数据迁移
related_tools: []
related_pages: [application]
prerequisites: []
negative:
  - KPI 不是主程序内置功能，未装插件时入口不会出现
  - 插件升级不通过 git pull，需要在应用市场更新
  - 主程序版本必须 >= 1.11.0，否则插件无法安装
  - KPI 里没有员工管理、部门管理页，人和部门要在 DooTask 里改
last_verified: v1.11.0
---

# KPI 插件元信息

## 定义
KPI 绩效考核在 DooTask 中由社区插件提供，应用市场 app id 为 `kpi`，feature 短名 `kpi`。主程序不内置任何 KPI 代码，所有绩效逻辑都跑在独立 Docker 容器中，作为应用插件挂载到 DooTask 界面。版本号随应用市场发布的版本走，不固定。

## 关键属性
- **作者**：DooTask 官方
- **要求**：主程序版本 >= 1.11.0（依赖新版应用窗口和应用令牌）
- **运行形态**：单个 Docker 容器（镜像 `dootask/kpi:<version>`）
- **数据存储**：独立 SQLite 数据库，本地卷 `kpi_data` 挂载到 `/web/db`，不入主库
- **菜单注入**：安装后在「应用中心」注册「绩效考核」入口
- **重启策略**：`unless-stopped`，主机重启容器自动恢复

## 账号与组织（直接用 DooTask 的）
KPI 没有自己的账号，只能从 DooTask 打开，身份凭 DooTask 应用令牌核实：

- KPI 不存员工和部门：被考核人、评分人、邀请人、评论人都是 DooTask 成员，考核部门是 DooTask 部门；没有员工管理、部门管理页，也不用同步
- 姓名、职位、头像、所在部门、负责人、部门管理员都直接读 DooTask，在 DooTask 里改了几分钟内生效
- 考核、邀请、评论上另存当事人姓名和部门名：成员离职、部门删除后，历史考核照样能看、能导出，删掉的部门显示「已删除」
- 从没打开过 KPI 的成员也能被发考核、被邀请评分
- 新装时数据为空；从老版本升级时应用中心先弹出升级说明，升级后模板、规则自动带过来，考核由 HR 在「数据迁移」页迁过来；老版本数据库只读不改，卸载（不删数据）后装回老版本数据都在（见 [[kpi.migration.howto]]）

## 角色
- **HR**：安装插件时在「HR」字段选人（可多选），改了要重启应用；留空时由 DooTask 系统管理员担任
- **部门负责人 / 部门管理员**：按 DooTask 部门设置自动识别，只对自己负责或管理的部门生效，可在「团队」里看这些部门（含下级部门）的考核
- **其他人**：普通员工

## 不支持
- 不能离线安装到不联网的环境（需访问应用市场镜像源）
- 不能在主程序 < 1.11.0 的环境上安装
- 不能脱离 DooTask 单独登录使用

## 相关
- 是什么：[[kpi.concept]]
- 入口在哪：[[kpi.entry.menu-map]]
- 评分机制：[[kpi.scoring.concept]]
