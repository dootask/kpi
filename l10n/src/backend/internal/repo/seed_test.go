package repo

import (
	"testing"

	"github.com/dootask/l10n/internal/db"
	"github.com/dootask/l10n/internal/model"
)

func TestSeedIfEmpty(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("db.Open: %v", err)
	}
	defer conn.Close()
	store := New(conn)
	if err := store.SeedIfEmpty(); err != nil {
		t.Fatalf("SeedIfEmpty: %v", err)
	}
	admin := &model.User{ID: 1, Nickname: "Admin", IsAdmin: true, IsSystemAdmin: true}
	projs, err := store.ListProjects(admin)
	if err != nil || len(projs) != 1 {
		t.Fatalf("expected 1 seeded project, got %d err=%v", len(projs), err)
	}
	comps, err := store.ListComponents(projs[0].ID)
	if err != nil || len(comps) != 4 {
		t.Fatalf("expected 4 seeded components (JSON/YAML/PO/XLIFF), got %d err=%v", len(comps), err)
	}
	rels, err := store.ListReleases(projs[0].ID)
	if err != nil || len(rels) != 1 || !rels[0].Frozen {
		t.Fatalf("expected 1 frozen seeded release, got %+v err=%v", rels, err)
	}
	cov, err := store.GetReleaseCoverage(projs[0].ID, nil)
	if err != nil || cov.CanFreezeWithFB {
		t.Fatalf("expected seeded ja-JP hard QA error to block freeze, got %+v err=%v", cov, err)
	}
}
