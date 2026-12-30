export type ReportDataSource = "assets" | "approvals";

export interface ReportView {
  id: string;
  name: string;
  dataSource: ReportDataSource;
  fields: string[];
  filters?: Record<string, unknown>;
  createdAt: string;
}

export interface CreateReportViewPayload {
  name: string;
  dataSource: ReportDataSource;
  fields: string[];
  filters?: Record<string, unknown>;
}

export interface ReportExecutionResult {
  columns: string[];
  rows: Record<string, unknown>[];
}

export interface DistributionItem {
  label: string;
  count: number;
}

export interface TrendItem {
  date: string;
  count: number;
}

export interface AssetStats {
  total: number;
  inUse: number;
  idle: number;
  maintenance: number;
  retired: number;
  pendingApprovals: number;
}

export interface DashboardOverview {
  stats: AssetStats;
  assetsByStatus: DistributionItem[];
  assetsByCategory: DistributionItem[];
  approvalsByStatus: DistributionItem[];
  approvalsTrend: TrendItem[];
  operationsByType: DistributionItem[];
  operationsTrend: TrendItem[];
  pendingApprovals: number;
}

