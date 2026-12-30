package handlers

import (
	"errors"
	"fmt"
	"math"
	"net/http"
	"slices"
	"strconv"
	"strings"

	"dootask-kpi-server/models"
	"dootask-kpi-server/utils"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

// KPI项目管理

// 创建KPI项目
func CreateItem(c *gin.Context) {
	var item models.KPIItem

	if err := c.ShouldBindJSON(&item); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"error":   "请求参数错误",
			"message": err.Error(),
		})
		return
	}

	result := models.DB.Create(&item)
	if result.Error != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"error":   "创建KPI项目失败",
			"message": result.Error.Error(),
		})
		return
	}

	c.JSON(http.StatusCreated, gin.H{
		"message": "KPI项目创建成功",
		"data":    item,
	})
}

// 获取KPI项目
func GetItem(c *gin.Context) {
	id := c.Param("id")
	itemId, err := strconv.ParseUint(id, 10, 32)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"error": "无效的项目ID",
		})
		return
	}

	var item models.KPIItem
	result := models.DB.Preload("Template").First(&item, itemId)
	if result.Error != nil {
		c.JSON(http.StatusNotFound, gin.H{
			"error": "KPI项目不存在",
		})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"data": item,
	})
}

// 更新KPI项目
func UpdateItem(c *gin.Context) {
	id := c.Param("id")
	itemId, err := strconv.ParseUint(id, 10, 32)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"error": "无效的项目ID",
		})
		return
	}

	var item models.KPIItem
	result := models.DB.First(&item, itemId)
	if result.Error != nil {
		c.JSON(http.StatusNotFound, gin.H{
			"error": "KPI项目不存在",
		})
		return
	}

	var updateData models.KPIItem
	if err := c.ShouldBindJSON(&updateData); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"error":   "请求参数错误",
			"message": err.Error(),
		})
		return
	}

	result = models.DB.Model(&item).Updates(updateData)
	if result.Error != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"error":   "更新KPI项目失败",
			"message": result.Error.Error(),
		})
		return
	}

	if updateData.MaxScore == 0 {
		result = models.DB.Model(&item).Update("max_score", 0)
		if result.Error != nil {
			c.JSON(http.StatusInternalServerError, gin.H{
				"error":   "更新MaxScore失败",
				"message": result.Error.Error(),
			})
			return
		}
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "KPI项目更新成功",
		"data":    item,
	})
}

// 删除KPI项目
func DeleteItem(c *gin.Context) {
	id := c.Param("id")
	itemId, err := strconv.ParseUint(id, 10, 32)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"error": "无效的项目ID",
		})
		return
	}

	result := models.DB.Delete(&models.KPIItem{}, itemId)
	if result.Error != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"error":   "删除KPI项目失败",
			"message": result.Error.Error(),
		})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "KPI项目删除成功",
	})
}

// KPI评估管理

// 考核列表的可见范围（view）：
// my 自己的考核；team 自己担任负责人或管理员的部门（含下级）的考核，加上自己是评分人的；all 全部（仅HR）
func evaluationViewScope(c *gin.Context) (func(*gorm.DB) *gorm.DB, bool) {
	userID := c.GetUint("user_id")
	view := c.Query("view")
	if view == "" {
		view = "my"
	}
	switch view {
	case "all":
		if c.GetString("user_role") != "hr" {
			return nil, false
		}
		return func(q *gorm.DB) *gorm.DB { return q }, true
	case "team":
		team := teamDepartmentIDs(c)
		return func(q *gorm.DB) *gorm.DB {
			if len(team) == 0 {
				return q.Where("kpi_evaluations.evaluator_id = ?", userID)
			}
			return q.Where("(kpi_evaluations.department_id IN ? OR kpi_evaluations.evaluator_id = ?)", team, userID)
		}, true
	case "my":
		return func(q *gorm.DB) *gorm.DB { return q.Where("kpi_evaluations.employee_id = ?", userID) }, true
	}
	return nil, false
}

// 获取考核列表
// 参数：view（my / team / all）、status、employee_id、department_id、period、year、month、quarter、page、pageSize
func GetEvaluations(c *gin.Context) {
	scope, ok := evaluationViewScope(c)
	if !ok {
		c.JSON(http.StatusForbidden, gin.H{"error": "权限不足"})
		return
	}

	page, _ := strconv.Atoi(c.DefaultQuery("page", "1"))
	pageSize, _ := strconv.Atoi(c.DefaultQuery("pageSize", "10"))
	if page < 1 {
		page = 1
	}
	if pageSize < 1 || pageSize > 1000 {
		pageSize = 10
	}
	status := c.Query("status")

	// 范围和筛选（不含 status，统计卡片也用）
	filter := func(q *gorm.DB) *gorm.DB {
		q = scope(q)
		for _, field := range []string{"employee_id", "department_id", "period", "year", "month", "quarter"} {
			if value := c.Query(field); value != "" {
				q = q.Where("kpi_evaluations."+field+" = ?", value)
			}
		}
		return q
	}
	buildStatsQuery := func() *gorm.DB {
		return filter(models.DB.Model(&models.KPIEvaluation{}))
	}

	var statsTotal, statsPending, statsCompleted int64
	var avgResult struct {
		AvgScore float64
	}
	statsErrors := []error{
		buildStatsQuery().Count(&statsTotal).Error,
		buildStatsQuery().Where("kpi_evaluations.status IN ?", []string{"pending", "self_evaluated", "manager_evaluated", "pending_confirm"}).Count(&statsPending).Error,
		buildStatsQuery().Where("kpi_evaluations.status = ?", "completed").Count(&statsCompleted).Error,
		buildStatsQuery().Where("kpi_evaluations.total_score > 0").Select("COALESCE(AVG(kpi_evaluations.total_score), 0) as avg_score").Scan(&avgResult).Error,
	}
	for _, err := range statsErrors {
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "获取统计数据失败", "message": err.Error()})
			return
		}
	}

	listFilter := func(q *gorm.DB) *gorm.DB {
		q = filter(q)
		if status != "" {
			q = q.Where("kpi_evaluations.status = ?", status)
		}
		return q
	}

	var total int64
	if err := listFilter(models.DB.Model(&models.KPIEvaluation{})).Count(&total).Error; err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "获取评估总数失败", "message": err.Error()})
		return
	}

	var evaluations []models.KPIEvaluation
	result := listFilter(models.DB.Model(&models.KPIEvaluation{})).
		Preload("Template").Preload("Scores").
		Offset((page - 1) * pageSize).Limit(pageSize).Order("created_at DESC").
		Find(&evaluations)
	if result.Error != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "获取评估列表失败", "message": result.Error.Error()})
		return
	}
	fillEvaluations(c.GetString("dootask_token"), evaluations)

	totalPages := int((total + int64(pageSize) - 1) / int64(pageSize))
	c.JSON(http.StatusOK, gin.H{
		"data":       evaluations,
		"total":      total,
		"page":       page,
		"pageSize":   pageSize,
		"totalPages": totalPages,
		"hasNext":    page < totalPages,
		"hasPrev":    page > 1,
		"stats": gin.H{
			"total":     statsTotal,
			"pending":   statsPending,
			"completed": statsCompleted,
			"avgScore":  avgResult.AvgScore,
		},
	})
}

