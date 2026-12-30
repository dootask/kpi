import { useT } from '@/lib/i18n'

type Tone = 'primary' | 'info' | 'warning' | 'danger' | 'neutral'

const TONE_CLASS: Record<Tone, string> = {
  primary: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
  info: 'bg-[var(--info-soft)] text-[var(--info-text)]',
  warning: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
  danger: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
  neutral: 'bg-[var(--fill)] text-[var(--text-2)]',
}

export function StatusPill({
  label,
  tone = 'neutral',
}: {
  label: string
  tone?: Tone
}) {
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium leading-tight ${TONE_CLASS[tone]}`}
    >
      {label}
    </span>
  )
}

export function CountBadge({
  count,
  tone = 'neutral',
}: {
  count: number
  tone?: Tone
}) {
  return (
    <span
      className={`inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-none tabular-nums ${TONE_CLASS[tone]}`}
    >
      <span>{count}</span>
    </span>
  )
}

export function useStatusMeta() {
  const t = useT()

  const requestStatus = (s: string): { label: string; tone: Tone } => {
    switch (s) {
      case 'draft':
        return { label: t('草稿', 'Draft'), tone: 'neutral' }
      case 'clarifying':
        return { label: t('澄清改版', 'Clarifying'), tone: 'warning' }
      case 'approved':
        return { label: t('版次已冻', 'Spec Frozen'), tone: 'info' }
      case 'sampling':
        return { label: t('制样中', 'Sampling'), tone: 'info' }
      case 'customer_review':
        return { label: t('待客户确认', 'Customer Review'), tone: 'warning' }
      case 'confirmed':
        return { label: t('已确认', 'Confirmed'), tone: 'primary' }
      case 'closed':
        return { label: t('已关闭', 'Closed'), tone: 'neutral' }
      case 'cancelled':
        return { label: t('已取消', 'Cancelled'), tone: 'danger' }
      default:
        return { label: s, tone: 'neutral' }
    }
  }

  const specStatus = (s: string): { label: string; tone: Tone } => {
    switch (s) {
      case 'draft':
        return { label: t('草稿', 'Draft'), tone: 'neutral' }
      case 'frozen':
        return { label: t('已冻结', 'Frozen'), tone: 'primary' }
      case 'superseded':
        return { label: t('已替代', 'Superseded'), tone: 'neutral' }
      default:
        return { label: s, tone: 'neutral' }
    }
  }

  const custodyStatus = (s: string): { label: string; tone: Tone } => {
    switch (s) {
      case 'available':
        return { label: t('在库可用', 'Available'), tone: 'primary' }
      case 'reserved':
        return { label: t('在库预留', 'Reserved'), tone: 'info' }
      case 'quarantine':
        return { label: t('隔离待处置', 'Quarantine'), tone: 'danger' }
      case 'sealed':
        return { label: t('已封金样', 'Sealed Golden'), tone: 'primary' }
      case 'on_loan':
        return { label: t('内部在借', 'On Loan'), tone: 'warning' }
      case 'in_transit':
        return { label: t('寄样在途', 'In Transit'), tone: 'info' }
      case 'at_customer':
        return { label: t('客户处', 'At Customer'), tone: 'info' }
      case 'return_in_transit':
        return { label: t('退样在途', 'Return Transit'), tone: 'warning' }
      case 'customer_retained':
        return { label: t('客户留样', 'Retained'), tone: 'neutral' }
      case 'scrapped':
        return { label: t('已报废', 'Scrapped'), tone: 'danger' }
      case 'lost':
        return { label: t('已确认遗失', 'Lost'), tone: 'danger' }
      default:
        return { label: s, tone: 'neutral' }
    }
  }

  const shipmentStatus = (s: string): { label: string; tone: Tone } => {
    switch (s) {
      case 'reserved':
        return { label: t('已预留待发', 'Reserved'), tone: 'neutral' }
      case 'in_transit':
        return { label: t('发运在途', 'In Transit'), tone: 'info' }
      case 'delivered':
        return { label: t('物流妥投（待实收）', 'Delivered'), tone: 'warning' }
      case 'received_by_customer':
        return { label: t('客户已实收', 'Physically Received'), tone: 'primary' }
      case 'lost':
        return { label: t('运输遗失', 'Lost'), tone: 'danger' }
      default:
        return { label: s, tone: 'neutral' }
    }
  }

  const confirmResult = (s: string): { label: string; tone: Tone } => {
    switch (s) {
      case 'accepted':
        return { label: t('无条件接受', 'Accepted'), tone: 'primary' }
      case 'accepted_with_conditions':
        return {
          label: t('有条件接受（不可封金样）', 'Conditional'),
          tone: 'warning',
        }
      case 'rejected':
        return { label: t('拒绝（需改版）', 'Rejected'), tone: 'danger' }
      default:
        return { label: s, tone: 'neutral' }
    }
  }

  return {
    requestStatus,
    specStatus,
    custodyStatus,
    shipmentStatus,
    confirmResult,
  }
}
