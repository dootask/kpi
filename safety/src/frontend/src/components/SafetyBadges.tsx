import { useEffect, useState } from 'react'
import {
  fetchUserProfilesSafe,
  getCachedUserProfile,
  openHostUserCard,
  subscribeUserProfiles,
} from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type {
  IncidentStatus,
  IncidentType,
  InjuryLevel,
  SeverityLevel,
} from '@/lib/types'

const AVATAR_COLORS = [
  '#5E9E48',
  '#2F7AE5',
  '#D97706',
  '#DC6B19',
  '#7C3AED',
  '#0D9488',
]

function hashColor(seed: string): string {
  let h = 0
  for (let i = 0; i < seed.length; i += 1) {
    h = (h * 31 + seed.charCodeAt(i)) | 0
  }
  return AVATAR_COLORS[Math.abs(h) % AVATAR_COLORS.length]
}

export function UserAvatar({
  userid,
  name,
  size = 20,
  clickable = false,
}: {
  userid: number
  name: string
  size?: number
  clickable?: boolean
}) {
  const [, setTick] = useState(0)

  useEffect(() => {
    if (userid > 0) {
      void fetchUserProfilesSafe([userid])
    }
    return subscribeUserProfiles(() => setTick((n) => n + 1))
  }, [userid])

  const cached = userid > 0 ? getCachedUserProfile(userid) : undefined
  const displayName = name || cached?.nickname || (userid > 0 ? `#${userid}` : '?')
  const avatar = cached?.avatar || ''
  const initial = Array.from(displayName.trim())[0] || '?'

  const inner = avatar ? (
    <img
      src={avatar}
      alt={displayName}
      className="h-full w-full rounded-full object-cover"
    />
  ) : (
    <span
      className="flex h-full w-full items-center justify-center rounded-full text-white font-semibold"
      style={{
        backgroundColor: hashColor(displayName || String(userid)),
        fontSize: Math.max(9, Math.round(size * 0.48)),
      }}
    >
      {initial}
    </span>
  )

  if (clickable && userid > 0) {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          void openHostUserCard(userid)
        }}
        className="inline-flex shrink-0 items-center justify-center rounded-full overflow-hidden focus:outline-none"
        style={{ width: size, height: size }}
        title={displayName}
      >
        {inner}
      </button>
    )
  }

  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-full overflow-hidden"
      style={{ width: size, height: size }}
    >
      {inner}
    </span>
  )
}

export function SeverityBadge({ severity }: { severity: SeverityLevel | string }) {
  const { t } = useLocale()
  const map: Record<string, { label: string; cls: string }> = {
    emergency: {
      label: t('紧急', 'Emergency'),
      cls: 'bg-[var(--danger)] text-white',
    },
    critical: {
      label: t('重大', 'Critical'),
      cls: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
    },
    major: {
      label: t('较大', 'Major'),
      cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    },
    moderate: {
      label: t('一般', 'Moderate'),
      cls: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    },
    minor: {
      label: t('轻微', 'Minor'),
      cls: 'bg-[var(--fill)] text-[var(--text-2)]',
    },
  }
  const item = map[severity] ?? map.moderate
  return (
    <span
      className={`inline-flex h-5 shrink-0 items-center rounded-full px-2 text-[11px] font-medium leading-none whitespace-nowrap ${item.cls}`}
    >
      {item.label}
    </span>
  )
}

export function StatusBadge({ status }: { status: IncidentStatus | string }) {
  const { t } = useLocale()
  const map: Record<string, { label: string; cls: string }> = {
    reported: {
      label: t('已上报', 'Reported'),
      cls: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    },
    triaged: {
      label: t('已分级', 'Triaged'),
      cls: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    },
    controlled: {
      label: t('已隔离', 'Controlled'),
      cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    },
    investigating: {
      label: t('调查中', 'Investigating'),
      cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    },
    actions_open: {
      label: t('整改中', 'Actions Open'),
      cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    },
    verifying: {
      label: t('待复核关闭', 'Verifying'),
      cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    },
    closed: {
      label: t('已关闭', 'Closed'),
      cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    },
    reopened: {
      label: t('已重开', 'Reopened'),
      cls: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
    },
  }
  const item = map[status] ?? {
    label: status,
    cls: 'bg-[var(--fill)] text-[var(--text-2)]',
  }
  return (
    <span
      className={`inline-flex h-5 shrink-0 items-center rounded-full px-2 text-[11px] font-medium leading-none whitespace-nowrap ${item.cls}`}
    >
      {item.label}
    </span>
  )
}

