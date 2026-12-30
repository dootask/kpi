export interface AuthUser {
  userid: number
  nickname: string
  email: string
  avatar: string
  isAdmin: boolean
  isEngineer: boolean
  isQuality: boolean
  isManufacturing: boolean
  isCost: boolean
  canViewCost: boolean
  canEditBom: boolean
  roles: Array<string>
}

export interface UomRecord {
  id: string
  code: string
  nameZh: string
  nameEn: string
  category: string
  precision: number
  isBase: boolean
  createdAt: string
}

export interface UomConversion {
  id: string
  fromUomCode: string
  toUomCode: string
  factorNum: number
  factorDen: number
  factorFraction: string
  factoryId: string
  createdAt: string
}

export interface ItemRecord {
  id: string
  itemCode: string
  name: string
  spec: string
  itemType: 'finished' | 'subassembly' | 'component' | 'raw' | 'phantom' | 'optional'
  baseUomCode: string
  unitCostCents: number | null
  currency: string
  costHidden?: boolean
  defaultFactoryId: string
  sourceKey: string
  status: string
  notes: string
  createdBy: number
  createdAt: string
  updatedAt: string
}

export interface BomSummary {
  id: string
  bomHeaderId: string
  scope: string
  productId: string
  productCode: string
  productName: string
  productSpec: string
  factoryId: string
  factoryName: string
  revisionCode: string
  revisionSeq: number
  bomType: 'EBOM' | 'MBOM'
  status: 'draft' | 'reviewing' | 'approved' | 'effective' | 'superseded'
  version: number
  baseQtyNum: number
  baseQtyDen: number
  baseUomCode: string
  effectiveFrom: string
  effectiveTo: string
  changeSummary: string
  sourceRevisionId: string
  lineCount: number
  approvalsDone: number
  approvalsTotal: number
  isReadOnly: boolean
  estimatedCostCents: number | null
  costHidden?: boolean
  submittedBy: number
  submittedAt: string
  effectiveBy: number
  effectiveAt: string
  createdBy: number
  createdAt: string
  updatedAt: string
}

export interface BomLine {
  id: string
  bomRevisionId: string
  parentLineId: string
  lineNo: number
  sortOrder: number
  componentItemId: string
  componentCode: string
  componentName: string
  componentSpec: string
  componentType: string
  componentBaseUom: string
  componentUnitCostCents: number | null
  uomCode: string
  qtyNum: number
  qtyDen: number
  qtyFraction: string
  fixedScrapNum: number
  fixedScrapDen: number
  scrapRateBps: number
  tierScrapJson: string
  roundingMode: 'exact' | 'ceil' | 'round_half_up'
  referenceDesignator: string
  lineKind: 'standard' | 'phantom' | 'optional'
  altGroupCode: string
  isPrimaryAlt: boolean
  altPriority: number
  featureGroup: string
  featureOption: string
  isDefaultOption: boolean
  notes: string
  createdAt: string
  updatedAt: string
}

export interface AltGroup {
  id: string
  bomRevisionId: string
  groupCode: string
  groupName: string
  strategy: string
  notes: string
}

export interface ApprovalRecord {
  id: string
  bomRevisionId: string
  role: 'quality' | 'manufacturing' | 'cost'
  approverUserId: number
  approverName: string
  status: 'pending' | 'approved' | 'rejected'
  comment: string
  decidedAt: string
  createdAt: string
}

export interface EffectivityRecord {
  id: string
  bomHeaderId: string
  bomRevisionId: string
  factoryId: string
  effectiveFrom: string
  effectiveTo: string
  activatedBy: number
  activatedAt: string
  supersededAt: string
  supersededByRevisionId: string
}

export interface AttachmentRecord {
  id: string
  bomRevisionId: string
  filename: string
  ext: string
  mimeType: string
  sizeBytes: number
  sha256: string
  uploadedBy: number
  uploadedByName: string
  createdAt: string
}

export interface BomDetail {
  revision: BomSummary
  lines: Array<BomLine>
  altGroups: Array<AltGroup>
  approvals: Array<ApprovalRecord>
  effectivity: EffectivityRecord | null
  attachments: Array<AttachmentRecord>
  siblingRevisions: Array<BomSummary>
  hasFrozenSnapshot: boolean
}

export interface ValidationIssue {
  code: string
  severity: 'error' | 'warning'
  lineId: string
  lineNo: number
  itemCode: string
  field: string
  messageZh: string
  messageEn: string
  path: string
}

