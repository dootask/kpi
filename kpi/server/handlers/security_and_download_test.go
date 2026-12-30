package handlers

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"

	"dootask-kpi-server/models"

	"github.com/gin-gonic/gin"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

func setupTestDB(t *testing.T) {
	t.Helper()
	prevDB := models.DB
	dbPath := filepath.Join(t.TempDir(), "test_kpi.db")
	db, err := gorm.Open(sqlite.Open(dbPath), &gorm.Config{
		Logger: logger.Default.LogMode(logger.Silent),
	})
	if err != nil {
		t.Fatalf("open test sqlite: %v", err)
	}
	models.DB = db
	if err := models.MigrateSchema(); err != nil {
		t.Fatalf("migrate test schema: %v", err)
	}
	t.Cleanup(func() {
		if sqlDB, err := db.DB(); err == nil {
			_ = sqlDB.Close()
		}
		models.DB = prevDB
	})
}

func testAuthMiddleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		uid, _ := strconv.ParseUint(c.GetHeader("X-Test-User-ID"), 10, 64)
		role := c.GetHeader("X-Test-Role")
		if role == "" {
			role = "employee"
		}
		name := c.GetHeader("X-Test-User-Name")
		if name == "" {
			name = fmt.Sprintf("User%d", uid)
		}
		var managed []uint
		if raw := strings.TrimSpace(c.GetHeader("X-Test-Managed-Depts")); raw != "" {
			for _, part := range strings.Split(raw, ",") {
				if n, err := strconv.ParseUint(strings.TrimSpace(part), 10, 64); err == nil && n > 0 {
					managed = append(managed, uint(n))
				}
			}
		}

		id := &identity{
			Person: models.Person{
				ID:       uint(uid),
				Name:     name,
				IsActive: true,
			},
			Role:                 role,
			ManagedDepartmentIDs: managed,
		}
		c.Set("is_authenticated", true)
		c.Set("dootask_token", "")
		c.Set("identity", id)
		c.Set("user_id", uint(uid))
		c.Set("user_name", name)
		c.Set("user_role", role)
		c.Next()
	}
}

func setupAuthorizedTestRouter(t *testing.T) *gin.Engine {
	t.Helper()
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.Use(BaseMiddleware())

	registerAPI := func(g *gin.RouterGroup) {
		g.GET("/download/exports/:randomKey", DownloadFile)
		g.GET("/download/backups/:randomKey", DownloadBackup)

		p := g.Group("/")
		p.Use(testAuthMiddleware())
		{
			p.GET("/evaluations/:id", GetEvaluation)
			p.PUT("/evaluations/:id", UpdateEvaluation)
			p.GET("/evaluations/employee/:employeeId", GetEmployeeEvaluations)
			p.GET("/evaluations/pending/:employeeId", GetPendingEvaluations)
			p.GET("/evaluations/:id/comments", GetEvaluationComments)
			p.POST("/evaluations/:id/comments", CreateEvaluationComment)
			p.GET("/evaluations/:id/invitations", GetEvaluationInvitations)

			p.GET("/scores/evaluation/:evaluationId", GetEvaluationScores)
			p.PUT("/scores/:id/self", UpdateSelfScore)
			p.PUT("/scores/:id/manager", UpdateManagerScore)
			p.PUT("/scores/:id/hr", RoleMiddleware("hr"), UpdateHRScore)

			p.GET("/export/evaluation/:id", RoleMiddleware("hr", "manager"), ExportEvaluationToExcel)
			p.GET("/export/period/:period", RoleMiddleware("hr", "manager"), ExportPeriodToExcel)

			p.POST("/backup", RoleMiddleware("hr"), CreateBackup)
			p.GET("/backup", RoleMiddleware("hr"), GetBackupHistory)
			p.GET("/backup/download/:filename", RoleMiddleware("hr"), GenerateBackupDownloadURL)
		}
	}

	registerAPI(r.Group("/api"))
	registerAPI(r.Group("/apps/kpi/api"))
	return r
}

