package handlers

import (
	"fmt"
	"net/http"
	"strconv"
	"time"

	"dootask-kpi-server/models"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

// 统计分析：一律按考核上记的部门和姓名快照汇总，员工后来调部门、离职不影响历史统计

// 按考核周期筛选；period 为空不筛选
func periodScope(period, year, month, quarter string) func(*gorm.DB) *gorm.DB {
	return func(db *gorm.DB) *gorm.DB {
		switch {
		case period == "monthly" && month != "":
			return db.Where("kpi_evaluations.period = ? AND kpi_evaluations.year = ? AND kpi_evaluations.month = ?", "monthly", year, month)
		case period == "quarterly" && quarter != "":
			return db.Where("kpi_evaluations.period = ? AND kpi_evaluations.year = ? AND kpi_evaluations.quarter = ?", "quarterly", year, quarter)
		case period == "yearly":
			return db.Where("kpi_evaluations.period = ? AND kpi_evaluations.year = ?", "yearly", year)
		}
		return db
	}
}

func evaluationsWhere(scopes ...func(*gorm.DB) *gorm.DB) *gorm.DB {
	return models.DB.Model(&models.KPIEvaluation{}).Scopes(scopes...)
}

func completedScope(db *gorm.DB) *gorm.DB {
	return db.Where("kpi_evaluations.status = ?", "completed")
}

func averageScore(db *gorm.DB) float64 {
	var avg struct{ AvgScore float64 }
	db.Scopes(completedScope).Select("AVG(kpi_evaluations.total_score) AS avg_score").Scan(&avg)
	return avg.AvgScore
}

// DooTask 在职成员总数
func countUsers(token string) int64 {
	var resp struct {
		Total int64 `json:"total"`
	}
	if err := orgClient(token).NewGetRequest("/api/users/search", map[string]any{"page": 1, "pagesize": 1}, &resp); err != nil {
		return 0
	}
	return resp.Total
}

// 获取仪表板统计数据
func GetDashboardStats(c *gin.Context) {
	token := c.GetString("dootask_token")
	scope := periodScope(c.Query("period"), c.DefaultQuery("year", strconv.Itoa(time.Now().Year())), c.Query("month"), c.Query("quarter"))

	var stats struct {
		TotalEmployees       int64                  `json:"total_employees"`
		TotalDepartments     int64                  `json:"total_departments"`
		TotalEvaluations     int64                  `json:"total_evaluations"`
		PendingEvaluations   int64                  `json:"pending_evaluations"`
		CompletedEvaluations int64                  `json:"completed_evaluations"`
		AverageScore         float64                `json:"average_score"`
		StatusCounts         map[string]int64       `json:"status_counts"`
		RecentEvaluations    []models.KPIEvaluation `json:"recent_evaluations"`
	}

	stats.TotalEmployees = countUsers(token)
	if tree, err := loadDepartments(token); err == nil {
		stats.TotalDepartments = int64(len(tree.list))
	}

	evaluationsWhere(scope).Count(&stats.TotalEvaluations)
	evaluationsWhere(scope).Where("status = ?", "pending").Count(&stats.PendingEvaluations)
	evaluationsWhere(scope, completedScope).Count(&stats.CompletedEvaluations)
	stats.AverageScore = averageScore(evaluationsWhere(scope))

	var statusRows []struct {
		Status string
		Count  int64
	}
	evaluationsWhere(scope).Select("status, COUNT(*) AS count").Group("status").Scan(&statusRows)
	stats.StatusCounts = make(map[string]int64, len(statusRows))
	for _, row := range statusRows {
		stats.StatusCounts[row.Status] = row.Count
	}

	models.DB.Scopes(scope).Preload("Template").Order("created_at DESC").Limit(10).Find(&stats.RecentEvaluations)
	fillEvaluations(token, stats.RecentEvaluations)

	c.JSON(http.StatusOK, gin.H{"data": stats})
}

// 获取部门统计数据（按考核上记的部门）
func GetDepartmentStats(c *gin.Context) {
	token := c.GetString("dootask_token")
	departmentID, err := strconv.ParseUint(c.Param("id"), 10, 32)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "无效的部门ID"})
		return
	}
	tree, err := loadDepartments(token)
	if err != nil {
		c.JSON(http.StatusBadGateway, gin.H{"error": "读取 DooTask 部门失败"})
		return
	}

	inDepartment := func(db *gorm.DB) *gorm.DB {
		return db.Where("kpi_evaluations.department_id = ?", departmentID)
	}

	var latest models.KPIEvaluation
	hasEvaluations := models.DB.Scopes(inDepartment).Order("id DESC").Limit(1).Find(&latest).RowsAffected > 0
	department, exists := tree.byID[uint(departmentID)]
	if !exists && !hasEvaluations {
		c.JSON(http.StatusNotFound, gin.H{"error": "部门不存在"})
		return
	}

	type monthlyStat struct {
		Month           string  `json:"month"`
		EvaluationCount int64   `json:"evaluation_count"`
		AverageScore    float64 `json:"average_score"`
	}
	type performer struct {
		Employee     *models.Person `json:"employee"`
		AverageScore float64        `json:"average_score"`
	}
	var stats struct {
		DepartmentInfo  *models.DepartmentRef `json:"department_info"`
		EmployeeCount   int                   `json:"employee_count"`
		EvaluationCount int64                 `json:"evaluation_count"`
		AverageScore    float64               `json:"average_score"`
		MonthlyStats    []monthlyStat         `json:"monthly_stats"`
		TopPerformers   []performer           `json:"top_performers"`
	}

	stats.DepartmentInfo = tree.ref(uint(departmentID), latest.DepartmentName)
	stats.EmployeeCount = department.MemberCount
	evaluationsWhere(inDepartment).Count(&stats.EvaluationCount)
	stats.AverageScore = averageScore(evaluationsWhere(inDepartment))

	// 最近 6 个月的月度考核
	for i := 5; i >= 0; i-- {
		date := time.Now().AddDate(0, -i, 0)
		month := periodScope("monthly", strconv.Itoa(date.Year()), strconv.Itoa(int(date.Month())), "")
		stat := monthlyStat{Month: date.Format("2006-01")}
		evaluationsWhere(inDepartment, month).Count(&stat.EvaluationCount)
		stat.AverageScore = averageScore(evaluationsWhere(inDepartment, month))
		stats.MonthlyStats = append(stats.MonthlyStats, stat)
	}

	var top []struct {
		EmployeeID   uint
		EmployeeName string
		AverageScore float64
	}
	evaluationsWhere(inDepartment, completedScope).
		Select("employee_id, MAX(employee_name) AS employee_name, AVG(total_score) AS average_score").
		Group("employee_id").Order("average_score DESC").Limit(5).Scan(&top)
	filler := newPeopleFiller(token)
	for _, t := range top {
		filler.want(t.EmployeeID)
	}
	filler.load()
	for _, t := range top {
		stats.TopPerformers = append(stats.TopPerformers, performer{
			Employee:     filler.person(t.EmployeeID, t.EmployeeName),
			AverageScore: t.AverageScore,
		})
	}

	c.JSON(http.StatusOK, gin.H{"data": stats})
}

