package handlers

import (
	"slices"

	"dootask-kpi-server/models"

	"github.com/gin-gonic/gin"
)

// isHRUser 当前用户是否为 HR（含未配置 KPI_HR_USER_IDS 时的系统管理员）
func isHRUser(c *gin.Context) bool {
	return c.GetString("user_role") == "hr"
}

// isEvaluationOwner 当前用户是否为该评估的被考核员工本人
func isEvaluationOwner(c *gin.Context, eval *models.KPIEvaluation) bool {
	return eval != nil && eval.EmployeeID > 0 && eval.EmployeeID == c.GetUint("user_id")
}

// isEvaluationEvaluator 当前用户是否为该评估指定的评分人
func isEvaluationEvaluator(c *gin.Context, eval *models.KPIEvaluation) bool {
	return eval != nil && eval.EvaluatorID != nil && *eval.EvaluatorID == c.GetUint("user_id")
}

// isActiveEvaluationInvitee 当前用户是否为该评估下有效受邀评分人（待接受/已接受/已完成）
func isActiveEvaluationInvitee(c *gin.Context, evaluationID uint) bool {
	userID := c.GetUint("user_id")
	if userID == 0 || evaluationID == 0 {
		return false
	}
	var count int64
	err := models.DB.Model(&models.EvaluationInvitation{}).
		Where("evaluation_id = ? AND invitee_id = ? AND status IN ?", evaluationID, userID, []string{"pending", "accepted", "completed"}).
		Count(&count).Error
	return err == nil && count > 0
}

// isEvaluationTeamManager 当前用户是否为该评估所属部门（含上级）的负责人或管理员
func isEvaluationTeamManager(c *gin.Context, eval *models.KPIEvaluation) bool {
	if eval == nil || eval.DepartmentID == 0 || c.GetString("user_role") != "manager" {
		return false
	}
	if _, exists := c.Get("identity"); !exists {
		return false
	}
	return slices.Contains(teamDepartmentIDs(c), eval.DepartmentID)
}

// canViewEvaluation 评估对象级读取权限校验：
// 允许 HR、被考核员工本人、指定评分人、有效受邀评分人、以及该评估所属部门的团队主管/管理员
func canViewEvaluation(c *gin.Context, eval *models.KPIEvaluation) bool {
	if eval == nil {
		return false
	}
	if isHRUser(c) || isEvaluationOwner(c, eval) || isEvaluationEvaluator(c, eval) {
		return true
	}
	if isActiveEvaluationInvitee(c, eval.ID) {
		return true
	}
	return isEvaluationTeamManager(c, eval)
}