// 发起考核请求（employee_id 是 DooTask 用户 ID）
type createEvaluationRequest struct {
	EmployeeID   uint   `json:"employee_id" binding:"required"`
	DepartmentID uint   `json:"department_id"` // 员工只在一个部门时可不传
	TemplateID   uint   `json:"template_id" binding:"required"`
	Period       string `json:"period" binding:"required"`
	Year         int    `json:"year" binding:"required"`
	Month        *int   `json:"month"`
	Quarter      *int   `json:"quarter"`
}

// 创建评估：定下考核部门和评分人
func CreateEvaluation(c *gin.Context) {
	var req createEvaluationRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "请求参数错误", "message": err.Error()})
		return
	}
	token := c.GetString("dootask_token")

	employee, ok := lookupUser(token, req.EmployeeID)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "成员不存在"})
		return
	}
	if !employee.IsActive {
		c.JSON(http.StatusBadRequest, gin.H{"error": "该成员已离职"})
		return
	}
	tree, err := loadDepartments(token)
	if err != nil {
		c.JSON(http.StatusBadGateway, gin.H{"error": "读取部门失败", "message": err.Error()})
		return
	}

	// 考核部门：只在一个部门的自动带上，多个部门的必须指定
	departmentID := req.DepartmentID
	if departmentID == 0 {
		switch len(employee.DepartmentIDs) {
		case 0:
			c.JSON(http.StatusBadRequest, gin.H{"error": "该成员未加入任何部门，不能发起考核"})
			return
		case 1:
			departmentID = employee.DepartmentIDs[0]
		default:
			c.JSON(http.StatusBadRequest, gin.H{"error": "该成员在多个部门，请选择考核部门"})
			return
		}
	} else if !slices.Contains(employee.DepartmentIDs, departmentID) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "该成员不在所选部门"})
		return
	}
	department, ok := tree.byID[departmentID]
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "部门不存在"})
		return
	}

	// 经理只能给自己团队范围内的部门发起
	if c.GetString("user_role") != "hr" && !slices.Contains(teamDepartmentIDs(c), departmentID) {
		c.JSON(http.StatusForbidden, gin.H{"error": "只能给自己负责的部门发起考核"})
		return
	}

	var duplicate int64
	models.DB.Model(&models.KPIEvaluation{}).
		Where("employee_id = ? AND department_id = ? AND template_id = ? AND period = ? AND year = ?", req.EmployeeID, departmentID, req.TemplateID, req.Period, req.Year).
		Where("COALESCE(month, 0) = ? AND COALESCE(quarter, 0) = ?", derefInt(req.Month), derefInt(req.Quarter)).
		Count(&duplicate)
	if duplicate > 0 {
		c.JSON(http.StatusConflict, gin.H{"error": "该成员在这个部门、这个周期已有同一模板的考核"})
		return
	}

	evaluation := models.KPIEvaluation{
		EmployeeID:     employee.ID,
		EmployeeName:   employee.Name,
		DepartmentID:   departmentID,
		DepartmentName: department.Name,
		TemplateID:     req.TemplateID,
		Period:         req.Period,
		Year:           req.Year,
		Month:          req.Month,
		Quarter:        req.Quarter,
	}
	// 评分人：考核部门的负责人；被考核人自己是负责人时往上找
	if owners := tree.ownerChain(departmentID, employee.ID); len(owners) > 0 {
		if evaluator, ok := lookupUser(token, owners[0].OwnerUserID); ok {
			evaluation.EvaluatorID = &evaluator.ID
			evaluation.EvaluatorName = evaluator.Name
		}
	}

	err = models.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Create(&evaluation).Error; err != nil {
			return err
		}
		var items []models.KPIItem
		tx.Where("template_id = ?", evaluation.TemplateID).Find(&items)
		for _, item := range items {
			if err := tx.Create(&models.KPIScore{EvaluationID: evaluation.ID, ItemID: item.ID}).Error; err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "创建评估失败", "message": err.Error()})
		return
	}

	models.DB.Preload("Template").Preload("Scores").First(&evaluation, evaluation.ID)
	fillEvaluation(token, &evaluation)

	// 发送 DooTask 机器人通知：创建考核 -> 员工待自评
	periodValue := utils.GetPeriodValue(evaluation.Period, evaluation.Year, evaluation.Month, evaluation.Quarter)
	message := fmt.Sprintf(
		"**你有一条新的绩效考核**\n- 考核模板：%s\n- 考核周期：%s\n- 被评估员工：%s\n\n> %s",
		evaluation.Template.Name,
		periodValue,
		evaluation.EmployeeName,
		utils.BuildKPICard(evaluation.ID),
	)
	bot := dooTaskClient(c)
	_ = bot.SendBotMessage(evaluation.EmployeeID, message)

	GetNotificationService().SendNotification(c, EventEvaluationCreated, &evaluation)

	c.JSON(http.StatusCreated, gin.H{
		"message": "评估创建成功",
		"data":    evaluation,
	})
}

func derefInt(v *int) int {
	if v == nil {
		return 0
	}
	return *v
}

// 机器人通知以当前操作人的应用令牌发出
func dooTaskClient(c *gin.Context) utils.DooTaskClient {
	return utils.NewDooTaskClient(c.GetString("dootask_token"))
}

// 改评分人请求：evaluator_id 是 DooTask 用户 ID，为空表示暂不指定
type updateEvaluatorRequest struct {
	EvaluatorID *uint `json:"evaluator_id"`
}

