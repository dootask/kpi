package handlers

import (
	"fmt"
	"slices"
	"time"

	"github.com/gin-gonic/gin"

	"dootask-kpi-server/models"
)

// 通知事件类型
const (
	// 绩效评估相关事件
	EventEvaluationCreated      = "evaluation_created"
	EventEvaluationUpdated      = "evaluation_updated"
	EventEvaluationDeleted      = "evaluation_deleted"
	EventEvaluationStatusChange = "evaluation_status_changed"

	// 邀请评分相关事件
	EventInvitationCreated      = "invitation_created"
	EventInvitationUpdated      = "invitation_updated"
	EventInvitationDeleted      = "invitation_deleted"
	EventInvitationStatusChange = "invitation_status_changed"

	// 评分更新事件
	EventInvitedScoreUpdated = "invited_score_updated"
	EventSelfScoreUpdated    = "self_score_updated"
	EventManagerScoreUpdated = "manager_score_updated"
	EventHRScoreUpdated      = "hr_score_updated"

	// 异议相关事件
	EventObjectionSubmitted = "objection_submitted" // 员工提交异议
	EventObjectionHandled   = "objection_handled"   // HR处理异议
)

// 页面实时刷新用的通知（SSE）。人名一律用记录上的姓名快照，不再去主程序取。
type NotificationService struct{}

var notificationService = &NotificationService{}

func GetNotificationService() *NotificationService {
	return notificationService
}

// 通知涉及的那份考核（邀请、评分都归到所属考核）
func (n *NotificationService) evaluationOf(data any) (*models.KPIEvaluation, *models.EvaluationInvitation) {
	switch v := data.(type) {
	case *models.KPIEvaluation:
		if v.Template.ID == 0 {
			models.DB.First(&v.Template, v.TemplateID)
		}
		return v, nil
	case *models.EvaluationInvitation:
		models.DB.Preload("Evaluation.Template").First(v, v.ID)
		return &v.Evaluation, v
	case *models.InvitedScore:
		models.DB.Preload("Invitation.Evaluation.Template").First(v, v.ID)
		return &v.Invitation.Evaluation, &v.Invitation
	case *models.KPIScore:
		models.DB.Preload("Evaluation.Template").First(v, v.ID)
		return &v.Evaluation, nil
	}
	return nil, nil
}

// 被考核人、评分人、HR，邀请相关的再加邀请人和被邀请人
func (n *NotificationService) relatedUsers(token string, evaluation *models.KPIEvaluation, invitation *models.EvaluationInvitation) []uint {
	users := []uint{evaluation.EmployeeID}
	if evaluation.EvaluatorID != nil {
		users = append(users, *evaluation.EvaluatorID)
	}
	users = append(users, hrUserList(token)...)
	if invitation != nil {
		users = append(users, invitation.InviterID, invitation.InviteeID)
	}
	slices.Sort(users)
	return slices.Compact(users)
}

// 按收件人身份生成提示文字
func (n *NotificationService) message(userID uint, eventType string, evaluation *models.KPIEvaluation, invitation *models.EvaluationInvitation) string {
	employee := evaluation.EmployeeName
	isEmployee := userID == evaluation.EmployeeID
	isEvaluator := evaluation.EvaluatorID != nil && userID == *evaluation.EvaluatorID

	evaluationText := func(action string) string {
		switch {
		case isEmployee:
			return fmt.Sprintf("您的绩效评估%s：%s", action, evaluation.Template.Name)
		case isEvaluator:
			return fmt.Sprintf("您评分的员工 %s 的绩效评估%s", employee, action)
		default:
			return fmt.Sprintf("员工 %s 的绩效评估%s", employee, action)
		}
	}

	switch eventType {
	case EventEvaluationCreated:
		return evaluationText("已创建")
	case EventEvaluationUpdated, EventSelfScoreUpdated, EventManagerScoreUpdated, EventHRScoreUpdated:
		return evaluationText("已更新")
	case EventEvaluationDeleted:
		return evaluationText("已删除")
	case EventEvaluationStatusChange:
		return evaluationText("状态已更新为：" + getStatusText(evaluation.Status))
	case EventObjectionSubmitted:
		return fmt.Sprintf("员工 %s 对绩效评估提出了异议", employee)
	case EventObjectionHandled:
		return evaluationText("异议已处理")
	}

	if invitation == nil {
		return "系统通知"
	}
	invitee := invitation.InviteeName
	isInvitee := userID == invitation.InviteeID
	switch eventType {
	case EventInvitationCreated:
		switch {
		case isInvitee:
			return fmt.Sprintf("您收到了 %s 的绩效评分邀请", employee)
		case isEmployee:
			return fmt.Sprintf("%s 已被邀请为您评分", invitee)
		default:
			return fmt.Sprintf("%s 已被邀请为员工 %s 评分", invitee, employee)
		}
	case EventInvitedScoreUpdated:
		switch {
		case isInvitee:
			return fmt.Sprintf("您已更新对 %s 的评分", employee)
		case isEmployee:
			return fmt.Sprintf("%s 已更新对您的评分", invitee)
		default:
			return fmt.Sprintf("%s 已更新对员工 %s 的评分", invitee, employee)
		}
	}

	status := "状态已更新为：" + getInvitationStatusText(invitation.Status)
	if eventType == EventInvitationDeleted {
		status = "已删除"
	}
	switch {
	case isInvitee:
		return fmt.Sprintf("您对 %s 的评分邀请%s", employee, status)
	case isEmployee:
		return fmt.Sprintf("%s 对您的评分邀请%s", invitee, status)
	default:
		return fmt.Sprintf("%s 对员工 %s 的评分邀请%s", invitee, employee, status)
	}
}

// SendNotification 通知相关的人刷新页面（不通知操作者自己）
func (n *NotificationService) SendNotification(c *gin.Context, eventType string, data any) {
	evaluation, invitation := n.evaluationOf(data)
	if evaluation == nil || evaluation.ID == 0 {
		return
	}
	operator := currentIdentity(c)
	now := time.Now().Format(time.RFC3339)

	token := c.GetString("dootask_token")
	related := n.relatedUsers(token, evaluation, invitation)

	// 同步所有相关人（包含操作者自身，因为完成自评/审批/回复邀请会减少操作者自己的待办角标）
	syncKPIBadgesAsync(token, append(related, operator.ID), map[uint]bool{
		operator.ID: isHRUser(c),
	})

	for _, userID := range related {
		if userID == operator.ID {
			continue
		}
		sseManager.SendToUser(userID, SSEMessage{
			Type: eventType,
			Data: SSEEventData{
				ID:           n.dataID(data),
				EmployeeID:   evaluation.EmployeeID,
				OperatorID:   operator.ID,
				OperatorName: operator.Name,
				Message:      n.message(userID, eventType, evaluation, invitation),
				Timestamp:    now,
				Payload:      data,
			},
			Timestamp: now,
			ID:        fmt.Sprintf("%s-%d", eventType, time.Now().UnixNano()),
		})
	}
}

func (n *NotificationService) dataID(data any) uint {
	switch v := data.(type) {
	case *models.KPIEvaluation:
		return v.ID
	case *models.EvaluationInvitation:
		return v.ID
	case *models.InvitedScore:
		return v.ID
	case *models.KPIScore:
		return v.ID
	}
	return 0
}
