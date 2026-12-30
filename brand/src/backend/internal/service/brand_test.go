package service_test

import (
	"bytes"
	"context"
	"encoding/binary"
	"hash/crc32"
	"image"
	"image/png"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/dootask/brand/internal/config"
	"github.com/dootask/brand/internal/db"
	"github.com/dootask/brand/internal/imgproc"
	"github.com/dootask/brand/internal/model"
	"github.com/dootask/brand/internal/seed"
	"github.com/dootask/brand/internal/service"
)

func setupTestEnv(t *testing.T) (*service.Service, *model.User, *model.User, *model.User) {
	t.Helper()
	dir := t.TempDir()
	sqlDB, err := db.Open(dir)
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = sqlDB.Close() })

	if err := seed.EnsureSeed(sqlDB, dir, false); err != nil {
		t.Fatalf("seed db: %v", err)
	}

	cfg := &config.Config{
		DataDir:        dir,
		MaxUploadBytes: 20 * 1024 * 1024,
		WorkspaceQuota: 2048 * 1024 * 1024,
		MaxPixels:      25_000_000,
		MaxDimension:   10000,
		Version:        "0.1.0",
	}
	svc := service.New(sqlDB, cfg)
	// Fix clock to 2027-03-31 10:00 UTC so seed licenses (valid_to 2027-03-31) are active initially
	svc.SetNowFunc(func() time.Time {
		return time.Date(2027, 3, 31, 10, 0, 0, 0, time.UTC)
	})

	designer := &model.User{ID: 9001, Nickname: "顾禾", WorkspaceID: "default", DomainID: "default", Roles: []string{"designer", "viewer"}}
	reviewer := &model.User{ID: 9002, Nickname: "沈清", WorkspaceID: "default", DomainID: "default", Roles: []string{"brand_reviewer", "viewer"}}
	legal := &model.User{ID: 9003, Nickname: "唐璇", WorkspaceID: "default", DomainID: "default", Roles: []string{"copyright_reviewer", "viewer"}}
	return svc, designer, reviewer, legal
}

// buildFakeOversizedPNGHeader constructs a minimal valid PNG IHDR claiming 12000x12000 (144MP)
// with valid CRC32 so image.DecodeConfig reads dimensions cleanly without allocating huge memory.
func buildFakeOversizedPNGHeader(w, h uint32) []byte {
	var chunk bytes.Buffer
	chunk.WriteString("IHDR")
	_ = binary.Write(&chunk, binary.BigEndian, w)
	_ = binary.Write(&chunk, binary.BigEndian, h)
	chunk.Write([]byte{8, 2, 0, 0, 0}) // 8-bit RGB
	crc := crc32.ChecksumIEEE(chunk.Bytes())

	var buf bytes.Buffer
	buf.Write([]byte{0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a})
	_ = binary.Write(&buf, binary.BigEndian, uint32(13))
	buf.Write(chunk.Bytes())
	_ = binary.Write(&buf, binary.BigEndian, crc)
	return buf.Bytes()
}