// HR 修改考核的评分人（DooTask 换了负责人、或交给部门管理员评）
func UpdateEvaluationEvaluator(c *gin.Context) {
	var req updateEvaluatorRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "请求参数错误", "message": err.Error()})
		return
	}
	token := c.GetString("dootask_token")

	var evaluation models.KPIEvaluation
	if err := models.DB.First(&evaluation, c.Param("id")).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "评估不存在"})
		return
	}
	if evaluation.Status != "pending" && evaluation.Status != "self_evaluated" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "主管评分已完成，不能再改评分人"})
		return
	}
	updates := map[string]any{"evaluator_id": nil, "evaluator_name": ""}
	if req.EvaluatorID != nil {
		evaluator, ok := lookupUser(token, *req.EvaluatorID)
		if !ok || !evaluator.IsActive {
			c.JSON(http.StatusBadRequest, gin.H{"error": "评分人不存在或已离职"})
			return
		}
		if evaluator.ID == evaluation.EmployeeID {
			c.JSON(http.StatusBadRequest, gin.H{"error": "评分人不能是被考核人自己"})
			return
		}
		updates = map[string]any{"evaluator_id": evaluator.ID, "evaluator_name": evaluator.Name}
	}

	var oldEvaluatorID uint
	if evaluation.EvaluatorID != nil {
		oldEvaluatorID = *evaluation.EvaluatorID
	}
	if err := models.DB.Model(&evaluation).Updates(updates).Error; err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "修改评分人失败", "message": err.Error()})
		return
	}

	models.DB.Preload("Template").First(&evaluation, evaluation.ID)
	fillEvaluation(token, &evaluation)
	GetNotificationService().SendNotification(c, EventEvaluationUpdated, &evaluation)
	if oldEvaluatorID > 0 {
		syncKPIBadgesAsync(token, []uint{oldEvaluatorID}, nil)
	}
	c.JSON(http.StatusOK, gin.H{"message": "评分人已修改", "data": evaluation})
}

// 改评分人时推荐的人：考核部门往上各级部门的在职负责人（不含被考核人）
func GetEvaluatorCandidates(c *gin.Context) {
	token := c.GetString("dootask_token")
	var evaluation models.KPIEvaluation
	if err := models.DB.First(&evaluation, c.Param("id")).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "评估不存在"})
		return
	}
	tree, err := loadDepartments(token)
	if err != nil {
		c.JSON(http.StatusBadGateway, gin.H{"error": "读取部门失败"})
		return
	}

	type candidate struct {
		models.Person
		Note string `json:"note"`
	}
	chain := tree.ownerChain(evaluation.DepartmentID, evaluation.EmployeeID)
	ids := make([]uint, 0, len(chain))
	for _, d := range chain {
		ids = append(ids, d.OwnerUserID)
	}
	people := lookupUsers(token, ids)
	candidates := []candidate{}
	for _, d := range chain {
		if p, ok := people[d.OwnerUserID]; ok && p.IsActive {
			candidates = append(candidates, candidate{Person: p, Note: d.Name + "负责人"})
		}
	}
	c.JSON(http.StatusOK, gin.H{"data": candidates})
}

// 获取单个评估
func GetEvaluation(c *gin.Context) {
	id := c.Param("id")
	evaluationId, err := strconv.ParseUint(id, 10, 32)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"error": "无效的评估ID",
		})
		return
	}

	var evaluation models.KPIEvaluation
	result := models.DB.Preload("Template").Preload("Scores.Item").First(&evaluation, evaluationId)
	if result.Error != nil {
		c.JSON(http.StatusNotFound, gin.H{
			"error": "评估不存在",
		})
		return
	}
	if !canViewEvaluation(c, &evaluation) {
		c.JSON(http.StatusForbidden, gin.H{
			"error": "无权限查看此评估",
		})
		return
	}
	fillEvaluation(c.GetString("dootask_token"), &evaluation)

	c.JSON(http.StatusOK, gin.H{
		"data": evaluation,
	})
}

// 更新评估请求（显式白名单字段，防止批量赋值篡改归属/异议/总分）
type updateEvaluationRequest struct {
	Status          string   `json:"status"`
	TotalScore      *float64 `json:"total_score"`
	FinalComment    *string  `json:"final_comment"`
	HasObjection    *bool    `json:"has_objection"`
	ObjectionReason *string  `json:"objection_reason"`
}

