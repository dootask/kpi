package handlers

import (
	"errors"
	"fmt"
	"net/http"
	"slices"
	"strconv"
	"strings"

	"dootask-kpi-server/models"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// 老版本数据迁移（只有 HR 能用）：只读打开老库，迁过来的写进新库。
// 先把老员工对到 DooTask 成员、老部门对到 DooTask 部门，再把对上的员工的考核连同评分、邀请、评论一起迁过来。
// 迁过的考核记在 legacy_records 里，再迁只迁新增的（退回老版本期间加的）。

// 老员工
type legacyEmployee struct {
	ID            uint
	Name          string
	Email         string
	DooTaskUserID *uint `gorm:"column:doo_task_user_id"`
	Position      string
	DepartmentID  *uint
	ManagerID     *uint
	IsActive      bool
}

// 老部门
type legacyDepartment struct {
	ID   uint
	Name string
}

// 老员工对到谁
type employeeMatch struct {
	Status string // matched 自动对上、manual 手动指定、unmatched 未对上、skipped 不迁移、migrated 考核都迁完了
	Match  string // 自动对上的依据：dootask_id、email
	UserID uint
}

func (m employeeMatch) ready() bool {
	return m.Status == "matched" || m.Status == "manual"
}

// 套上对应的成员；考核都迁完了的保持 migrated
func (m employeeMatch) with(next employeeMatch) employeeMatch {
	if m.Status == "migrated" {
		next.Status = "migrated"
	}
	return next
}

// 老部门对到哪
type departmentMatch struct {
	Status       string // matched 同名自动对上、manual 手动指定、history 保留为历史部门、unmatched 未对上（迁移时按历史部门处理）
	DepartmentID uint
}

// 老考核：编号和被考核人
type legacyEvaluationRef struct {
	ID         uint
	EmployeeID uint
}

// 迁移页需要的全部数据
type legacyState struct {
	employees   []legacyEmployee
	departments []legacyDepartment
	evaluations map[uint][]uint          // 老员工 ID → 还没迁的老考核 ID
	migrated    map[uint]int             // 老员工 ID → 已迁的考核数
	people      map[uint]employeeMatch   // 老员工 ID →
	depts       map[uint]departmentMatch // 老部门 ID →
	users       map[uint]models.Person   // DooTask 成员（含离职）
	tree        *departmentTree
}

// 老员工 ID → 还没迁的老考核 ID；同时数出每人已迁的考核数
func legacyEvaluations() (map[uint][]uint, map[uint]int, error) {
	var refs []legacyEvaluationRef
	if err := models.LegacyDB.Table("kpi_evaluations").Select("id, employee_id").Order("id").Scan(&refs).Error; err != nil {
		return nil, nil, err
	}
	done := models.MigratedLegacyEvaluations()
	pending := map[uint][]uint{}
	migrated := map[uint]int{}
	for _, ref := range refs {
		if done[ref.ID] {
			migrated[ref.EmployeeID]++
		} else {
			pending[ref.EmployeeID] = append(pending[ref.EmployeeID], ref.ID)
		}
	}
	return pending, migrated, nil
}

// 有没有还没迁的老考核（被考核人标了不迁移的不算）
func legacyMigrationPending() bool {
	if models.LegacyDB == nil {
		return false
	}
	pending, _, err := legacyEvaluations()
	if err != nil {
		return false
	}
	var skipped []uint
	models.DB.Model(&models.LegacyEmployeeMapping{}).Where("status = ?", "skipped").Pluck("legacy_id", &skipped)
	for employeeID := range pending {
		if !slices.Contains(skipped, employeeID) {
			return true
		}
	}
	return false
}

func loadLegacyState(token string) (*legacyState, error) {
	s := &legacyState{
		people: map[uint]employeeMatch{},
		depts:  map[uint]departmentMatch{},
		users:  map[uint]models.Person{},
	}
	if err := models.LegacyDB.Table("employees").Order("id").Find(&s.employees).Error; err != nil {
		return nil, err
	}
	if models.LegacyDB.Migrator().HasTable("departments") {
		if err := models.LegacyDB.Table("departments").Order("id").Find(&s.departments).Error; err != nil {
			return nil, err
		}
	}
	var err error
	if s.evaluations, s.migrated, err = legacyEvaluations(); err != nil {
		return nil, err
	}
	tree, err := loadDepartments(token)
	if err != nil {
		return nil, err
	}
	s.tree = tree

	// DooTask 全部成员（含离职），按 ID 和邮箱对
	users, err := searchAllUsers(token, map[string]any{"disable": 2})
	if err != nil {
		return nil, err
	}
	byEmail := map[string]uint{}
	for _, u := range users {
		s.users[u.UserID] = u.person()
		if u.Email != "" {
			byEmail[strings.ToLower(u.Email)] = u.UserID
		}
	}

	var employeeMappings []models.LegacyEmployeeMapping
	models.DB.Find(&employeeMappings)
	manual := map[uint]models.LegacyEmployeeMapping{}
	for _, m := range employeeMappings {
		manual[m.LegacyID] = m
	}
	for _, e := range s.employees {
		if m, ok := manual[e.ID]; ok && m.Status == "skipped" {
			s.people[e.ID] = employeeMatch{Status: "skipped"}
			continue
		}
		if len(s.evaluations[e.ID]) == 0 {
			s.people[e.ID] = employeeMatch{Status: "migrated"}
		}
		if m, ok := manual[e.ID]; ok {
			s.people[e.ID] = s.people[e.ID].with(employeeMatch{Status: "manual", UserID: m.UserID})
			continue
		}
		switch {
		case e.DooTaskUserID != nil && s.users[*e.DooTaskUserID].ID != 0:
			s.people[e.ID] = s.people[e.ID].with(employeeMatch{Status: "matched", Match: "dootask_id", UserID: *e.DooTaskUserID})
		case byEmail[strings.ToLower(e.Email)] != 0:
			s.people[e.ID] = s.people[e.ID].with(employeeMatch{Status: "matched", Match: "email", UserID: byEmail[strings.ToLower(e.Email)]})
		default:
			s.people[e.ID] = s.people[e.ID].with(employeeMatch{Status: "unmatched"})
		}
	}
	// 手动指定的人不在搜索结果里（比如机器人），单独取
	missing := []uint{}
	for _, m := range s.people {
		if m.UserID != 0 && s.users[m.UserID].ID == 0 {
			missing = append(missing, m.UserID)
		}
	}
	for id, p := range lookupUsers(token, missing) {
		s.users[id] = p
	}

	var departmentMappings []models.LegacyDepartmentMapping
	models.DB.Find(&departmentMappings)
	mapped := map[uint]uint{}
	for _, m := range departmentMappings {
		mapped[m.LegacyID] = m.DepartmentID
	}
	for _, d := range s.departments {
		if id, ok := mapped[d.ID]; ok {
			if id == 0 {
				s.depts[d.ID] = departmentMatch{Status: "history"}
			} else {
				s.depts[d.ID] = departmentMatch{Status: "manual", DepartmentID: id}
			}
			continue
		}
		s.depts[d.ID] = departmentMatch{Status: "unmatched"}
		for _, td := range tree.list {
			if strings.TrimSpace(td.Name) == strings.TrimSpace(d.Name) {
				s.depts[d.ID] = departmentMatch{Status: "matched", DepartmentID: td.ID}
				break
			}
		}
	}
	return s, nil
}

func (s *legacyState) employee(id uint) (legacyEmployee, bool) {
	for _, e := range s.employees {
		if e.ID == id {
			return e, true
		}
	}
	return legacyEmployee{}, false
}

func (s *legacyState) departmentName(id uint) string {
	for _, d := range s.departments {
		if d.ID == id {
			return d.Name
		}
	}
	return ""
}

// 老员工 ID → 新记录里的人：对上了的用 DooTask ID 和最新姓名，没对上的只留老姓名
func (s *legacyState) person(legacyID uint) (uint, string) {
	e, ok := s.employee(legacyID)
	if !ok {
		return 0, ""
	}
	m := s.people[legacyID]
	if m.UserID != 0 && m.Status != "skipped" {
		if p, ok := s.users[m.UserID]; ok && p.Name != "" {
			return m.UserID, p.Name
		}
		return m.UserID, e.Name
	}
	return 0, e.Name
}

// 老部门 ID → 新记录里的部门：对上了的用 DooTask 部门，否则保留为历史部门（只留名字）
func (s *legacyState) department(legacyID *uint) (uint, string) {
	if legacyID == nil {
		return 0, ""
	}
	name := s.departmentName(*legacyID)
	if m := s.depts[*legacyID]; m.DepartmentID != 0 {
		if d, ok := s.tree.byID[m.DepartmentID]; ok {
			return d.ID, d.Name
		}
	}
	return 0, name
}

// ---------------------------------------------------------------- 接口

type migrationEmployee struct {
	LegacyID        uint           `json:"legacy_id"`
	Name            string         `json:"name"`
	Email           string         `json:"email"`
	Position        string         `json:"position"`
	DepartmentName  string         `json:"department_name"`
	IsActive        bool           `json:"is_active"`
	EvaluationCount int            `json:"evaluation_count"` // 老考核总数
	MigratedCount   int            `json:"migrated_count"`   // 其中已迁的
	Status          string         `json:"status"`
	Match           string         `json:"match,omitempty"`
	User            *models.Person `json:"user"`
}

type migrationDepartment struct {
	LegacyID      uint                  `json:"legacy_id"`
	Name          string                `json:"name"`
	EmployeeCount int                   `json:"employee_count"`
	Status        string                `json:"status"`
	Department    *models.DepartmentRef `json:"department"`
}

// GetMigration 迁移页数据
func GetMigration(c *gin.Context) {
	if models.LegacyDB == nil {
		c.JSON(http.StatusOK, gin.H{"data": gin.H{"has_legacy": false}})
		return
	}
	s, err := loadLegacyState(c.GetString("dootask_token"))
	if err != nil {
		c.JSON(http.StatusBadGateway, gin.H{"error": "读取老数据或 DooTask 组织失败：" + err.Error()})
		return
	}

	employees := make([]migrationEmployee, 0, len(s.employees))
	departmentSize := map[uint]int{}
	for _, e := range s.employees {
		m := s.people[e.ID]
		item := migrationEmployee{
			LegacyID:        e.ID,
			Name:            e.Name,
			Email:           e.Email,
			Position:        e.Position,
			IsActive:        e.IsActive,
			EvaluationCount: len(s.evaluations[e.ID]) + s.migrated[e.ID],
			MigratedCount:   s.migrated[e.ID],
			Status:          m.Status,
			Match:           m.Match,
		}
		if e.DepartmentID != nil {
			item.DepartmentName = s.departmentName(*e.DepartmentID)
			departmentSize[*e.DepartmentID]++
		}
		if p, ok := s.users[m.UserID]; ok && m.UserID != 0 {
			item.User = &p
		}
		employees = append(employees, item)
	}

	departments := make([]migrationDepartment, 0, len(s.departments))
	for _, d := range s.departments {
		m := s.depts[d.ID]
		item := migrationDepartment{LegacyID: d.ID, Name: d.Name, EmployeeCount: departmentSize[d.ID], Status: m.Status}
		if m.DepartmentID != 0 {
			item.Department = s.tree.ref(m.DepartmentID, "")
		}
		departments = append(departments, item)
	}

	c.JSON(http.StatusOK, gin.H{"data": gin.H{
		"has_legacy":  true,
		"pending":     legacyMigrationPending(),
		"employees":   employees,
		"departments": departments,
	}})
}

// UpdateMigrationEmployee 手动指定老员工对应的成员（assign）、标不迁移（skip）、恢复自动匹配（auto）
func UpdateMigrationEmployee(c *gin.Context) {
	var req struct {
		Action string `json:"action" binding:"required,oneof=assign skip auto"`
		UserID uint   `json:"user_id"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "参数错误"})
		return
	}
	if models.LegacyDB == nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "没有需要迁移的老数据"})
		return
	}
	legacyID, _ := strconv.ParseUint(c.Param("id"), 10, 32)
	var exists int64
	models.LegacyDB.Table("employees").Where("id = ?", legacyID).Count(&exists)
	if exists == 0 {
		c.JSON(http.StatusNotFound, gin.H{"error": "老员工不存在"})
		return
	}
	// 已有考核迁过去的，再换人会把后面的考核迁给另一个人
	if req.Action != "skip" {
		_, migrated, err := legacyEvaluations()
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "读取老数据失败"})
			return
		}
		if migrated[uint(legacyID)] > 0 {
			c.JSON(http.StatusBadRequest, gin.H{"error": "这个员工已有考核迁过去，不能再改对应的成员"})
			return
		}
	}

	mapping := models.LegacyEmployeeMapping{LegacyID: uint(legacyID)}
	switch req.Action {
	case "auto":
		models.DB.Delete(&mapping)
		c.JSON(http.StatusOK, gin.H{"message": "已恢复自动匹配"})
		return
	case "skip":
		mapping.Status = "skipped"
	case "assign":
		if _, ok := lookupUser(c.GetString("dootask_token"), req.UserID); !ok {
			c.JSON(http.StatusBadRequest, gin.H{"error": "DooTask 里找不到这个成员"})
			return
		}
		mapping.Status = "manual"
		mapping.UserID = req.UserID
	}
	if err := models.DB.Clauses(clause.OnConflict{UpdateAll: true}).Create(&mapping).Error; err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "保存失败"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "已保存"})
}

// UpdateMigrationDepartment 手动指定老部门对应的 DooTask 部门（assign）、保留为历史部门（history）、恢复自动匹配（auto）
func UpdateMigrationDepartment(c *gin.Context) {
	var req struct {
		Action       string `json:"action" binding:"required,oneof=assign history auto"`
		DepartmentID uint   `json:"department_id"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "参数错误"})
		return
	}
	if models.LegacyDB == nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "没有需要迁移的老数据"})
		return
	}
	legacyID, _ := strconv.ParseUint(c.Param("id"), 10, 32)
	var exists int64
	if models.LegacyDB.Migrator().HasTable("departments") {
		models.LegacyDB.Table("departments").Where("id = ?", legacyID).Count(&exists)
	}
	if exists == 0 {
		c.JSON(http.StatusNotFound, gin.H{"error": "老部门不存在"})
		return
	}

	mapping := models.LegacyDepartmentMapping{LegacyID: uint(legacyID)}
	switch req.Action {
	case "auto":
		models.DB.Delete(&mapping)
		c.JSON(http.StatusOK, gin.H{"message": "已恢复自动匹配"})
		return
	case "assign":
		tree, err := loadDepartments(c.GetString("dootask_token"))
		if err != nil {
			c.JSON(http.StatusBadGateway, gin.H{"error": "读取 DooTask 部门失败"})
			return
		}
		if _, ok := tree.byID[req.DepartmentID]; !ok {
			c.JSON(http.StatusBadRequest, gin.H{"error": "DooTask 里找不到这个部门"})
			return
		}
		mapping.DepartmentID = req.DepartmentID
	}
	if err := models.DB.Clauses(clause.OnConflict{UpdateAll: true}).Create(&mapping).Error; err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "保存失败"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "已保存"})
}