// BR-01: Exact 800x800 rendition, immutable source digest, params_digest deduplication,
// and pixel-budget rejection without OOM.
func TestBR01_RenditionExactSizeDedupAndPixelBudget(t *testing.T) {
	ctx := context.Background()
	svc, designer, reviewer, _ := setupTestEnv(t)

	// Verify seeded 4000x3000 cup image digest before rendition
	cupBefore, err := svc.GetAsset(ctx, designer, "ast_cup_main")
	if err != nil {
		t.Fatalf("get cup asset: %v", err)
	}
	origDigest := cupBefore.Versions[0].Digest
	if cupBefore.Width != 4000 || cupBefore.Height != 3000 {
		t.Fatalf("expected 4000x3000 cup image, got %dx%d", cupBefore.Width, cupBefore.Height)
	}

	// Create a new custom 800x800 preset and render twice to verify exact output & deduplication
	preset, err := svc.CreateRenditionPreset(ctx, reviewer, service.CreatePresetInput{
		Code:       "TEST-SQ-800",
		Title:      "测试 800x800 中心裁切",
		Width:      800,
		Height:     800,
		Fit:        "crop",
		FocalX:     0.5,
		FocalY:     0.5,
		Format:     "png",
		Background: "#FFFFFF",
		Quality:    90,
	}, "req1")
	if err != nil {
		t.Fatalf("create preset: %v", err)
	}

	r1, _, dedup1, err := svc.CreateRendition(ctx, designer, "asv_cup_v1", preset.ID, "req2")
	if err != nil {
		t.Fatalf("render 1 failed: %v", err)
	}
	if dedup1 {
		t.Fatalf("first render should not be deduplicated")
	}
	if r1.Width != 800 || r1.Height != 800 || r1.Status != "ready" {
		t.Fatalf("expected ready 800x800, got %dx%d status=%s", r1.Width, r1.Height, r1.Status)
	}

	// Verify actual decoded PNG dimensions are strictly 800x800
	frec, err := svc.GetFileRecord(ctx, "default", "default", r1.FileID)
	if err != nil {
		t.Fatalf("get rendition file: %v", err)
	}
	raw, err := svc.ReadFileBytes(frec)
	if err != nil {
		t.Fatalf("read rendition bytes: %v", err)
	}
	cfg, err := png.DecodeConfig(bytes.NewReader(raw))
	if err != nil || cfg.Width != 800 || cfg.Height != 800 {
		t.Fatalf("decoded png mismatch: %dx%d err=%v", cfg.Width, cfg.Height, err)
	}

	// Repeat with same params -> must deduplicate and return exact same rendition ID
	r2, _, dedup2, err := svc.CreateRendition(ctx, designer, "asv_cup_v1", preset.ID, "req3")
	if err != nil {
		t.Fatalf("render 2 failed: %v", err)
	}
	if !dedup2 || r2.ID != r1.ID {
		t.Fatalf("expected deduplicated rendition %s, got %s (dedup=%v)", r1.ID, r2.ID, dedup2)
	}

	// Source digest must remain completely unchanged
	cupAfter, _ := svc.GetAsset(ctx, designer, "ast_cup_main")
	if cupAfter.Versions[0].Digest != origDigest {
		t.Fatalf("source digest mutated!")
	}

	// Oversized 12000x12000 (144MP) PNG must be rejected by pixel budget without OOM
	hugePNG := buildFakeOversizedPNGHeader(12000, 12000)
	fHuge, _, _, err := svc.UploadFile(ctx, designer, "huge-billboard.png", hugePNG, "original", "req4")
	if err != nil {
		t.Fatalf("upload oversized header png: %v", err)
	}
	astHuge, err := svc.CreateAssetDraft(ctx, designer, service.CreateAssetDraftInput{
		BrandID: "brd_heguang",
		Code:    "BR-HUGE-01",
		Type:    "photo",
		Title:   "超像素巨幅原图",
		FileID:  fHuge.ID,
	}, "req5")
	if err != nil {
		t.Fatalf("create huge draft: %v", err)
	}
	prev, err := svc.PreviewRendition(ctx, designer, astHuge.Versions[0].ID, preset.ID)
	if err != nil {
		t.Fatalf("preview huge rendition: %v", err)
	}
	if prev.Eligible {
		t.Fatalf("expected oversized 144MP image to be ineligible")
	}
	if _, _, _, err := svc.CreateRendition(ctx, designer, astHuge.Versions[0].ID, preset.ID, "req6"); err == nil {
		t.Fatalf("expected oversized image rendition to be rejected")
	}
}