// 更新评估
func UpdateEvaluation(c *gin.Context) {
	id := c.Param("id")
	evaluationId, err := strconv.ParseUint(id, 10, 32)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"error": "无效的评估ID",
		})
		return
	}

	var evaluation models.KPIEvaluation
	result := models.DB.First(&evaluation, evaluationId)
	if result.Error != nil {
		c.JSON(http.StatusNotFound, gin.H{
			"error": "评估不存在",
		})
		return
	}

	isHR := isHRUser(c)
	isOwner := isEvaluationOwner(c, &evaluation)
	isEvaluator := isEvaluationEvaluator(c, &evaluation)
	if !isHR && !isOwner && !isEvaluator {
		c.JSON(http.StatusForbidden, gin.H{
			"error": "无权限修改此评估",
		})
		return
	}

	var req updateEvaluationRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"error":   "请求参数错误",
			"message": err.Error(),
		})
		return
	}

	// 提交自评前必须有评分人
	if req.Status == "self_evaluated" && evaluation.EvaluatorID == nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"error": "这份考核暂无评分人，请联系HR指定",
		})
		return
	}

	updates := map[string]interface{}{}
	newStatus := req.Status

	if isHR {
		if req.Status != "" {
			updates["status"] = req.Status
		}
		if req.TotalScore != nil {
			updates["total_score"] = *req.TotalScore
		}
		if req.FinalComment != nil {
			updates["final_comment"] = *req.FinalComment
		}
		if req.HasObjection != nil {
			updates["has_objection"] = *req.HasObjection
		}
		if req.ObjectionReason != nil {
			updates["objection_reason"] = *req.ObjectionReason
		}
	} else {
		// 非 HR 禁止篡改评语或异议字段
		if (req.FinalComment != nil && *req.FinalComment != evaluation.FinalComment) ||
			req.HasObjection != nil ||
			(req.ObjectionReason != nil && *req.ObjectionReason != evaluation.ObjectionReason) {
			c.JSON(http.StatusForbidden, gin.H{
				"error": "无权限修改该字段",
			})
			return
		}

		// 非 HR 仅允许按流程推进自己负责的状态节点，且总分由服务端按评分记录计算
		switch {
		case isOwner && evaluation.Status == "pending" && req.Status == "self_evaluated":
			var scores []models.KPIScore
			models.DB.Where("evaluation_id = ?", evaluation.ID).Find(&scores)
			selfTotal := 0.0
			for _, s := range scores {
				if s.SelfScore != nil {
					selfTotal += *s.SelfScore
				}
			}
			updates["status"] = "self_evaluated"
			updates["total_score"] = selfTotal

		case isEvaluator && evaluation.Status == "self_evaluated" && req.Status == "manager_evaluated":
			var scores []models.KPIScore
			models.DB.Where("evaluation_id = ?", evaluation.ID).Find(&scores)
			managerTotal := 0.0
			for _, s := range scores {
				if s.ManagerScore != nil {
					managerTotal += *s.ManagerScore
				}
			}
			updates["status"] = "manager_evaluated"
			updates["total_score"] = managerTotal

		case isOwner && evaluation.Status == "pending_confirm" && req.Status == "completed":
			updates["status"] = "completed"

		default:
			c.JSON(http.StatusForbidden, gin.H{
				"error": "无权限执行此操作",
			})
			return
		}
	}

	if len(updates) > 0 {
		result = models.DB.Model(&evaluation).Updates(updates)
		if result.Error != nil {
			c.JSON(http.StatusInternalServerError, gin.H{
				"error":   "更新评估失败",
				"message": result.Error.Error(),
			})
			return
		}
	}

	// 当流程进入等待HR审核阶段时，根据配置自动计算HR评分
	if newStatus == "manager_evaluated" {
		// 检查绩效规则是否启用
		var rule models.PerformanceRule
		if err := models.DB.First(&rule).Error; err == nil && rule.Enabled {
			// 如果规则已启用，检查是否所有邀请都已完成
			allInvitationsCompleted, err := areAllInvitationsCompleted(evaluation.ID)
			if err == nil && allInvitationsCompleted {
				// 所有邀请都已完成，自动计算HR评分
				if err := applyPerformanceRuleForEvaluation(evaluation.ID); err == nil {
					// 如果绩效规则应用成功，自动将状态推进到pending_confirm
					models.DB.Model(&evaluation).Update("status", "pending_confirm")
					newStatus = "pending_confirm"
				}
			}
			// 如果有未完成的邀请，保持manager_evaluated状态，等待所有邀请完成
		}
		// 如果规则未启用或应用失败，保持manager_evaluated状态，等待HR手动审核
	}

	// 如果状态变为completed，自动计算最终得分
	if newStatus == "completed" {
		var scores []models.KPIScore
		if err := models.DB.Where("evaluation_id = ?", evaluation.ID).Find(&scores).Error; err == nil {
			// 更新各项目的final_score
			for _, s := range scores {
				var final float64
				if s.HRScore != nil {
					final = *s.HRScore
				} else if s.ManagerScore != nil {
					final = *s.ManagerScore
				} else if s.SelfScore != nil {
					final = *s.SelfScore
				}
				models.DB.Model(&s).Update("final_score", final)
			}

			// 仅 HR 可在完成时显式指定 total_score；否则若有异议处理评语则保持 HR 调整后的 total_score，
			// 否则由服务端根据评分记录重算，绝不信任普通员工传入的 total_score
			if isHR && req.TotalScore != nil && *req.TotalScore > 0 {
				models.DB.Model(&evaluation).Update("total_score", *req.TotalScore)
			} else if evaluation.FinalComment != "" {
				// 存在异议处理，保持现有的total_score
			} else {
				total := 0.0
				for _, s := range scores {
					var final float64
					if s.HRScore != nil {
						final = *s.HRScore
					} else if s.ManagerScore != nil {
						final = *s.ManagerScore
					} else if s.SelfScore != nil {
						final = *s.SelfScore
					}
					total += final
				}
				models.DB.Model(&evaluation).Update("total_score", total)
			}
		}
	}

	// 重新加载更新后的数据
	models.DB.Preload("Template").First(&evaluation, evaluationId)
	fillEvaluation(c.GetString("dootask_token"), &evaluation)

	// 根据状态变更自动创建绩效评论
	if newStatus != "" {
		var scores []models.KPIScore
		if err := models.DB.Where("evaluation_id = ?", evaluationId).Find(&scores).Error; err == nil {
			switch newStatus {
			case "self_evaluated":
				// 计算员工自评总分
				totalSelfScore := 0.0
				for _, s := range scores {
					if s.SelfScore != nil {
						totalSelfScore += *s.SelfScore
					}
				}
				// 创建自动评论：员工自评，总分X
				commentContent := fmt.Sprintf("员工自评，总分%s", formatScore(totalSelfScore))
				if err := createAutoComment(evaluation.ID, evaluation.EmployeeID, evaluation.EmployeeName, commentContent); err != nil {
					// 评论创建失败不影响主流程，仅记录错误
					fmt.Printf("创建员工自评自动评论失败: %v\n", err)
				}

			case "manager_evaluated":
				// 计算主管评分总分
				totalManagerScore := 0.0
				for _, s := range scores {
					if s.ManagerScore != nil {
						totalManagerScore += *s.ManagerScore
					}
				}
				// 创建自动评论：主管评分，总分X
				if evaluation.EvaluatorID != nil {
					commentContent := fmt.Sprintf("主管评分，总分%s", formatScore(totalManagerScore))
					if err := createAutoComment(evaluation.ID, *evaluation.EvaluatorID, evaluation.EvaluatorName, commentContent); err != nil {
						fmt.Printf("创建主管评分自动评论失败: %v\n", err)
					}
				}

			case "pending_confirm":
				// 只有在HR手动审核时才创建评论（绩效规则自动计算的情况在applyPerformanceRuleForEvaluation中处理）
				// 检查是否是通过绩效规则自动计算的（通过检查是否有HR评分且HR评论是自动计算的）
				isAutoCalculated := false
				for _, s := range scores {
					if s.HRScore != nil && s.HRComment == autoHRScoreComment {
						isAutoCalculated = true
						break
					}
				}
				// 如果不是自动计算的，说明是HR手动审核，创建评论
				if !isAutoCalculated {
					// 计算HR评分总分（使用TotalScore或HRScore之和）
					totalHRScore := evaluation.TotalScore
					if totalHRScore == 0 {
						// 如果TotalScore为0，计算HRScore之和
						for _, s := range scores {
							if s.HRScore != nil {
								totalHRScore += *s.HRScore
							}
						}
					}
					// 创建自动评论：HR评分，总分X
					commentContent := fmt.Sprintf("HR评分，总分%s", formatScore(totalHRScore))
					if err := createAutoComment(evaluation.ID, c.GetUint("user_id"), c.GetString("user_name"), commentContent); err != nil {
						fmt.Printf("创建HR评分自动评论失败: %v\n", err)
					}
				}
			}
		}
	}

	// 发送DooTask机器人通知（根据状态变更）
	if newStatus != "" {
		bot := dooTaskClient(c)
		periodValue := utils.GetPeriodValue(evaluation.Period, evaluation.Year, evaluation.Month, evaluation.Quarter)

		card := utils.BuildKPICard(evaluation.ID)

		switch newStatus {
		case "self_evaluated":
			// 完成自评：通知评分人
			if evaluation.EvaluatorID != nil {
				message := fmt.Sprintf(
					"**你有一条绩效考核待评估**\n- 考核模板：%s\n- 考核周期：%s\n- 部门员工：%s\n\n> %s",
					evaluation.Template.Name,
					periodValue,
					evaluation.EmployeeName,
					card,
				)
				_ = bot.SendBotMessage(*evaluation.EvaluatorID, message)
			}

		case "manager_evaluated":
			// 完成主管评分：如仍处于待HR审核阶段，则通知HR
			// （当启用了绩效规则且自动推进到 pending_confirm 时，这里不会进入）
			message := fmt.Sprintf(
				"**你有一条绩效考核待审核**\n- 考核模板：%s\n- 考核周期：%s\n- 部门员工：%s\n\n> %s",
				evaluation.Template.Name,
				periodValue,
				evaluation.EmployeeName,
				card,
			)
			for _, hrID := range hrUserList(c.GetString("dootask_token")) {
				_ = bot.SendBotMessage(hrID, message)
			}

		case "pending_confirm":
			// 完成审核（HR人工或规则自动）：通知员工确认
			message := fmt.Sprintf(
				"**你的绩效已审核完成，请确认结果**\n- 考核模板：%s\n- 考核周期：%s\n- 总分：%.1f\n\n> %s",
				evaluation.Template.Name,
				periodValue,
				evaluation.TotalScore,
				card,
			)
			_ = bot.SendBotMessage(evaluation.EmployeeID, message)

		case "completed":
			// 员工确认完成：通知 HR
			message := fmt.Sprintf(
				"**绩效已完成**\n- 考核模板：%s\n- 考核周期：%s\n- 部门员工：%s\n- 总分：%.1f\n\n> %s",
				evaluation.Template.Name,
				periodValue,
				evaluation.EmployeeName,
				evaluation.TotalScore,
				card,
			)
			for _, hrID := range hrUserList(c.GetString("dootask_token")) {
				_ = bot.SendBotMessage(hrID, message)
			}
		}
	}

	// 发送实时通知
	if newStatus != "" {
		GetNotificationService().SendNotification(c, EventEvaluationStatusChange, &evaluation)
	} else {
		GetNotificationService().SendNotification(c, EventEvaluationUpdated, &evaluation)
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "评估更新成功",
		"data":    evaluation,
	})
}

