package httpapi

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"

	"github.com/dootask/submittal/internal/auth"
	"github.com/dootask/submittal/internal/config"
	"github.com/dootask/submittal/internal/service"
	"github.com/dootask/submittal/internal/static"
)

type Server struct {
	cfg           *config.Config
	svc           *service.Service
	authenticator *auth.Authenticator
	staticHandler *static.Handler
}

func NewServer(cfg *config.Config, svc *service.Service, authenticator *auth.Authenticator) *Server {
	return &Server{
		cfg:           cfg,
		svc:           svc,
		authenticator: authenticator,
		staticHandler: static.NewHandler(cfg.StaticDir),
	}
}

func writeJSON(w http.ResponseWriter, status int, data any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(data)
}

func writeError(w http.ResponseWriter, status int, code, msg string, details ...map[string]any) {
	errObj := map[string]any{
		"code":    code,
		"message": msg,
	}
	if len(details) > 0 && details[0] != nil {
		errObj["details"] = details[0]
	}
	writeJSON(w, status, map[string]any{"error": errObj})
}

func handleServiceError(w http.ResponseWriter, err error) {
	var apiErr *service.APIError
	if errors.As(err, &apiErr) {
		writeError(w, apiErr.Status, apiErr.Code, apiErr.Message, apiErr.Details)
		return
	}
	switch {
	case errors.Is(err, service.ErrNotFound):
		writeError(w, http.StatusNotFound, "not_found", err.Error())
	case errors.Is(err, service.ErrForbidden):
		writeError(w, http.StatusForbidden, "forbidden", err.Error())
	case errors.Is(err, service.ErrConflict):
		writeError(w, http.StatusConflict, "conflict", err.Error())
	case errors.Is(err, service.ErrGone):
		writeError(w, http.StatusGone, "gone", err.Error())
	case errors.Is(err, service.ErrBadRequest):
		writeError(w, http.StatusBadRequest, "bad_request", err.Error())
	default:
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
	}
}

func decodeJSON(r *http.Request, dst any) error {
	defer r.Body.Close()
	lim := io.LimitReader(r.Body, 8<<20)
	dec := json.NewDecoder(lim)
	if err := dec.Decode(dst); err != nil {
		if errors.Is(err, io.EOF) {
			return nil
		}
		return err
	}
	return nil
}

func parseID(raw string) (int64, bool) {
	n, err := strconv.ParseInt(strings.TrimSpace(raw), 10, 64)
	return n, err == nil && n > 0
}

func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	p := r.URL.Path
	if strings.HasPrefix(p, static.BasePath+"/api/") || p == static.BasePath+"/api" {
		p = strings.TrimPrefix(p, static.BasePath)
	}

	if strings.HasPrefix(p, "/api/") || p == "/api" {
		s.serveAPI(w, r, p)
		return
	}
	s.staticHandler.ServeHTTP(w, r)
}