// BR-02: Font allows 5 named internal designers; 6th designer is blocked.
// Adding font master to a collection blocks external share preview & creation,
// and uploading a license never auto-grants redistribution right.
func TestBR02_FontSeatQuotaAndExternalShareBlock(t *testing.T) {
	ctx := context.Background()
	svc, designer, reviewer, legal := setupTestEnv(t)

	// Seed already has 2 internal seats used (9001, 9004) out of 5.
	// Same designer (9001) downloading again should NOT consume a new seat.
	if _, err := svc.RequestInternalDownload(ctx, designer, "ast_font_demo", service.RequestDownloadInput{
		AssetVersionID: "asv_font_v1",
		Purpose:        "internal_design",
		Territory:      "CN",
		MediaChannel:   "digital",
	}, "req-d1"); err != nil {
		t.Fatalf("existing seat user 9001 should succeed: %v", err)
	}

	// Users 3, 4, 5 succeed (filling seats 3/5, 4/5, 5/5)
	for _, uid := range []int64{9103, 9104, 9105} {
		u := &model.User{ID: uid, Nickname: "内部设计师", WorkspaceID: "default", DomainID: "default", Roles: []string{"designer"}}
		if _, err := svc.RequestInternalDownload(ctx, u, "ast_font_demo", service.RequestDownloadInput{
			AssetVersionID: "asv_font_v1",
			Purpose:        "internal_design",
			Territory:      "CN",
			MediaChannel:   "digital",
		}, "req-seat"); err != nil {
			t.Fatalf("seat user %d should succeed: %v", uid, err)
		}
	}

	// 6th unique designer MUST be rejected!
	sixth := &model.User{ID: 9106, Nickname: "第六位设计师", WorkspaceID: "default", DomainID: "default", Roles: []string{"designer"}}
	if _, err := svc.RequestInternalDownload(ctx, sixth, "ast_font_demo", service.RequestDownloadInput{
		AssetVersionID: "asv_font_v1",
		Purpose:        "internal_design",
		Territory:      "CN",
		MediaChannel:   "digital",
	}, "req-seat-6"); err == nil {
		t.Fatalf("expected 6th designer to be rejected when 5/5 font seats are full")
	}

	// Adding font version to collection must block external share preview AND creation
	col, err := svc.CreateCollectionDraft(ctx, designer, service.CreateCollectionInput{
		Code:  "BR-FONT-TEST",
		Title: "含字体测试包",
		Items: []service.CollectionItemInput{
			{AssetVersionID: "asv_logo_v2", IncludeOriginal: true},
			{AssetVersionID: "asv_font_v1", IncludeOriginal: true},
		},
	}, "req-col")
	if err != nil {
		t.Fatalf("create collection: %v", err)
	}
	prev, err := svc.PreviewShare(ctx, reviewer, col.ID, service.SharePreviewInput{
		Purpose:      "partner_distribution",
		Territory:    "CN",
		MediaChannel: "digital",
	})
	if err != nil {
		t.Fatalf("preview share: %v", err)
	}
	if prev.CanShare || prev.BlockedCount != 1 {
		t.Fatalf("expected font item to block share preview, got canShare=%v blocked=%d", prev.CanShare, prev.BlockedCount)
	}
	if _, err := svc.CreateShare(ctx, reviewer, col.ID, service.CreateShareInput{
		Title:        "非法含字体外链",
		MaxDownloads: 5,
	}, "req-shr"); err == nil {
		t.Fatalf("expected CreateShare with font original to be blocked")
	}

	// Even attempting to enable external_file_allowed on font policy when license forbids redistribution MUST fail
	if _, err := svc.ConfigureFontUsagePolicy(ctx, legal, "asv_font_v1", service.ConfigureFontPolicyInput{
		Family:              "演示黑体",
		Style:               "Regular",
		LicenseID:           "lic_font_001",
		InternalUseAllowed:  true,
		ExternalFileAllowed: true,
	}, "req-fp"); err == nil {
		t.Fatalf("expected enabling external_file_allowed without license redistribution right to fail")
	}
}

