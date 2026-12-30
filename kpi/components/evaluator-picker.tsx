"use client"

import { useEffect, useState } from "react"
import { selectUsers } from "@dootask/tools"
import { evaluationApi, type EvaluatorCandidate, type KPIEvaluation } from "@/lib/api"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { getErrorMessage } from "@/lib/utils"
import { toast } from "@/lib/dootask"

const NONE = "none"
const OTHER = "other"

interface EvaluatorPickerProps {
  evaluation: KPIEvaluation
  onChanged: (evaluation: KPIEvaluation) => void
}

// HR 改考核的评分人（主管评分完成前）：推荐考核部门往上各级部门的负责人，
// 都不合适时用「选择其他人…」在 DooTask 里挑
export function EvaluatorPicker({ evaluation, onChanged }: EvaluatorPickerProps) {
  const [candidates, setCandidates] = useState<EvaluatorCandidate[]>([])
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    evaluationApi
      .getEvaluatorCandidates(evaluation.id)
      .then(response => setCandidates(response.data || []))
      .catch(error => console.error("获取推荐评分人失败:", error))
  }, [evaluation.id])

  // 当前评分人不在推荐里（之前选的其他人）时也列出来
  const options = candidates.map(({ id, name, note }) => ({ id, name, note }))
  if (evaluation.evaluator_id && !options.some(option => option.id === evaluation.evaluator_id)) {
    options.push({
      id: evaluation.evaluator_id,
      name: evaluation.evaluator?.name || evaluation.evaluator_name,
      note: "当前评分人",
    })
  }

  const pickOther = async () => {
    try {
      const { users } = await selectUsers({ max: 1, title: "选择评分人", disabled: [evaluation.employee_id] })
      return users[0]
    } catch {
      return undefined // 关掉了选择器
    }
  }

  const handleChange = async (value: string) => {
    let evaluatorId: number | null = null
    if (value === OTHER) {
      const userId = await pickOther()
      if (!userId) return
      evaluatorId = userId
    } else if (value !== NONE) {
      evaluatorId = parseInt(value)
    }

    setSaving(true)
    try {
      const response = await evaluationApi.updateEvaluator(evaluation.id, evaluatorId)
      onChanged(response.data)
      toast.success("评分人已修改")
    } catch (error) {
      toast.error(getErrorMessage(error, "修改评分人失败"))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Select value={evaluation.evaluator_id?.toString() ?? NONE} onValueChange={handleChange} disabled={saving}>
      <SelectTrigger className="w-full">
        <SelectValue placeholder="选择评分人" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>暂不指定</SelectItem>
        {options.map(option => (
          <SelectItem key={option.id} value={option.id.toString()}>
            {option.name}
            <span className="text-muted-foreground"> · {option.note}</span>
          </SelectItem>
        ))}
        <SelectItem value={OTHER}>选择其他人…</SelectItem>
      </SelectContent>
    </Select>
  )
}
