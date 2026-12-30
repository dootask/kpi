package service

import (
	"database/sql"
	"errors"
	"fmt"
	"sort"
	"strings"

	"github.com/dootask/planogram/internal/model"
)

type CreateStoreInput struct {
	Code        string `json:"code"`
	Name        string `json:"name"`
	StoreType   string `json:"store_type"`
	RegionID    string `json:"region_id"`
	RegionName  string `json:"region_name"`
	Timezone    string `json:"timezone"`
	ManagerID   int64  `json:"manager_id"`
	ManagerName string `json:"manager_name"`
	Address     string `json:"address"`
}

type SlotInput struct {
	ID       string `json:"id"`
	SlotKey  string `json:"slot_key"`
	XMM      int    `json:"x_mm"`
	WidthMM  int    `json:"width_mm"`
	HeightMM int    `json:"height_mm"`
}

type ShelfInput struct {
	ID            string      `json:"id"`
	Level         int         `json:"level"`
	UsableWidthMM int         `json:"usable_width_mm"`
	ClearHeightMM int         `json:"clear_height_mm"`
	Slots         []SlotInput `json:"slots"`
}

type FixtureInput struct {
	ID              string       `json:"id"`
	Code            string       `json:"code"`
	Name            string       `json:"name"`
	WidthMM         int          `json:"width_mm"`
	HeightMM        int          `json:"height_mm"`
	DepthMM         int          `json:"depth_mm"`
	SchematicFileID string       `json:"schematic_file_id"`
	Shelves         []ShelfInput `json:"shelves"`
}

type ConfigureFixturesInput struct {
	Fixtures []FixtureInput `json:"fixtures"`
}

func (s *Service) ListStores(u *model.User, regionFilter, storeTypeFilter, query string) ([]model.Store, error) {
	ws, dom := wsDom(u)
	rows, err := s.db.Query(
		`SELECT id, code, name, store_type, region_id, region_name, timezone, manager_id, manager_name, address, status, row_version, created_at, updated_at
		 FROM stores WHERE workspace_id = ? AND domain_id = ? AND status = 'active' ORDER BY region_id, code`,
		ws, dom,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	q := strings.ToLower(strings.TrimSpace(query))
	out := make([]model.Store, 0)
	for rows.Next() {
		var st model.Store
		if err := rows.Scan(&st.ID, &st.Code, &st.Name, &st.StoreType, &st.RegionID, &st.RegionName, &st.Timezone, &st.ManagerID, &st.ManagerName, &st.Address, &st.Status, &st.RowVersion, &st.CreatedAt, &st.UpdatedAt); err != nil {
			return nil, err
		}
		if !u.CanAccessRegion(st.RegionID) {
			continue
		}
		if regionFilter != "" && st.RegionID != regionFilter {
			continue
		}
		if storeTypeFilter != "" && st.StoreType != storeTypeFilter {
			continue
		}
		if q != "" && !strings.Contains(strings.ToLower(st.Code+" "+st.Name+" "+st.RegionName), q) {
			continue
		}
		out = append(out, st)
	}
	rows.Close()
	for i := range out {
		fixtures, err := s.loadFixturesForStore(ws, dom, out[i].ID)
		if err != nil {
			return nil, err
		}
		out[i].Fixtures = fixtures
		out[i].FixtureCnt = len(fixtures)
	}
	return out, nil
}

func (s *Service) loadFixturesForStore(ws, dom, storeID string) ([]model.Fixture, error) {
	rows, err := s.db.Query(
		`SELECT id, store_id, code, name, width_mm, height_mm, depth_mm, schematic_file_id, row_version, created_at, updated_at
		 FROM fixtures WHERE workspace_id = ? AND domain_id = ? AND store_id = ? ORDER BY code`,
		ws, dom, storeID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]model.Fixture, 0)
	for rows.Next() {
		var f model.Fixture
		if err := rows.Scan(&f.ID, &f.StoreID, &f.Code, &f.Name, &f.WidthMM, &f.HeightMM, &f.DepthMM, &f.SchematicFileID, &f.RowVersion, &f.CreatedAt, &f.UpdatedAt); err != nil {
			return nil, err
		}
		out = append(out, f)
	}
	rows.Close()
	for i := range out {
		shelves, err := s.loadShelvesForFixture(out[i].ID)
		if err != nil {
			return nil, err
		}
		out[i].Shelves = shelves
	}
	return out, nil
}

