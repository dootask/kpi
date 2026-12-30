package seed_test

import (
	"testing"

	"github.com/dootask/vuln/internal/auth"
	"github.com/dootask/vuln/internal/config"
	"github.com/dootask/vuln/internal/db"
	"github.com/dootask/vuln/internal/model"
	"github.com/dootask/vuln/internal/seed"
	"github.com/dootask/vuln/internal/service"
)

func TestEnsureSeed_IdempotentAndValid(t *testing.T) {
	tmp := t.TempDir()
	sqlDB, err := db.Open(tmp)
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer sqlDB.Close()

	if err := seed.EnsureSeed(sqlDB, false); err != nil {
		t.Fatalf("first seed failed: %v", err)
	}
	if err := seed.EnsureSeed(sqlDB, false); err != nil {
		t.Fatalf("second seed (idempotent) failed: %v", err)
	}

	cfg := &config.Config{DataDir: tmp, Timezone: "Asia/Shanghai", OrgName: "云帆电商"}
	svc := service.New(sqlDB, cfg)
	admin := &model.User{ID: 1, Nickname: "Admin", Role: "security_admin", IsAdmin: true, Permissions: auth.PermissionsForRole("security_admin")}

	systems, err := svc.ListSystems(admin)
	if err != nil || len(systems) != 3 {
		t.Fatalf("expected 3 seeded systems, got %d (err=%v)", len(systems), err)
	}
	insts, _, err := svc.ListInstances(admin, service.InstanceFilter{Limit: 50})
	if err != nil || len(insts) != 6 {
		t.Fatalf("expected 6 seeded instances, got %d (err=%v)", len(insts), err)
	}
	metrics, err := svc.GetMetrics(admin)
	if err != nil || metrics.RecurrenceCount < 1 || metrics.AcceptedRiskCount < 1 {
		t.Fatalf("unexpected seeded metrics: %+v (err=%v)", metrics, err)
	}
}
