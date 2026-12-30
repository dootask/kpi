---
id: classes-howto-first-class-import
locale: zh
feature: class-enrollment
related_tools:
  - createTeachingClassDraft
  - listTeachingClasses
  - listTeachingResources
last_verified: "2026-12-29"
---

# 快速建班、入班容量校验与期初数据导入

## 角色前提
- 建班草稿（`createTeachingClassDraft`）：教务主管、排课员或受权助手（草稿态需人复核启用）。
- 建档学员、入班、转班与期初课时导入：仅限授权教务人员在界面中复核提交。

## 操作步骤
1. 调用 `listTeachingResources` 核对校区、教室容量、教师资质与课程标准分钟数（如上海琴房 A 容量 4 人，钢琴基础课标准 45 分钟）。
2. 调用 `createTeachingClassDraft` 创建班级草稿，输入示例：`{"code":"CL-P01","name":"少儿钢琴基础 A 班","course_id":"crs_piano_45","campus_id":"cmp_sh","default_room_id":"rm_sh_a","default_teacher_id":"tch_qinyu","capacity":4}`。
3. 教务员在界面录入或通过 CSV 预检导入学员档案、监护人授权范围与期初课时余额，确认无错误行后提交。
4. 为学员办理入班，系统自动校验班级容量上限及教室容量，第 5 人入 4 人班将被服务端直接拒绝。

## 预期结果
- 班级与学员建档成功，所有写入记录写入不可变审计日志。
- 监护人联系方式仅对显式授权角色明文可见，系统管理员默认也遵循脱敏隔离。

## 失败恢复
- 若 CSV 存在坏行或重复来源键，批次不会留下半张正式单据；修正错误行后使用新幂等键重新预检提交。

## 禁止行为与脱敏反例
- **禁止**绕过独立复核直接将导入余额作为收款凭证。
- **反例**：导入示例中的“林小禾 / 监护人 138****1001”均为虚构脱敏数据，切勿导入真实未成年人未脱敏隐私到测试环境。