func (s *Server) serveAPI(w http.ResponseWriter, r *http.Request, p string) {
	// Health endpoint (unauthenticated)
	if p == "/api/health" && r.Method == http.MethodGet {
		writeJSON(w, http.StatusOK, map[string]any{
			"status":  "ok",
			"service": "submittal",
			"version": s.cfg.Version,
		})
		return
	}

	// Public share link read-only view (strictly token-scoped)
	if strings.HasPrefix(p, "/api/public/share/") && r.Method == http.MethodGet {
		token := strings.Trim(strings.TrimPrefix(p, "/api/public/share/"), "/")
		if token == "" || strings.Contains(token, "/") {
			writeError(w, http.StatusNotFound, "not_found", "Invalid share token")
			return
		}
		view, err := s.svc.GetPublicShareView(token)
		if err != nil {
			handleServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, view)
		return
	}

	// All other API endpoints require verified Bearer app token
	user := s.authenticator.Resolve(r)
	if user == nil {
		writeError(w, http.StatusUnauthorized, "unauthorized", "Valid Bearer token is required")
		return
	}

	// Idempotency check for POST mutations
	idemKey := strings.TrimSpace(r.Header.Get("Idempotency-Key"))
	if r.Method == http.MethodPost && idemKey != "" {
		if code, cached, ok := s.svc.CheckIdempotency(idemKey, r.Method, p, user.UserID); ok {
			w.Header().Set("Content-Type", "application/json; charset=utf-8")
			w.Header().Set("X-Idempotency-Replayed", "true")
			w.WriteHeader(code)
			_, _ = w.Write(cached)
			return
		}
	}

	respondIdem := func(status int, payload any) {
		if r.Method == http.MethodPost && idemKey != "" {
			s.svc.SaveIdempotency(idemKey, r.Method, p, user.UserID, status, payload)
		}
		writeJSON(w, status, payload)
	}

	switch {
	case p == "/api/me" && r.Method == http.MethodGet:
		writeJSON(w, http.StatusOK, map[string]any{
			"user":            user,
			"orgName":         s.cfg.OrgName,
			"defaultTimezone": s.cfg.DefaultTimezone,
			"maxUploadMb":     s.cfg.MaxUploadMB,
			"version":         s.cfg.Version,
		})
		return

	case p == "/api/unified-search" && r.Method == http.MethodGet:
		s.handleUnifiedSearch(w, r, user)
		return

	case p == "/api/dashboard" && r.Method == http.MethodGet:
		dash, err := s.svc.GetDashboard()
		if err != nil {
			handleServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, dash)
		return

	case p == "/api/metrics" && r.Method == http.MethodGet:
		m, err := s.svc.GetMetrics()
		if err != nil {
			handleServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, m)
		return

	case p == "/api/submittals" && r.Method == http.MethodGet:
		q := r.URL.Query()
		page, _ := strconv.Atoi(q.Get("page"))
		pageSize, _ := strconv.Atoi(q.Get("page_size"))
		if pageSize == 0 {
			pageSize, _ = strconv.Atoi(q.Get("pageSize"))
		}
		res, err := s.svc.ListSubmittals(service.ListFilter{
			Project:    q.Get("project"),
			Type:       q.Get("type"),
			Discipline: q.Get("discipline"),
			Status:     q.Get("status"),
			Revision:   q.Get("revision"),
			DateFrom:   q.Get("date_from"),
			DateTo:     q.Get("date_to"),
			Page:       page,
			PageSize:   pageSize,
		})
		if err != nil {
			handleServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, res)
		return

	case p == "/api/submittals" && r.Method == http.MethodPost:
		var in service.CreateSubmittalInput
		if err := decodeJSON(r, &in); err != nil {
			writeError(w, http.StatusBadRequest, "bad_json", err.Error())
			return
		}
		detail, err := s.svc.CreateSubmittal(user, in)
		if err != nil {
			handleServiceError(w, err)
			return
		}
		respondIdem(http.StatusCreated, detail)
		return

	case p == "/api/submittals/export.csv" && r.Method == http.MethodGet:
		q := r.URL.Query()
		csvBytes, err := s.svc.ExportCSV(service.ListFilter{
			Project:    q.Get("project"),
			Type:       q.Get("type"),
			Discipline: q.Get("discipline"),
			Status:     q.Get("status"),
			Revision:   q.Get("revision"),
			DateFrom:   q.Get("date_from"),
			DateTo:     q.Get("date_to"),
		})
		if err != nil {
			handleServiceError(w, err)
			return
		}
		w.Header().Set("Content-Type", "text/csv; charset=utf-8")
		w.Header().Set("Content-Disposition", `attachment; filename="submittals-export.csv"`)
		w.Header().Set("Cache-Control", "no-store")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(csvBytes)
		return

	case p == "/api/submittals/import/preview" && r.Method == http.MethodPost:
		raw, err := readCSVPayload(r)
		if err != nil {
			writeError(w, http.StatusBadRequest, "bad_csv_request", err.Error())
			return
		}
		res, err := s.svc.PreviewCSVImport(raw)
		if err != nil {
			handleServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, res)
		return

	case p == "/api/submittals/import/commit" && r.Method == http.MethodPost:
		raw, err := readCSVPayload(r)
		if err != nil {
			writeError(w, http.StatusBadRequest, "bad_csv_request", err.Error())
			return
		}
		res, err := s.svc.CommitCSVImport(user, raw)
		if err != nil {
			handleServiceError(w, err)
			return
		}
		respondIdem(http.StatusOK, res)
		return

	case p == "/api/acknowledgements" && r.Method == http.MethodPost:
		var in service.AcknowledgeInput
		if err := decodeJSON(r, &in); err != nil {
			writeError(w, http.StatusBadRequest, "bad_json", err.Error())
			return
		}
		ack, err := s.svc.AcknowledgeDistribution(user, in)
		if err != nil {
			handleServiceError(w, err)
			return
		}
		respondIdem(http.StatusCreated, ack)
		return
	}

	// Dynamic routes: /api/submittals/{id}... , /api/reviews/{id}/... , /api/conditions/{id}/close , /api/files/{id}/download
	parts := strings.Split(strings.Trim(p, "/"), "/")
	if len(parts) >= 3 && parts[0] == "api" {
		switch parts[1] {
		case "submittals":
			id, ok := parseID(parts[2])
			if !ok {
				writeError(w, http.StatusBadRequest, "invalid_id", "Invalid submittal ID")
				return
			}
			if len(parts) == 3 {
				if r.Method == http.MethodGet {
					detail, err := s.svc.GetSubmittalDetail(id)
					if err != nil {
						handleServiceError(w, err)
						return
					}
					writeJSON(w, http.StatusOK, detail)
					return
				}
				if r.Method == http.MethodDelete {
					if err := s.svc.DeleteSubmittal(user, id); err != nil {
						handleServiceError(w, err)
						return
					}
					writeJSON(w, http.StatusOK, map[string]any{"deleted": true, "id": id})
					return
				}
			}
			if len(parts) == 4 {
				action := parts[3]
				switch {
				case action == "revisions" && r.Method == http.MethodPost:
					var in service.CreateRevisionInput
					if err := decodeJSON(r, &in); err != nil {
						writeError(w, http.StatusBadRequest, "bad_json", err.Error())
						return
					}
					detail, err := s.svc.CreateRevision(user, id, in)
					if err != nil {
						handleServiceError(w, err)
						return
					}
					respondIdem(http.StatusCreated, detail)
					return

				case action == "files" && r.Method == http.MethodPost:
					s.handleFileUpload(w, r, user, id, respondIdem)
					return

				case action == "precheck" && r.Method == http.MethodPost:
					var in service.PrecheckInput
					if err := decodeJSON(r, &in); err != nil {
						writeError(w, http.StatusBadRequest, "bad_json", err.Error())
						return
					}
					detail, err := s.svc.PrecheckSubmittal(user, id, in)
					if err != nil {
						handleServiceError(w, err)
						return
					}
					respondIdem(http.StatusOK, detail)
					return

				case action == "submit" && r.Method == http.MethodPost:
					var in service.SubmitInput
					if err := decodeJSON(r, &in); err != nil {
						writeError(w, http.StatusBadRequest, "bad_json", err.Error())
						return
					}
					detail, err := s.svc.SubmitForReview(user, id, in)
					if err != nil {
						handleServiceError(w, err)
						return
					}
					respondIdem(http.StatusOK, detail)
					return

				case action == "reviews" && r.Method == http.MethodPost:
					var in service.ConfigureReviewRouteInput
					if err := decodeJSON(r, &in); err != nil {
						writeError(w, http.StatusBadRequest, "bad_json", err.Error())
						return
					}
					route, err := s.svc.ConfigureReviewRoute(user, id, in)
					if err != nil {
						handleServiceError(w, err)
						return
					}
					respondIdem(http.StatusCreated, route)
					return

				case action == "distribute" && r.Method == http.MethodPost:
					var in service.DistributeInput
					if err := decodeJSON(r, &in); err != nil {
						writeError(w, http.StatusBadRequest, "bad_json", err.Error())
						return
					}
					detail, err := s.svc.DistributeSubmittal(user, id, in)
					if err != nil {
						handleServiceError(w, err)
						return
					}
					respondIdem(http.StatusOK, detail)
					return

				case action == "package" && r.Method == http.MethodGet:
					revID, _ := parseID(r.URL.Query().Get("revisionId"))
					if revID == 0 {
						revID, _ = parseID(r.URL.Query().Get("revision_id"))
					}
					pdfBytes, fileName, sha, err := s.svc.GetPackageDownload(id, revID)
					if err != nil {
						handleServiceError(w, err)
						return
					}
					w.Header().Set("Content-Type", "application/pdf")
					w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s"`, fileName))
					w.Header().Set("X-Package-SHA256", sha)
					w.Header().Set("Cache-Control", "no-store")
					w.WriteHeader(http.StatusOK)
					_, _ = w.Write(pdfBytes)
					return

				case action == "clock" && r.Method == http.MethodPost:
					var in service.ClockControlInput
					if err := decodeJSON(r, &in); err != nil {
						writeError(w, http.StatusBadRequest, "bad_json", err.Error())
						return
					}
					detail, err := s.svc.ControlWorkdayClock(user, id, in)
					if err != nil {
						handleServiceError(w, err)
						return
					}
					respondIdem(http.StatusOK, detail)
					return

				case action == "share" && r.Method == http.MethodPost:
					var in service.CreateShareLinkInput
					if err := decodeJSON(r, &in); err != nil {
						writeError(w, http.StatusBadRequest, "bad_json", err.Error())
						return
					}
					link, err := s.svc.CreateShareLink(user, id, in)
					if err != nil {
						handleServiceError(w, err)
						return
					}
					respondIdem(http.StatusCreated, link)
					return

				case action == "ai-summary" && r.Method == http.MethodGet:
					detail, err := s.svc.GetSubmittalDetail(id)
					if err != nil {
						handleServiceError(w, err)
						return
					}
					writeJSON(w, http.StatusOK, buildAISummary(detail))
					return
				}
			}

		case "reviews":
			stepID, ok := parseID(parts[2])
			if !ok {
				writeError(w, http.StatusBadRequest, "invalid_id", "Invalid review step ID")
				return
			}
			if len(parts) == 4 && parts[3] == "comment" && r.Method == http.MethodPost {
				var in service.AddCommentInput
				if err := decodeJSON(r, &in); err != nil {
					writeError(w, http.StatusBadRequest, "bad_json", err.Error())
					return
				}
				comment, err := s.svc.AddReviewComment(user, stepID, in)
				if err != nil {
					handleServiceError(w, err)
					return
				}
				respondIdem(http.StatusCreated, comment)
				return
			}
			if len(parts) == 4 && parts[3] == "decision" && r.Method == http.MethodPost {
				var in service.ReviewDecisionInput
				if err := decodeJSON(r, &in); err != nil {
					writeError(w, http.StatusBadRequest, "bad_json", err.Error())
					return
				}
				detail, err := s.svc.SubmitReviewDecision(user, stepID, in)
				if err != nil {
					handleServiceError(w, err)
					return
				}
				respondIdem(http.StatusOK, detail)
				return
			}

		case "conditions":
			condID, ok := parseID(parts[2])
			if !ok {
				writeError(w, http.StatusBadRequest, "invalid_id", "Invalid condition ID")
				return
			}
			if len(parts) == 4 && parts[3] == "close" && r.Method == http.MethodPost {
				var in service.CloseConditionInput
				if err := decodeJSON(r, &in); err != nil {
					writeError(w, http.StatusBadRequest, "bad_json", err.Error())
					return
				}
				cond, err := s.svc.CloseCondition(user, condID, in)
				if err != nil {
					handleServiceError(w, err)
					return
				}
				respondIdem(http.StatusOK, cond)
				return
			}

		case "files":
			fileID, ok := parseID(parts[2])
			if !ok {
				writeError(w, http.StatusBadRequest, "invalid_id", "Invalid file ID")
				return
			}
			if len(parts) == 4 && parts[3] == "download" && r.Method == http.MethodGet {
				raw, origName, mimeType, sha, err := s.svc.DownloadDocumentFile(fileID)
				if err != nil {
					handleServiceError(w, err)
					return
				}
				w.Header().Set("Content-Type", mimeType)
				w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s"`, origName))
				w.Header().Set("X-File-SHA256", sha)
				w.Header().Set("Cache-Control", "no-store")
				w.WriteHeader(http.StatusOK)
				_, _ = w.Write(raw)
				return
			}
		}
	}

	writeError(w, http.StatusNotFound, "not_found", "API route not found")
}

