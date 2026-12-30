package service

import (
	"bytes"
	"encoding/csv"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"strings"

	"github.com/google/uuid"
)

// PreviewCSVBatch parses a UTF-8 (with optional BOM) CSV for a template and validates every row.
// Columns expected: title, and for each role `<roleKey>_name`, `<roleKey>_email`, `<roleKey>_passcode` (optional),
// plus `var_<varKey>` for template variables.
func (s *Service) PreviewCSVBatch(u *UserContext, templateID string, csvBytes []byte) ([]CSVBatchRow, error) {
	tpl, err := s.GetTemplate(u, templateID)
	if err != nil {
		return nil, err
	}
	// Strip UTF-8 BOM if present
	csvBytes = bytes.TrimPrefix(csvBytes, []byte{0xEF, 0xBB, 0xBF})

	r := csv.NewReader(bytes.NewReader(csvBytes))
	r.FieldsPerRecord = -1
	header, err := r.Read()
	if err != nil {
		return nil, fmt.Errorf("%w: failed to read CSV header: %v", ErrValidation, err)
	}

	colIdx := make(map[string]int, len(header))
	for i, h := range header {
		colIdx[strings.ToLower(strings.TrimSpace(h))] = i
	}

	getCol := func(record []string, name string) string {
		idx, ok := colIdx[strings.ToLower(name)]
		if !ok || idx >= len(record) {
			return ""
		}
		return strings.TrimSpace(record[idx])
	}

	rows := make([]CSVBatchRow, 0)
	rowNum := 1
	for {
		rec, err := r.Read()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			rows = append(rows, CSVBatchRow{
				RowNumber: rowNum,
				Valid:     false,
				Errors:    []string{"Malformed CSV row: " + err.Error()},
				Status:    "failed",
			})
			rowNum++
			continue
		}
		rowNum++
		if len(rec) == 0 || (len(rec) == 1 && strings.TrimSpace(rec[0]) == "") {
			continue
		}

		title := getCol(rec, "title")
		if title == "" {
			title = fmt.Sprintf("%s #%d", tpl.Name, rowNum-1)
		}

		rowErrors := make([]string, 0)
		recipients := make([]CreateRecipientInput, 0, len(tpl.Roles))
		for _, role := range tpl.Roles {
			name := getCol(rec, role.RoleKey+"_name")
			email := getCol(rec, role.RoleKey+"_email")
			passcode := getCol(rec, role.RoleKey+"_passcode")
			if name == "" && len(tpl.Roles) == 1 {
				name = getCol(rec, "name")
				email = getCol(rec, "email")
				passcode = getCol(rec, "passcode")
			}
			if name == "" {
				rowErrors = append(rowErrors, fmt.Sprintf("Missing %s_name", role.RoleKey))
			}
			if email != "" && !strings.Contains(email, "@") {
				rowErrors = append(rowErrors, fmt.Sprintf("Invalid email for %s: %s", role.RoleKey, email))
			}
			recipients = append(recipients, CreateRecipientInput{
				RoleKey:   role.RoleKey,
				RoleLabel: role.RoleLabel,
				RoleType:  role.RoleType,
				StepOrder: role.StepOrder,
				AuthLevel: "external_passcode",
				Name:      name,
				Email:     email,
				Passcode:  passcode,
			})
		}

		vars := make(map[string]string)
		for _, v := range tpl.Variables {
			if val := getCol(rec, "var_"+v.Key); val != "" {
				vars[v.Key] = val
			} else if val := getCol(rec, v.Key); val != "" {
				vars[v.Key] = val
			}
		}

		rows = append(rows, CSVBatchRow{
			RowNumber:  rowNum - 1,
			Title:      title,
			Recipients: recipients,
			Variables:  vars,
			Valid:      len(rowErrors) == 0,
			Errors:     rowErrors,
			Status:     "pending",
		})
	}

	if len(rows) == 0 {
		return nil, fmt.Errorf("%w: CSV contains no data rows", ErrValidation)
	}
	if len(rows) > 1000 {
		return nil, fmt.Errorf("%w: CSV exceeds 1000 row limit per batch", ErrValidation)
	}
	return rows, nil
}