// 删除评估
func DeleteEvaluation(c *gin.Context) {
	id := c.Param("id")
	evaluationId, err := strconv.ParseUint(id, 10, 32)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"error": "无效的评估ID",
		})
		return
	}

	// 在删除前获取评估信息用于通知
	var evaluation models.KPIEvaluation
	if err := models.DB.Preload("Template").First(&evaluation, evaluationId).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{
			"error": "评估不存在",
		})
		return
	}

	// 删除相关的评分记录
	models.DB.Where("evaluation_id = ?", evaluationId).Delete(&models.KPIScore{})

	// 删除相关的邀请记录
	models.DB.Where("evaluation_id = ?", evaluationId).Delete(&models.EvaluationInvitation{})

	result := models.DB.Delete(&models.KPIEvaluation{}, evaluationId)
	if result.Error != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"error":   "删除评估失败",
			"message": result.Error.Error(),
		})
		return
	}

	// 发送实时通知
	GetNotificationService().SendNotification(c, EventEvaluationDeleted, &evaluation)

	c.JSON(http.StatusOK, gin.H{
		"message": "评估删除成功",
	})
}

// 获取员工的评估记录
func GetEmployeeEvaluations(c *gin.Context) {
	employeeId := c.Param("employeeId")
	empId, err := strconv.ParseUint(employeeId, 10, 32)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"error": "无效的员工ID",
		})
		return
	}

	userID := c.GetUint("user_id")
	query := models.DB.Preload("Template").Preload("Scores").Where("employee_id = ?", empId)
	if !isHRUser(c) && uint(empId) != userID {
		if c.GetString("user_role") == "manager" {
			team := teamDepartmentIDs(c)
			if len(team) == 0 {
				query = query.Where("evaluator_id = ?", userID)
			} else {
				query = query.Where("(department_id IN ? OR evaluator_id = ?)", team, userID)
			}
		} else {
			c.JSON(http.StatusForbidden, gin.H{"error": "无权限查看他人评估记录"})
			return
		}
	}

	var evaluations []models.KPIEvaluation
	result := query.Find(&evaluations)
	if result.Error != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"error":   "获取员工评估记录失败",
			"message": result.Error.Error(),
		})
		return
	}
	fillEvaluations(c.GetString("dootask_token"), evaluations)

	c.JSON(http.StatusOK, gin.H{
		"data":  evaluations,
		"total": len(evaluations),
	})
}

// 获取待处理的评估
func GetPendingEvaluations(c *gin.Context) {
	employeeId := c.Param("employeeId")
	empId, err := strconv.ParseUint(employeeId, 10, 32)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"error": "无效的员工ID",
		})
		return
	}

	if !isHRUser(c) && uint(empId) != c.GetUint("user_id") {
		c.JSON(http.StatusForbidden, gin.H{"error": "无权限查看他人待处理评估"})
		return
	}

	var evaluations []models.KPIEvaluation

	// 获取需要当前员工处理的评估
	result := models.DB.Preload("Template").Where("employee_id = ? AND status IN ?", empId, []string{"pending", "self_evaluated"}).Find(&evaluations)
	if result.Error != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"error":   "获取待处理评估失败",
			"message": result.Error.Error(),
		})
		return
	}
	fillEvaluations(c.GetString("dootask_token"), evaluations)

	c.JSON(http.StatusOK, gin.H{
		"data":  evaluations,
		"total": len(evaluations),
	})
}

// 获取待确认评估数量
func GetPendingCountEvaluations(c *gin.Context) {
	userID := c.GetUint("user_id")

	var totalCount int64

	// 所有角色：自己的待自评 + 待确认
	if err := models.DB.Model(&models.KPIEvaluation{}).
		Where("employee_id = ? AND status IN ?", userID, []string{"pending", "pending_confirm"}).
		Count(&totalCount).Error; err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "获取待确认评估数量失败"})
		return
	}

	// 评分人：等自己主管评分的
	var toEvaluateCount int64
	if err := models.DB.Model(&models.KPIEvaluation{}).
		Where("evaluator_id = ? AND status = ?", userID, "self_evaluated").
		Count(&toEvaluateCount).Error; err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "获取待确认评估数量失败"})
		return
	}
	totalCount += toEvaluateCount

	// HR：所有待 HR 审核
	if c.GetString("user_role") == "hr" {
		var managerEvaluatedCount int64
		if err := models.DB.Model(&models.KPIEvaluation{}).
			Where("status = ?", "manager_evaluated").
			Count(&managerEvaluatedCount).Error; err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "获取待确认评估数量失败"})
			return
		}
		totalCount += managerEvaluatedCount
	}

	syncKPIBadgesAsync(c.GetString("dootask_token"), []uint{userID}, map[uint]bool{
		userID: c.GetString("user_role") == "hr",
	})

	c.JSON(http.StatusOK, gin.H{
		"count": totalCount,
	})
}