func (s *Server) handleUnifiedSearch(w http.ResponseWriter, r *http.Request, user *auth.User) {
	q := r.URL.Query()
	term := strings.TrimSpace(q.Get("term"))
	if term == "" {
		term = strings.TrimSpace(q.Get("q"))
	}
	limit := 10
	if raw := strings.TrimSpace(q.Get("limit")); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil {
			limit = n
		}
	}
	if limit < 1 {
		limit = 1
	} else if limit > 50 {
		limit = 50
	}
	offset := 0
	if raw := strings.TrimSpace(q.Get("cursor")); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil && n >= 0 {
			offset = n
		}
	}
	isEN := strings.HasPrefix(strings.ToLower(strings.TrimSpace(r.Header.Get("Accept-Language"))), "en")

	resp, err := s.svc.UnifiedSearch(user, term, limit, offset, isEN)
	if err != nil {
		handleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

func (s *Server) handleFileUpload(w http.ResponseWriter, r *http.Request, user *auth.User, submittalID int64, respondIdem func(int, any)) {
	ct := strings.ToLower(r.Header.Get("Content-Type"))
	if strings.HasPrefix(ct, "multipart/form-data") {
		maxMem := (s.cfg.MaxUploadMB + 2) << 20
		if err := r.ParseMultipartForm(maxMem); err != nil {
			writeError(w, http.StatusBadRequest, "invalid_multipart", err.Error())
			return
		}
		file, header, err := r.FormFile("file")
		if err != nil {
			writeError(w, http.StatusBadRequest, "missing_file", "Form field 'file' is required")
			return
		}
		defer file.Close()
		data, err := io.ReadAll(io.LimitReader(file, (s.cfg.MaxUploadMB+1)<<20))
		if err != nil {
			writeError(w, http.StatusBadRequest, "read_failed", err.Error())
			return
		}
		revID, _ := parseID(r.FormValue("revisionId"))
		pages, _ := strconv.Atoi(r.FormValue("pageCount"))
		cat := strings.TrimSpace(r.FormValue("fileCategory"))
		doc, err := s.svc.UploadDocumentFile(user, submittalID, revID, cat, header.Filename, data, pages)
		if err != nil {
			handleServiceError(w, err)
			return
		}
		respondIdem(http.StatusCreated, doc)
		return
	}

	// JSON base64 upload fallback for OpenAPI / CLI callers
	var in struct {
		RevisionID    int64  `json:"revisionId"`
		FileCategory  string `json:"fileCategory"`
		FileName      string `json:"fileName"`
		ContentBase64 string `json:"contentBase64"`
		PageCount     int    `json:"pageCount"`
	}
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "bad_json", err.Error())
		return
	}
	data, err := base64.StdEncoding.DecodeString(strings.TrimSpace(in.ContentBase64))
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_base64", "Invalid contentBase64 payload")
		return
	}
	doc, err := s.svc.UploadDocumentFile(user, submittalID, in.RevisionID, in.FileCategory, in.FileName, data, in.PageCount)
	if err != nil {
		handleServiceError(w, err)
		return
	}
	respondIdem(http.StatusCreated, doc)
}