// BR-03: External share quota = 2. GET prefetch never consumes quota.
// Same request_key retry does not double-charge. Concurrent race for the last slot yields exactly 1 success.
func TestBR03_ShareQuotaConcurrencyIdempotencyAndPrefetch(t *testing.T) {
	ctx := context.Background()
	svc, _, reviewer, _ := setupTestEnv(t)

	grant, err := svc.CreateShare(ctx, reviewer, "col_spring_001", service.CreateShareInput{
		Title:         "限次 2 次并发验证外链",
		Purpose:       "partner_distribution",
		Territory:     "CN",
		MediaChannel:  "digital",
		AllowOriginal: true,
		Password:      "Spring2027!",
		ExpiresAt:     "2027-03-31",
		MaxDownloads:  2,
	}, "req-s3")
	if err != nil {
		t.Fatalf("create share: %v", err)
	}
	token := grant.ShareToken

	// 1. Multiple GET prefetches must NOT consume any download count
	for i := 0; i < 5; i++ {
		portal, err := svc.GetSharedBrandCollection(ctx, token, "")
		if err != nil {
			t.Fatalf("get portal prefetch %d: %v", i, err)
		}
		if portal.RemainingDownloads != 2 {
			t.Fatalf("GET prefetch consumed quota! remaining=%d", portal.RemainingDownloads)
		}
	}

	// 2. Password unlock alone must NOT consume quota
	unlockArt, err := svc.DownloadSharedBrandAsset(ctx, token, service.PublicDownloadInput{Password: "Spring2027!"})
	if err != nil || unlockArt.SessionToken == "" {
		t.Fatalf("password unlock failed: %v", err)
	}
	portalAfterUnlock, _ := svc.GetSharedBrandCollection(ctx, token, unlockArt.SessionToken)
	if portalAfterUnlock.RemainingDownloads != 2 || !portalAfterUnlock.Unlocked {
		t.Fatalf("unlock altered quota or state: unlocked=%v remaining=%d", portalAfterUnlock.Unlocked, portalAfterUnlock.RemainingDownloads)
	}

	// 3. First download with request_key="rk-first" consumes 1 -> remaining 1
	art1, err := svc.DownloadSharedBrandAsset(ctx, token, service.PublicDownloadInput{
		SessionToken:   unlockArt.SessionToken,
		RequestKey:     "rk-first",
		AssetVersionID: "asv_cup_v1",
		PresetID:       "prs_ecom_800",
		Purpose:        "partner_distribution",
	})
	if err != nil || art1.Remaining != 1 {
		t.Fatalf("first download failed: err=%v remaining=%d", err, art1.Remaining)
	}

	// 4. Retry with SAME request_key="rk-first" MUST NOT charge a second time!
	art1Retry, err := svc.DownloadSharedBrandAsset(ctx, token, service.PublicDownloadInput{
		SessionToken:   unlockArt.SessionToken,
		RequestKey:     "rk-first",
		AssetVersionID: "asv_cup_v1",
		PresetID:       "prs_ecom_800",
		Purpose:        "partner_distribution",
	})
	if err != nil || !art1Retry.Reused || art1Retry.Remaining != 1 {
		t.Fatalf("idempotent retry should reuse slot and keep remaining=1, got reused=%v remaining=%d err=%v", art1Retry.Reused, art1Retry.Remaining, err)
	}

	// 5. Concurrent race between 6 callers for the 1 remaining slot -> strictly 1 succeeds, 5 fail!
	var wg sync.WaitGroup
	var okCount int32
	var failCount int32
	for i := 0; i < 6; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			_, dlErr := svc.DownloadSharedBrandAsset(ctx, token, service.PublicDownloadInput{
				SessionToken:   unlockArt.SessionToken,
				RequestKey:     "rk-race-" + string(rune('a'+idx)),
				AssetVersionID: "asv_logo_v2",
				Purpose:        "partner_distribution",
			})
			if dlErr == nil {
				atomic.AddInt32(&okCount, 1)
			} else {
				atomic.AddInt32(&failCount, 1)
			}
		}(i)
	}
	wg.Wait()
	if okCount != 1 || failCount != 5 {
		t.Fatalf("expected exactly 1 success and 5 failures in last-slot race, got ok=%d fail=%d", okCount, failCount)
	}
}