// 获取评估的评分记录
func GetEvaluationScores(c *gin.Context) {
	evaluationId := c.Param("evaluationId")
	evalId, err := strconv.ParseUint(evaluationId, 10, 32)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"error": "无效的评估ID",
		})
		return
	}

	var evaluation models.KPIEvaluation
	if err := models.DB.First(&evaluation, evalId).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{
			"error": "评估不存在",
		})
		return
	}
	if !canViewEvaluation(c, &evaluation) {
		c.JSON(http.StatusForbidden, gin.H{
			"error": "无权限查看此评估的评分",
		})
		return
	}

	var scores []models.KPIScore
	result := models.DB.Preload("Item").Where("evaluation_id = ?", evalId).Find(&scores)
	if result.Error != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"error":   "获取评分记录失败",
			"message": result.Error.Error(),
		})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"data":  scores,
		"total": len(scores),
	})
}

// 更新自评分数
func UpdateSelfScore(c *gin.Context) {
	id := c.Param("id")
	scoreId, err := strconv.ParseUint(id, 10, 32)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"error": "无效的评分ID",
		})
		return
	}

	var score models.KPIScore
	result := models.DB.Preload("Evaluation").First(&score, scoreId)
	if result.Error != nil {
		c.JSON(http.StatusNotFound, gin.H{
			"error": "评分记录不存在",
		})
		return
	}
	if score.Evaluation.EmployeeID != c.GetUint("user_id") {
		c.JSON(http.StatusForbidden, gin.H{"error": "只能填写自己的自评"})
		return
	}
	if score.Evaluation.Status != "pending" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "自评已提交，不能再修改"})
		return
	}

	var updateData struct {
		SelfScore   *float64 `json:"self_score"`
		SelfComment string   `json:"self_comment"`
	}

	if err := c.ShouldBindJSON(&updateData); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"error":   "请求参数错误",
			"message": err.Error(),
		})
		return
	}

	result = models.DB.Model(&score).Updates(map[string]interface{}{
		"self_score":   updateData.SelfScore,
		"self_comment": updateData.SelfComment,
	})

	if result.Error != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"error":   "更新自评分数失败",
			"message": result.Error.Error(),
		})
		return
	}

	// 发送实时通知
	GetNotificationService().SendNotification(c, EventSelfScoreUpdated, &score)

	c.JSON(http.StatusOK, gin.H{
		"message": "自评分数更新成功",
		"data":    score,
	})
}

// 更新上级评分
func UpdateManagerScore(c *gin.Context) {
	id := c.Param("id")
	scoreId, err := strconv.ParseUint(id, 10, 32)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"error": "无效的评分ID",
		})
		return
	}

	var score models.KPIScore
	result := models.DB.Preload("Evaluation").First(&score, scoreId)
	if result.Error != nil {
		c.JSON(http.StatusNotFound, gin.H{
			"error": "评分记录不存在",
		})
		return
	}
	if evaluator := score.Evaluation.EvaluatorID; evaluator == nil || *evaluator != c.GetUint("user_id") {
		c.JSON(http.StatusForbidden, gin.H{"error": "只有这份考核的评分人可以主管评分"})
		return
	}
	if score.Evaluation.Status != "self_evaluated" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "当前阶段不可修改主管评分"})
		return
	}

	var updateData struct {
		ManagerScore   *float64 `json:"manager_score"`
		ManagerComment string   `json:"manager_comment"`
	}

	if err := c.ShouldBindJSON(&updateData); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"error":   "请求参数错误",
			"message": err.Error(),
		})
		return
	}

	result = models.DB.Model(&score).Updates(map[string]interface{}{
		"manager_score":   updateData.ManagerScore,
		"manager_comment": updateData.ManagerComment,
	})

	if result.Error != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"error":   "更新上级评分失败",
			"message": result.Error.Error(),
		})
		return
	}

	// 发送实时通知
	GetNotificationService().SendNotification(c, EventManagerScoreUpdated, &score)

	c.JSON(http.StatusOK, gin.H{
		"message": "上级评分更新成功",
		"data":    score,
	})
}

// 更新HR评分
func UpdateHRScore(c *gin.Context) {
	id := c.Param("id")
	scoreId, err := strconv.ParseUint(id, 10, 32)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"error": "无效的评分ID",
		})
		return
	}

	var score models.KPIScore
	result := models.DB.First(&score, scoreId)
	if result.Error != nil {
		c.JSON(http.StatusNotFound, gin.H{
			"error": "评分记录不存在",
		})
		return
	}

	var updateData struct {
		HRScore   *float64 `json:"hr_score"`
		HRComment string   `json:"hr_comment"`
	}

	if err := c.ShouldBindJSON(&updateData); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"error":   "请求参数错误",
			"message": err.Error(),
		})
		return
	}

	result = models.DB.Model(&score).Updates(map[string]interface{}{
		"hr_score":   updateData.HRScore,
		"hr_comment": updateData.HRComment,
	})

	if result.Error != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"error":   "更新HR评分失败",
			"message": result.Error.Error(),
		})
		return
	}

	// 发送实时通知
	GetNotificationService().SendNotification(c, EventHRScoreUpdated, &score)

	c.JSON(http.StatusOK, gin.H{
		"message": "HR评分更新成功",
		"data":    score,
	})
}

// 更新最终得分
func UpdateFinalScore(c *gin.Context) {
	id := c.Param("id")
	scoreId, err := strconv.ParseUint(id, 10, 32)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"error": "无效的评分ID",
		})
		return
	}

	var score models.KPIScore
	result := models.DB.First(&score, scoreId)
	if result.Error != nil {
		c.JSON(http.StatusNotFound, gin.H{
			"error": "评分记录不存在",
		})
		return
	}

	var updateData struct {
		FinalScore   *float64 `json:"final_score"`
		FinalComment string   `json:"final_comment"`
	}

	if err := c.ShouldBindJSON(&updateData); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"error":   "请求参数错误",
			"message": err.Error(),
		})
		return
	}

	result = models.DB.Model(&score).Updates(map[string]interface{}{
		"final_score":   updateData.FinalScore,
		"final_comment": updateData.FinalComment,
	})

	if result.Error != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"error":   "更新最终得分失败",
			"message": result.Error.Error(),
		})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "最终得分更新成功",
		"data":    score,
	})
}