// 获取员工统计数据（DooTask 用户 ID）
func GetEmployeeStats(c *gin.Context) {
	token := c.GetString("dootask_token")
	employeeID, err := strconv.ParseUint(c.Param("id"), 10, 32)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "无效的员工ID"})
		return
	}
	ofEmployee := func(db *gorm.DB) *gorm.DB {
		return db.Where("kpi_evaluations.employee_id = ?", employeeID)
	}

	var latest models.KPIEvaluation
	hasEvaluations := models.DB.Scopes(ofEmployee).Order("id DESC").Limit(1).Find(&latest).RowsAffected > 0
	employee, exists := lookupUser(token, uint(employeeID))
	if !exists {
		if !hasEvaluations {
			c.JSON(http.StatusNotFound, gin.H{"error": "员工不存在"})
			return
		}
		employee = models.Person{ID: uint(employeeID), Name: latest.EmployeeName}
	}

	type trendPoint struct {
		Period string  `json:"period"`
		Score  float64 `json:"score"`
	}
	type itemStat struct {
		ItemName     string  `json:"item_name"`
		AverageScore float64 `json:"average_score"`
		MaxScore     float64 `json:"max_score"`
	}
	var stats struct {
		EmployeeInfo    models.Person `json:"employee_info"`
		EvaluationCount int64         `json:"evaluation_count"`
		AverageScore    float64       `json:"average_score"`
		LatestScore     float64       `json:"latest_score"`
		ScoreTrend      []trendPoint  `json:"score_trend"`
		KPIBreakdown    []itemStat    `json:"kpi_breakdown"`
	}
	stats.EmployeeInfo = employee
	evaluationsWhere(ofEmployee).Count(&stats.EvaluationCount)
	stats.AverageScore = averageScore(evaluationsWhere(ofEmployee))

	// 最近 6 次已完成的考核，按时间正序
	var evaluations []models.KPIEvaluation
	models.DB.Scopes(ofEmployee, completedScope).Order("created_at DESC").Limit(6).Find(&evaluations)
	if len(evaluations) > 0 {
		stats.LatestScore = evaluations[0].TotalScore
	}
	for i := len(evaluations) - 1; i >= 0; i-- {
		stats.ScoreTrend = append(stats.ScoreTrend, trendPoint{
			Period: periodLabel(&evaluations[i]),
			Score:  evaluations[i].TotalScore,
		})
	}

	models.DB.Model(&models.KPIScore{}).
		Select("kpi_items.name AS item_name, AVG(kpi_scores.final_score) AS average_score, kpi_items.max_score").
		Joins("JOIN kpi_items ON kpi_scores.item_id = kpi_items.id").
		Joins("JOIN kpi_evaluations ON kpi_scores.evaluation_id = kpi_evaluations.id").
		Where("kpi_evaluations.employee_id = ? AND kpi_scores.final_score IS NOT NULL", employeeID).
		Group("kpi_items.id, kpi_items.name, kpi_items.max_score").
		Scan(&stats.KPIBreakdown)

	c.JSON(http.StatusOK, gin.H{"data": stats})
}

