package httpapi

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"github.com/dootask/esign/internal/auth"
	"github.com/dootask/esign/internal/config"
	"github.com/dootask/esign/internal/db"
	"github.com/dootask/esign/internal/service"
)

func newTestEnv(t *testing.T, keyEnabled bool) (*Server, *service.Service, *config.Config, func()) {
	t.Helper()
	tmpDir := t.TempDir()
	cfg := &config.Config{
		Port:        "3000",
		DataDir:     tmpDir,
		StaticDir:   filepath.Join(tmpDir, "public"),
		DBPath:      filepath.Join(tmpDir, "esign.db"),
		StorageDir:  filepath.Join(tmpDir, "storage"),
		OrgName:     "Test Workspace Org",
		Version:     "0.1.0",
		MaxUploadMB: 20,
		KeyEnabled:  keyEnabled,
		AdminUserIDs: []int64{100},
	}
	database, err := db.Open(cfg.DBPath)
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	svc, err := service.New(database, cfg)
	if err != nil {
		t.Fatalf("new service: %v", err)
	}

	users := map[string]*auth.User{
		"tok-admin":     {UserID: 100, Nickname: "Admin", Email: "admin@test.local", IsAdmin: true, IsSystemAdmin: true},
		"tok-alice":     {UserID: 101, Nickname: "Alice", Email: "alice@test.local"},
		"tok-bob":       {UserID: 102, Nickname: "Bob", Email: "bob@test.local"},
		"tok-carol":     {UserID: 103, Nickname: "Carol", Email: "carol@test.local"},
		"tok-custodian": {UserID: 104, Nickname: "Custodian", Email: "custodian@test.local"},
	}

	authenticator := auth.NewAuthenticator(cfg, func(_ context.Context, token string) (*auth.User, error) {
		if u, ok := users[token]; ok {
			cp := *u
			return &cp, nil
		}
		return nil, nil
	})
	srv := NewServer(cfg, svc, authenticator)
	return srv, svc, cfg, func() { _ = database.Close() }
}