// RunMigration 把已对上（自动或手动）的员工还没迁的考核迁过来；可以只迁指定的几个
func RunMigration(c *gin.Context) {
	var req struct {
		LegacyIDs []uint `json:"legacy_ids"`
	}
	_ = c.ShouldBindJSON(&req)
	if models.LegacyDB == nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "没有需要迁移的老数据"})
		return
	}
	s, err := loadLegacyState(c.GetString("dootask_token"))
	if err != nil {
		c.JSON(http.StatusBadGateway, gin.H{"error": "读取老数据或 DooTask 组织失败：" + err.Error()})
		return
	}

	type failure struct {
		Name  string `json:"name"`
		Error string `json:"error"`
	}
	result := struct {
		Employees   int       `json:"employees"`
		Evaluations int       `json:"evaluations"`
		Failed      []failure `json:"failed"`
	}{Failed: []failure{}}

	for _, e := range s.employees {
		if len(req.LegacyIDs) > 0 && !slices.Contains(req.LegacyIDs, e.ID) {
			continue
		}
		m := s.people[e.ID]
		if !m.ready() || len(s.evaluations[e.ID]) == 0 {
			continue
		}
		count, err := s.migrateEmployee(e, m.UserID)
		if err != nil {
			result.Failed = append(result.Failed, failure{Name: e.Name, Error: err.Error()})
			continue
		}
		result.Employees++
		result.Evaluations += count
	}

	c.JSON(http.StatusOK, gin.H{"message": "迁移完成", "data": result})
}