// 考核周期的显示文字：2026-11、2026-Q4、2026
func periodLabel(e *models.KPIEvaluation) string {
	switch {
	case e.Period == "monthly" && e.Month != nil:
		return fmt.Sprintf("%d-%02d", e.Year, *e.Month)
	case e.Period == "quarterly" && e.Quarter != nil:
		return fmt.Sprintf("%d-Q%d", e.Year, *e.Quarter)
	}
	return strconv.Itoa(e.Year)
}

// 按部门分组：DooTask 部门按 ID，迁移时保留的历史部门（ID 为 0）按名字
const departmentGroupKey = "kpi_evaluations.department_id, CASE WHEN kpi_evaluations.department_id = 0 THEN kpi_evaluations.department_name ELSE '' END"

// 部门汇总：按考核上记的部门分组，DooTask 里还在的用最新名字，删了的用快照并标已删除
type departmentGroup struct {
	DepartmentID   uint
	DepartmentName string
	Total          int64
	Completed      int64
	AvgScore       float64
}

func groupByDepartment(token string, scopes ...func(*gorm.DB) *gorm.DB) ([]departmentGroup, *departmentTree) {
	var groups []departmentGroup
	evaluationsWhere(scopes...).
		Select(`kpi_evaluations.department_id,
			MAX(kpi_evaluations.department_name) AS department_name,
			COUNT(*) AS total,
			SUM(CASE WHEN kpi_evaluations.status = 'completed' THEN 1 ELSE 0 END) AS completed,
			AVG(CASE WHEN kpi_evaluations.status = 'completed' THEN kpi_evaluations.total_score END) AS avg_score`).
		Group(departmentGroupKey).
		Order("avg_score DESC").
		Scan(&groups)
	tree, err := loadDepartments(token)
	if err != nil {
		tree = &departmentTree{byID: map[uint]dooDepartment{}}
	}
	return groups, tree
}

