import { createFileRoute } from '@tanstack/react-router'
import { AdminGate } from '#/components/admin/admin-gate.tsx'
import { OptionManager } from '#/components/admin/option-manager.tsx'

export const Route = createFileRoute('/admin/opportunity-stage')({
  component: OpportunityStagePage,
})

function OpportunityStagePage() {
  return (
    <AdminGate>
      <OptionManager
        category="opportunity_stage"
        title="商机阶段"
        description="商机列表筛选与详情里可选的阶段选项"
      />
    </AdminGate>
  )
}
