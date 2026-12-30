// 前端文案字典：按区域拆分多个文件，各文件 key 自带区域前缀（如 'form.title'）避免冲突。
// 此处汇总为单一 DICT 供 lib/i18n.ts 的 t(key) 取词。各区域文件互不重叠，可并行维护。

import { common } from './common'
import { index } from './index-page'
import { payslipForm } from './payslip-form'
import { batch } from './batch'
import { help } from './help'
import { template } from './template'
import { stats } from './stats'
import { backup } from './backup'
import { audit } from './audit'
import { dispute } from './dispute'
import { ack } from './ack'
import { viewpw } from './viewpw'
import { lists } from './lists'

export type DictEntry = { zh: string; en: string }
export type Dict = Record<string, DictEntry>

export const DICT: Dict = {
  ...common,
  ...index,
  ...payslipForm,
  ...batch,
  ...help,
  ...template,
  ...stats,
  ...backup,
  ...audit,
  ...dispute,
  ...ack,
  ...viewpw,
  ...lists,
}