// BR-04: Share created on Mar 31 with image license expiring 2027-03-31.
// On Apr 1, even with an existing valid share grant & active session token & pre-rendered file,
// downloading the expired image MUST be rejected!
func TestBR04_RealTimeExpiryReverification(t *testing.T) {
	ctx := context.Background()
	svc, _, reviewer, _ := setupTestEnv(t)

	// Clock is 2027-03-31 10:00 UTC. Create share valid until 2027-04-15 (longer than image license 2027-03-31).
	grant, err := svc.CreateShare(ctx, reviewer, "col_spring_001", service.CreateShareInput{
		Title:         "跨期版权复验外链",
		Purpose:       "partner_distribution",
		Territory:     "CN",
		MediaChannel:  "digital",
		AllowOriginal: true,
		Password:      "Pass0331",
		ExpiresAt:     "2027-04-15",
		MaxDownloads:  10,
	}, "req-s4")
	if err != nil {
		t.Fatalf("create share on Mar 31: %v", err)
	}

	unlock, err := svc.DownloadSharedBrandAsset(ctx, grant.ShareToken, service.PublicDownloadInput{Password: "Pass0331"})
	if err != nil {
		t.Fatalf("unlock on Mar 31: %v", err)
	}
	// On Mar 31, cup image downloads cleanly
	if _, err := svc.DownloadSharedBrandAsset(ctx, grant.ShareToken, service.PublicDownloadInput{
		SessionToken:   unlock.SessionToken,
		RequestKey:     "rk-mar31",
		AssetVersionID: "asv_cup_v1",
		PresetID:       "prs_ecom_800",
	}); err != nil {
		t.Fatalf("expected Mar 31 download to succeed: %v", err)
	}

	// Advance clock to 2027-04-01 00:05 UTC (image license LIC-IMG-2027 expired!)
	svc.SetNowFunc(func() time.Time {
		return time.Date(2027, 4, 1, 0, 5, 0, 0, time.UTC)
	})

	// Reusing old session token to download pre-built cup rendition MUST be rejected!
	if _, err := svc.DownloadSharedBrandAsset(ctx, grant.ShareToken, service.PublicDownloadInput{
		SessionToken:   unlock.SessionToken,
		RequestKey:     "rk-apr01",
		AssetVersionID: "asv_cup_v1",
		PresetID:       "prs_ecom_800",
	}); err == nil {
		t.Fatalf("expected Apr 1 download of expired-license image to be rejected even with existing session & rendition")
	}

	// Portal projection on Apr 1 must also mark cup as non-downloadable
	portalApr1, err := svc.GetSharedBrandCollection(ctx, grant.ShareToken, unlock.SessionToken)
	if err != nil {
		t.Fatalf("get portal on Apr 1: %v", err)
	}
	for _, it := range portalApr1.Items {
		if it.AssetVersionID == "asv_cup_v1" && it.Downloadable {
			t.Fatalf("cup should be marked non-downloadable on Apr 1")
		}
	}
}

// BR-05: Logo v2 activation preserves v1 historical downloads.
// Withdrawing v1 blocks external share pointing to v1 and hints replacement without silently swapping to v2.
func TestBR05_VersionImmutabilityAndWithdrawalNoSilentSwap(t *testing.T) {
	ctx := context.Background()
	svc, designer, reviewer, _ := setupTestEnv(t)

	// Verify historical download trail still points to v1
	hist, err := svc.ListDownloadHistory(ctx, designer, "ast_logo_h")
	if err != nil || len(hist) == 0 {
		t.Fatalf("expected historical download for Logo v1")
	}
	if hist[0].AssetVersionID != "asv_logo_v1" || hist[0].VersionNo != 1 {
		t.Fatalf("historical record mutated: got %s v%d", hist[0].AssetVersionID, hist[0].VersionNo)
	}

	// Create collection & share explicitly bound to Logo v1
	colV1, err := svc.CreateCollectionDraft(ctx, designer, service.CreateCollectionInput{
		Code:  "BR-OLD-LOGO",
		Title: "历史旧版 Logo 包",
		Items: []service.CollectionItemInput{
			{AssetVersionID: "asv_logo_v1", IncludeOriginal: true},
		},
	}, "req-c5")
	if err != nil {
		t.Fatalf("create v1 collection: %v", err)
	}
	shrV1, err := svc.CreateShare(ctx, reviewer, colV1.ID, service.CreateShareInput{
		Title:         "旧版 Logo v1 外链",
		AllowOriginal: true,
		ExpiresAt:     "2027-04-15",
		MaxDownloads:  5,
	}, "req-s5")
	if err != nil {
		t.Fatalf("create v1 share: %v", err)
	}

	// Withdraw Logo v1 with replacement_version_id = asv_logo_v2
	wdRes, err := svc.WithdrawAssetVersion(ctx, reviewer, "asv_logo_v1", service.WithdrawVersionInput{
		Reason:               "2027 VI 统一升级，停用旧横标 v1",
		ReplacementVersionID: "asv_logo_v2",
	}, "req-wd5")
	if err != nil {
		t.Fatalf("withdraw v1: %v", err)
	}
	if len(wdRes.AffectedShares) == 0 {
		t.Fatalf("expected affected share list to report v1 share")
	}

	// External download for v1 MUST be rejected (never silently swapped to v2!)
	if _, err := svc.DownloadSharedBrandAsset(ctx, shrV1.ShareToken, service.PublicDownloadInput{
		RequestKey:     "rk-wd-v1",
		AssetVersionID: "asv_logo_v1",
	}); err == nil {
		t.Fatalf("expected withdrawn v1 share download to be rejected")
	}

	// Portal projection MUST still show v1 (not v2) as non-downloadable with replacement hint
	portal, err := svc.GetSharedBrandCollection(ctx, shrV1.ShareToken, "")
	if err != nil {
		t.Fatalf("get portal after withdraw: %v", err)
	}
	if len(portal.Items) != 1 || portal.Items[0].VersionNo != 1 || portal.Items[0].Downloadable || portal.Items[0].ReplacementHint == "" {
		t.Fatalf("unexpected portal item after v1 withdrawal: %+v", portal.Items)
	}

	// Self-review must be forbidden for new versions
	smallPNG, _ := imgproc.GenerateDemoPNG(200, 200, "cup")
	f3, _, _, _ := svc.UploadFile(ctx, designer, "logo-v3.png", smallPNG, "original", "req-f3")
	v3, err := svc.CreateAssetVersion(ctx, designer, "ast_logo_h", service.CreateAssetVersionInput{FileID: f3.ID, Notes: "v3 draft"}, "req-v3")
	if err != nil {
		t.Fatalf("create v3: %v", err)
	}
	if _, err := svc.SubmitAssetVersion(ctx, designer, v3.ID, v3.RowVersion, "req-sub3"); err != nil {
		t.Fatalf("submit v3: %v", err)
	}
	if _, err := svc.ReviewAssetVersion(ctx, designer, v3.ID, service.ReviewVersionInput{Decision: "approve"}, 0, "req-selfrev"); err == nil {
		t.Fatalf("author must not be allowed to self-review")
	}
}

