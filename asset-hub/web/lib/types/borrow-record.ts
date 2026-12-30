export type BorrowRecordStatus = "active" | "returned";

export interface BorrowRecord {
  id: string;
  assetId: string;
  borrowOperationId: string;
  borrower?: string | null;
  /** 逾期提醒的接收人（登记借用的用户）及其界面语言 */
  notifyUserId?: string | null;
  notifyLocale?: string | null;
  plannedReturnDate?: string | null;
  status: BorrowRecordStatus;
  returnOperationId?: string | null;
  returnOperationDate?: string | null;
  overdueNotifiedAt?: string | null;
  externalTodoId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OverdueBorrowRecord extends BorrowRecord {
  assetName: string;
  assetOwner: string;
}