func samplePDFBytes(rotate int, extraCatalog string) []byte {
	var buf bytes.Buffer
	buf.WriteString("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
	offsets := make([]int, 0, 6)
	addObj := func(body string) {
		id := len(offsets) + 1
		offsets = append(offsets, buf.Len())
		fmt.Fprintf(&buf, "%d 0 obj\n%s\nendobj\n", id, body)
	}
	addObj(fmt.Sprintf("<< /Type /Catalog /Pages 2 0 R %s >>", extraCatalog))
	addObj("<< /Type /Pages /Kids [ 4 0 R ] /Count 1 >>")
	addObj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")
	rot := ""
	if rotate != 0 {
		rot = fmt.Sprintf("/Rotate %d", rotate)
	}
	addObj(fmt.Sprintf("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /CropBox [20 20 575 822] %s /Resources << /Font << /F1 3 0 R >> >> /Contents 5 0 R >>", rot))
	stream := "BT /F1 14 Tf 72 740 Td (Employment Contract Sample) Tj ET\n"
	addObj(fmt.Sprintf("<< /Length %d >>\nstream\n%s\nendstream", len(stream), stream))
	xrefPos := buf.Len()
	fmt.Fprintf(&buf, "xref\n0 %d\n0000000000 65535 f \n", len(offsets)+1)
	for _, off := range offsets {
		fmt.Fprintf(&buf, "%010d 00000 n \n", off)
	}
	fmt.Fprintf(&buf, "trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n", len(offsets)+1, xrefPos)
	return buf.Bytes()
}

func sampleSignaturePNGDataURL() string {
	img := image.NewRGBA(image.Rect(0, 0, 160, 60))
	ink := color.RGBA{R: 20, G: 30, B: 60, A: 255}
	for x := 10; x < 150; x++ {
		img.Set(x, 30, ink)
		img.Set(x, 31, ink)
	}
	var buf bytes.Buffer
	_ = png.Encode(&buf, img)
	return "data:image/png;base64," + base64.StdEncoding.EncodeToString(buf.Bytes())
}

func doJSON(t *testing.T, srv http.Handler, method, path, token string, body any) *httptest.ResponseRecorder {
	t.Helper()
	var rBody bytes.Buffer
	if body != nil {
		if err := json.NewEncoder(&rBody).Encode(body); err != nil {
			t.Fatalf("encode json: %v", err)
		}
	}
	req := httptest.NewRequest(method, path, &rBody)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	rr := httptest.NewRecorder()
	srv.ServeHTTP(rr, req)
	return rr
}

func uploadTemplate(t *testing.T, srv http.Handler, token, name string, pdf []byte, roles []service.TemplateRole) (*httptest.ResponseRecorder, *service.Template) {
	t.Helper()
	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	_ = mw.WriteField("name", name)
	if len(roles) > 0 {
		rb, _ := json.Marshal(roles)
		_ = mw.WriteField("roles", string(rb))
	}
	fw, _ := mw.CreateFormFile("file", "contract.pdf")
	_, _ = fw.Write(pdf)
	_ = mw.Close()

	req := httptest.NewRequest(http.MethodPost, "/api/templates", &body)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	req.Header.Set("Authorization", "Bearer "+token)
	rr := httptest.NewRecorder()
	srv.ServeHTTP(rr, req)

	var tpl service.Template
	if rr.Code == http.StatusCreated {
		_ = json.Unmarshal(rr.Body.Bytes(), &tpl)
	}
	return rr, &tpl
}

// Blocking Case ①: A/B parallel step 1 -> C step 2 cannot sign early; when B declines, envelope becomes declined and C is permanently blocked (409/403).
func TestBlockingCase1_ParallelThenSequentialAndDeclineBlocksNext(t *testing.T) {
	srv, _, _, cleanup := newTestEnv(t, true)
	defer cleanup()

	roles := []service.TemplateRole{
		{RoleKey: "signer_a", RoleLabel: "Signer A", RoleType: "signer", StepOrder: 1, Color: "#2F7AE5"},
		{RoleKey: "signer_b", RoleLabel: "Signer B", RoleType: "signer", StepOrder: 1, Color: "#84C56A"},
		{RoleKey: "signer_c", RoleLabel: "Signer C", RoleType: "signer", StepOrder: 2, Color: "#F5A524"},
	}
	rr, tpl := uploadTemplate(t, srv, "tok-admin", "NDA Parallel+Seq", samplePDFBytes(0, ""), roles)
	if rr.Code != http.StatusCreated {
		t.Fatalf("upload template failed: %d %s", rr.Code, rr.Body.String())
	}

	// Add fields for A, B, C
	rr = doJSON(t, srv, http.MethodPut, "/api/templates/"+tpl.ID, "tok-admin", map[string]any{
		"name":  tpl.Name,
		"roles": roles,
		"fields": []service.TemplateField{
			{RoleKey: "signer_a", FieldType: "signature", Label: "A Sig", Page: 1, X: 0.1, Y: 0.7, W: 0.2, H: 0.08, Required: true},
			{RoleKey: "signer_b", FieldType: "signature", Label: "B Sig", Page: 1, X: 0.4, Y: 0.7, W: 0.2, H: 0.08, Required: true},
			{RoleKey: "signer_c", FieldType: "signature", Label: "C Sig", Page: 1, X: 0.7, Y: 0.7, W: 0.2, H: 0.08, Required: true},
		},
	})
	if rr.Code != http.StatusOK {
		t.Fatalf("update template fields failed: %d %s", rr.Code, rr.Body.String())
	}

	// Create and send envelope: A (101) & B (102) step 1, C (103) step 2
	rr = doJSON(t, srv, http.MethodPost, "/api/envelopes", "tok-admin", map[string]any{
		"title":      "Board Resolution",
		"templateId": tpl.ID,
		"sendNow":    true,
		"recipients": []service.CreateRecipientInput{
			{RoleKey: "signer_a", RoleLabel: "Signer A", RoleType: "signer", StepOrder: 1, AuthLevel: "internal_host", UserID: 101, Name: "Alice", Email: "alice@test.local"},
			{RoleKey: "signer_b", RoleLabel: "Signer B", RoleType: "signer", StepOrder: 1, AuthLevel: "internal_host", UserID: 102, Name: "Bob", Email: "bob@test.local"},
			{RoleKey: "signer_c", RoleLabel: "Signer C", RoleType: "signer", StepOrder: 2, AuthLevel: "internal_host", UserID: 103, Name: "Carol", Email: "carol@test.local"},
		},
	})
	if rr.Code != http.StatusCreated {
		t.Fatalf("create envelope failed: %d %s", rr.Code, rr.Body.String())
	}
	var env service.Envelope
	_ = json.Unmarshal(rr.Body.Bytes(), &env)

	fieldByRole := map[string]string{}
	for _, f := range env.Fields {
		fieldByRole[f.RoleKey] = f.ID
	}

	// C tries to sign before A & B complete -> MUST be rejected (409)
	rr = doJSON(t, srv, http.MethodPost, "/api/envelopes/"+env.ID+"/sign", "tok-carol", map[string]any{
		"consentAccepted": true,
		"values":          []service.FieldValueInput{{FieldID: fieldByRole["signer_c"], ImageDataURL: sampleSignaturePNGDataURL()}},
	})
	if rr.Code != http.StatusConflict && rr.Code != http.StatusForbidden {
		t.Fatalf("expected C early sign to be rejected (409/403), got %d %s", rr.Code, rr.Body.String())
	}

	// A signs step 1 -> succeeds, C still waiting (still rejected)
	rr = doJSON(t, srv, http.MethodPost, "/api/envelopes/"+env.ID+"/sign", "tok-alice", map[string]any{
		"consentAccepted": true,
		"values":          []service.FieldValueInput{{FieldID: fieldByRole["signer_a"], ImageDataURL: sampleSignaturePNGDataURL()}},
	})
	if rr.Code != http.StatusOK {
		t.Fatalf("expected Alice sign 200, got %d %s", rr.Code, rr.Body.String())
	}

	rr = doJSON(t, srv, http.MethodPost, "/api/envelopes/"+env.ID+"/sign", "tok-carol", map[string]any{
		"consentAccepted": true,
		"values":          []service.FieldValueInput{{FieldID: fieldByRole["signer_c"], ImageDataURL: sampleSignaturePNGDataURL()}},
	})
	if rr.Code != http.StatusConflict && rr.Code != http.StatusForbidden {
		t.Fatalf("expected C still blocked while B hasn't signed, got %d", rr.Code)
	}

	// B declines -> envelope terminates as declined
	rr = doJSON(t, srv, http.MethodPost, "/api/envelopes/"+env.ID+"/decline", "tok-bob", map[string]any{
		"reason": "Clauses in section 4 disagree with agreed terms",
	})
	if rr.Code != http.StatusOK {
		t.Fatalf("expected Bob decline 200, got %d %s", rr.Code, rr.Body.String())
	}
	var declinedEnv service.Envelope
	_ = json.Unmarshal(rr.Body.Bytes(), &declinedEnv)
	if declinedEnv.Status != "declined" {
		t.Fatalf("expected envelope status=declined, got %s", declinedEnv.Status)
	}

	// C tries to sign after B declined -> MUST NEVER succeed (409/403)
	rr = doJSON(t, srv, http.MethodPost, "/api/envelopes/"+env.ID+"/sign", "tok-carol", map[string]any{
		"consentAccepted": true,
		"values":          []service.FieldValueInput{{FieldID: fieldByRole["signer_c"], ImageDataURL: sampleSignaturePNGDataURL()}},
	})
	if rr.Code != http.StatusConflict && rr.Code != http.StatusForbidden {
		t.Fatalf("expected C permanently blocked after B declined (409/403), got %d %s", rr.Code, rr.Body.String())
	}
}

// Blocking Case ② & ③: Concurrent finalization & restart recovery produce strictly ONE final PDF & ONE cert;
// modifying ANY 1 byte of signed PDF causes public verify to return valid=false (digest/signature mismatch);
// public verify NEVER leaks document bytes.
func TestBlockingCase2And3_IdempotentFinalizeAndTamperDetection(t *testing.T) {
	srv, svc, cfg, cleanup := newTestEnv(t, true)
	defer cleanup()

	roles := []service.TemplateRole{
		{RoleKey: "signer_1", RoleLabel: "Employee", RoleType: "signer", StepOrder: 1},
	}
	_, tpl := uploadTemplate(t, srv, "tok-admin", "Offer Letter", samplePDFBytes(90, ""), roles)
	doJSON(t, srv, http.MethodPut, "/api/templates/"+tpl.ID, "tok-admin", map[string]any{
		"name":  tpl.Name,
		"roles": roles,
		"fields": []service.TemplateField{
			{RoleKey: "signer_1", FieldType: "signature", Label: "Sig", Page: 1, X: 0.55, Y: 0.72, W: 0.25, H: 0.1, Required: true},
			{RoleKey: "signer_1", FieldType: "text", Label: "Title", Page: 1, X: 0.1, Y: 0.72, W: 0.25, H: 0.05, Required: true},
			{RoleKey: "signer_1", FieldType: "checkbox", Label: "Agree", Page: 1, X: 0.1, Y: 0.82, W: 0.04, H: 0.04, Required: true},
		},
	})

	rr := doJSON(t, srv, http.MethodPost, "/api/envelopes", "tok-admin", map[string]any{
		"title":      "Senior Engineer Offer",
		"templateId": tpl.ID,
		"sendNow":    true,
		"recipients": []service.CreateRecipientInput{
			{RoleKey: "signer_1", RoleType: "signer", StepOrder: 1, AuthLevel: "internal_host", UserID: 101, Name: "Alice", Email: "alice@test.local"},
		},
	})
	var env service.Envelope
	_ = json.Unmarshal(rr.Body.Bytes(), &env)

	vals := make([]service.FieldValueInput, 0, len(env.Fields))
	for _, f := range env.Fields {
		switch f.FieldType {
		case "signature":
			vals = append(vals, service.FieldValueInput{FieldID: f.ID, ImageDataURL: sampleSignaturePNGDataURL()})
		case "checkbox":
			vals = append(vals, service.FieldValueInput{FieldID: f.ID, ValueBool: true})
		default:
			vals = append(vals, service.FieldValueInput{FieldID: f.ID, ValueText: "ALICE CHEN"})
		}
	}

	rr = doJSON(t, srv, http.MethodPost, "/api/envelopes/"+env.ID+"/sign", "tok-alice", map[string]any{
		"consentAccepted": true,
		"values":          vals,
	})
	if rr.Code != http.StatusOK {
		t.Fatalf("sign failed: %d %s", rr.Code, rr.Body.String())
	}
	var completed service.Envelope
	_ = json.Unmarshal(rr.Body.Bytes(), &completed)
	if completed.Status != "completed" || completed.FinalSHA256 == "" || completed.CertSHA256 == "" {
		t.Fatalf("expected completed envelope with hashes, got status=%s final=%s cert=%s", completed.Status, completed.FinalSHA256, completed.CertSHA256)
	}

	// Simulate concurrent FinalizeEnvelope triggers + restart recovery -> strictly idempotent!
	var wg sync.WaitGroup
	results := make([]*service.Envelope, 6)
	errs := make([]error, 6)
	for i := 0; i < 6; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			results[idx], errs[idx] = svc.FinalizeEnvelope(context.Background(), env.ID)
		}(i)
	}
	wg.Wait()

	for i := 0; i < 6; i++ {
		if errs[i] != nil {
			t.Fatalf("concurrent finalize #%d failed: %v", i, errs[i])
		}
		if results[i].FinalSHA256 != completed.FinalSHA256 || results[i].CertSHA256 != completed.CertSHA256 {
			t.Fatalf("concurrent finalize #%d produced different hashes!", i)
		}
	}

	// Verify strictly 1 final PDF & 1 audit cert exist on disk
	finals, _ := os.ReadDir(filepath.Join(cfg.StorageDir, "finals"))
	certs, _ := os.ReadDir(filepath.Join(cfg.StorageDir, "certs"))
	if len(finals) != 1 || len(certs) != 1 {
		t.Fatalf("expected strictly 1 final PDF & 1 cert PDF, got finals=%d certs=%d", len(finals), len(certs))
	}

	// Download final signed PDF
	req := httptest.NewRequest(http.MethodGet, "/api/envelopes/"+env.ID+"/pdf?kind=final", nil)
	req.Header.Set("Authorization", "Bearer tok-admin")
	pdfRR := httptest.NewRecorder()
	srv.ServeHTTP(pdfRR, req)
	if pdfRR.Code != http.StatusOK {
		t.Fatalf("download final pdf failed: %d", pdfRR.Code)
	}
	signedBytes := pdfRR.Body.Bytes()

	// Public verify with exact signed PDF -> valid=true, digestMatch=true, orgSignatureValid=true, caTrustStatus=unknown
	verifyUpload := func(data []byte, code string) service.VerificationResult {
		var body bytes.Buffer
		mw := multipart.NewWriter(&body)
		if code != "" {
			_ = mw.WriteField("verifyCode", code)
		}
		fw, _ := mw.CreateFormFile("file", "signed.pdf")
		_, _ = fw.Write(data)
		_ = mw.Close()
		vReq := httptest.NewRequest(http.MethodPost, "/api/public/verify", &body)
		vReq.Header.Set("Content-Type", mw.FormDataContentType())
		vRR := httptest.NewRecorder()
		srv.ServeHTTP(vRR, vReq)
		if vRR.Code != http.StatusOK {
			t.Fatalf("public verify failed: %d %s", vRR.Code, vRR.Body.String())
		}
		// Ensure response NEVER contains raw PDF magic bytes
		if strings.Contains(vRR.Body.String(), "%PDF-") {
			t.Fatalf("public verify leaked raw PDF content!")
		}
		var res service.VerificationResult
		_ = json.Unmarshal(vRR.Body.Bytes(), &res)
		return res
	}

	goodRes := verifyUpload(signedBytes, completed.VerifyCode)
	if !goodRes.Valid || !goodRes.DigestMatch || !goodRes.OrgSignatureValid || goodRes.CATrustStatus != "unknown" {
		t.Fatalf("expected valid verification result with caTrustStatus=unknown, got %+v", goodRes)
	}

	// Blocking Case ③: Flip a single byte in the signed PDF -> MUST fail verification!
	tampered := append([]byte(nil), signedBytes...)
	tampered[len(tampered)/2] ^= 0x01

	badResWithCode := verifyUpload(tampered, completed.VerifyCode)
	if badResWithCode.Valid || badResWithCode.DigestMatch || badResWithCode.OrgSignatureValid {
		t.Fatalf("expected tamper detection failure with verifyCode, got %+v", badResWithCode)
	}

	badResFileOnly := verifyUpload(tampered, "")
	if badResFileOnly.Valid || badResFileOnly.DigestMatch || badResFileOnly.OrgSignatureValid {
		t.Fatalf("expected tamper detection failure without verifyCode, got %+v", badResFileOnly)
	}
}