// 一个员工还没迁的考核在一个事务里迁完，每份记下对应的新考核
func (s *legacyState) migrateEmployee(e legacyEmployee, userID uint) (int, error) {
	employeeID, employeeName := s.person(e.ID)
	if employeeID != userID {
		return 0, errors.New("对应的成员无效")
	}
	departmentID, departmentName := s.department(e.DepartmentID)
	var evaluatorID *uint
	evaluatorName := ""
	if e.ManagerID != nil {
		id, name := s.person(*e.ManagerID)
		if id != 0 && id != userID {
			evaluatorID = &id
		}
		evaluatorName = name
	}

	var evaluations []models.KPIEvaluation
	if err := models.LegacyDB.Table("kpi_evaluations").Where("id IN ?", s.evaluations[e.ID]).Order("id").Find(&evaluations).Error; err != nil {
		return 0, err
	}
	err := models.DB.Transaction(func(tx *gorm.DB) error {
		for _, evaluation := range evaluations {
			legacyEvaluationID := evaluation.ID
			templateID, err := models.LegacyTemplateID(tx, evaluation.TemplateID)
			if err != nil {
				return fmt.Errorf("考核模板：%w", err)
			}
			evaluation.ID = 0
			evaluation.TemplateID = templateID
			evaluation.EmployeeID = userID
			evaluation.EmployeeName = employeeName
			evaluation.DepartmentID = departmentID
			evaluation.DepartmentName = departmentName
			evaluation.EvaluatorID = evaluatorID
			evaluation.EvaluatorName = evaluatorName
			evaluation.Period = normalizePeriod(&evaluation)
			if err := tx.Omit(clause.Associations).Create(&evaluation).Error; err != nil {
				return err
			}
			if err := s.migrateChildren(tx, legacyEvaluationID, evaluation.ID); err != nil {
				return err
			}
			if err := models.SaveLegacyEvaluation(tx, legacyEvaluationID, evaluation.ID); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return 0, err
	}
	return len(evaluations), nil
}

// 老版本有的考核周期直接存年份，统一成 monthly / quarterly / yearly
func normalizePeriod(e *models.KPIEvaluation) string {
	switch {
	case e.Period == "monthly" || e.Period == "quarterly" || e.Period == "yearly":
		return e.Period
	case e.Month != nil:
		return "monthly"
	case e.Quarter != nil:
		return "quarterly"
	}
	return "yearly"
}

// 评分、邀请（含邀请评分）、评论跟着考核迁
func (s *legacyState) migrateChildren(tx *gorm.DB, legacyEvaluationID, evaluationID uint) error {
	var scores []models.KPIScore
	if err := models.LegacyDB.Table("kpi_scores").Where("evaluation_id = ?", legacyEvaluationID).Find(&scores).Error; err != nil {
		return err
	}
	for _, score := range scores {
		itemID, err := models.LegacyItemID(tx, score.ItemID)
		if err != nil {
			return fmt.Errorf("考核项目：%w", err)
		}
		score.ID = 0
		score.EvaluationID = evaluationID
		score.ItemID = itemID
		if err := tx.Omit(clause.Associations).Create(&score).Error; err != nil {
			return err
		}
	}

	var invitations []models.EvaluationInvitation
	if err := models.LegacyDB.Table("evaluation_invitations").Where("evaluation_id = ?", legacyEvaluationID).Find(&invitations).Error; err != nil {
		return err
	}
	for _, invitation := range invitations {
		legacyInvitationID := invitation.ID
		invitation.ID = 0
		invitation.EvaluationID = evaluationID
		invitation.InviterID, invitation.InviterName = s.person(invitation.InviterID)
		invitation.InviteeID, invitation.InviteeName = s.person(invitation.InviteeID)
		if err := tx.Omit(clause.Associations).Create(&invitation).Error; err != nil {
			return err
		}
		var invitedScores []models.InvitedScore
		if err := models.LegacyDB.Table("invited_scores").Where("invitation_id = ?", legacyInvitationID).Find(&invitedScores).Error; err != nil {
			return err
		}
		for _, score := range invitedScores {
			itemID, err := models.LegacyItemID(tx, score.ItemID)
			if err != nil {
				return fmt.Errorf("考核项目：%w", err)
			}
			score.ID = 0
			score.InvitationID = invitation.ID
			score.ItemID = itemID
			if err := tx.Omit(clause.Associations).Create(&score).Error; err != nil {
				return err
			}
		}
	}

	var comments []models.EvaluationComment
	if err := models.LegacyDB.Table("evaluation_comments").Where("evaluation_id = ?", legacyEvaluationID).Find(&comments).Error; err != nil {
		return err
	}
	for _, comment := range comments {
		comment.ID = 0
		comment.EvaluationID = evaluationID
		comment.UserID, comment.UserName = s.person(comment.UserID)
		if err := tx.Omit(clause.Associations).Create(&comment).Error; err != nil {
			return err
		}
	}
	return nil
}
