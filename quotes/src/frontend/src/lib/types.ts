export type QuoteDocType = 'quote' | 'statement'
export type QuoteStatus =
  | 'draft'
  | 'sent'
  | 'confirmed'
  | 'revision_requested'
  | 'expired'
  | 'void'
export type CurrencyCode = 'CNY' | 'USD' | 'EUR' | 'HKD'
export type DiscountType = 'none' | 'percent' | 'amount'
export type CatalogCategory =
  | 'software'
  | 'service'
  | 'hardware'
  | 'support'
  | 'other'

export interface UserLite {
  userid: number
  nickname: string
  email?: string
  avatar?: string
}

export interface DooTaskProjectLite {
  id: number
  name: string
  desc?: string
}

export interface CompanySettings {
  companyName: string
  bankInfo: string
  defaultTerms: string
  defaultCurrency: CurrencyCode
  defaultTaxRate: number
}

export interface MeResponse {
  user: UserLite & { isAdmin: boolean }
  isAdmin: boolean
  settings: CompanySettings
  badgeCount: number
  version: string
}

export interface CatalogItem {
  id: string
  code: string
  name: string
  spec: string
  category: CatalogCategory
  unit: string
  unitPrice: number
  costPrice: number
  taxRate: number
  currency: CurrencyCode
  active: boolean
  grossMargin: number
  createdBy: number
  createdAt: number
  updatedAt: number
}

export interface CatalogItemInput {
  code: string
  name: string
  spec: string
  category: CatalogCategory
  unit: string
  unitPrice: number
  costPrice: number
  taxRate: number
  currency: CurrencyCode
  active: boolean
}

export interface QuoteItemInput {
  catalogItemId?: string
  code: string
  name: string
  spec: string
  unit: string
  quantity: number
  unitPrice: number
  costPrice: number
  discountPercent: number
  taxRate: number
}

export interface QuoteItem {
  id: string
  quoteId?: string
  sortOrder: number
  catalogItemId?: string
  code: string
  name: string
  spec: string
  unit: string
  quantity: number
  unitPrice: number
  costPrice?: number
  discountPercent: number
  taxRate: number
  lineSubtotal: number
  lineTax: number
  lineTotal: number
  lineCost?: number
}

export interface QuoteEvent {
  id: string
  quoteId: string
  eventType: string
  actorName: string
  actorUserid: number
  summary: string
  createdAt: number
}

export interface QuoteRevisionSummary {
  id: string
  quoteNo: string
  version: number
  isLatest: boolean
  status: QuoteStatus
  grandTotal: number
  subtotalExclTax: number
  grossMargin: number
  currency: CurrencyCode
  createdAt: number
  updatedAt: number
}

export interface Quote {
  id: string
  groupId: string
  quoteNo: string
  version: number
  isLatest: boolean
  docType: QuoteDocType
  title: string
  status: QuoteStatus
  customerName: string
  customerContact: string
  customerEmail: string
  customerPhone: string
  customerAddress: string
  currency: CurrencyCode
  discountType: DiscountType
  discountValue: number
  subtotalExclTax: number
  discountTotal: number
  taxTotal: number
  grandTotal: number
  costTotal: number
  grossProfit: number
  grossMargin: number
  issueDate: string
  validUntil: string
  billingPeriod: string
  companyName: string
  bankInfo: string
  terms: string
  notes: string
  internalNotes: string
  ownerUserid: number
  ownerName: string
  ownerAvatar: string
  ccUserIds: Array<number>
  projectId: number
  shareToken: string
  hasPasscode: boolean
  sharePasscode: string
  shareExpiresAt: number
  viewCount: number
  lastViewedAt: number
  confirmedByName: string
  confirmedByContact: string
  confirmedRemark: string
  signatureData: string
  signatureMode: '' | 'handwritten' | 'stamp'
  confirmedAt: number
  contentSha256: string
  revisionComment: string
  revisionRequestedBy: string
  revisionRequestedAt: number
  createdBy: number
  createdAt: number
  updatedAt: number
  items: Array<QuoteItem>
  events: Array<QuoteEvent>
  revisions: Array<QuoteRevisionSummary>
}

export interface PublicQuote {
  quoteNo: string
  version: number
  docType: QuoteDocType
  title: string
  status: QuoteStatus
  isExpired: boolean
  customerName: string
  customerContact: string
  customerEmail: string
  customerPhone: string
  customerAddress: string
  currency: CurrencyCode
  discountType: DiscountType
  discountValue: number
  subtotalExclTax: number
  discountTotal: number
  taxTotal: number
  grandTotal: number
  issueDate: string
  validUntil: string
  billingPeriod: string
  companyName: string
  bankInfo: string
  terms: string
  notes: string
  ownerName: string
  shareExpiresAt: number
  confirmedByName: string
  confirmedByContact: string
  confirmedRemark: string
  signatureData: string
  signatureMode: '' | 'handwritten' | 'stamp'
  confirmedAt: number
  contentSha256: string
  revisionComment: string
  revisionRequestedBy: string
  revisionRequestedAt: number
  items: Array<QuoteItem>
}

export interface PublicQuoteResponse {
  requiresPasscode: boolean
  invalidPasscode?: boolean
  quoteNo?: string
  docType?: QuoteDocType
  title?: string
  companyName?: string
  status?: QuoteStatus
  quote?: PublicQuote
}

export interface SaveQuoteInput {
  docType: QuoteDocType
  title: string
  customerName: string
  customerContact: string
  customerEmail: string
  customerPhone: string
  customerAddress: string
  currency: CurrencyCode
  discountType: DiscountType
  discountValue: number
  issueDate: string
  validUntil: string
  billingPeriod: string
  companyName: string
  bankInfo: string
  terms: string
  notes: string
  internalNotes: string
  ownerUserid?: number
  ownerName?: string
  ownerAvatar?: string
  ccUserIds: Array<number>
  projectId: number
  sendNow?: boolean
  sharePasscode?: string
  shareExpiresAt?: number
  items: Array<QuoteItemInput>
}

export interface DashboardKpi {
  pendingConfirmCount: number
  pendingConfirmAmount: number
  confirmedCount: number
  confirmedAmount: number
  conversionRate: number
  statementCount: number
  statementAmount: number
  avgGrossMargin: number
  revisionRequestedCount: number
  totalQuotes: number
}