func (s *Service) ExecuteCSVBatch(u *UserContext, templateID, expiresAt string, rows []CSVBatchRow) (*CSVBatch, error) {
	tpl, err := s.GetTemplate(u, templateID)
	if err != nil {
		return nil, err
	}
	if len(rows) == 0 {
		return nil, fmt.Errorf("%w: no batch rows provided", ErrValidation)
	}

	batchID := uuid.NewString()
	now := nowUTC()
	successCnt := 0
	failedCnt := 0

	for i := range rows {
		if !rows[i].Valid {
			rows[i].Status = "failed"
			if rows[i].ErrorDetail == "" && len(rows[i].Errors) > 0 {
				rows[i].ErrorDetail = strings.Join(rows[i].Errors, "; ")
			}
			failedCnt++
			continue
		}
		env, err := s.CreateEnvelope(u, CreateEnvelopeInput{
			Title:      rows[i].Title,
			TemplateID: templateID,
			ExpiresAt:  expiresAt,
			SendNow:    true,
			Variables:  rows[i].Variables,
			Recipients: rows[i].Recipients,
			BatchID:    batchID,
		})
		if err != nil {
			rows[i].Status = "failed"
			rows[i].ErrorDetail = err.Error()
			failedCnt++
			continue
		}
		rows[i].Status = "success"
		rows[i].EnvelopeID = env.ID
		rows[i].EnvelopeNo = env.EnvelopeNo
		rows[i].ErrorDetail = ""
		successCnt++
	}

	rowsJSON, _ := json.Marshal(rows)
	_, err = s.db.Exec(`
		INSERT INTO csv_batches (id, template_id, template_name, sender_user_id, sender_name, total_rows, success_count, failed_count, rows_json, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, batchID, templateID, tpl.Name, u.UserID, u.Nickname, len(rows), successCnt, failedCnt, string(rowsJSON), now, now)
	if err != nil {
		return nil, err
	}

	return &CSVBatch{
		ID:           batchID,
		TemplateID:   templateID,
		TemplateName: tpl.Name,
		SenderUserID: u.UserID,
		SenderName:   u.Nickname,
		TotalRows:    len(rows),
		SuccessCount: successCnt,
		FailedCount:  failedCnt,
		Rows:         rows,
		CreatedAt:    now,
		UpdatedAt:    now,
	}, nil
}

func (s *Service) RetryCSVBatchFailed(u *UserContext, batchID string, updatedRows []CSVBatchRow) (*CSVBatch, error) {
	if u == nil {
		return nil, ErrForbidden
	}
	var batch CSVBatch
	var rowsJSON string
	err := s.db.QueryRow(`
		SELECT id, template_id, template_name, sender_user_id, sender_name, total_rows, success_count, failed_count, rows_json, created_at, updated_at
		FROM csv_batches WHERE id = ?
	`, batchID).Scan(&batch.ID, &batch.TemplateID, &batch.TemplateName, &batch.SenderUserID, &batch.SenderName, &batch.TotalRows, &batch.SuccessCount, &batch.FailedCount, &rowsJSON, &batch.CreatedAt, &batch.UpdatedAt)
	if err != nil {
		return nil, ErrNotFound
	}
	if !u.IsAdmin && batch.SenderUserID != u.UserID {
		return nil, ErrForbidden
	}
	_ = json.Unmarshal([]byte(rowsJSON), &batch.Rows)

	overrideByRow := make(map[int]CSVBatchRow)
	for _, ur := range updatedRows {
		overrideByRow[ur.RowNumber] = ur
	}

	successCnt := 0
	failedCnt := 0
	for i := range batch.Rows {
		if batch.Rows[i].Status == "success" {
			successCnt++
			continue
		}
		// Merge any user corrections for failed row
		if ov, ok := overrideByRow[batch.Rows[i].RowNumber]; ok {
			batch.Rows[i].Title = ov.Title
			batch.Rows[i].Recipients = ov.Recipients
			batch.Rows[i].Variables = ov.Variables
			batch.Rows[i].Valid = true
			batch.Rows[i].Errors = nil
		}
		env, err := s.CreateEnvelope(u, CreateEnvelopeInput{
			Title:      batch.Rows[i].Title,
			TemplateID: batch.TemplateID,
			SendNow:    true,
			Variables:  batch.Rows[i].Variables,
			Recipients: batch.Rows[i].Recipients,
			BatchID:    batch.ID,
		})
		if err != nil {
			batch.Rows[i].Status = "failed"
			batch.Rows[i].ErrorDetail = err.Error()
			failedCnt++
			continue
		}
		batch.Rows[i].Status = "success"
		batch.Rows[i].EnvelopeID = env.ID
		batch.Rows[i].EnvelopeNo = env.EnvelopeNo
		batch.Rows[i].ErrorDetail = ""
		successCnt++
	}

	batch.SuccessCount = successCnt
	batch.FailedCount = failedCnt
	batch.UpdatedAt = nowUTC()
	outJSON, _ := json.Marshal(batch.Rows)
	_, err = s.db.Exec(`UPDATE csv_batches SET success_count = ?, failed_count = ?, rows_json = ?, updated_at = ? WHERE id = ?`,
		batch.SuccessCount, batch.FailedCount, string(outJSON), batch.UpdatedAt, batch.ID)
	if err != nil {
		return nil, err
	}
	return &batch, nil
}

func (s *Service) ListCSVBatches(u *UserContext) ([]CSVBatch, error) {
	if u == nil {
		return nil, ErrForbidden
	}
	rows, err := s.db.Query(`
		SELECT id, template_id, template_name, sender_user_id, sender_name, total_rows, success_count, failed_count, rows_json, created_at, updated_at
		FROM csv_batches
		WHERE sender_user_id = ? OR ? = 1
		ORDER BY created_at DESC LIMIT 50
	`, u.UserID, boolInt(u.HasRole("admin")))
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]CSVBatch, 0)
	for rows.Next() {
		var b CSVBatch
		var rj string
		if err := rows.Scan(&b.ID, &b.TemplateID, &b.TemplateName, &b.SenderUserID, &b.SenderName, &b.TotalRows, &b.SuccessCount, &b.FailedCount, &rj, &b.CreatedAt, &b.UpdatedAt); err != nil {
			return nil, err
		}
		_ = json.Unmarshal([]byte(rj), &b.Rows)
		out = append(out, b)
	}
	return out, nil
}
