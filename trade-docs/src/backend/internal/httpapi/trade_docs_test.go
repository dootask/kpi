package httpapi

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/dootask/trade-docs/internal/auth"
	"github.com/dootask/trade-docs/internal/config"
	"github.com/dootask/trade-docs/internal/db"
	"github.com/dootask/trade-docs/internal/model"
	"github.com/xuri/excelize/v2"
)

func setupTestServer(t *testing.T, skipSeed bool) (*Server, func()) {
	t.Helper()
	database, err := db.Open(db.Options{
		Path:     ":memory:",
		SkipSeed: skipSeed,
	})
	if err != nil {
		t.Fatalf("open test db: %v", err)
	}
	cfg := &config.Config{
		Port:      "3000",
		StaticDir: t.TempDir(),
		Version:   "0.1.0-test",
		SkipSeed:  skipSeed,
	}
	verifier := func(_ context.Context, token string) (*model.User, error) {
		switch token {
		case "supervisor-token":
			return &model.User{
				ID:            101,
				Nickname:      "Docs Supervisor",
				IsSystemAdmin: true,
				Roles:         []string{model.RoleAdmin, model.RoleSupervisor, model.RoleMerchandiser, model.RoleSales},
			}, nil
		case "merchandiser-token":
			return &model.User{
				ID:       102,
				Nickname: "Merchandiser Lin",
				Roles:    []string{model.RoleMerchandiser, model.RoleSales},
			}, nil
		default:
			return nil, nil
		}
	}
	authenticator := auth.NewAuthenticator(cfg, database, verifier)
	srv := NewServer(cfg, database, authenticator)
	return srv, func() { _ = database.Close() }
}

func doReq(t *testing.T, srv *Server, method, path, token string, body any) *httptest.ResponseRecorder {
	t.Helper()
	var rdr io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			t.Fatalf("marshal body: %v", err)
		}
		rdr = bytes.NewReader(b)
	}
	req := httptest.NewRequest(method, path, rdr)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	return rec
}