func (s *Service) loadFixtureByID(ws, dom, fixtureID string) (*model.Fixture, error) {
	var f model.Fixture
	err := s.db.QueryRow(
		`SELECT id, store_id, code, name, width_mm, height_mm, depth_mm, schematic_file_id, row_version, created_at, updated_at
		 FROM fixtures WHERE workspace_id = ? AND domain_id = ? AND id = ?`,
		ws, dom, fixtureID,
	).Scan(&f.ID, &f.StoreID, &f.Code, &f.Name, &f.WidthMM, &f.HeightMM, &f.DepthMM, &f.SchematicFileID, &f.RowVersion, &f.CreatedAt, &f.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, errNotFound("Fixture not found")
	}
	if err != nil {
		return nil, err
	}
	shelves, err := s.loadShelvesForFixture(f.ID)
	if err != nil {
		return nil, err
	}
	f.Shelves = shelves
	return &f, nil
}

func (s *Service) loadShelvesForFixture(fixtureID string) ([]model.Shelf, error) {
	rows, err := s.db.Query(
		`SELECT id, fixture_id, level, usable_width_mm, clear_height_mm FROM shelves WHERE fixture_id = ? ORDER BY level ASC`,
		fixtureID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]model.Shelf, 0)
	for rows.Next() {
		var sh model.Shelf
		if err := rows.Scan(&sh.ID, &sh.FixtureID, &sh.Level, &sh.UsableWidthMM, &sh.ClearHeightMM); err != nil {
			return nil, err
		}
		out = append(out, sh)
	}
	rows.Close()
	for i := range out {
		slotRows, err := s.db.Query(
			`SELECT id, shelf_id, slot_key, x_mm, width_mm, height_mm FROM slots WHERE shelf_id = ? ORDER BY x_mm ASC, slot_key ASC`,
			out[i].ID,
		)
		if err != nil {
			return nil, err
		}
		slots := make([]model.Slot, 0)
		for slotRows.Next() {
			var sl model.Slot
			if err := slotRows.Scan(&sl.ID, &sl.ShelfID, &sl.SlotKey, &sl.XMM, &sl.WidthMM, &sl.HeightMM); err != nil {
				slotRows.Close()
				return nil, err
			}
			slots = append(slots, sl)
		}
		slotRows.Close()
		out[i].Slots = slots
	}
	return out, nil
}

func (s *Service) CreateStore(u *model.User, in CreateStoreInput, reqID string) (*model.Store, error) {
	if !u.HasRole("admin") && !u.HasRole("merchandiser") {
		return nil, errForbidden("forbidden", "Headquarters administrator or merchandiser role required to create stores")
	}
	in.Code = strings.TrimSpace(in.Code)
	in.Name = strings.TrimSpace(in.Name)
	in.StoreType = strings.TrimSpace(in.StoreType)
	in.RegionID = strings.TrimSpace(in.RegionID)
	in.RegionName = strings.TrimSpace(in.RegionName)
	in.Timezone = strings.TrimSpace(in.Timezone)
	if in.Timezone == "" {
		in.Timezone = "Asia/Shanghai"
	}
	if in.RegionName == "" {
		in.RegionName = in.RegionID
	}
	var fields []FieldError
	if in.Code == "" {
		fields = append(fields, FieldError{Field: "code", Message: "Store code is required"})
	}
	if in.Name == "" {
		fields = append(fields, FieldError{Field: "name", Message: "Store name is required"})
	}
	if in.StoreType == "" {
		fields = append(fields, FieldError{Field: "store_type", Message: "Store type is required"})
	}
	if in.RegionID == "" {
		fields = append(fields, FieldError{Field: "region_id", Message: "Region is required"})
	}
	if len(fields) > 0 {
		return nil, errUnprocessable("validation_error", "Invalid store fields", fields...)
	}
	if !u.CanAccessRegion(in.RegionID) {
		return nil, errForbidden("region_forbidden", "Caller cannot manage stores in this region")
	}

	ws, dom := wsDom(u)
	now := nowUTC()
	id := newID("store")
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	_, err = tx.Exec(
		`INSERT INTO stores(id, workspace_id, domain_id, code, name, store_type, region_id, region_name, timezone, manager_id, manager_name, address, status, row_version, created_at, updated_at)
		 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 1, ?, ?)`,
		id, ws, dom, in.Code, in.Name, in.StoreType, in.RegionID, in.RegionName, in.Timezone, in.ManagerID, strings.TrimSpace(in.ManagerName), strings.TrimSpace(in.Address), now, now,
	)
	if err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "unique") {
			return nil, errConflict("duplicate_store_code", "Store code already exists in workspace")
		}
		return nil, err
	}

	st := &model.Store{
		ID:          id,
		Code:        in.Code,
		Name:        in.Name,
		StoreType:   in.StoreType,
		RegionID:    in.RegionID,
		RegionName:  in.RegionName,
		Timezone:    in.Timezone,
		ManagerID:   in.ManagerID,
		ManagerName: strings.TrimSpace(in.ManagerName),
		Address:     strings.TrimSpace(in.Address),
		Status:      "active",
		Fixtures:    []model.Fixture{},
		RowVersion:  1,
		CreatedAt:   now,
		UpdatedAt:   now,
	}
	if err := s.recordAuditTx(tx, u, "store", id, "create_store", nil, st, "", reqID); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return st, nil
}

