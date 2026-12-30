package httpapi_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"testing"

	"github.com/dootask/proof/internal/model"
)

func TestUnifiedSearch_AuthAndEmptyTerm(t *testing.T) {
	env := newTestEnv(t, 200, 2048)

	// Unauthenticated -> 401
	rec := env.doJSON(t, "GET", "/api/unified-search?term=poster", "", nil)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d", rec.Code)
	}

	// Empty term -> 200 empty response
	rec = env.doJSON(t, "GET", "/api/unified-search?term=", "tok-admin", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var resp model.UnifiedSearchResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("decode: %v", err)
	}
	if len(resp.Entries) != 0 || resp.IsPaginated || resp.Cursor != "" {
		t.Fatalf("unexpected empty response: %+v", resp)
	}
}

func TestUnifiedSearch_EntitiesPermissionsPaginationAndLang(t *testing.T) {
	env := newTestEnv(t, 200, 2048)

	// Project restricted to department 10 (admin + reviewer can access, outsider dept 99 cannot)
	pid := env.createProject(t, "Aurora Launch Campaign")
	asset, ver := env.uploadFile(t, pid, "", "aurora_poster_v1.png", "image/png", makePNGBytes(120, 80), map[string]any{
		"asset_name": "Aurora Hero Poster",
	})

	// Create a review round matching "Aurora"
	roundRec := env.doJSON(t, "POST", "/api/rounds", "tok-admin", map[string]any{
		"asset_id":         asset.ID,
		"version_id":       ver.ID,
		"name":             "Aurora Final Sign-off",
		"stage":            "internal",
		"external_summary": "Verify aurora gradient contrast",
		"reviewers": []map[string]any{
			{"user_id": 2, "nickname": "Bob Reviewer", "role": "internal_reviewer", "is_required": true},
		},
	})
	if roundRec.Code != http.StatusCreated {
		t.Fatalf("create round failed: %d %s", roundRec.Code, roundRec.Body.String())
	}

	// Create an annotation matching "Aurora"
	annRec := env.doJSON(t, "POST", "/api/versions/"+ver.ID+"/annotations", "tok-admin", map[string]any{
		"visibility":  "internal",
		"shape_type":  "point",
		"page_num":    1,
		"x":           0.5,
		"y":           0.5,
		"body":        "Tighten Aurora headline kerning",
		"is_blocking": true,
	})
	if annRec.Code != http.StatusCreated {
		t.Fatalf("create annotation failed: %d %s", annRec.Code, annRec.Body.String())
	}

	// Outsider (dept 99) must see 0 entries for restricted project
	outRec := env.doJSON(t, "GET", "/api/unified-search?term=Aurora&limit=20", "tok-outsider", nil)
	if outRec.Code != http.StatusOK {
		t.Fatalf("outsider search status=%d", outRec.Code)
	}
	var outResp model.UnifiedSearchResponse
	_ = json.Unmarshal(outRec.Body.Bytes(), &outResp)
	if len(outResp.Entries) != 0 {
		t.Fatalf("expected 0 entries for outsider, got %d: %+v", len(outResp.Entries), outResp.Entries)
	}

	// Reviewer (dept 10) sees all 4 entities (project, asset, round, annotation) via `q=` param too
	req := httptest.NewRequest("GET", "/api/unified-search?q="+url.QueryEscape("aurora")+"&limit=2", nil)
	req.Header.Set("Authorization", "Bearer tok-reviewer")
	req.Header.Set("Accept-Language", "en-US")
	rec1 := httptest.NewRecorder()
	env.srv.ServeHTTP(rec1, req)
	if rec1.Code != http.StatusOK {
		t.Fatalf("page 1 status=%d body=%s", rec1.Code, rec1.Body.String())
	}
	var page1 model.UnifiedSearchResponse
	_ = json.Unmarshal(rec1.Body.Bytes(), &page1)
	if len(page1.Entries) != 2 || !page1.IsPaginated || page1.Cursor != "2" {
		t.Fatalf("unexpected page1: len=%d paginated=%v cursor=%q", len(page1.Entries), page1.IsPaginated, page1.Cursor)
	}

	// Page 2 with cursor=2
	req2 := httptest.NewRequest("GET", "/api/unified-search?term=aurora&limit=2&cursor="+page1.Cursor, nil)
	req2.Header.Set("Authorization", "Bearer tok-reviewer")
	req2.Header.Set("Accept-Language", "en")
	rec2 := httptest.NewRecorder()
	env.srv.ServeHTTP(rec2, req2)
	var page2 model.UnifiedSearchResponse
	_ = json.Unmarshal(rec2.Body.Bytes(), &page2)
	if len(page2.Entries) != 2 || page2.IsPaginated || page2.Cursor != "" {
		t.Fatalf("unexpected page2: len=%d paginated=%v cursor=%q", len(page2.Entries), page2.IsPaginated, page2.Cursor)
	}

	validTones := map[string]bool{"success": true, "danger": true, "warning": true, "info": true, "muted": true}
	seenKinds := map[string]bool{}
	allEntries := append(page1.Entries, page2.Entries...)
	for _, e := range allEntries {
		if e.ID == "" || e.Title == "" || e.Open == nil || e.Open.Key != "home" {
			t.Fatalf("invalid entry contract: %+v", e)
		}
		if len(e.Tags) > 3 {
			t.Fatalf("too many tags (%d) on %s", len(e.Tags), e.ID)
		}
		for _, tag := range e.Tags {
			if !validTones[tag.Tone] {
				t.Fatalf("invalid tone %q on %s", tag.Tone, e.ID)
			}
		}
		for k, v := range e.Open.Query {
			switch v.(type) {
			case string, float64, bool:
			default:
				t.Fatalf("non-flat query value %T for key %s", v, k)
			}
		}
		switch {
		case len(e.ID) > 6 && e.ID[:6] == "asset:":
			seenKinds["asset"] = true
		case len(e.ID) > 8 && e.ID[:8] == "project:":
			seenKinds["project"] = true
		case len(e.ID) > 6 && e.ID[:6] == "round:":
			seenKinds["round"] = true
		case len(e.ID) > 11 && e.ID[:11] == "annotation:":
			seenKinds["annotation"] = true
		}
	}
	for _, kind := range []string{"asset", "project", "round", "annotation"} {
		if !seenKinds[kind] {
			t.Fatalf("expected %s in unified search results, seen=%v", kind, seenKinds)
		}
	}

	// Verify zh labels when Accept-Language is zh
	reqZH := httptest.NewRequest("GET", "/api/unified-search?term=aurora&limit=10", nil)
	reqZH.Header.Set("Authorization", "Bearer tok-admin")
	reqZH.Header.Set("Accept-Language", "zh-CN")
	recZH := httptest.NewRecorder()
	env.srv.ServeHTTP(recZH, reqZH)
	var zhResp model.UnifiedSearchResponse
	_ = json.Unmarshal(recZH.Body.Bytes(), &zhResp)
	foundZHTag := false
	for _, e := range zhResp.Entries {
		for _, tag := range e.Tags {
			if tag.Name == "审稿项目" || tag.Name == "批注" || tag.Name == "图片" {
				foundZHTag = true
			}
		}
	}
	if !foundZHTag {
		t.Fatalf("expected localized zh tags in response: %+v", zhResp.Entries)
	}
}