// 员工提交异议
func SubmitObjection(c *gin.Context) {
	id := c.Param("id")
	evaluationId, err := strconv.ParseUint(id, 10, 32)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"error": "无效的评估ID",
		})
		return
	}

	var evaluation models.KPIEvaluation
	result := models.DB.First(&evaluation, evaluationId)
	if result.Error != nil {
		c.JSON(http.StatusNotFound, gin.H{
			"error": "评估不存在",
		})
		return
	}

	// 检查权限：只有被考核员工本人可以提交异议
	userID := c.GetUint("user_id")
	if evaluation.EmployeeID != userID {
		c.JSON(http.StatusForbidden, gin.H{
			"error": "无权操作此评估",
		})
		return
	}

	// 检查状态：只有在待确认状态才能提交异议
	if evaluation.Status != "pending_confirm" {
		c.JSON(http.StatusBadRequest, gin.H{
			"error": "只有在待确认状态才能提交异议",
		})
		return
	}

	// 检查是否已有异议（包括已处理的情况）
	if evaluation.HasObjection || evaluation.ObjectionReason != "" {
		c.JSON(http.StatusBadRequest, gin.H{
			"error": "已提交过异议，不可重复提交",
		})
		return
	}

	var objectionData struct {
		Reason string `json:"reason" binding:"required"`
	}

	if err := c.ShouldBindJSON(&objectionData); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"error":   "请求参数错误",
			"message": err.Error(),
		})
		return
	}

	// 更新评估，添加异议
	result = models.DB.Model(&evaluation).Updates(map[string]interface{}{
		"has_objection":    true,
		"objection_reason": objectionData.Reason,
	})

	if result.Error != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"error":   "提交异议失败",
			"message": result.Error.Error(),
		})
		return
	}

	// 重新加载评估数据
	models.DB.Preload("Template").First(&evaluation, evaluationId)
	fillEvaluation(c.GetString("dootask_token"), &evaluation)

	// 发送 DooTask 机器人通知给主管和所有HR
	bot := dooTaskClient(c)
	periodValue := utils.GetPeriodValue(evaluation.Period, evaluation.Year, evaluation.Month, evaluation.Quarter)

	card := utils.BuildKPICard(evaluation.ID)

	// 通知评分人（如果有）
	message := fmt.Sprintf(
		"**有绩效异议待处理**\n- 部门员工：%s\n- 考核模板：%s\n- 考核周期：%s\n- 异议原因：%s\n\n> %s",
		evaluation.EmployeeName,
		evaluation.Template.Name,
		periodValue,
		objectionData.Reason,
		card,
	)
	receivers := hrUserList(c.GetString("dootask_token"))
	if evaluation.EvaluatorID != nil && !slices.Contains(receivers, *evaluation.EvaluatorID) {
		receivers = append(receivers, *evaluation.EvaluatorID)
	}
	for _, userID := range receivers {
		_ = bot.SendBotMessage(userID, message)
	}

	GetNotificationService().SendNotification(c, EventObjectionSubmitted, &evaluation)

	c.JSON(http.StatusOK, gin.H{
		"message": "异议提交成功",
		"data":    evaluation,
	})
}

// HR处理异议
func HandleObjection(c *gin.Context) {
	id := c.Param("id")
	evaluationId, err := strconv.ParseUint(id, 10, 32)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"error": "无效的评估ID",
		})
		return
	}

	var evaluation models.KPIEvaluation
	result := models.DB.First(&evaluation, evaluationId)
	if result.Error != nil {
		c.JSON(http.StatusNotFound, gin.H{
			"error": "评估不存在",
		})
		return
	}

	// 检查是否有异议
	if !evaluation.HasObjection {
		c.JSON(http.StatusBadRequest, gin.H{
			"error": "该评估没有异议需要处理",
		})
		return
	}

	var handleData struct {
		TotalScore   float64 `json:"total_score" binding:"required"`
		FinalComment string  `json:"final_comment" binding:"required"`
	}

	if err := c.ShouldBindJSON(&handleData); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"error":   "请求参数错误",
			"message": err.Error(),
		})
		return
	}

	// 更新评估：处理异议，清除异议状态，更新最终得分和处理原因
	result = models.DB.Model(&evaluation).Updates(map[string]interface{}{
		"has_objection": false,
		"total_score":   handleData.TotalScore,
		"final_comment": handleData.FinalComment,
	})

	if result.Error != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"error":   "处理异议失败",
			"message": result.Error.Error(),
		})
		return
	}

	// 重新加载评估数据
	models.DB.Preload("Template").First(&evaluation, evaluationId)
	fillEvaluation(c.GetString("dootask_token"), &evaluation)

	// 发送 DooTask 机器人通知给员工（和评分人）
	bot := dooTaskClient(c)
	periodValue := utils.GetPeriodValue(evaluation.Period, evaluation.Year, evaluation.Month, evaluation.Quarter)

	card := utils.BuildKPICard(evaluation.ID)

	// 通知员工
	{
		message := fmt.Sprintf(
			"**你的绩效异议已处理，请重新确认**\n- 考核模板：%s\n- 考核周期：%s\n- 调整后总分：%.2f\n- 处理说明：%s\n\n> %s",
			evaluation.Template.Name,
			periodValue,
			handleData.TotalScore,
			handleData.FinalComment,
			card,
		)
		_ = bot.SendBotMessage(evaluation.EmployeeID, message)
	}

	// 通知评分人（如果有）
	if evaluation.EvaluatorID != nil {
		message := fmt.Sprintf(
			"**部门员工的绩效异议已处理**\n- 部门员工：%s\n- 考核模板：%s\n- 考核周期：%s\n- 调整后总分：%.2f\n\n> %s",
			evaluation.EmployeeName,
			evaluation.Template.Name,
			periodValue,
			handleData.TotalScore,
			card,
		)
		_ = bot.SendBotMessage(*evaluation.EvaluatorID, message)
	}

	GetNotificationService().SendNotification(c, EventObjectionHandled, &evaluation)

	c.JSON(http.StatusOK, gin.H{
		"message": "异议处理成功",
		"data":    evaluation,
	})
}

const (
	performanceScenarioNoInvitation       = "no_invitation"
	performanceScenarioEmployeeInvitation = "employee_invitation"

	autoHRScoreComment = "系统根据绩效规则自动计算"
)

// formatScore 格式化分数：整数显示为整数，小数保留2位小数
func formatScore(score float64) string {
	if score == float64(int64(score)) {
		return fmt.Sprintf("%.0f", score)
	}
	return fmt.Sprintf("%.2f", score)
}

// createAutoComment 自动创建绩效评论
func createAutoComment(evaluationID uint, userID uint, userName string, content string) error {
	comment := models.EvaluationComment{
		EvaluationID: evaluationID,
		UserID:       userID,
		UserName:     userName,
		Content:      content,
		IsPrivate:    false,
	}
	return models.DB.Create(&comment).Error
}