func validateFixtureInput(fi FixtureInput) []FieldError {
	var errs []FieldError
	code := strings.TrimSpace(fi.Code)
	if code == "" {
		errs = append(errs, FieldError{Field: "code", Message: "Fixture code is required"})
	}
	if fi.WidthMM <= 0 || fi.HeightMM <= 0 || fi.DepthMM <= 0 {
		errs = append(errs, FieldError{Field: "dimensions", Message: fmt.Sprintf("Fixture %s must have positive width_mm, height_mm, depth_mm", code)})
	}
	seenLevels := make(map[int]bool)
	seenSlotKeys := make(map[string]bool)
	for _, sh := range fi.Shelves {
		if sh.Level < 1 {
			errs = append(errs, FieldError{Field: "shelves", Message: fmt.Sprintf("Fixture %s shelf level must be >= 1", code)})
		}
		if seenLevels[sh.Level] {
			errs = append(errs, FieldError{Field: "shelves", Message: fmt.Sprintf("Fixture %s duplicate shelf level %d", code, sh.Level)})
		}
		seenLevels[sh.Level] = true
		if sh.UsableWidthMM <= 0 || sh.UsableWidthMM > fi.WidthMM {
			errs = append(errs, FieldError{Field: "usable_width_mm", Message: fmt.Sprintf("Shelf L%d usable_width_mm (%d) must be in (0, %d]", sh.Level, sh.UsableWidthMM, fi.WidthMM)})
		}
		if sh.ClearHeightMM <= 0 || sh.ClearHeightMM > fi.HeightMM {
			errs = append(errs, FieldError{Field: "clear_height_mm", Message: fmt.Sprintf("Shelf L%d clear_height_mm (%d) must be in (0, %d]", sh.Level, sh.ClearHeightMM, fi.HeightMM)})
		}

		// Sort copy of slots to check non-overlap on same shelf
		sorted := make([]SlotInput, len(sh.Slots))
		copy(sorted, sh.Slots)
		sort.Slice(sorted, func(i, j int) bool {
			if sorted[i].XMM == sorted[j].XMM {
				return sorted[i].SlotKey < sorted[j].SlotKey
			}
			return sorted[i].XMM < sorted[j].XMM
		})
		for idx, sl := range sorted {
			sk := strings.TrimSpace(sl.SlotKey)
			if sk == "" {
				errs = append(errs, FieldError{Field: "slot_key", Message: fmt.Sprintf("Shelf L%d contains empty slot_key", sh.Level)})
				continue
			}
			if seenSlotKeys[sk] {
				errs = append(errs, FieldError{Field: "slot_key", Message: fmt.Sprintf("Duplicate slot_key %s in fixture %s", sk, code)})
			}
			seenSlotKeys[sk] = true
			if sl.XMM < 0 || sl.WidthMM <= 0 || sl.HeightMM <= 0 {
				errs = append(errs, FieldError{Field: "slots", Message: fmt.Sprintf("Slot %s has invalid coordinates or dimensions", sk)})
			}
			if sl.XMM+sl.WidthMM > sh.UsableWidthMM {
				errs = append(errs, FieldError{Field: "slots", Message: fmt.Sprintf("Slot %s [%d..%d] exceeds shelf L%d usable width %d mm", sk, sl.XMM, sl.XMM+sl.WidthMM, sh.Level, sh.UsableWidthMM)})
			}
			if sl.HeightMM > sh.ClearHeightMM {
				errs = append(errs, FieldError{Field: "slots", Message: fmt.Sprintf("Slot %s height %d mm exceeds shelf L%d clear height %d mm", sk, sl.HeightMM, sh.Level, sh.ClearHeightMM)})
			}
			if idx > 0 {
				prev := sorted[idx-1]
				if prev.XMM+prev.WidthMM > sl.XMM {
					errs = append(errs, FieldError{Field: "slots", Message: fmt.Sprintf("Slot %s overlaps with slot %s on shelf L%d", sl.SlotKey, prev.SlotKey, sh.Level)})
				}
			}
		}
	}
	return errs
}