// Blocking Case ⑤: When organization signing key is unconfigured or disabled, finalization MUST strictly fail (503) and NEVER mark completed.
func TestBlockingCase5_MissingOrDisabledOrgKeyRefusesFinalization(t *testing.T) {
	// Start server with KeyEnabled=false (no key configured)
	srv, svc, _, cleanup := newTestEnv(t, false)
	defer cleanup()

	roles := []service.TemplateRole{{RoleKey: "s1", RoleLabel: "Signer", RoleType: "signer", StepOrder: 1}}
	_, tpl := uploadTemplate(t, srv, "tok-admin", "NoKey Contract", samplePDFBytes(0, ""), roles)
	doJSON(t, srv, http.MethodPut, "/api/templates/"+tpl.ID, "tok-admin", map[string]any{
		"name":  tpl.Name,
		"roles": roles,
		"fields": []service.TemplateField{
			{RoleKey: "s1", FieldType: "signature", Label: "Sig", Page: 1, X: 0.2, Y: 0.7, W: 0.25, H: 0.1, Required: true},
		},
	})

	rr := doJSON(t, srv, http.MethodPost, "/api/envelopes", "tok-admin", map[string]any{
		"title":      "Key Gate Test",
		"templateId": tpl.ID,
		"sendNow":    true,
		"recipients": []service.CreateRecipientInput{
			{RoleKey: "s1", RoleType: "signer", StepOrder: 1, AuthLevel: "internal_host", UserID: 101, Name: "Alice"},
		},
	})
	var env service.Envelope
	_ = json.Unmarshal(rr.Body.Bytes(), &env)

	// Alice signs -> finalization must fail with 503 SIGNING_KEY_UNAVAILABLE!
	rr = doJSON(t, srv, http.MethodPost, "/api/envelopes/"+env.ID+"/sign", "tok-alice", map[string]any{
		"consentAccepted": true,
		"values":          []service.FieldValueInput{{FieldID: env.Fields[0].ID, ImageDataURL: sampleSignaturePNGDataURL()}},
	})
	if rr.Code != http.StatusServiceUnavailable {
		t.Fatalf("expected 503 SIGNING_KEY_UNAVAILABLE when org key missing, got %d %s", rr.Code, rr.Body.String())
	}

	// Verify envelope is NOT marked completed (remains synthesizing waiting for key activation + recovery)
	getRR := doJSON(t, srv, http.MethodGet, "/api/envelopes/"+env.ID, "tok-admin", nil)
	var afterEnv service.Envelope
	_ = json.Unmarshal(getRR.Body.Bytes(), &afterEnv)
	if afterEnv.Status == "completed" {
		t.Fatalf("envelope MUST NOT be marked completed when signing key is missing!")
	}

	// Once admin enables/rotates an org key, restart recovery / retry finalize succeeds cleanly!
	rotRR := doJSON(t, srv, http.MethodPost, "/api/keys/rotate", "tok-admin", nil)
	if rotRR.Code != http.StatusCreated {
		t.Fatalf("rotate key failed: %d %s", rotRR.Code, rotRR.Body.String())
	}
	recovered := svc.RecoverStuckSynthesizing(context.Background())
	if recovered != 1 {
		t.Fatalf("expected 1 stuck synthesizing envelope to recover, got %d", recovered)
	}
	getRR2 := doJSON(t, srv, http.MethodGet, "/api/envelopes/"+env.ID, "tok-admin", nil)
	var doneEnv service.Envelope
	_ = json.Unmarshal(getRR2.Body.Bytes(), &doneEnv)
	if doneEnv.Status != "completed" || doneEnv.FinalSHA256 == "" {
		t.Fatalf("expected envelope completed after key enabled & recovery, got %s", doneEnv.Status)
	}
}

