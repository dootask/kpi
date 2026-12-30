package parser_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/dootask/vuln/internal/parser"
)

func TestVU02_NoRemoteFetch_DepthLimit_AndRedaction(t *testing.T) {
	var hits atomic.Int32
	remoteTrap := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		w.WriteHeader(http.StatusOK)
	}))
	defer remoteTrap.Close()

	// 1. SARIF 2.1.0 with remote URLs + secrets + bad row (missing location)
	sarif := `{
		"version": "2.1.0",
		"runs": [{
			"tool": {
				"driver": {
					"name": "sast-demo",
					"rules": [{
						"id": "DEMO-DEP-001",
						"helpUri": "` + remoteTrap.URL + `/advisory.json",
						"shortDescription": {"text": "依赖版本待升级"}
					}]
				}
			},
			"properties": {"system_code": "OMS-01", "asset_external_key": "oms-demo.invalid"},
			"results": [
				{
					"ruleId": "DEMO-DEP-001",
					"level": "error",
					"message": {"text": "Detected with Authorization Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abc12345 and ref ` + remoteTrap.URL + `/poc"},
					"locations": [{"physicalLocation": {"artifactLocation": {"uri": "pom.xml"}, "region": {"startLine": 12}}}],
					"properties": {"token": "sk-supersecret1234567890", "fixed_version": "2.18.3"}
				},
				{
					"ruleId": "",
					"level": "warning",
					"message": {"text": "bad row missing ruleId and location"}
				}
			]
		}]
	}`

	res, err := parser.ParseScanPayload("sarif", "sast-demo", "OMS-01", []byte(sarif), 0, 0)
	if err != nil {
		t.Fatalf("unexpected error parsing SARIF: %v", err)
	}
	if hits.Load() != 0 {
		t.Fatalf("expected 0 outbound HTTP fetches, got %d", hits.Load())
	}
	if res.ValidRows != 1 || res.ErrorRows != 1 {
		t.Fatalf("expected 1 valid and 1 bad row, got valid=%d err=%d", res.ValidRows, res.ErrorRows)
	}
	if res.RedactedCount == 0 || res.RemoteURLBlocked == 0 {
		t.Fatalf("expected redacted secrets and blocked URLs > 0, got sec=%d url=%d", res.RedactedCount, res.RemoteURLBlocked)
	}
	ev := res.Rows[0].EvidenceRedacted
	if strings.Contains(ev, "eyJhbGciOi") || strings.Contains(ev, "sk-supersecret") || strings.Contains(ev, remoteTrap.URL) {
		t.Fatalf("secret or remote URL leaked into EvidenceRedacted: %s", ev)
	}
	if !strings.Contains(ev, "[REDACTED_SECRET]") || !strings.Contains(ev, "[EXTERNAL_URL_NOT_FETCHED]") {
		t.Fatalf("expected redaction placeholders in EvidenceRedacted, got: %s", ev)
	}

	// 2. Deeply nested JSON (>32 levels) must be rejected cleanly
	deep := strings.Repeat(`{"a":`, 40) + `1` + strings.Repeat(`}`, 40)
	if _, err := parser.ParseScanPayload("json", "bad-json", "OMS-01", []byte(deep), 0, 0); err == nil {
		t.Fatalf("expected deeply nested JSON to be rejected")
	}

	// 3. CSV formula injection neutralization & leading-zero preservation
	if got := parser.SanitizeCSVCell("=CMD|' /C calc'!A0"); !strings.HasPrefix(got, "'=") {
		t.Fatalf("expected CSV formula prefix neutralization, got %q", got)
	}
	if got := parser.SanitizeCSVCell("0012345"); got != "0012345" {
		t.Fatalf("expected leading zeros preserved, got %q", got)
	}
	if got := parser.SanitizeCSVCell("password=topsecret123"); strings.Contains(got, "topsecret123") {
		t.Fatalf("expected secret redacted in CSV export cell, got %q", got)
	}
}
