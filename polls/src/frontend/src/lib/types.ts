export type PollType = 'schedule' | 'single' | 'multiple' | 'ranked'
export type PollStatus = 'open' | 'closed'
export type ResultVisibility = 'always' | 'after_vote' | 'after_close'
export type PublicMode = 'vote' | 'view'
export type ScheduleChoice = 'available' | 'maybe' | 'unavailable'

export interface UserLite {
  userid: number
  nickname: string
  email?: string
  avatar?: string
}

export interface AuthUser extends UserLite {
  isAdmin: boolean
}

export interface PollOption {
  id: string
  label: string
  description: string
  slotDate: string
  startTime: string
  endTime: string
  sortOrder: number
  addedBy?: number
  addedByName?: string
}

export interface VoterDisplay {
  userId: number
  voterType: 'user' | 'guest'
  name: string
  avatar: string
  choice: string
  note: string
  updatedAt: string
}

export interface OptionStat {
  optionId: string
  voteCount: number
  percentage: number
  availableCount: number
  maybeCount: number
  unavailableCount: number
  scheduleScore: number
  isRecommended: boolean
  bordaScore: number
  firstChoiceCount: number
  rankCount: number
  avgRank: number
  rankPosition: number
  voters: Array<VoterDisplay>
}

export interface ParticipantRow {
  voterId: string
  userId: number
  voterType: 'user' | 'guest' | 'anonymous'
  name: string
  avatar: string
  departmentName?: string
  selectedOptionIds: Array<string>
  rankedOptionIds: Array<string>
  scheduleChoices: Record<string, ScheduleChoice>
  note: string
  updatedAt: string
}

export interface DepartmentStatRow {
  department: string
  voterCount: number
  suppressed: boolean
  optionCounts: Record<string, number>
}

export interface ParticipationSummary {
  targetCount: number
  votedTargetCount: number
  pendingTargetCount: number
  completionRate: number
  votedTargetUserIds: Array<number>
  pendingTargetUserIds: Array<number>
}

export interface PollStats {
  totalVoters: number
  resultsVisible: boolean
  resultsHiddenReason: '' | 'after_vote' | 'after_close'
  recommendedOptionIds: Array<string>
  optionStats: Array<OptionStat>
  participants: Array<ParticipantRow>
  departmentBreakdown: Array<DepartmentStatRow>
  participation: ParticipationSummary
}

export interface MyVote {
  id: string
  voterType: 'user' | 'guest'
  voterName: string
  departmentName?: string
  selectedOptionIds: Array<string>
  rankedOptionIds: Array<string>
  scheduleChoices: Record<string, ScheduleChoice>
  note: string
  updatedAt: string
}

export interface PollSummary {
  id: string
  title: string
  description: string
  pollType: PollType
  status: PollStatus
  rawStatus: PollStatus
  isExpired: boolean
  anonymous: boolean
  resultVisibility: ResultVisibility
  allowChangeVote: boolean
  allowAddOption: boolean
  minChoices: number
  maxChoices: number
  deadlineAt: string
  confirmedOptionId: string
  confirmedAt: string
  publicEnabled: boolean
  publicMode: PublicMode
  shareToken: string
  targetUserIds: Array<number>
  createdBy: number
  createdByName: string
  createdByAvatar: string
  createdAt: string
  updatedAt: string
  optionCount: number
  options: Array<PollOption>
  totalVoters: number
  hasVoted: boolean
  canManage: boolean
  recommendedOptionIds: Array<string>
  resultsVisible: boolean
  participation?: ParticipationSummary
}

export interface PollDetail extends PollSummary {
  stats: PollStats
  myVote: MyVote | null
}

export interface PollCounts {
  all: number
  open: number
  mine: number
  participated: number
}

export interface DialogLite {
  id: number
  name: string
  type: string
  people: number
}

export interface OptionDraft {
  id?: string
  label: string
  description?: string
  slotDate?: string
  startTime?: string
  endTime?: string
}

export interface PollPayload {
  title: string
  description?: string
  pollType: PollType
  anonymous: boolean
  resultVisibility: ResultVisibility
  allowChangeVote: boolean
  allowAddOption?: boolean
  minChoices?: number
  maxChoices?: number
  deadlineAt?: string
  publicEnabled?: boolean
  publicMode?: PublicMode
  targetUserIds?: Array<number>
  options: Array<OptionDraft>
}

export interface PollTemplate {
  id: string
  name: string
  description: string
  pollType: PollType
  anonymous: boolean
  resultVisibility: ResultVisibility
  allowChangeVote: boolean
  allowAddOption: boolean
  minChoices: number
  maxChoices: number
  options: Array<OptionDraft>
  builtin: boolean
  createdBy: number
  createdByName: string
  createdAt: string
}