export interface ValidationReport {
  bomRevisionId: string
  valid: boolean
  errorCount: number
  warningCount: number
  issues: Array<ValidationIssue>
  checkedAt: string
  errorCsvUrl?: string
}

export interface ExplosionNode {
  level: number
  lineId: string
  parentItemCode: string
  parentPath: string
  itemId: string
  itemCode: string
  itemName: string
  spec: string
  lineKind: string
  altGroupCode: string
  selectedViaAlt: boolean
  sourceUom: string
  baseUom: string
  conversionFactor: string
  perParentFraction: string
  netQtyNum: number
  netQtyDen: number
  netQtyFraction: string
  netQtyDecimal: string
  scrapQtyFraction: string
  scrapQtyDecimal: string
  grossQtyNum: number
  grossQtyDen: number
  grossQtyFraction: string
  grossQtyDecimal: string
  roundedQtyFraction: string
  roundedQtyDecimal: string
  scrapRateBps: number
  fixedScrapFraction: string
  roundingMode: string
  referenceDesignator: string
  unitCostCents: number | null
  extendedCostCents: number | null
}

export interface ExplosionRollup {
  itemId: string
  itemCode: string
  itemName: string
  spec: string
  baseUom: string
  totalNetFraction: string
  totalNetDecimal: string
  totalScrapFraction: string
  totalScrapDecimal: string
  totalGrossNum: number
  totalGrossDen: number
  totalGrossFraction: string
  totalGrossDecimal: string
  totalRoundedFraction: string
  totalRoundedDecimal: string
  parentSources: Array<string>
  unitCostCents: number | null
  totalCostCents: number | null
}

export interface ExplosionResult {
  bomRevisionId: string
  productCode: string
  productName: string
  revisionCode: string
  factoryId: string
  factoryName: string
  asOfDate: string
  requestedQtyFraction: string
  requestedQtyDecimal: string
  altStrategy: string
  nodes: Array<ExplosionNode>
  rollup: Array<ExplosionRollup>
  totalCostCents: number | null
  costHidden?: boolean
  computedAt: string
}

export interface WorkOrderRef {
  id: string
  orderNo: string
  productId: string
  productCode: string
  productName: string
  factoryId: string
  plannedQty: number
  plannedDate: string
  status: string
  sourceSystem: string
  externalId: string
  externalVersion: string
  notes: string
}

export interface WhereUsedParent {
  bomRevisionId: string
  bomHeaderId: string
  productId: string
  productCode: string
  productName: string
  factoryId: string
  factoryName: string
  revisionCode: string
  status: string
  bomType: string
  level: number
  usageFraction: string
  uomCode: string
  scrapRateBps: number
  lineNo: number
  path: string
  costImpactPerUnitCents: number | null
}

export interface WhereUsedResult {
  item: ItemRecord
  parents: Array<WhereUsedParent>
  parentCount: number
  affectedWorkOrders: Array<WorkOrderRef>
  affectedWorkOrderCount: number
  totalAffectedUnits: number
  costDeltaPct: number
}

export interface BomEvent {
  id: string
  bomRevisionId: string
  bomHeaderId: string
  entityType: string
  entityId: string
  eventType: string
  actorUserId: number
  actorName: string
  payloadJson: string
  createdAt: string
}

export interface OutboxEvent {
  id: string
  topic: string
  aggregateId: string
  payloadJson: string
  status: string
  attempts: number
  lastError: string
  createdAt: string
  updatedAt: string
}

export interface DashboardData {
  totalItems: number
  totalBoms: number
  effectiveBoms: number
  reviewingBoms: number
  draftBoms: number
  approvedBoms: number
  pendingApprovals: number
  pendingOutbox: number
  factories: Array<{ factoryId: string; factoryName: string }>
  recentBoms: Array<BomSummary>
  recentEvents: Array<BomEvent>
}

export interface CsvImportRow {
  rowNo: number
  sourceKey: string
  itemCode: string
  name: string
  spec: string
  itemType: string
  baseUomCode: string
  unitCostCents: number | null
  factoryId: string
  status: string
  error: string
}

export interface CsvPreviewResult {
  committed: boolean
  totalRows: number
  validCount: number
  duplicateCount: number
  errorCount: number
  rows: Array<CsvImportRow>
  errorCsvUrl?: string
}
