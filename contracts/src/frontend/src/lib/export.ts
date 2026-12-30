import type {
  Contract,
  ContractCategory,
  ContractDirection,
  ContractStatus,
  InvoiceStatus,
  PaymentPlanEffectiveStatus,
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
    return { wch: Math.min(48, Math.max(10, maxW + 3)) }
  })
}

const DIR_LABEL: Record<ContractDirection, string> = {
  receivable: '收款合同',
  payable: '付款合同',
  framework: '无金额协议',
}

const CAT_LABEL: Record<ContractCategory, string> = {
  sales: '销售交付',
  maintenance: '年度运维',
  cloud_saas: '云与软件订阅',
  procurement: '采购外包',
  lease_admin: '房租行政',
  nda: 'NDA 协议',
}

const STATUS_LABEL: Record<ContractStatus, string> = {
  draft: '草稿',
  active: '履约中',
  completed: '已完成',
  terminated: '已终止',
}

const PLAN_STATUS_LABEL: Record<PaymentPlanEffectiveStatus, string> = {
  pending: '待收付',
  paid: '已完成',
  overdue: '已逾期',
}

const INVOICE_LABEL: Record<InvoiceStatus, string> = {
  unbilled: '未开票',
  billed: '已开票',
  not_required: '无需开票',
}

/**
 * 使用 SheetJS（xlsx）在前端构造双工作表真 Excel（.xlsx）并返回 Base64：
 * - 工作表 1「合同台账」
 * - 工作表 2「收付款计划」
 * 自动按中英文字符宽度计算 !cols 列宽。
 */
export async function buildContractsXlsxBase64(
  contracts: Array<Contract>,
): Promise<string> {
  const XLSX = await import('xlsx')
  const contractAoa: Array<Array<string | number>> = [
    [
      '合同编号',
      '合同名称',
      '方向',
      '分类',
      '相对方',
      '签约主体',
      '币种',
      '含税总额',
      '已收付金额',
      '待收付金额',
      '履约进度',
      '签订日',
      '生效日',
      '到期日',
      '状态',
      '自动续约',
      '负责人',
      '关联项目',
    ],
  ]

  const planAoa: Array<Array<string | number>> = [
    [
      '合同编号',
      '合同名称',
      '期数/说明',
      '方向',
      '计划金额',
      '实收付金额',
      '计划日期',
      '实收付日期',
      '状态',
      '开票状态',
      '发票/回单号',
    ],
  ]

  for (const c of contracts) {
    const derivedStatus =
      c.status === 'active' && (c.metrics.hasOverduePlan || c.metrics.isExpired)
        ? '已逾期'
        : c.status === 'active' && c.metrics.isExpiringSoon
          ? '即将到期'
          : (STATUS_LABEL[c.status] ?? c.status)

    contractAoa.push([
      c.contractNo,
      c.title,
      DIR_LABEL[c.direction] ?? c.direction,
      CAT_LABEL[c.category] ?? c.category,
      c.counterpartyName,
      c.ourEntity,
      c.currency,
      c.totalAmount,
      c.metrics.paidAmount,
      c.metrics.unpaidAmount,
      `${c.metrics.progressPercent}%`,
      c.signDate,
      c.startDate,
      c.endDate ?? '长期有效',
      derivedStatus,
      c.autoRenew ? '是' : '否',
      c.ownerName,
      c.projectName,
    ])

    for (const p of c.plans ?? []) {
      planAoa.push([
        c.contractNo,
        c.title,
        p.stageName,
        DIR_LABEL[c.direction] ?? c.direction,
        p.plannedAmount,
        p.actualAmount !== null ? p.actualAmount : '',
        p.plannedDate,
        p.actualDate ?? '',
        PLAN_STATUS_LABEL[p.effectiveStatus] ?? p.effectiveStatus,
        INVOICE_LABEL[p.invoiceStatus] ?? p.invoiceStatus,
        p.invoiceNo,
      ])
    }
  }

  const wb = XLSX.utils.book_new()

  const wsContracts = XLSX.utils.aoa_to_sheet(contractAoa)
  wsContracts['!cols'] = autoCols(contractAoa)
  XLSX.utils.book_append_sheet(wb, wsContracts, '合同台账')

  const wsPlans = XLSX.utils.aoa_to_sheet(planAoa)
  wsPlans['!cols'] = autoCols(planAoa)
  XLSX.utils.book_append_sheet(wb, wsPlans, '收付款计划')

  return XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }) as string
}