// Blocking Case ⑥: Reject JS/corrupt PDFs via upload; revoking/voiding immediately invalidates external invite links (410);
// plus custodian digest-bound seal approval enforcement and CSV batch retry.
func TestBlockingCase6_PDFSecurityRevocationSealsAndCSVBatch(t *testing.T) {
	srv, _, _, cleanup := newTestEnv(t, true)
	defer cleanup()

	// 1. Reject PDF with /JavaScript /OpenAction via upload
	jsPDF := samplePDFBytes(0, "/OpenAction << /S /JavaScript /JS (app.alert(1)) >>")
	rr, _ := uploadTemplate(t, srv, "tok-admin", "Evil JS PDF", jsPDF, nil)
	if rr.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 rejecting JS PDF, got %d %s", rr.Code, rr.Body.String())
	}

	// 2. Reject corrupt PDF via upload
	rr, _ = uploadTemplate(t, srv, "tok-admin", "Corrupt PDF", []byte("%PDF-1.4\nbroken"), nil)
	if rr.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 rejecting corrupt PDF, got %d %s", rr.Code, rr.Body.String())
	}

	// 3. Create valid template & external invitation, then void -> link MUST immediately return 410 Gone
	roles := []service.TemplateRole{{RoleKey: "guest", RoleLabel: "External Guest", RoleType: "signer", StepOrder: 1}}
	rr, tpl := uploadTemplate(t, srv, "tok-admin", "Vendor Agreement", samplePDFBytes(0, ""), roles)
	if rr.Code != http.StatusCreated {
		t.Fatalf("upload valid template failed: %d", rr.Code)
	}
	doJSON(t, srv, http.MethodPut, "/api/templates/"+tpl.ID, "tok-admin", map[string]any{
		"name":  tpl.Name,
		"roles": roles,
		"fields": []service.TemplateField{
			{RoleKey: "guest", FieldType: "signature", Label: "Vendor Sig", Page: 1, X: 0.2, Y: 0.7, W: 0.25, H: 0.1, Required: true},
		},
	})

	rr = doJSON(t, srv, http.MethodPost, "/api/envelopes", "tok-admin", map[string]any{
		"title":      "Vendor MSA",
		"templateId": tpl.ID,
		"sendNow":    true,
		"recipients": []service.CreateRecipientInput{
			{RoleKey: "guest", RoleType: "signer", StepOrder: 1, AuthLevel: "external_passcode", Name: "External Vendor", Email: "vendor@ext.example", Passcode: "8844"},
		},
	})
	var env service.Envelope
	_ = json.Unmarshal(rr.Body.Bytes(), &env)
	extToken := env.Recipients[0].InviteToken
	if extToken == "" {
		t.Fatalf("expected raw invite token returned to sender on creation")
	}

	// Active external link works before void
	rr = doJSON(t, srv, http.MethodGet, "/api/ext/sign/"+extToken, "", nil)
	if rr.Code != http.StatusOK {
		t.Fatalf("expected active ext link 200, got %d %s", rr.Code, rr.Body.String())
	}

	// Wrong passcode fails with 403
	rr = doJSON(t, srv, http.MethodPost, "/api/ext/sign/"+extToken+"/submit", "", map[string]any{
		"consentAccepted": true,
		"passcode":        "0000",
		"values":          []service.FieldValueInput{{FieldID: env.Fields[0].ID, ImageDataURL: sampleSignaturePNGDataURL()}},
	})
	if rr.Code != http.StatusForbidden {
		t.Fatalf("expected wrong passcode 403, got %d", rr.Code)
	}

	// Sender voids envelope -> external link immediately returns 410 Gone
	rr = doJSON(t, srv, http.MethodPost, "/api/envelopes/"+env.ID+"/void", "tok-admin", map[string]any{"reason": "Superseded"})
	if rr.Code != http.StatusOK {
		t.Fatalf("void failed: %d", rr.Code)
	}

	rr = doJSON(t, srv, http.MethodGet, "/api/ext/sign/"+extToken, "", nil)
	if rr.Code != http.StatusGone && rr.Code != http.StatusForbidden {
		t.Fatalf("expected voided ext link to return 410/403 immediately, got %d", rr.Code)
	}

	// 4. Seal custodian digest-bound authorization test
	sealRR := doJSON(t, srv, http.MethodPost, "/api/seals", "tok-admin", map[string]any{
		"name":            "Company Official Seal",
		"custodianUserId": 104,
		"custodianName":   "Custodian",
		"imageDataUrl":    sampleSignaturePNGDataURL(),
	})
	if sealRR.Code != http.StatusCreated {
		t.Fatalf("create seal failed: %d %s", sealRR.Code, sealRR.Body.String())
	}
	var seal service.Seal
	_ = json.Unmarshal(sealRR.Body.Bytes(), &seal)

	sealTplRoles := []service.TemplateRole{{RoleKey: "corp", RoleLabel: "Corp", RoleType: "signer", StepOrder: 1}}
	_, sealTpl := uploadTemplate(t, srv, "tok-admin", "Seal Contract", samplePDFBytes(0, ""), sealTplRoles)
	doJSON(t, srv, http.MethodPut, "/api/templates/"+sealTpl.ID, "tok-admin", map[string]any{
		"name":  sealTpl.Name,
		"roles": sealTplRoles,
		"fields": []service.TemplateField{
			{RoleKey: "corp", FieldType: "seal", Label: "Official Seal", Page: 1, X: 0.6, Y: 0.7, W: 0.18, H: 0.18, Required: true},
		},
	})
	envSealRR := doJSON(t, srv, http.MethodPost, "/api/envelopes", "tok-admin", map[string]any{
		"title":      "Sealed Authorization",
		"templateId": sealTpl.ID,
		"sendNow":    true,
		"recipients": []service.CreateRecipientInput{
			{RoleKey: "corp", RoleType: "signer", StepOrder: 1, AuthLevel: "internal_host", UserID: 101, Name: "Alice"},
		},
	})
	var envSeal service.Envelope
	_ = json.Unmarshal(envSealRR.Body.Bytes(), &envSeal)

	// Attempting to apply seal WITHOUT custodian approval MUST fail (403)
	failSealSign := doJSON(t, srv, http.MethodPost, "/api/envelopes/"+envSeal.ID+"/sign", "tok-alice", map[string]any{
		"consentAccepted": true,
		"values":          []service.FieldValueInput{{FieldID: envSeal.Fields[0].ID, SealID: seal.ID}},
	})
	if failSealSign.Code != http.StatusForbidden {
		t.Fatalf("expected unapproved seal sign to be rejected 403, got %d %s", failSealSign.Code, failSealSign.Body.String())
	}

	// Request grant -> Custodian approves for exact document digest -> signing succeeds!
	reqGrantRR := doJSON(t, srv, http.MethodPost, "/api/seal-grants", "tok-alice", map[string]any{
		"envelopeId":  envSeal.ID,
		"sealId":      seal.ID,
		"recipientId": envSeal.Recipients[0].ID,
		"note":        "Need company seal for authorization letter",
	})
	if reqGrantRR.Code != http.StatusCreated {
		t.Fatalf("request seal grant failed: %d %s", reqGrantRR.Code, reqGrantRR.Body.String())
	}
	var grant service.SealGrant
	_ = json.Unmarshal(reqGrantRR.Body.Bytes(), &grant)

	decRR := doJSON(t, srv, http.MethodPost, "/api/seal-grants/"+grant.ID+"/decide", "tok-custodian", map[string]any{
		"decision": "approved",
		"note":     "Verified digest matches approved contract",
	})
	if decRR.Code != http.StatusOK {
		t.Fatalf("approve seal grant failed: %d %s", decRR.Code, decRR.Body.String())
	}

	okSealSign := doJSON(t, srv, http.MethodPost, "/api/envelopes/"+envSeal.ID+"/sign", "tok-alice", map[string]any{
		"consentAccepted": true,
		"values":          []service.FieldValueInput{{FieldID: envSeal.Fields[0].ID, SealID: seal.ID, SealGrantID: grant.ID}},
	})
	if okSealSign.Code != http.StatusOK {
		t.Fatalf("expected approved seal sign 200, got %d %s", okSealSign.Code, okSealSign.Body.String())
	}

	// 5. CSV Batch preview -> execute (1 ok, 1 bad) -> fix & retry failed row only
	csvData := "\xEF\xBB\xBFtitle,guest_name,guest_email\nContract A,User One,one@example.com\nContract B,,bad-email\n"
	prevRR := doJSON(t, srv, http.MethodPost, "/api/batches/preview", "tok-admin", map[string]any{
		"templateId": tpl.ID,
		"csvText":    csvData,
	})
	if prevRR.Code != http.StatusOK {
		t.Fatalf("csv preview failed: %d %s", prevRR.Code, prevRR.Body.String())
	}
	var prevRes struct {
		TotalRows  int                   `json:"totalRows"`
		ValidRows  int                   `json:"validRows"`
		FailedRows int                   `json:"failedRows"`
		Rows       []service.CSVBatchRow `json:"rows"`
	}
	_ = json.Unmarshal(prevRR.Body.Bytes(), &prevRes)
	if prevRes.TotalRows != 2 || prevRes.ValidRows != 1 || prevRes.FailedRows != 1 {
		t.Fatalf("unexpected csv preview counts: %+v", prevRes)
	}

	execRR := doJSON(t, srv, http.MethodPost, "/api/batches/execute", "tok-admin", map[string]any{
		"templateId": tpl.ID,
		"rows":       prevRes.Rows,
	})
	if execRR.Code != http.StatusCreated {
		t.Fatalf("csv execute failed: %d %s", execRR.Code, execRR.Body.String())
	}
	var batch service.CSVBatch
	_ = json.Unmarshal(execRR.Body.Bytes(), &batch)
	if batch.SuccessCount != 1 || batch.FailedCount != 1 {
		t.Fatalf("expected 1 success 1 failed, got %+v", batch)
	}

	// Retry only the failed row with corrected data
	fixedRow := batch.Rows[1]
	fixedRow.Recipients[0].Name = "User Two"
	fixedRow.Recipients[0].Email = "two@example.com"
	retryRR := doJSON(t, srv, http.MethodPost, "/api/batches/"+batch.ID+"/retry", "tok-admin", map[string]any{
		"rows": []service.CSVBatchRow{fixedRow},
	})
	if retryRR.Code != http.StatusOK {
		t.Fatalf("csv retry failed: %d %s", retryRR.Code, retryRR.Body.String())
	}
	var retried service.CSVBatch
	_ = json.Unmarshal(retryRR.Body.Bytes(), &retried)
	if retried.SuccessCount != 2 || retried.FailedCount != 0 {
		t.Fatalf("expected 2 success 0 failed after retry, got %+v", retried)
	}
	if retried.Rows[0].EnvelopeID != batch.Rows[0].EnvelopeID {
		t.Fatalf("retry must NOT recreate already succeeded row!")
	}
}