func TestBlocking_MixedCartonVolumeNotDoubleCounted(t *testing.T) {
	srv, cleanup := setupTestServer(t, false)
	defer cleanup()

	// Seed shipment shp-202612-001 has ONE 100x100x100 cm carton containing 2 SKUs (SKU-LED-001 & SKU-CBL-002)
	rec := doReq(t, srv, "GET", "/api/shipments/shp-202612-001/totals", "supervisor-token", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var resp struct {
		Totals model.ShipmentTotals `json:"totals"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("decode: %v", err)
	}
	if resp.Totals.TotalCBM != "1.000" {
		t.Fatalf("mixed carton CBM must be 1.000 (not 2.000), got %s", resp.Totals.TotalCBM)
	}
	if resp.Totals.TotalPackages != 1 || resp.Totals.MixedCartonCount != 1 {
		t.Fatalf("expected 1 total package & 1 mixed carton, got %+v", resp.Totals)
	}
}

func TestBlocking_SplitShipmentOverAllocationRejected(t *testing.T) {
	srv, cleanup := setupTestServer(t, true)
	defer cleanup()

	// Create shipper, consignee, and source order with 100 PCS
	pShip := doReq(t, srv, "POST", "/api/parties", "supervisor-token", map[string]any{
		"party_type": "shipper", "code": "SH-T1", "name_en": "SHIPPER TEST LTD",
	})
	var shipper model.Party
	_ = json.Unmarshal(pShip.Body.Bytes(), &shipper)

	pCon := doReq(t, srv, "POST", "/api/parties", "supervisor-token", map[string]any{
		"party_type": "consignee", "code": "CN-T1", "name_en": "CONSIGNEE TEST AB",
	})
	var consignee model.Party
	_ = json.Unmarshal(pCon.Body.Bytes(), &consignee)

	oRec := doReq(t, srv, "POST", "/api/orders", "supervisor-token", map[string]any{
		"order_no": "ORD-SPLIT-100", "customer_name": "CONSIGNEE TEST AB", "currency": "USD",
		"lines": []map[string]any{
			{"sku": "SKU-X", "name_en": "WIDGET X", "hs_code": "8504409999", "ordered_qty": "100", "unit_price": "10.00"},
		},
	})
	if oRec.Code != http.StatusCreated {
		t.Fatalf("create order failed: %d %s", oRec.Code, oRec.Body.String())
	}
	var order model.SourceOrder
	_ = json.Unmarshal(oRec.Body.Bytes(), &order)
	orderLineID := order.Lines[0].ID

	// Split 1: allocate 60 PCS -> MUST SUCCEED
	s1 := doReq(t, srv, "POST", "/api/shipments/draft", "supervisor-token", map[string]any{
		"shipper_id": shipper.ID, "consignee_id": consignee.ID,
		"allocations": []map[string]any{{"order_line_id": orderLineID, "allocated_qty": "60"}},
	})
	if s1.Code != http.StatusCreated {
		t.Fatalf("expected split 1 (60) to succeed, got %d: %s", s1.Code, s1.Body.String())
	}

	// Split 2: attempt to allocate 41 PCS (60 + 41 = 101 > 100) -> MUST BE BLOCKED (422)
	s2Bad := doReq(t, srv, "POST", "/api/shipments/draft", "supervisor-token", map[string]any{
		"shipper_id": shipper.ID, "consignee_id": consignee.ID,
		"allocations": []map[string]any{{"order_line_id": orderLineID, "allocated_qty": "41"}},
	})
	if s2Bad.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected split 2 (60+41 > 100) to be rejected 422, got %d: %s", s2Bad.Code, s2Bad.Body.String())
	}
	if !strings.Contains(s2Bad.Body.String(), "OVER_ALLOCATION") || !strings.Contains(s2Bad.Body.String(), `"remaining_qty":"40"`) {
		t.Fatalf("expected OVER_ALLOCATION with remaining_qty=40, got %s", s2Bad.Body.String())
	}

	// Split 2 corrected: allocate exact remaining 40 PCS (60 + 40 = 100) -> MUST SUCCEED
	s2Good := doReq(t, srv, "POST", "/api/shipments/draft", "supervisor-token", map[string]any{
		"shipper_id": shipper.ID, "consignee_id": consignee.ID,
		"allocations": []map[string]any{{"order_line_id": orderLineID, "allocated_qty": "40"}},
	})
	if s2Good.Code != http.StatusCreated {
		t.Fatalf("expected split 2 (40) to succeed, got %d: %s", s2Good.Code, s2Good.Body.String())
	}
}

func TestBlocking_GrossLessThanNetCannotIssue(t *testing.T) {
	srv, cleanup := setupTestServer(t, false)
	defer cleanup()

	// Seed shipment shp-202612-003 has gross weight (10.000) < net weight (11.000)
	vRec := doReq(t, srv, "GET", "/api/shipments/shp-202612-003/validate", "supervisor-token", nil)
	if vRec.Code != http.StatusOK {
		t.Fatalf("validate failed: %d", vRec.Code)
	}
	if !strings.Contains(vRec.Body.String(), "GROSS_LT_NET") {
		t.Fatalf("expected GROSS_LT_NET in validation report, got %s", vRec.Body.String())
	}

	// Attempting to issue MUST be blocked with 422
	iRec := doReq(t, srv, "POST", "/api/shipments/shp-202612-003/issue", "supervisor-token", map[string]any{
		"reason": "Try issuing invalid weight",
	})
	if iRec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 when issuing with gross < net, got %d: %s", iRec.Code, iRec.Body.String())
	}

	// Fix carton weight (gross 12.500 >= net 11.000) AND quantity (50 == 50), then issue succeeds!
	fixRec := doReq(t, srv, "PUT", "/api/shipments/shp-202612-003/packages/pkg-003-1", "supervisor-token", map[string]any{
		"carton_no_from": 1, "carton_no_to": 2, "package_type": "CTN",
		"length_cm": "50", "width_cm": "40", "height_cm": "35",
		"tare_weight_kg": "1.500", "net_weight_kg": "11.000", "gross_weight_kg": "12.500",
		"lines": []map[string]any{
			{"allocation_id": "alloc-003-1", "sku": "SKU-HUB-003", "name_en": "ALUMINUM 7-IN-1 USB-C DOCKING STATION", "hs_code": "0805100010", "qty": "50", "unit": "PCS", "net_weight_kg": "11.000"},
		},
	})
	if fixRec.Code != http.StatusOK {
		t.Fatalf("fix package failed: %d %s", fixRec.Code, fixRec.Body.String())
	}

	iRec2 := doReq(t, srv, "POST", "/api/shipments/shp-202612-003/issue", "supervisor-token", map[string]any{
		"reason": "Fixed weights and qty",
	})
	if iRec2.Code != http.StatusCreated {
		t.Fatalf("expected issue to succeed after fix, got %d: %s", iRec2.Code, iRec2.Body.String())
	}
}

func TestBlocking_IssuedSnapshotImmutableAfterPartyHeaderEdit(t *testing.T) {
	srv, cleanup := setupTestServer(t, false)
	defer cleanup()

	originalShipper := "EASTERN HORIZON TRADING CO., LTD."
	renamedShipper := "RENAMED GLOBAL HOLDINGS CORPORATION"

	// Verify Rev #1 has original shipper header
	v1Before := doReq(t, srv, "GET", "/api/shipments/shp-202612-001/versions/1", "supervisor-token", nil)
	if v1Before.Code != http.StatusOK || !strings.Contains(v1Before.Body.String(), originalShipper) {
		t.Fatalf("expected original shipper in Rev #1, got %d: %s", v1Before.Code, v1Before.Body.String())
	}

	// Mutate master party header (Shipper English name & address)
	uRec := doReq(t, srv, "PUT", "/api/parties/pty-shipper-sh", "supervisor-token", map[string]any{
		"party_type": "shipper",
		"code":       "SH-001",
		"name_en":    renamedShipper,
		"name_zh":    "更名后全球控股集团",
		"address_en": "NEW ADDRESS 999 PUDONG SHANGHAI",
	})
	if uRec.Code != http.StatusOK {
		t.Fatalf("update party failed: %d %s", uRec.Code, uRec.Body.String())
	}

	// 1. Check Rev #1 snapshot JSON is STILL 100% original!
	v1After := doReq(t, srv, "GET", "/api/shipments/shp-202612-001/versions/1", "supervisor-token", nil)
	if !strings.Contains(v1After.Body.String(), originalShipper) || strings.Contains(v1After.Body.String(), renamedShipper) {
		t.Fatalf("Rev #1 snapshot was polluted by master party edit! body=%s", v1After.Body.String())
	}

	// 2. Check Rev #1 XLSX export still contains original shipper header (not renamed)
	xRec := doReq(t, srv, "GET", "/api/shipments/shp-202612-001/export?format=xlsx&revision=1", "supervisor-token", nil)
	if xRec.Code != http.StatusOK {
		t.Fatalf("export xlsx failed: %d", xRec.Code)
	}
	f, err := excelize.OpenReader(bytes.NewReader(xRec.Body.Bytes()))
	if err != nil {
		t.Fatalf("open exported xlsx: %v", err)
	}
	defer f.Close()
	shipperCell, _ := f.GetCellValue("Commercial Invoice", "B2")
	if !strings.Contains(shipperCell, originalShipper) || strings.Contains(shipperCell, renamedShipper) {
		t.Fatalf("exported Rev #1 XLSX shipper cell polluted! got %q", shipperCell)
	}

	// 3. Check Rev #1 ZIP printable HTML still contains original shipper header
	zRec := doReq(t, srv, "GET", "/api/shipments/shp-202612-001/export?format=zip&revision=1", "supervisor-token", nil)
	if zRec.Code != http.StatusOK {
		t.Fatalf("export zip failed: %d", zRec.Code)
	}
	zr, err := zip.NewReader(bytes.NewReader(zRec.Body.Bytes()), int64(zRec.Body.Len()))
	if err != nil {
		t.Fatalf("open zip: %v", err)
	}
	foundCIHTML := false
	for _, zf := range zr.File {
		if strings.HasSuffix(zf.Name, "_CI.html") {
			foundCIHTML = true
			rc, _ := zf.Open()
			htmlBytes, _ := io.ReadAll(rc)
			_ = rc.Close()
			if !strings.Contains(string(htmlBytes), originalShipper) || strings.Contains(string(htmlBytes), renamedShipper) {
				t.Fatalf("ZIP printable HTML was polluted by party rename!")
			}
		}
	}
	if !foundCIHTML {
		t.Fatalf("expected _CI.html inside ZIP pack")
	}

	// 4. Verify diffDocRevisions detects the header change between Rev #1 and Current Draft
	dRec := doReq(t, srv, "GET", "/api/shipments/shp-202612-001/diff?from_rev=1&to_rev=0", "supervisor-token", nil)
	if dRec.Code != http.StatusOK {
		t.Fatalf("diff failed: %d %s", dRec.Code, dRec.Body.String())
	}
	if !strings.Contains(dRec.Body.String(), "shipper_name_en") || !strings.Contains(dRec.Body.String(), renamedShipper) {
		t.Fatalf("expected diff to report shipper_name_en change, got %s", dRec.Body.String())
	}
}

func TestBlocking_RevokedShareTokenReturnsNeutralAndHidesInternalFields(t *testing.T) {
	srv, cleanup := setupTestServer(t, false)
	defer cleanup()

	// Create a new forwarder share grant
	cRec := doReq(t, srv, "POST", "/api/shares", "supervisor-token", map[string]any{
		"shipment_id":   "shp-202612-001",
		"revision_no":   1,
		"label":         "Forwarder Test Pack",
		"doc_types":     []string{"CI", "PL"},
		"expires_hours": 48,
	})
	if cRec.Code != http.StatusCreated {
		t.Fatalf("create share failed: %d %s", cRec.Code, cRec.Body.String())
	}
	var grant model.ShareGrant
	_ = json.Unmarshal(cRec.Body.Bytes(), &grant)
	if grant.RawToken == "" {
		t.Fatalf("expected raw_token returned once on share creation")
	}

	// Verify DB does NOT store raw token in plaintext
	var storedHash string
	if err := srv.db.QueryRow(`SELECT token_hash FROM share_grants WHERE id = ?`, grant.ID).Scan(&storedHash); err != nil {
		t.Fatalf("query share grant: %v", err)
	}
	if storedHash == grant.RawToken || len(storedHash) != 64 {
		t.Fatalf("expected 64-char sha256 digest in DB, got %q", storedHash)
	}

	// Public GET without auth succeeds and MUST NOT leak internal_cost or internal_notes!
	pubOK := doReq(t, srv, "GET", "/api/public/share/"+grant.RawToken, "", nil)
	if pubOK.Code != http.StatusOK {
		t.Fatalf("expected public share 200, got %d: %s", pubOK.Code, pubOK.Body.String())
	}
	pubBody := pubOK.Body.String()
	if strings.Contains(pubBody, "internal_cost") || strings.Contains(pubBody, "internal_notes") || strings.Contains(pubBody, "Internal margin") {
		t.Fatalf("public share leaked internal fields! body=%s", pubBody)
	}

	// Revoke share token
	revRec := doReq(t, srv, "POST", "/api/shares/"+grant.ID+"/revoke", "supervisor-token", nil)
	if revRec.Code != http.StatusOK {
		t.Fatalf("revoke failed: %d %s", revRec.Code, revRec.Body.String())
	}

	// Accessing revoked token returns identical neutral response as an unknown token
	pubRevoked := doReq(t, srv, "GET", "/api/public/share/"+grant.RawToken, "", nil)
	pubUnknown := doReq(t, srv, "GET", "/api/public/share/td_completely_nonexistent_token_xyz", "", nil)
	if pubRevoked.Code != http.StatusGone || pubUnknown.Code != http.StatusGone {
		t.Fatalf("expected 410 for revoked (%d) and unknown (%d)", pubRevoked.Code, pubUnknown.Code)
	}
	if pubRevoked.Body.String() != pubUnknown.Body.String() {
		t.Fatalf("revoked and unknown share errors must be identical neutral message:\nrevoked=%s\nunknown=%s",
			pubRevoked.Body.String(), pubUnknown.Body.String())
	}
	// Public export also blocked with neutral response
	pubExp := doReq(t, srv, "GET", "/api/public/share/"+grant.RawToken+"/export?format=xlsx", "", nil)
	if pubExp.Code != http.StatusGone {
		t.Fatalf("expected 410 for revoked export, got %d", pubExp.Code)
	}
}

func TestBlocking_CopyShipmentResetsNumbersDatesAndSignature(t *testing.T) {
	srv, cleanup := setupTestServer(t, false)
	defer cleanup()

	rec := doReq(t, srv, "POST", "/api/shipments/shp-202612-001/copy", "merchandiser-token", nil)
	if rec.Code != http.StatusCreated {
		t.Fatalf("copy failed: %d %s", rec.Code, rec.Body.String())
	}
	var copied model.ShipmentDetail
	_ = json.Unmarshal(rec.Body.Bytes(), &copied)

	if copied.Shipment.ShipmentNo == "SHP-202612-001" || copied.Shipment.InvoiceNo == "CI-202612-001" {
		t.Fatalf("copied shipment must have fresh document numbers: %+v", copied.Shipment)
	}
	if copied.Shipment.Status != model.ShipmentStatusDraft || copied.Shipment.CurrentRevision != 0 {
		t.Fatalf("copied shipment must reset to draft/rev0: status=%s rev=%d", copied.Shipment.Status, copied.Shipment.CurrentRevision)
	}
	if copied.Shipment.SignatureLabel != "" {
		t.Fatalf("copied shipment must NOT inherit signature_label, got %q", copied.Shipment.SignatureLabel)
	}
	if copied.Shipment.ETD != "" || copied.Shipment.ContainerNo != "" {
		t.Fatalf("copied shipment must reset sailing dates and container numbers")
	}
}

func TestBlocking_SeedAndSkipSeedSwitch(t *testing.T) {
	srvSeeded, clean1 := setupTestServer(t, false)
	defer clean1()
	r1 := doReq(t, srvSeeded, "GET", "/api/orders", "supervisor-token", nil)
	if !strings.Contains(r1.Body.String(), "ORD-202612-1001") || !strings.Contains(r1.Body.String(), "1000.00") {
		t.Fatalf("expected seeded Batch-10 integration order ORD-202612-1001 (1000.00), got %s", r1.Body.String())
	}

	srvEmpty, clean2 := setupTestServer(t, true)
	defer clean2()
	r2 := doReq(t, srvEmpty, "GET", "/api/shipments", "supervisor-token", nil)
	if !strings.Contains(r2.Body.String(), `"total":0`) {
		t.Fatalf("expected empty workspace when skipSeed=true, got %s", r2.Body.String())
	}
}