// 获取趋势分析
func GetTrends(c *gin.Context) {
	token := c.GetString("dootask_token")
	period := c.DefaultQuery("period", "monthly") // monthly, quarterly, yearly

	type scoreTrend struct {
		Period          string  `json:"period"`
		AverageScore    float64 `json:"average_score"`
		EvaluationCount int64   `json:"evaluation_count"`
	}
	type departmentTrend struct {
		DepartmentName    string  `json:"department_name"`
		DepartmentDeleted bool    `json:"department_deleted"`
		AverageScore      float64 `json:"average_score"`
		EvaluationCount   int64   `json:"evaluation_count"`
	}
	var trends struct {
		PeriodType       string            `json:"period_type"`
		ScoreTrends      []scoreTrend      `json:"score_trends"`
		DepartmentTrends []departmentTrend `json:"department_trends"`
	}
	trends.PeriodType = period

	type slot struct {
		label string
		scope func(*gorm.DB) *gorm.DB
	}
	var slots []slot
	now := time.Now()
	switch period {
	case "monthly":
		for i := 11; i >= 0; i-- {
			d := now.AddDate(0, -i, 0)
			slots = append(slots, slot{d.Format("2006-01"), periodScope("monthly", strconv.Itoa(d.Year()), strconv.Itoa(int(d.Month())), "")})
		}
	case "quarterly":
		for i := 7; i >= 0; i-- {
			d := now.AddDate(0, -i*3, 0)
			q := (int(d.Month())-1)/3 + 1
			slots = append(slots, slot{fmt.Sprintf("%d-Q%d", d.Year(), q), periodScope("quarterly", strconv.Itoa(d.Year()), "", strconv.Itoa(q))})
		}
	case "yearly":
		for i := 4; i >= 0; i-- {
			y := strconv.Itoa(now.Year() - i)
			slots = append(slots, slot{y, periodScope("yearly", y, "", "")})
		}
	}
	for _, s := range slots {
		t := scoreTrend{Period: s.label}
		evaluationsWhere(s.scope, completedScope).Count(&t.EvaluationCount)
		t.AverageScore = averageScore(evaluationsWhere(s.scope))
		trends.ScoreTrends = append(trends.ScoreTrends, t)
	}

	groups, tree := groupByDepartment(token, completedScope)
	for _, g := range groups {
		ref := tree.ref(g.DepartmentID, g.DepartmentName)
		trends.DepartmentTrends = append(trends.DepartmentTrends, departmentTrend{
			DepartmentName:    ref.Name,
			DepartmentDeleted: ref.Deleted,
			AverageScore:      g.AvgScore,
			EvaluationCount:   g.Total,
		})
	}

	c.JSON(http.StatusOK, gin.H{"data": trends})
}