func doJSONReq(r http.Handler, method, target string, body any, headers map[string]string) *httptest.ResponseRecorder {
	var buf bytes.Buffer
	if body != nil {
		_ = json.NewEncoder(&buf).Encode(body)
	}
	req := httptest.NewRequest(method, target, &buf)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	return w
}

func userHeaders(uid uint, role string, managedDepts ...uint) map[string]string {
	h := map[string]string{
		"X-Test-User-ID": strconv.FormatUint(uint64(uid), 10),
		"X-Test-Role":    role,
	}
	if len(managedDepts) > 0 {
		parts := make([]string, 0, len(managedDepts))
		for _, d := range managedDepts {
			parts = append(parts, strconv.FormatUint(uint64(d), 10))
		}
		h["X-Test-Managed-Depts"] = strings.Join(parts, ",")
	}
	return h
}

func seedTestEvaluation(t *testing.T, employeeID, deptID, evaluatorID uint, status string) (models.KPIEvaluation, []models.KPIScore) {
	t.Helper()
	tpl := models.KPITemplate{Name: "研发月度考核", Period: "monthly", IsActive: true}
	if err := models.DB.Create(&tpl).Error; err != nil {
		t.Fatalf("create template: %v", err)
	}
	item1 := models.KPIItem{TemplateID: tpl.ID, Name: "交付质量", MaxScore: 50, Order: 1}
	item2 := models.KPIItem{TemplateID: tpl.ID, Name: "协作效率", MaxScore: 50, Order: 2}
	if err := models.DB.Create(&item1).Error; err != nil {
		t.Fatalf("create item1: %v", err)
	}
	if err := models.DB.Create(&item2).Error; err != nil {
		t.Fatalf("create item2: %v", err)
	}

	month := 12
	evalID := evaluatorID
	eval := models.KPIEvaluation{
		EmployeeID:     employeeID,
		EmployeeName:   "员工A",
		DepartmentID:   deptID,
		DepartmentName: "研发部",
		EvaluatorID:    &evalID,
		EvaluatorName:  "主管M",
		TemplateID:     tpl.ID,
		Period:         "monthly",
		Year:           2026,
		Month:          &month,
		Status:         status,
	}
	if err := models.DB.Create(&eval).Error; err != nil {
		t.Fatalf("create evaluation: %v", err)
	}

	s1 := models.KPIScore{EvaluationID: eval.ID, ItemID: item1.ID}
	s2 := models.KPIScore{EvaluationID: eval.ID, ItemID: item2.ID}
	if err := models.DB.Create(&s1).Error; err != nil {
		t.Fatalf("create score1: %v", err)
	}
	if err := models.DB.Create(&s2).Error; err != nil {
		t.Fatalf("create score2: %v", err)
	}
	return eval, []models.KPIScore{s1, s2}
}