export function IncidentTypeBadge({ type }: { type: IncidentType | string }) {
  const { t } = useLocale()
  const labels: Record<string, string> = {
    near_miss: t('未遂事件', 'Near Miss'),
    injury: t('人身伤害', 'Injury'),
    environmental: t('环境事件', 'Environmental'),
    property_damage: t('财产损失', 'Property'),
    equipment_failure: t('设备故障', 'Equipment'),
  }
  return (
    <span className="inline-flex h-5 shrink-0 items-center rounded-full bg-[var(--fill)] px-2 text-[11px] font-medium leading-none text-[var(--text-2)] whitespace-nowrap">
      {labels[type] ?? type}
    </span>
  )
}

export function HierarchyBadge({ type }: { type: string }) {
  const { t } = useLocale()
  const map: Record<string, { label: string; cls: string }> = {
    engineering: {
      label: t('工程控制', 'Engineering'),
      cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    },
    administrative: {
      label: t('管理措施', 'Administrative'),
      cls: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    },
    training: {
      label: t('培训教育', 'Training'),
      cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    },
    ppe: {
      label: t('个人防护 PPE', 'PPE'),
      cls: 'bg-[var(--fill)] text-[var(--text-2)]',
    },
  }
  const item = map[type] ?? map.administrative
  return (
    <span
      className={`inline-flex h-5 shrink-0 items-center rounded-full px-2 text-[11px] font-medium leading-none whitespace-nowrap ${item.cls}`}
    >
      {item.label}
    </span>
  )
}

export function ActionStatusBadge({ status }: { status: string }) {
  const { t } = useLocale()
  const map: Record<string, { label: string; cls: string }> = {
    open: { label: t('待整改', 'Open'), cls: 'bg-[var(--fill)] text-[var(--text-2)]' },
    in_progress: {
      label: t('整改中', 'In Progress'),
      cls: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    },
    pending_verification: {
      label: t('待验证', 'Pending Verify'),
      cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    },
    verified: {
      label: t('验证通过', 'Verified'),
      cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    },
    waived: {
      label: t('已豁免', 'Waived'),
      cls: 'bg-[var(--fill)] text-[var(--text-2)]',
    },
    reopened: {
      label: t('验证失败重开', 'Reopened'),
      cls: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
    },
  }
  const item = map[status] ?? map.open
  return (
    <span
      className={`inline-flex h-5 shrink-0 items-center rounded-full px-2 text-[11px] font-medium leading-none whitespace-nowrap ${item.cls}`}
    >
      {item.label}
    </span>
  )
}

export function injuryLevelLabel(
  level: InjuryLevel | string,
  t: (zh: string, en: string) => string,
): string {
  const map: Record<string, string> = {
    none: t('无伤害', 'None'),
    first_aid: t('现场急救', 'First Aid'),
    medical_treatment: t('医疗处理（可记录）', 'Medical Treatment'),
    restricted_work: t('受限作业（可记录）', 'Restricted Work'),
    lost_time: t('损工伤害（可记录）', 'Lost Time'),
    fatality: t('工亡（可记录）', 'Fatality'),
  }
  return map[level] ?? level
}

export function formatLocalTime(iso: string, tz = 'Asia/Shanghai'): string {
  if (!iso) return '—'
  try {
    const d = new Date(iso)
    if (Number.isNaN(d.getTime())) return iso
    return new Intl.DateTimeFormat('zh-CN', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(d)
  } catch {
    return iso.slice(0, 16).replace('T', ' ')
  }
}