func (s *Service) ConfigureStoreFixtures(u *model.User, storeID string, in ConfigureFixturesInput, reqID string) ([]model.Fixture, error) {
	if !u.HasRole("admin") && !u.HasRole("merchandiser") {
		return nil, errForbidden("forbidden", "Headquarters administrator or merchandiser role required")
	}
	ws, dom := wsDom(u)
	var regionID string
	err := s.db.QueryRow(`SELECT region_id FROM stores WHERE id = ? AND workspace_id = ? AND domain_id = ?`, storeID, ws, dom).Scan(&regionID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, errNotFound("Store not found")
	}
	if err != nil {
		return nil, err
	}
	if !u.CanAccessRegion(regionID) {
		return nil, errNotFound("Store not found")
	}

	var allErrs []FieldError
	seenCodes := make(map[string]bool)
	for _, fi := range in.Fixtures {
		c := strings.TrimSpace(fi.Code)
		if seenCodes[c] {
			allErrs = append(allErrs, FieldError{Field: "code", Message: "Duplicate fixture code " + c})
		}
		seenCodes[c] = true
		allErrs = append(allErrs, validateFixtureInput(fi)...)
	}
	if len(allErrs) > 0 {
		return nil, errUnprocessable("invalid_fixture_geometry", "Fixture, shelf, or slot dimensions failed validation", allErrs...)
	}

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	now := nowUTC()
	for _, fi := range in.Fixtures {
		code := strings.TrimSpace(fi.Code)
		name := strings.TrimSpace(fi.Name)
		if name == "" {
			name = code
		}
		fixtureID := strings.TrimSpace(fi.ID)
		if fixtureID == "" {
			_ = tx.QueryRow(`SELECT id FROM fixtures WHERE workspace_id = ? AND domain_id = ? AND store_id = ? AND code = ?`, ws, dom, storeID, code).Scan(&fixtureID)
		}
		if fixtureID == "" {
			fixtureID = newID("fix")
			_, err = tx.Exec(
				`INSERT INTO fixtures(id, workspace_id, domain_id, store_id, code, name, width_mm, height_mm, depth_mm, schematic_file_id, row_version, created_at, updated_at)
				 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
				fixtureID, ws, dom, storeID, code, name, fi.WidthMM, fi.HeightMM, fi.DepthMM, strings.TrimSpace(fi.SchematicFileID), now, now,
			)
		} else {
			_, err = tx.Exec(
				`UPDATE fixtures SET code = ?, name = ?, width_mm = ?, height_mm = ?, depth_mm = ?, schematic_file_id = ?, row_version = row_version + 1, updated_at = ?
				 WHERE id = ? AND store_id = ? AND workspace_id = ? AND domain_id = ?`,
				code, name, fi.WidthMM, fi.HeightMM, fi.DepthMM, strings.TrimSpace(fi.SchematicFileID), now, fixtureID, storeID, ws, dom,
			)
		}
		if err != nil {
			return nil, err
		}

		// Replace shelves and slots transactionally for this fixture
		if _, err := tx.Exec(`DELETE FROM shelves WHERE fixture_id = ?`, fixtureID); err != nil {
			return nil, err
		}
		for _, sh := range fi.Shelves {
			shelfID := newID("shf")
			_, err = tx.Exec(
				`INSERT INTO shelves(id, workspace_id, domain_id, fixture_id, level, usable_width_mm, clear_height_mm, row_version, created_at, updated_at)
				 VALUES(?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
				shelfID, ws, dom, fixtureID, sh.Level, sh.UsableWidthMM, sh.ClearHeightMM, now, now,
			)
			if err != nil {
				return nil, err
			}
			for _, sl := range sh.Slots {
				slotID := newID("slt")
				_, err = tx.Exec(
					`INSERT INTO slots(id, workspace_id, domain_id, shelf_id, slot_key, x_mm, width_mm, height_mm, row_version, created_at, updated_at)
					 VALUES(?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
					slotID, ws, dom, shelfID, strings.TrimSpace(sl.SlotKey), sl.XMM, sl.WidthMM, sl.HeightMM, now, now,
				)
				if err != nil {
					return nil, err
				}
			}
		}
	}

	if err := s.recordAuditTx(tx, u, "store", storeID, "configure_fixtures", nil, map[string]int{"fixture_count": len(in.Fixtures)}, "", reqID); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.loadFixturesForStore(ws, dom, storeID)
}