// areAllInvitationsCompleted 检查评估的所有邀请是否都已完成
// 完成状态包括：completed（已完成）、declined（已拒绝）、cancelled（已撤销）
// 未完成状态包括：pending（待接受）、accepted（已接受，进行中）
func areAllInvitationsCompleted(evaluationID uint) (bool, error) {
	var totalInvitations int64
	var completedInvitations int64

	// 统计所有邀请数量
	if err := models.DB.Model(&models.EvaluationInvitation{}).
		Where("evaluation_id = ?", evaluationID).
		Count(&totalInvitations).Error; err != nil {
		return false, err
	}

	// 如果没有邀请，认为已完成
	if totalInvitations == 0 {
		return true, nil
	}

	// 统计已完成的邀请数量（completed、declined、cancelled）
	if err := models.DB.Model(&models.EvaluationInvitation{}).
		Where("evaluation_id = ? AND status IN ?", evaluationID, []string{"completed", "declined", "cancelled"}).
		Count(&completedInvitations).Error; err != nil {
		return false, err
	}

	// 所有邀请都已完成
	return completedInvitations == totalInvitations, nil
}

type invitationAggregate struct {
	Average float64
	Count   int
}

type scoreComponent struct {
	weight  float64
	value   float64
	present bool
}

// applyPerformanceRuleForEvaluation 根据启用的绩效规则自动计算HR评分和总分
func applyPerformanceRuleForEvaluation(evaluationID uint) error {
	var rule models.PerformanceRule
	if err := models.DB.First(&rule).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil
		}
		return err
	}

	if !rule.Enabled {
		return nil
	}

	var evaluation models.KPIEvaluation
	if err := models.DB.First(&evaluation, evaluationID).Error; err != nil {
		return err
	}

	var scores []models.KPIScore
	if err := models.DB.Where("evaluation_id = ?", evaluationID).Find(&scores).Error; err != nil {
		return err
	}
	if len(scores) == 0 {
		return nil
	}

	var invitations []models.EvaluationInvitation
	if err := models.DB.
		Preload("Scores").
		Where("evaluation_id = ? AND status = ?", evaluationID, "completed").
		Find(&invitations).Error; err != nil {
		return err
	}

	scenario, relevantInvitations := determinePerformanceRuleScenario(invitations)
	invitationAverages := buildInvitationAverages(relevantInvitations)

	tx := models.DB.Begin()
	defer func() {
		if r := recover(); r != nil {
			tx.Rollback()
		}
	}()

	totalScore := 0.0
	updatedCount := 0

	for _, score := range scores {
		aggregate := invitationAverages[score.ItemID]
		hrScore, ok := calculateHRScoreByScenario(score, aggregate, scenario, rule)
		if !ok {
			continue
		}

		comment := score.HRComment
		if strings.TrimSpace(comment) == "" {
			comment = autoHRScoreComment
		}

		if err := tx.Model(&models.KPIScore{}).Where("id = ?", score.ID).Updates(map[string]interface{}{
			"hr_score":   hrScore,
			"hr_comment": comment,
		}).Error; err != nil {
			tx.Rollback()
			return err
		}

		totalScore += hrScore
		updatedCount++
	}

	if updatedCount > 0 {
		totalScore = math.Round(totalScore*100) / 100
		if err := tx.Model(&models.KPIEvaluation{}).Where("id = ?", evaluationID).Update("total_score", totalScore).Error; err != nil {
			tx.Rollback()
			return err
		}

		// 自动创建HR评分评论（系统自动计算）
		commentContent := fmt.Sprintf("HR评分，总分%s", formatScore(totalScore))
		comment := models.EvaluationComment{
			EvaluationID: evaluationID,
			UserID:       0, // 系统用户ID
			Content:      commentContent,
			IsPrivate:    false,
		}
		if err := tx.Create(&comment).Error; err != nil {
			// 评论创建失败不影响主流程，仅记录错误
			fmt.Printf("创建系统自动HR评分评论失败: %v\n", err)
		}
	}

	return tx.Commit().Error
}

// determinePerformanceRuleScenario 根据邀请情况确定使用的绩效规则场景
func determinePerformanceRuleScenario(invitations []models.EvaluationInvitation) (string, []models.EvaluationInvitation) {
	validInvitations := make([]models.EvaluationInvitation, 0, len(invitations))
	for _, invitation := range invitations {
		if invitationHasCompletedScore(invitation) {
			validInvitations = append(validInvitations, invitation)
		}
	}

	if len(validInvitations) == 0 {
		return performanceScenarioNoInvitation, nil
	}

	return performanceScenarioEmployeeInvitation, validInvitations
}

func invitationHasCompletedScore(invitation models.EvaluationInvitation) bool {
	for _, score := range invitation.Scores {
		if score.Score != nil {
			return true
		}
	}
	return false
}

func buildInvitationAverages(invitations []models.EvaluationInvitation) map[uint]invitationAggregate {
	aggregates := make(map[uint]invitationAggregate)

	for _, invitation := range invitations {
		for _, score := range invitation.Scores {
			if score.Score == nil {
				continue
			}

			aggregate := aggregates[score.ItemID]
			aggregate.Average += *score.Score
			aggregate.Count++
			aggregates[score.ItemID] = aggregate
		}
	}

	for itemID, aggregate := range aggregates {
		if aggregate.Count > 0 {
			aggregate.Average = aggregate.Average / float64(aggregate.Count)
			aggregates[itemID] = aggregate
		} else {
			delete(aggregates, itemID)
		}
	}

	return aggregates
}

func calculateHRScoreByScenario(score models.KPIScore, aggregate invitationAggregate, scenario string, rule models.PerformanceRule) (float64, bool) {
	selfValue, hasSelf := valueFromPointer(score.SelfScore)
	managerValue, hasManager := valueFromPointer(score.ManagerScore)
	inviteValue := aggregate.Average
	hasInvite := aggregate.Count > 0

	var components []scoreComponent

	switch scenario {
	case performanceScenarioEmployeeInvitation:
		components = []scoreComponent{
			{weight: rule.WithInvitation.Employee.SelfWeight, value: selfValue, present: hasSelf},
			{weight: rule.WithInvitation.Employee.InviteSuperiorWeight, value: inviteValue, present: hasInvite},
			{weight: rule.WithInvitation.Employee.SuperiorWeight, value: managerValue, present: hasManager},
		}
	default:
		components = []scoreComponent{
			{weight: rule.NoInvitation.SelfWeight, value: selfValue, present: hasSelf},
			{weight: rule.NoInvitation.SuperiorWeight, value: managerValue, present: hasManager},
		}
	}

	result, ok := weightedAverage(components)
	if !ok {
		return 0, false
	}

	result = math.Round(result*100) / 100
	return result, true
}

func valueFromPointer(val *float64) (float64, bool) {
	if val == nil {
		return 0, false
	}
	return *val, true
}

func weightedAverage(components []scoreComponent) (float64, bool) {
	totalWeight := 0.0
	for _, component := range components {
		if component.present && component.weight > 0 {
			totalWeight += component.weight
		}
	}

	if totalWeight == 0 {
		return 0, false
	}

	totalValue := 0.0
	for _, component := range components {
		if component.present && component.weight > 0 {
			totalValue += (component.weight / totalWeight) * component.value
		}
	}

	return totalValue, true
}