func TestUnifiedSearch(t *testing.T) {
	srv, _, _, cleanup := newTestEnv(t, true)
	defer cleanup()

	// 1. Unauthenticated -> 401
	rr := doJSON(t, srv, http.MethodGet, "/api/unified-search?term=NDA", "", nil)
	if rr.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 without auth, got %d", rr.Code)
	}

	// 2. Empty term -> empty entries, isPaginated=false
	rr = doJSON(t, srv, http.MethodGet, "/api/unified-search?term=", "tok-admin", nil)
	if rr.Code != http.StatusOK {
		t.Fatalf("expected 200 on empty term, got %d", rr.Code)
	}
	var emptyResp service.UnifiedSearchResponse
	_ = json.Unmarshal(rr.Body.Bytes(), &emptyResp)
	if len(emptyResp.Entries) != 0 || emptyResp.IsPaginated {
		t.Fatalf("expected empty unpaginated response, got %+v", emptyResp)
	}

	// Seed 2 templates & 2 envelopes (env1 involves Alice only; env2 involves Bob only)
	roles := []service.TemplateRole{
		{RoleKey: "signer_1", RoleLabel: "Signer", RoleType: "signer", StepOrder: 1},
	}
	_, tpl1 := uploadTemplate(t, srv, "tok-admin", "Nova NDA Standard Template", samplePDFBytes(0, ""), roles)
	_, tpl2 := uploadTemplate(t, srv, "tok-admin", "Nova Master Service Agreement", samplePDFBytes(0, ""), roles)

	rr = doJSON(t, srv, http.MethodPost, "/api/envelopes", "tok-admin", map[string]any{
		"title":      "Nova NDA for Alice",
		"message":    "Confidential signing request",
		"templateId": tpl1.ID,
		"sendNow":    true,
		"recipients": []service.CreateRecipientInput{
			{RoleKey: "signer_1", RoleType: "signer", StepOrder: 1, AuthLevel: "internal_host", UserID: 101, Name: "Alice", Email: "alice@test.local"},
		},
	})
	if rr.Code != http.StatusCreated {
		t.Fatalf("create env1 failed: %d %s", rr.Code, rr.Body.String())
	}
	var env1 service.Envelope
	_ = json.Unmarshal(rr.Body.Bytes(), &env1)

	rr = doJSON(t, srv, http.MethodPost, "/api/envelopes", "tok-admin", map[string]any{
		"title":      "Nova MSA for Bob",
		"templateId": tpl2.ID,
		"sendNow":    true,
		"recipients": []service.CreateRecipientInput{
			{RoleKey: "signer_1", RoleType: "signer", StepOrder: 1, AuthLevel: "internal_host", UserID: 102, Name: "Bob", Email: "bob@test.local"},
		},
	})
	if rr.Code != http.StatusCreated {
		t.Fatalf("create env2 failed: %d %s", rr.Code, rr.Body.String())
	}

	// 3. Admin sees both envelopes + both templates = 4 total hits; verify pagination with limit=2
	req := httptest.NewRequest(http.MethodGet, "/api/unified-search?term=Nova&limit=2&cursor=0", nil)
	req.Header.Set("Authorization", "Bearer tok-admin")
	req.Header.Set("Accept-Language", "en-US")
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("admin search failed: %d %s", rec.Code, rec.Body.String())
	}
	var p1 service.UnifiedSearchResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &p1)
	if len(p1.Entries) != 2 || !p1.IsPaginated || p1.Cursor != "2" {
		t.Fatalf("unexpected page 1: %+v", p1)
	}
	validTones := map[string]bool{"success": true, "danger": true, "warning": true, "info": true, "muted": true}
	for _, e := range p1.Entries {
		if e.ID == "" || e.Title == "" || e.Open == nil || e.Open.Key != "home" {
			t.Fatalf("invalid entry contract: %+v", e)
		}
		if len(e.Tags) == 0 || len(e.Tags) > 3 {
			t.Fatalf("invalid tags length: %+v", e.Tags)
		}
		for _, tg := range e.Tags {
			if !validTones[tg.Tone] {
				t.Fatalf("invalid tag tone: %q", tg.Tone)
			}
		}
	}
	if p1.Entries[0].Tags[0].Name != "Envelope" {
		t.Fatalf("expected English tag 'Envelope', got %q", p1.Entries[0].Tags[0].Name)
	}

	// Page 2
	rr = doJSON(t, srv, http.MethodGet, "/api/unified-search?q=Nova&limit=2&cursor=2", "tok-admin", nil)
	var p2 service.UnifiedSearchResponse
	_ = json.Unmarshal(rr.Body.Bytes(), &p2)
	if len(p2.Entries) != 2 || p2.IsPaginated || p2.Cursor != "" {
		t.Fatalf("unexpected page 2: %+v", p2)
	}

	// 4. Permission isolation: Alice sees env1 + 2 templates (NOT Bob's env2)
	rr = doJSON(t, srv, http.MethodGet, "/api/unified-search?term=Nova&limit=10", "tok-alice", nil)
	var aliceResp service.UnifiedSearchResponse
	_ = json.Unmarshal(rr.Body.Bytes(), &aliceResp)
	if len(aliceResp.Entries) != 3 {
		t.Fatalf("expected Alice to see 1 envelope + 2 templates = 3 entries, got %d: %+v", len(aliceResp.Entries), aliceResp.Entries)
	}
	if aliceResp.Entries[0].ID != env1.ID {
		t.Fatalf("expected Alice's first hit to be env1 (%s), got %s", env1.ID, aliceResp.Entries[0].ID)
	}
	if aliceResp.Entries[0].Open.Query["envelope_id"] != env1.ID {
		t.Fatalf("expected open.query.envelope_id=%s, got %+v", env1.ID, aliceResp.Entries[0].Open.Query)
	}

	// 5. Carol (not involved in either envelope) sees 0 envelopes matching "Bob"
	rr = doJSON(t, srv, http.MethodGet, "/api/unified-search?term=Bob", "tok-carol", nil)
	var carolResp service.UnifiedSearchResponse
	_ = json.Unmarshal(rr.Body.Bytes(), &carolResp)
	if len(carolResp.Entries) != 0 {
		t.Fatalf("expected Carol to see 0 hits for Bob's envelope, got %+v", carolResp.Entries)
	}
}
