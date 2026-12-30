import { formatDateTimeShort } from '@/lib/domain'
import type {
  DocType,
  RequestMode,
  RequestStatus,
  SealRecord,
  SealRequestRecord,
  SealStatus,
  SealType,
  StampMethod,
} from '@/lib/types'

function displayWidth(value: unknown): number {
  const str = value == null ? '' : String(value)
  let w = 0
  for (const ch of str) {
    w += ch.charCodeAt(0) > 255 ? 2 : 1
  }
  return w
}

function autoCols(aoa: Array<Array<unknown>>): Array<{ wch: number }> {
  const colCount = aoa[0]?.length ?? 0
  return Array.from({ length: colCount }, (_, colIdx) => {
    let maxW = 0
    for (const row of aoa) {
      const w = displayWidth(row[colIdx])
      if (w > maxW) maxW = w
    }
    return { wch: Math.min(46, Math.max(10, maxW + 3)) }
  })
}

const MODE_ZH: Record<RequestMode, string> = {
  onsite: '现场用印',
  outing: '印章外带借出',
}

const STATUS_ZH: Record<RequestStatus, string> = {
  pending: '待审批',
  approved: '已批准待盖章',
  stamped: '已盖章待留底',
  checked_out: '已外带借出',
  archived: '已用印归档',
  rejected: '已驳回',
}

const DOC_TYPE_ZH: Record<DocType, string> = {
  contract: '合同协议',
  bidding: '投标文件',
  bank_tax: '银行财税',
  business_license: '工商执照',
  hr_cert: '人事证明',
  other: '其他文件',
}

const STAMP_METHOD_ZH: Record<StampMethod, string> = {
  single: '单页盖章',
  perforation: '骑缝章',
  double_sided: '双面盖章',
  both: '单页+骑缝章',
}

const SEAL_TYPE_ZH: Record<SealType, string> = {
  company_seal: '公章',
  contract_seal: '合同专用章',
  finance_seal: '财务专用章',
  invoice_seal: '发票专用章',
  legal_rep_seal: '法人章',
  hr_seal: '人事章',
  other: '其他印章',
}

const SEAL_STATUS_ZH: Record<SealStatus, string> = {
  in_stock: '在库',
  checked_out: '已外带借出',
  disabled: '已停用/挂失',
}

/**
 * 动态按需加载 SheetJS（xlsx），构造双工作表合规台账 (.xlsx)：
 * - 工作表 1：「合规用印流水台账」
 * - 工作表 2：「印章使用频次与外带汇总」
 */
export async function buildSealsXlsxBase64(
  requests: Array<SealRequestRecord>,
  seals: Array<SealRecord>,
): Promise<string> {
  const XLSX = await import('xlsx')

  const ledgerAoa: Array<Array<string | number>> = [
    [
      '防伪用印编号',
      '申请单号',
      '用印模式',
      '当前状态',
      '所用印章',
      '文件名称',
      '文件类型',
      '对方单位',
      '涉及金额(元)',
      '用印份数',
      '盖章方式',
      '申请人',
      '所属部门',
      '外带地点',
      '同行监督人',
      '预计归还时间',
      '是否外带超期',
      '盖章/借出操作人',
      '盖章/借出时间',
      '归还时间',
      '留底扫描件数',
      '强制留底',
      '归档时间',
      '驳回原因',
    ],
  ]

  for (const r of requests) {
    ledgerAoa.push([
      r.usageNo || '-',
      r.requestNo,
      MODE_ZH[r.mode] ?? r.mode,
      STATUS_ZH[r.status] ?? r.status,
      r.seals.map((s) => `${s.name}(${s.sealCode})`).join('、'),
      r.docTitle,
      DOC_TYPE_ZH[r.docType] ?? r.docType,
      r.counterparty || '-',
      r.amount || 0,
      r.copies,
      STAMP_METHOD_ZH[r.stampMethod] ?? r.stampMethod,
      r.applicantName,
      r.department || '-',
      r.outingLocation || '-',
      r.companionName || '-',
      r.expectedReturnAt ? formatDateTimeShort(r.expectedReturnAt) : '-',
      r.isOverdue ? `已超期 ${r.overdueHours} 小时` : '否',
      r.stampedByName || '-',
      r.stampedAt ? formatDateTimeShort(r.stampedAt) : '-',
      r.returnedAt ? formatDateTimeShort(r.returnedAt) : '-',
      r.proofFileIds.length,
      r.requireProof ? '是' : '否',
      r.archivedAt ? formatDateTimeShort(r.archivedAt) : '-',
      r.rejectReason || '',
    ])
  }

  const summaryAoa: Array<Array<string | number>> = [
    [
      '印章编号',
      '印章名称',
      '印章类别',
      '载体形态',
      '所属主体/公司',
      '保管人',
      '当前状态',
      '允许外带',
      '强制留底扫描件',
      '累计用印次数',
      '累计外带次数',
      '当前外带借用人',
      '预计归还时间',
      '是否超期',
      '存放位置',
    ],
  ]

  for (const s of seals) {
    summaryAoa.push([
      s.sealCode,
      s.name,
      SEAL_TYPE_ZH[s.sealType] ?? s.sealType,
      s.medium === 'electronic' ? '电子印章' : '实体印章',
      s.entityName,
      s.keeperName,
      SEAL_STATUS_ZH[s.status] ?? s.status,
      s.allowOuting ? '允许' : '禁止外带',
      s.requireProof ? '强制留底' : '可选',
      s.usageCount,
      s.outingCount,
      s.currentBorrowerName || '-',
      s.expectedReturnAt ? formatDateTimeShort(s.expectedReturnAt) : '-',
      s.isOverdue ? `已超期 ${s.overdueHours} 小时` : '正常',
      s.location || '-',
    ])
  }

  const wb = XLSX.utils.book_new()

  const wsLedger = XLSX.utils.aoa_to_sheet(ledgerAoa)
  wsLedger['!cols'] = autoCols(ledgerAoa)
  XLSX.utils.book_append_sheet(wb, wsLedger, '合规用印流水台账')

  const wsSummary = XLSX.utils.aoa_to_sheet(summaryAoa)
  wsSummary['!cols'] = autoCols(summaryAoa)
  XLSX.utils.book_append_sheet(wb, wsSummary, '印章使用频次与外带汇总')

  return XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }) as string
}