// 获取完整的统计分析数据
func GetStatisticsData(c *gin.Context) {
	token := c.GetString("dootask_token")
	now := time.Now()
	scope := periodScope(
		c.DefaultQuery("period", "monthly"),
		c.DefaultQuery("year", strconv.Itoa(now.Year())),
		c.DefaultQuery("month", strconv.Itoa(int(now.Month()))),
		c.DefaultQuery("quarter", strconv.Itoa((int(now.Month())-1)/3+1)),
	)

	type departmentStat struct {
		Name      string  `json:"name"`
		Deleted   bool    `json:"deleted"`
		Total     int64   `json:"total"`
		Completed int64   `json:"completed"`
		Pending   int64   `json:"pending"`
		AvgScore  float64 `json:"avg_score"`
	}
	type monthlyTrend struct {
		Month          string  `json:"month"`
		Evaluations    int64   `json:"evaluations"`
		AvgScore       float64 `json:"avg_score"`
		CompletionRate float64 `json:"completion_rate"`
	}
	type scoreDistribution struct {
		Range string `json:"range"`
		Count int64  `json:"count"`
		Color string `json:"color"`
	}
	type topPerformer struct {
		Name        string  `json:"name"`
		Department  string  `json:"department"`
		Score       float64 `json:"score"`
		Evaluations int64   `json:"evaluations"`
	}
	type recentEvaluation struct {
		ID         uint    `json:"id"`
		Employee   string  `json:"employee"`
		Department string  `json:"department"`
		Template   string  `json:"template"`
		Score      float64 `json:"score"`
		Status     string  `json:"status"`
		Period     string  `json:"period"`
		Year       int     `json:"year"`
		Month      *int    `json:"month"`
		Quarter    *int    `json:"quarter"`
	}
	var response struct {
		DepartmentStats   []departmentStat    `json:"departmentStats"`
		MonthlyTrends     []monthlyTrend      `json:"monthlyTrends"`
		ScoreDistribution []scoreDistribution `json:"scoreDistribution"`
		TopPerformers     []topPerformer      `json:"topPerformers"`
		RecentEvaluations []recentEvaluation  `json:"recentEvaluations"`
	}

	// 1. 部门汇总
	groups, tree := groupByDepartment(token, scope)
	for _, g := range groups {
		ref := tree.ref(g.DepartmentID, g.DepartmentName)
		response.DepartmentStats = append(response.DepartmentStats, departmentStat{
			Name:      ref.Name,
			Deleted:   ref.Deleted,
			Total:     g.Total,
			Completed: g.Completed,
			Pending:   g.Total - g.Completed,
			AvgScore:  g.AvgScore,
		})
	}

	// 2. 最近 6 个月的月度考核
	for i := 5; i >= 0; i-- {
		d := now.AddDate(0, -i, 0)
		month := periodScope("monthly", strconv.Itoa(d.Year()), strconv.Itoa(int(d.Month())), "")
		trend := monthlyTrend{Month: d.Format("1月")}
		var completed int64
		evaluationsWhere(month).Count(&trend.Evaluations)
		evaluationsWhere(month, completedScope).Count(&completed)
		trend.AvgScore = averageScore(evaluationsWhere(month))
		if trend.Evaluations > 0 {
			trend.CompletionRate = float64(completed) / float64(trend.Evaluations) * 100
		}
		response.MonthlyTrends = append(response.MonthlyTrends, trend)
	}

	// 3. 分数分布（每档左闭右开）
	ranges := []struct {
		min, max     float64
		label, color string
	}{
		{90, 1e9, "90-100", "#22c55e"},
		{80, 90, "80-89", "#3b82f6"},
		{70, 80, "70-79", "#f59e0b"},
		{60, 70, "60-69", "#ef4444"},
		{-1e9, 60, "60以下", "#6b7280"},
	}
	for _, r := range ranges {
		item := scoreDistribution{Range: r.label, Color: r.color}
		evaluationsWhere(scope, completedScope).
			Where("kpi_evaluations.total_score >= ? AND kpi_evaluations.total_score < ?", r.min, r.max).
			Count(&item.Count)
		response.ScoreDistribution = append(response.ScoreDistribution, item)
	}

	// 4. 表现最好的 5 人
	var top []struct {
		EmployeeID     uint
		EmployeeName   string
		DepartmentID   uint
		DepartmentName string
		AvgScore       float64
		EvalCount      int64
	}
	evaluationsWhere(scope, completedScope).
		Select(`employee_id, MAX(employee_name) AS employee_name, department_id, MAX(department_name) AS department_name,
			AVG(total_score) AS avg_score, COUNT(*) AS eval_count`).
		Group("employee_id, " + departmentGroupKey).
		Order("avg_score DESC").Limit(5).Scan(&top)
	filler := newPeopleFiller(token)
	for _, t := range top {
		filler.want(t.EmployeeID)
	}
	filler.load()
	for _, t := range top {
		response.TopPerformers = append(response.TopPerformers, topPerformer{
			Name:        filler.person(t.EmployeeID, t.EmployeeName).Name,
			Department:  tree.ref(t.DepartmentID, t.DepartmentName).Name,
			Score:       t.AvgScore,
			Evaluations: t.EvalCount,
		})
	}

	// 5. 最近 10 份考核
	var recent []models.KPIEvaluation
	models.DB.Preload("Template").Order("created_at DESC").Limit(10).Find(&recent)
	fillEvaluations(token, recent)
	for _, e := range recent {
		response.RecentEvaluations = append(response.RecentEvaluations, recentEvaluation{
			ID:         e.ID,
			Employee:   e.Employee.Name,
			Department: e.Department.Name,
			Template:   e.Template.Name,
			Score:      e.TotalScore,
			Status:     e.Status,
			Period:     e.Period,
			Year:       e.Year,
			Month:      e.Month,
			Quarter:    e.Quarter,
		})
	}

	c.JSON(http.StatusOK, gin.H{"data": response})
}