func readCSVPayload(r *http.Request) ([]byte, error) {
	defer r.Body.Close()
	ct := strings.ToLower(r.Header.Get("Content-Type"))
	if strings.Contains(ct, "application/json") {
		var body struct {
			CSV string `json:"csv"`
		}
		if err := json.NewDecoder(io.LimitReader(r.Body, 4<<20)).Decode(&body); err != nil {
			return nil, err
		}
		return []byte(body.CSV), nil
	}
	return io.ReadAll(io.LimitReader(r.Body, 4<<20))
}

// buildAISummary generates a read-only compliance & naming gap summary (AI never approves!).
func buildAISummary(detail *service.SubmittalDetail) map[string]any {
	sub := detail.Submittal
	gaps := make([]string, 0)
	if strings.TrimSpace(sub.SpecSection) == "" {
		gaps = append(gaps, "规范条款未填写（建议补充国标或设计说明条款号）")
	}
	if strings.TrimSpace(sub.DrawingRef) == "" {
		gaps = append(gaps, "适用图纸号及版本缺失")
	}
	if sub.DrawingStatus == "superseded" {
		gaps = append(gaps, "所引用图纸已标记为废止，请更换至最新有效图纸版本")
	}
	if strings.TrimSpace(sub.ApplicableZones) == "" {
		gaps = append(gaps, "未限定适用楼栋/区域范围")
	}
	hasTestReport := false
	namingWarnings := make([]string, 0)
	for _, f := range detail.Files {
		if f.RevisionID == sub.CurrentRevisionID {
			if f.FileCategory == "test_report" {
				hasTestReport = true
			}
			if !strings.Contains(strings.ToUpper(f.OriginalName), sub.CurrentRevisionCode) {
				namingWarnings = append(namingWarnings, fmt.Sprintf("附件 %s 文件名未体现当前版本号 %s", f.OriginalName, sub.CurrentRevisionCode))
			}
		}
	}
	if (sub.SubmittalType == "sample" || sub.SubmittalType == "material" || sub.SubmittalType == "equipment") && !hasTestReport {
		gaps = append(gaps, "材料/设备/样品类报审建议附带第三方型式检测报告")
	}
	if sub.OpenConditionCount > 0 {
		gaps = append(gaps, fmt.Sprintf("当前版本存在 %d 项未关闭条件，发行前必须提交证据文件或现场记录关闭", sub.OpenConditionCount))
	}

	return map[string]any{
		"readOnly":       true,
		"notice":         "AI 仅做只读合规核查与摘要生成，不代替审查人作批准、退回或受控发行决定。",
		"submittalNo":    sub.SubmittalNo,
		"revisionCode":   sub.CurrentRevisionCode,
		"status":         sub.Status,
		"specGaps":       gaps,
		"namingWarnings": namingWarnings,
		"openConditions": sub.OpenConditionCount,
		"commentCount":   len(detail.Comments),
	}
}