func TestIDOR_EvaluationAndScoreAccess(t *testing.T) {
	setupTestDB(t)
	r := setupAuthorizedTestRouter(t)

	eval, scores := seedTestEvaluation(t, 101, 10, 201, "pending")

	// 添加有效受邀人 301 与已撤销受邀人 302
	if err := models.DB.Create(&models.EvaluationInvitation{
		EvaluationID: eval.ID,
		InviterID:    900,
		InviteeID:    301,
		Status:       "accepted",
	}).Error; err != nil {
		t.Fatalf("create active invitation: %v", err)
	}
	if err := models.DB.Create(&models.EvaluationInvitation{
		EvaluationID: eval.ID,
		InviterID:    900,
		InviteeID:    302,
		Status:       "cancelled",
	}).Error; err != nil {
		t.Fatalf("create cancelled invitation: %v", err)
	}

	otherEmp := userHeaders(102, "employee")
	otherMgr := userHeaders(203, "manager", 99)
	owner := userHeaders(101, "employee")
	evaluator := userHeaders(201, "manager", 10)
	teamMgr := userHeaders(202, "manager", 10)
	activeInvitee := userHeaders(301, "employee")
	cancelledInvitee := userHeaders(302, "employee")
	hr := userHeaders(900, "hr")

	t.Run("unrelated regular employee gets 403 on all read and write endpoints", func(t *testing.T) {
		checks := []struct {
			method string
			path   string
			body   any
		}{
			{http.MethodGet, fmt.Sprintf("/api/evaluations/%d", eval.ID), nil},
			{http.MethodGet, fmt.Sprintf("/api/scores/evaluation/%d", eval.ID), nil},
			{http.MethodPut, fmt.Sprintf("/api/evaluations/%d", eval.ID), map[string]any{
				"status":        "completed",
				"total_score":   100,
				"final_comment": "tampered by attacker",
			}},
			{http.MethodGet, fmt.Sprintf("/api/evaluations/%d/comments", eval.ID), nil},
			{http.MethodPost, fmt.Sprintf("/api/evaluations/%d/comments", eval.ID), map[string]any{"content": "spam"}},
			{http.MethodGet, fmt.Sprintf("/api/evaluations/%d/invitations", eval.ID), nil},
			{http.MethodGet, "/api/evaluations/employee/101", nil},
			{http.MethodGet, "/api/evaluations/pending/101", nil},
			{http.MethodPut, fmt.Sprintf("/api/scores/%d/self", scores[0].ID), map[string]any{"self_score": 50}},
			{http.MethodPut, fmt.Sprintf("/api/scores/%d/manager", scores[0].ID), map[string]any{"manager_score": 50}},
		}
		for _, tc := range checks {
			w := doJSONReq(r, tc.method, tc.path, tc.body, otherEmp)
			if w.Code != http.StatusForbidden {
				t.Fatalf("%s %s by unrelated employee: expected 403, got %d (%s)", tc.method, tc.path, w.Code, w.Body.String())
			}
		}

		// 确认主记录未被篡改
		var fresh models.KPIEvaluation
		models.DB.First(&fresh, eval.ID)
		if fresh.Status != "pending" || fresh.FinalComment != "" || fresh.TotalScore != 0 {
			t.Fatalf("evaluation tampered: %+v", fresh)
		}
	})

	t.Run("unrelated department manager and cancelled invitee get 403", func(t *testing.T) {
		for name, h := range map[string]map[string]string{
			"unrelated_manager": otherMgr,
			"cancelled_invitee": cancelledInvitee,
		} {
			for _, ep := range []string{
				fmt.Sprintf("/api/evaluations/%d", eval.ID),
				fmt.Sprintf("/api/scores/evaluation/%d", eval.ID),
				fmt.Sprintf("/api/evaluations/%d/comments", eval.ID),
			} {
				w := doJSONReq(r, http.MethodGet, ep, nil, h)
				if w.Code != http.StatusForbidden {
					t.Fatalf("%s GET %s: expected 403, got %d", name, ep, w.Code)
				}
			}
			wPut := doJSONReq(r, http.MethodPut, fmt.Sprintf("/api/evaluations/%d", eval.ID), map[string]any{
				"final_comment": "unauthorized",
			}, h)
			if wPut.Code != http.StatusForbidden {
				t.Fatalf("%s PUT evaluation: expected 403, got %d", name, wPut.Code)
			}
		}
		// 有效受邀人只读，不能 PUT 修改主评估记录
		wInvPut := doJSONReq(r, http.MethodPut, fmt.Sprintf("/api/evaluations/%d", eval.ID), map[string]any{
			"status": "completed",
		}, activeInvitee)
		if wInvPut.Code != http.StatusForbidden {
			t.Fatalf("active invitee PUT evaluation: expected 403, got %d", wInvPut.Code)
		}
	})

	t.Run("authorized viewers can read evaluation and scores", func(t *testing.T) {
		viewers := map[string]map[string]string{
			"owner":          owner,
			"evaluator":      evaluator,
			"team_manager":   teamMgr,
			"active_invitee": activeInvitee,
			"hr":             hr,
		}
		for name, h := range viewers {
			wEval := doJSONReq(r, http.MethodGet, fmt.Sprintf("/api/evaluations/%d", eval.ID), nil, h)
			if wEval.Code != http.StatusOK {
				t.Fatalf("%s GET evaluation: expected 200, got %d (%s)", name, wEval.Code, wEval.Body.String())
			}
			wScores := doJSONReq(r, http.MethodGet, fmt.Sprintf("/api/scores/evaluation/%d", eval.ID), nil, h)
			if wScores.Code != http.StatusOK {
				t.Fatalf("%s GET scores: expected 200, got %d (%s)", name, wScores.Code, wScores.Body.String())
			}
		}
	})

	t.Run("owner cannot tamper final_comment or jump status", func(t *testing.T) {
		badPayloads := []map[string]any{
			{"final_comment": "self-praise"},
			{"status": "completed", "total_score": 100},
			{"status": "manager_evaluated", "total_score": 100},
			{"has_objection": true, "objection_reason": "bypass"},
			{"status": "self_evaluated", "final_comment": "sneaky"},
		}
		for _, payload := range badPayloads {
			w := doJSONReq(r, http.MethodPut, fmt.Sprintf("/api/evaluations/%d", eval.ID), payload, owner)
			if w.Code != http.StatusForbidden {
				t.Fatalf("owner tampered payload %v: expected 403, got %d (%s)", payload, w.Code, w.Body.String())
			}
		}
	})

	t.Run("legitimate full lifecycle works and ignores forged client total_score", func(t *testing.T) {
		// 1. 员工填写自评并提交自评（即使客户端伪造 total_score=999，服务端按自评明细重算为 40）
		if w := doJSONReq(r, http.MethodPut, fmt.Sprintf("/api/scores/%d/self", scores[0].ID), map[string]any{"self_score": 18, "self_comment": "ok"}, owner); w.Code != http.StatusOK {
			t.Fatalf("self score 1: %d %s", w.Code, w.Body.String())
		}
		if w := doJSONReq(r, http.MethodPut, fmt.Sprintf("/api/scores/%d/self", scores[1].ID), map[string]any{"self_score": 22, "self_comment": "ok"}, owner); w.Code != http.StatusOK {
			t.Fatalf("self score 2: %d %s", w.Code, w.Body.String())
		}
		if w := doJSONReq(r, http.MethodPut, fmt.Sprintf("/api/evaluations/%d", eval.ID), map[string]any{"status": "self_evaluated", "total_score": 999}, owner); w.Code != http.StatusOK {
			t.Fatalf("submit self eval: %d %s", w.Code, w.Body.String())
		}
		var cur models.KPIEvaluation
		models.DB.First(&cur, eval.ID)
		if cur.Status != "self_evaluated" || cur.TotalScore != 40 {
			t.Fatalf("after self submit: status=%s total=%.1f, want self_evaluated/40", cur.Status, cur.TotalScore)
		}

		// 2. 评分人填写主管评分并提交（服务端重算为 45，忽略伪造 888）
		if w := doJSONReq(r, http.MethodPut, fmt.Sprintf("/api/scores/%d/manager", scores[0].ID), map[string]any{"manager_score": 20, "manager_comment": "good"}, evaluator); w.Code != http.StatusOK {
			t.Fatalf("manager score 1: %d %s", w.Code, w.Body.String())
		}
		if w := doJSONReq(r, http.MethodPut, fmt.Sprintf("/api/scores/%d/manager", scores[1].ID), map[string]any{"manager_score": 25, "manager_comment": "good"}, evaluator); w.Code != http.StatusOK {
			t.Fatalf("manager score 2: %d %s", w.Code, w.Body.String())
		}
		if w := doJSONReq(r, http.MethodPut, fmt.Sprintf("/api/evaluations/%d", eval.ID), map[string]any{"status": "manager_evaluated", "total_score": 888}, evaluator); w.Code != http.StatusOK {
			t.Fatalf("submit manager eval: %d %s", w.Code, w.Body.String())
		}
		models.DB.First(&cur, eval.ID)
		if cur.Status != "manager_evaluated" || cur.TotalScore != 45 {
			t.Fatalf("after manager submit: status=%s total=%.1f, want manager_evaluated/45", cur.Status, cur.TotalScore)
		}

		// 3. HR 审核并推进至待确认
		if w := doJSONReq(r, http.MethodPut, fmt.Sprintf("/api/scores/%d/hr", scores[0].ID), map[string]any{"hr_score": 21, "hr_comment": "hr"}, hr); w.Code != http.StatusOK {
			t.Fatalf("hr score 1: %d %s", w.Code, w.Body.String())
		}
		if w := doJSONReq(r, http.MethodPut, fmt.Sprintf("/api/scores/%d/hr", scores[1].ID), map[string]any{"hr_score": 26, "hr_comment": "hr"}, hr); w.Code != http.StatusOK {
			t.Fatalf("hr score 2: %d %s", w.Code, w.Body.String())
		}
		if w := doJSONReq(r, http.MethodPut, fmt.Sprintf("/api/evaluations/%d", eval.ID), map[string]any{"status": "pending_confirm", "total_score": 47}, hr); w.Code != http.StatusOK {
			t.Fatalf("hr review submit: %d %s", w.Code, w.Body.String())
		}

		// 4. 员工确认最终得分（即使客户端传 total_score=999，服务端重算为 47）
		if w := doJSONReq(r, http.MethodPut, fmt.Sprintf("/api/evaluations/%d", eval.ID), map[string]any{"status": "completed", "total_score": 999}, owner); w.Code != http.StatusOK {
			t.Fatalf("employee confirm: %d %s", w.Code, w.Body.String())
		}
		models.DB.First(&cur, eval.ID)
		if cur.Status != "completed" || cur.TotalScore != 47 {
			t.Fatalf("after confirm: status=%s total=%.1f, want completed/47", cur.Status, cur.TotalScore)
		}
	})
}

