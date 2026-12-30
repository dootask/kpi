import type { CostThresholds } from '#/lib/stats'

export interface CostConfig extends CostThresholds {
  companyName: string | null
}