// BR-06: Unsafe SVG (script/onload/external href) rejected; PSD master rejects fake raster rendition
// while permitting original + independent preview.
func TestBR06_UnsafeSVGAndPSDHonestBoundary(t *testing.T) {
	ctx := context.Background()
	svc, designer, _, _ := setupTestEnv(t)

	maliciousSVGs := []struct {
		name string
		body string
	}{
		{"xss-script.svg", `<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><rect width="10" height="10"/></svg>`},
		{"xss-onload.svg", `<svg xmlns="http://www.w3.org/2000/svg" onload="fetch('https://evil.invalid')"><circle r="5"/></svg>`},
		{"ext-href.svg", `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><image xlink:href="https://evil.invalid/track.png"/></svg>`},
		{"foreign-obj.svg", `<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><iframe src="https://evil.invalid"></iframe></foreignObject></svg>`},
	}
	for _, tc := range maliciousSVGs {
		if _, _, _, err := svc.UploadFile(ctx, designer, tc.name, []byte(tc.body), "original", "req-svg"); err == nil {
			t.Fatalf("malicious SVG %s should have been rejected", tc.name)
		}
	}

	// Clean safe SVG must pass
	safeSVG := `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="12" fill="#2E6B4E"/></svg>`
	if _, _, _, err := svc.UploadFile(ctx, designer, "safe-mark.svg", []byte(safeSVG), "original", "req-safe"); err != nil {
		t.Fatalf("safe SVG should be accepted: %v", err)
	}

	// PSD asset version (asv_poster_v1) MUST reject local raster rendition (no fake conversion!)
	prev, err := svc.PreviewRendition(ctx, designer, "asv_poster_v1", "prs_ecom_800")
	if err != nil {
		t.Fatalf("preview psd rendition: %v", err)
	}
	if prev.Eligible {
		t.Fatalf("PSD should NOT be eligible for local raster rendition")
	}
	if _, _, _, err := svc.CreateRendition(ctx, designer, "asv_poster_v1", "prs_ecom_800", "req-psd"); err == nil {
		t.Fatalf("PSD rendition should be honestly rejected")
	}

	// Verify PSD asset still exposes original file and independent preview image cleanly
	poster, err := svc.GetAsset(ctx, designer, "ast_poster_sp")
	if err != nil {
		t.Fatalf("get poster: %v", err)
	}
	if poster.CurrentFileID != "fil_poster_psd" || poster.PreviewFileID != "fil_poster_prev" {
		t.Fatalf("expected separate original PSD and PNG preview, got orig=%s prev=%s", poster.CurrentFileID, poster.PreviewFileID)
	}
	// Sanity check image package import used cleanly
	_ = image.Point{}
}