func TestDownloadURLs_SameOriginRelativePaths(t *testing.T) {
	// 切到临时工作目录，避免在源码树创建 db/v2/backups 或 public/exports
	origWD, err := os.Getwd()
	if err != nil {
		t.Fatalf("getwd: %v", err)
	}
	tmpWD := t.TempDir()
	if err := os.Chdir(tmpWD); err != nil {
		t.Fatalf("chdir: %v", err)
	}
	t.Cleanup(func() { _ = os.Chdir(origWD) })

	setupTestDB(t)
	r := setupAuthorizedTestRouter(t)
	eval, _ := seedTestEvaluation(t, 101, 10, 201, "completed")

	// 模拟 HTTP 宿主 + 反代强传 X-Forwarded-Proto: https（原 ERR_SSL_PROTOCOL_ERROR 触发场景）
	hrProxyHeaders := userHeaders(900, "hr")
	hrProxyHeaders["X-Forwarded-Proto"] = "https"
	hrProxyHeaders["X-Forwarded-Host"] = "192.168.1.10:2222/apps/kpi"

	assertSameOriginRelative := func(t *testing.T, fieldName, rawURL, wantPrefix string) {
		t.Helper()
		if strings.HasPrefix(rawURL, "https://") || strings.HasPrefix(rawURL, "http://") {
			t.Fatalf("%s must not be hardcoded absolute URL, got %q", fieldName, rawURL)
		}
		if !strings.HasPrefix(rawURL, wantPrefix) {
			t.Fatalf("%s = %q, want prefix %q", fieldName, rawURL, wantPrefix)
		}
	}

	t.Run("export period returns relative file_url and is downloadable", func(t *testing.T) {
		w := doJSONReq(r, http.MethodGet, "/api/export/period/monthly?year=2026&month=12", nil, hrProxyHeaders)
		if w.Code != http.StatusOK {
			t.Fatalf("export period: expected 200, got %d (%s)", w.Code, w.Body.String())
		}
		var resp ExportResponse
		if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil {
			t.Fatalf("unmarshal export response: %v", err)
		}
		assertSameOriginRelative(t, "file_url", resp.FileURL, "/apps/kpi/api/download/exports/")

		wDl := doJSONReq(r, http.MethodGet, resp.FileURL, nil, nil)
		if wDl.Code != http.StatusOK {
			t.Fatalf("download exported period file %s: expected 200, got %d", resp.FileURL, wDl.Code)
		}
	})

	t.Run("export evaluation returns relative file_url and is downloadable", func(t *testing.T) {
		w := doJSONReq(r, http.MethodGet, fmt.Sprintf("/api/export/evaluation/%d", eval.ID), nil, hrProxyHeaders)
		if w.Code != http.StatusOK {
			t.Fatalf("export evaluation: expected 200, got %d (%s)", w.Code, w.Body.String())
		}
		var resp ExportResponse
		if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil {
			t.Fatalf("unmarshal export response: %v", err)
		}
		assertSameOriginRelative(t, "file_url", resp.FileURL, "/apps/kpi/api/download/exports/")

		wDl := doJSONReq(r, http.MethodGet, resp.FileURL, nil, nil)
		if wDl.Code != http.StatusOK {
			t.Fatalf("download exported evaluation file %s: expected 200, got %d", resp.FileURL, wDl.Code)
		}
	})

	t.Run("backup history and backup download URL return relative paths and are downloadable", func(t *testing.T) {
		wCreate := doJSONReq(r, http.MethodPost, "/api/backup", nil, hrProxyHeaders)
		if wCreate.Code != http.StatusOK {
			t.Fatalf("create backup: expected 200, got %d (%s)", wCreate.Code, wCreate.Body.String())
		}
		var created BackupResponse
		if err := json.Unmarshal(wCreate.Body.Bytes(), &created); err != nil {
			t.Fatalf("unmarshal backup create: %v", err)
		}

		wHist := doJSONReq(r, http.MethodGet, "/api/backup", nil, hrProxyHeaders)
		if wHist.Code != http.StatusOK {
			t.Fatalf("backup history: expected 200, got %d (%s)", wHist.Code, wHist.Body.String())
		}
		var hist struct {
			Data []BackupHistoryResponse `json:"data"`
		}
		if err := json.Unmarshal(wHist.Body.Bytes(), &hist); err != nil {
			t.Fatalf("unmarshal backup history: %v", err)
		}
		if len(hist.Data) == 0 {
			t.Fatal("expected at least 1 backup in history")
		}
		assertSameOriginRelative(t, "history.download_url", hist.Data[0].DownloadURL, "/apps/kpi/api/download/backups/")

		wDlHist := doJSONReq(r, http.MethodGet, hist.Data[0].DownloadURL, nil, nil)
		if wDlHist.Code != http.StatusOK {
			t.Fatalf("download backup via history url %s: expected 200, got %d", hist.Data[0].DownloadURL, wDlHist.Code)
		}

		wGen := doJSONReq(r, http.MethodGet, "/api/backup/download/"+created.FileName, nil, hrProxyHeaders)
		if wGen.Code != http.StatusOK {
			t.Fatalf("generate backup download url: expected 200, got %d (%s)", wGen.Code, wGen.Body.String())
		}
		var genResp struct {
			DownloadURL string `json:"download_url"`
		}
		if err := json.Unmarshal(wGen.Body.Bytes(), &genResp); err != nil {
			t.Fatalf("unmarshal generated url: %v", err)
		}
		assertSameOriginRelative(t, "generated.download_url", genResp.DownloadURL, "/apps/kpi/api/download/backups/")

		wDlGen := doJSONReq(r, http.MethodGet, genResp.DownloadURL, nil, nil)
		if wDlGen.Code != http.StatusOK {
			t.Fatalf("download backup via generated random key %s: expected 200, got %d", genResp.DownloadURL, wDlGen.Code)
		}
	})
}
