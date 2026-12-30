package db

import (
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/dootask/trade-docs/internal/docengine"
	"github.com/dootask/trade-docs/internal/model"
	"github.com/google/uuid"
	_ "modernc.org/sqlite"
)

type Options struct {
	Path     string
	SkipSeed bool
}

func Open(opts Options) (*sql.DB, error) {
	if opts.Path != ":memory:" && !strings.HasPrefix(opts.Path, "file:") {
		dir := filepath.Dir(opts.Path)
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return nil, fmt.Errorf("create data dir: %w", err)
		}
	}

	dsn := opts.Path
	if dsn != ":memory:" {
		if strings.Contains(dsn, "?") {
			dsn += "&_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)&_pragma=foreign_keys(ON)&_pragma=synchronous(NORMAL)"
		} else {
			dsn += "?_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)&_pragma=foreign_keys(ON)&_pragma=synchronous(NORMAL)"
		}
	}

	database, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, err
	}
	database.SetMaxOpenConns(1)
	database.SetMaxIdleConns(1)

	if _, err := database.Exec(`PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;`); err != nil {
		database.Close()
		return nil, err
	}
	if opts.Path != ":memory:" {
		_, _ = database.Exec(`PRAGMA journal_mode = WAL;`)
	}

	if err := migrate(database); err != nil {
		database.Close()
		return nil, fmt.Errorf("migrate: %w", err)
	}

	if !opts.SkipSeed {
		if err := seedIfEmpty(database); err != nil {
			database.Close()
			return nil, fmt.Errorf("seed: %w", err)
		}
	}

	return database, nil
}

func CheckWAL(database *sql.DB) bool {
	var mode string
	if err := database.QueryRow(`PRAGMA journal_mode`).Scan(&mode); err != nil {
		return false
	}
	return strings.EqualFold(strings.TrimSpace(mode), "wal")
}

func migrate(database *sql.DB) error {
	schema := `
CREATE TABLE IF NOT EXISTS parties (
	id TEXT PRIMARY KEY,
	party_type TEXT NOT NULL,
	code TEXT NOT NULL UNIQUE,
	name_en TEXT NOT NULL,
	name_zh TEXT NOT NULL DEFAULT '',
	address_en TEXT NOT NULL DEFAULT '',
	address_zh TEXT NOT NULL DEFAULT '',
	country_code TEXT NOT NULL DEFAULT '',
	country_name TEXT NOT NULL DEFAULT '',
	contact_name TEXT NOT NULL DEFAULT '',
	phone TEXT NOT NULL DEFAULT '',
	email TEXT NOT NULL DEFAULT '',
	tax_id TEXT NOT NULL DEFAULT '',
	bank_info TEXT NOT NULL DEFAULT '',
	department_id INTEGER NOT NULL DEFAULT 0,
	is_active INTEGER NOT NULL DEFAULT 1,
	version INTEGER NOT NULL DEFAULT 1,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS goods (
	id TEXT PRIMARY KEY,
	sku TEXT NOT NULL UNIQUE,
	name_en TEXT NOT NULL,
	name_zh TEXT NOT NULL DEFAULT '',
	description_en TEXT NOT NULL DEFAULT '',
	hs_code TEXT NOT NULL DEFAULT '',
	origin_country TEXT NOT NULL DEFAULT 'CN',
	unit TEXT NOT NULL DEFAULT 'PCS',
	default_currency TEXT NOT NULL DEFAULT 'USD',
	default_unit_price TEXT NOT NULL DEFAULT '0.00',
	internal_cost TEXT NOT NULL DEFAULT '0.00',
	unit_net_weight_kg TEXT NOT NULL DEFAULT '0.000',
	unit_gross_weight_kg TEXT NOT NULL DEFAULT '0.000',
	carton_length_cm TEXT NOT NULL DEFAULT '50',
	carton_width_cm TEXT NOT NULL DEFAULT '40',
	carton_height_cm TEXT NOT NULL DEFAULT '30',
	pcs_per_carton INTEGER NOT NULL DEFAULT 10,
	is_active INTEGER NOT NULL DEFAULT 1,
	version INTEGER NOT NULL DEFAULT 1,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS box_templates (
	id TEXT PRIMARY KEY,
	code TEXT NOT NULL UNIQUE,
	name TEXT NOT NULL,
	length_cm TEXT NOT NULL,
	width_cm TEXT NOT NULL,
	height_cm TEXT NOT NULL,
	tare_weight_kg TEXT NOT NULL DEFAULT '1.000',
	max_gross_weight_kg TEXT NOT NULL DEFAULT '30.000',
	package_type TEXT NOT NULL DEFAULT 'CTN',
	is_active INTEGER NOT NULL DEFAULT 1,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS source_orders (
	id TEXT PRIMARY KEY,
	order_no TEXT NOT NULL UNIQUE,
	customer_name TEXT NOT NULL,
	currency TEXT NOT NULL DEFAULT 'USD',
	total_amount TEXT NOT NULL DEFAULT '0.00',
	order_date TEXT NOT NULL DEFAULT '',
	internal_notes TEXT NOT NULL DEFAULT '',
	status TEXT NOT NULL DEFAULT 'open',
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS source_order_lines (
	id TEXT PRIMARY KEY,
	order_id TEXT NOT NULL REFERENCES source_orders(id) ON DELETE CASCADE,
	line_no INTEGER NOT NULL DEFAULT 1,
	goods_id TEXT NOT NULL DEFAULT '',
	sku TEXT NOT NULL,
	name_en TEXT NOT NULL,
	name_zh TEXT NOT NULL DEFAULT '',
	hs_code TEXT NOT NULL DEFAULT '',
	origin_country TEXT NOT NULL DEFAULT 'CN',
	unit TEXT NOT NULL DEFAULT 'PCS',
	ordered_qty TEXT NOT NULL,
	unit_price TEXT NOT NULL,
	internal_cost TEXT NOT NULL DEFAULT '0.00',
	created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_order_lines_order ON source_order_lines(order_id);

CREATE TABLE IF NOT EXISTS doc_templates (
	id TEXT PRIMARY KEY,
	code TEXT NOT NULL UNIQUE,
	name TEXT NOT NULL,
	doc_type TEXT NOT NULL DEFAULT 'ALL',
	lang TEXT NOT NULL DEFAULT 'bilingual',
	header_title TEXT NOT NULL DEFAULT '',
	footer_note TEXT NOT NULL DEFAULT '',
	show_logo INTEGER NOT NULL DEFAULT 1,
	columns_json TEXT NOT NULL DEFAULT '[]',
	custom_labels_json TEXT NOT NULL DEFAULT '{}',
	is_default INTEGER NOT NULL DEFAULT 0,
	is_active INTEGER NOT NULL DEFAULT 1,
	version INTEGER NOT NULL DEFAULT 1,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS shipments (
	id TEXT PRIMARY KEY,
	shipment_no TEXT NOT NULL UNIQUE,
	invoice_no TEXT NOT NULL UNIQUE,
	packing_list_no TEXT NOT NULL UNIQUE,
	si_no TEXT NOT NULL UNIQUE,
	status TEXT NOT NULL DEFAULT 'draft',
	shipper_id TEXT NOT NULL DEFAULT '',
	consignee_id TEXT NOT NULL DEFAULT '',
	notify_party_id TEXT NOT NULL DEFAULT '',
	department_id INTEGER NOT NULL DEFAULT 0,
	incoterm TEXT NOT NULL DEFAULT 'FOB',
	incoterm_version TEXT NOT NULL DEFAULT 'Incoterms 2020',
	incoterm_place TEXT NOT NULL DEFAULT '',
	port_of_loading TEXT NOT NULL DEFAULT '',
	port_of_discharge TEXT NOT NULL DEFAULT '',
	final_destination TEXT NOT NULL DEFAULT '',
	destination_country TEXT NOT NULL DEFAULT '',
	transport_mode TEXT NOT NULL DEFAULT 'SEA',
	vessel_voyage TEXT NOT NULL DEFAULT '',
	container_no TEXT NOT NULL DEFAULT '',
	seal_no TEXT NOT NULL DEFAULT '',
	currency TEXT NOT NULL DEFAULT 'USD',
	rounding_decimals INTEGER NOT NULL DEFAULT 2,
	payment_terms TEXT NOT NULL DEFAULT 'T/T 30 DAYS',
	shipping_marks TEXT NOT NULL DEFAULT 'N/M',
	etd TEXT NOT NULL DEFAULT '',
	eta TEXT NOT NULL DEFAULT '',
	cutoff_date TEXT NOT NULL DEFAULT '',
	invoice_date TEXT NOT NULL DEFAULT '',
	reviewer_user_id INTEGER NOT NULL DEFAULT 0,
	owner_user_id INTEGER NOT NULL DEFAULT 0,
	internal_notes TEXT NOT NULL DEFAULT '',
	signature_label TEXT NOT NULL DEFAULT '',
	dirty_docs_json TEXT NOT NULL DEFAULT '[]',
	doc_overrides_json TEXT NOT NULL DEFAULT '{}',
	current_revision INTEGER NOT NULL DEFAULT 0,
	template_id TEXT NOT NULL DEFAULT '',
	version INTEGER NOT NULL DEFAULT 1,
	created_by INTEGER NOT NULL DEFAULT 0,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_shipments_status ON shipments(status, updated_at);

CREATE TABLE IF NOT EXISTS source_allocations (
	id TEXT PRIMARY KEY,
	shipment_id TEXT NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
	order_id TEXT NOT NULL DEFAULT '',
	order_line_id TEXT NOT NULL DEFAULT '',
	order_no TEXT NOT NULL DEFAULT '',
	goods_id TEXT NOT NULL DEFAULT '',
	sku TEXT NOT NULL,
	name_en TEXT NOT NULL,
	name_zh TEXT NOT NULL DEFAULT '',
	hs_code TEXT NOT NULL DEFAULT '',
	origin_country TEXT NOT NULL DEFAULT 'CN',
	unit TEXT NOT NULL DEFAULT 'PCS',
	allocated_qty TEXT NOT NULL,
	unit_price TEXT NOT NULL,
	currency TEXT NOT NULL DEFAULT 'USD',
	internal_cost TEXT NOT NULL DEFAULT '0.00',
	sort_order INTEGER NOT NULL DEFAULT 0,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_alloc_shipment ON source_allocations(shipment_id);
CREATE INDEX IF NOT EXISTS idx_alloc_order_line ON source_allocations(order_line_id);

CREATE TABLE IF NOT EXISTS packages (
	id TEXT PRIMARY KEY,
	shipment_id TEXT NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
	carton_no_from INTEGER NOT NULL,
	carton_no_to INTEGER NOT NULL,
	package_count INTEGER NOT NULL,
	package_type TEXT NOT NULL DEFAULT 'CTN',
	pallet_no TEXT NOT NULL DEFAULT '',
	container_no TEXT NOT NULL DEFAULT '',
	seal_no TEXT NOT NULL DEFAULT '',
	length_cm TEXT NOT NULL,
	width_cm TEXT NOT NULL,
	height_cm TEXT NOT NULL,
	tare_weight_kg TEXT NOT NULL DEFAULT '0.000',
	net_weight_kg TEXT NOT NULL DEFAULT '0.000',
	gross_weight_kg TEXT NOT NULL DEFAULT '0.000',
	shipping_marks TEXT NOT NULL DEFAULT '',
	remarks TEXT NOT NULL DEFAULT '',
	sort_order INTEGER NOT NULL DEFAULT 0,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_packages_shipment ON packages(shipment_id);

CREATE TABLE IF NOT EXISTS package_lines (
	id TEXT PRIMARY KEY,
	package_id TEXT NOT NULL REFERENCES packages(id) ON DELETE CASCADE,
	shipment_id TEXT NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
	allocation_id TEXT NOT NULL DEFAULT '',
	sku TEXT NOT NULL,
	name_en TEXT NOT NULL,
	name_zh TEXT NOT NULL DEFAULT '',
	hs_code TEXT NOT NULL DEFAULT '',
	qty TEXT NOT NULL,
	unit TEXT NOT NULL DEFAULT 'PCS',
	net_weight_kg TEXT NOT NULL DEFAULT '0.000',
	sort_order INTEGER NOT NULL DEFAULT 0,
	created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pkg_lines_pkg ON package_lines(package_id);

CREATE TABLE IF NOT EXISTS doc_versions (
	id TEXT PRIMARY KEY,
	shipment_id TEXT NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
	revision_no INTEGER NOT NULL,
	status TEXT NOT NULL DEFAULT 'issued',
	reason TEXT NOT NULL DEFAULT '',
	issued_by INTEGER NOT NULL DEFAULT 0,
	issued_by_name TEXT NOT NULL DEFAULT '',
	issued_at TEXT NOT NULL,
	voided_at TEXT NOT NULL DEFAULT '',
	void_reason TEXT NOT NULL DEFAULT '',
	snapshot_json TEXT NOT NULL,
	snapshot_hash TEXT NOT NULL,
	UNIQUE(shipment_id, revision_no)
);
CREATE INDEX IF NOT EXISTS idx_doc_versions_ship ON doc_versions(shipment_id, revision_no DESC);

CREATE TABLE IF NOT EXISTS dispatches (
	id TEXT PRIMARY KEY,
	shipment_id TEXT NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
	doc_version_id TEXT NOT NULL DEFAULT '',
	revision_no INTEGER NOT NULL DEFAULT 0,
	channel TEXT NOT NULL,
	recipient_name TEXT NOT NULL DEFAULT '',
	recipient_email TEXT NOT NULL DEFAULT '',
	doc_types_json TEXT NOT NULL DEFAULT '[]',
	notes TEXT NOT NULL DEFAULT '',
	dispatched_by INTEGER NOT NULL DEFAULT 0,
	dispatched_by_name TEXT NOT NULL DEFAULT '',
	dispatched_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_dispatches_ship ON dispatches(shipment_id, dispatched_at DESC);

CREATE TABLE IF NOT EXISTS share_grants (
	id TEXT PRIMARY KEY,
	shipment_id TEXT NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
	doc_version_id TEXT NOT NULL REFERENCES doc_versions(id) ON DELETE CASCADE,
	revision_no INTEGER NOT NULL,
	token_hash TEXT NOT NULL UNIQUE,
	token_prefix TEXT NOT NULL,
	label TEXT NOT NULL DEFAULT '',
	doc_types_json TEXT NOT NULL DEFAULT '["CI","PL","SI","PD"]',
	lang TEXT NOT NULL DEFAULT 'en',
	expires_at TEXT NOT NULL,
	max_views INTEGER NOT NULL DEFAULT 0,
	view_count INTEGER NOT NULL DEFAULT 0,
	revoked_at TEXT NOT NULL DEFAULT '',
	revoked_by INTEGER NOT NULL DEFAULT 0,
	created_by INTEGER NOT NULL DEFAULT 0,
	created_by_name TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_share_grants_ship ON share_grants(shipment_id, created_at DESC);

CREATE TABLE IF NOT EXISTS role_bindings (
	user_id INTEGER PRIMARY KEY,
	roles_json TEXT NOT NULL,
	updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_logs (
	id TEXT PRIMARY KEY,
	actor_id INTEGER NOT NULL DEFAULT 0,
	actor_name TEXT NOT NULL DEFAULT '',
	action TEXT NOT NULL,
	entity_type TEXT NOT NULL,
	entity_id TEXT NOT NULL,
	summary TEXT NOT NULL DEFAULT '',
	before_state TEXT NOT NULL DEFAULT '',
	after_state TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);

CREATE TABLE IF NOT EXISTS idempotency_keys (
	idem_key TEXT PRIMARY KEY,
	payload_hash TEXT NOT NULL,
	response_status INTEGER NOT NULL,
	response_body TEXT NOT NULL,
	created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS import_runs (
	id TEXT PRIMARY KEY,
	target_type TEXT NOT NULL,
	filename TEXT NOT NULL,
	total_rows INTEGER NOT NULL DEFAULT 0,
	created_rows INTEGER NOT NULL DEFAULT 0,
	updated_rows INTEGER NOT NULL DEFAULT 0,
	error_rows INTEGER NOT NULL DEFAULT 0,
	actor_id INTEGER NOT NULL DEFAULT 0,
	actor_name TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL
);
`
	_, err := database.Exec(schema)
	return err
}

func seedIfEmpty(database *sql.DB) error {
	var count int
	if err := database.QueryRow(`SELECT COUNT(*) FROM parties`).Scan(&count); err != nil {
		return err
	}
	if count > 0 {
		return nil
	}

	now := time.Now().UTC().Format(time.RFC3339)

	tx, err := database.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()

	// 1. Parties (Bilingual Shippers, Consignees, Notify Party)
	parties := []model.Party{
		{
			ID: "pty-shipper-sh", PartyType: "shipper", Code: "SH-001",
			NameEN: "EASTERN HORIZON TRADING CO., LTD.", NameZH: "东方海平线国际贸易有限公司",
			AddressEN: "ROOM 1802, NO. 688 CENTURY AVENUE, PUDONG, SHANGHAI 200120, CHINA",
			AddressZH: "上海市浦东新区世纪大道688号1802室",
			CountryCode: "CN", CountryName: "China", ContactName: "Lin Wei", Phone: "+86-21-5888-1024",
			Email: "docs@eastern-horizon.example", TaxID: "91310115MA1K48X92A",
			BankInfo: "BANK OF CHINA SHANGHAI BRANCH / SWIFT: BKCHCNBJ300 / A/C: 4520-8891-0021",
			IsActive: true, Version: 1,
		},
		{
			ID: "pty-shipper-sz", PartyType: "shipper", Code: "SH-002",
			NameEN: "SOUTH BAY PRECISION MANUFACTURING LTD.", NameZH: "南湾精密制造有限公司",
			AddressEN: "BLDG 4, HI-TECH PARK SOUTH, NANSHAN, SHENZHEN 518057, CHINA",
			AddressZH: "深圳市南山区高新科技园南区4栋",
			CountryCode: "CN", CountryName: "China", ContactName: "Chen Jie", Phone: "+86-755-8601-2290",
			Email: "export@southbay-mfg.example", TaxID: "91440300MA5D77K31B",
			BankInfo: "HSBC SHENZHEN / SWIFT: HSBCCNSHSZH / A/C: 622-093811-001",
			IsActive: true, Version: 1,
		},
		{
			ID: "pty-consignee-se", PartyType: "consignee", Code: "CN-001",
			NameEN: "NORDIC HOME & LIGHTING AB", NameZH: "北欧家居照明有限公司",
			AddressEN: "LINDHOLMSPIREN 7, 417 56 GOTHENBURG, SWEDEN",
			AddressZH: "瑞典哥德堡林德霍尔姆码头7号",
			CountryCode: "SE", CountryName: "Sweden", ContactName: "Erik Lindqvist", Phone: "+46-31-704-1100",
			Email: "import@nordichome.example", TaxID: "SE556891234501",
			IsActive: true, Version: 1,
		},
		{
			ID: "pty-consignee-us", PartyType: "consignee", Code: "CN-002",
			NameEN: "PACIFIC COAST DISTRIBUTION INC.", NameZH: "太平洋海岸分销公司",
			AddressEN: "2450 EAST HARBOR BLVD, LONG BEACH, CA 90802, USA",
			AddressZH: "美国加州长滩市东港大道2450号",
			CountryCode: "US", CountryName: "United States", ContactName: "Sarah Jenkins", Phone: "+1-562-555-0194",
			Email: "customs@pacificdist.example", TaxID: "EIN-95-4820194",
			IsActive: true, Version: 1,
		},
		{
			ID: "pty-notify-se", PartyType: "notify", Code: "NP-001",
			NameEN: "SCANDIA FREIGHT LOGISTICS AB", NameZH: "斯堪的亚国际货代有限公司",
			AddressEN: "SKANDIAHAMNEN 12, 418 78 GOTHENBURG, SWEDEN",
			AddressZH: "瑞典哥德堡斯堪的亚港12号",
			CountryCode: "SE", CountryName: "Sweden", ContactName: "Maja Holm", Phone: "+46-31-704-8820",
			Email: "ops@scandiafreight.example", TaxID: "SE556442091101",
			IsActive: true, Version: 1,
		},
	}
	for _, p := range parties {
		if _, err := tx.Exec(`
			INSERT INTO parties (id, party_type, code, name_en, name_zh, address_en, address_zh, country_code, country_name, contact_name, phone, email, tax_id, bank_info, department_id, is_active, version, created_at, updated_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?)`,
			p.ID, p.PartyType, p.Code, p.NameEN, p.NameZH, p.AddressEN, p.AddressZH, p.CountryCode, p.CountryName, p.ContactName, p.Phone, p.Email, p.TaxID, p.BankInfo, p.DepartmentID, now, now,
		); err != nil {
			return err
		}
	}

	// 2. Goods (including leading-zero HS code and internal_cost that must never leak)
	goods := []model.Goods{
		{
			ID: "gds-led-001", SKU: "SKU-LED-001", NameEN: "SMART LED DESK LAMP (DIMMABLE, 12W)", NameZH: "智能调光 LED 台灯 (12W)",
			DescriptionEN: "Aluminum alloy LED desk lamp with USB-C input, CE/RoHS certified",
			HSCode: "9405210000", OriginCountry: "CN", Unit: "PCS", DefaultCurrency: "USD",
			DefaultUnitPrice: "10.00", InternalCost: "6.20", UnitNetWeightKg: "0.600", UnitGrossWeightKg: "0.650",
			CartonLengthCm: "60", CartonWidthCm: "40", CartonHeightCm: "50", PcsPerCarton: 20,
		},
		{
			ID: "gds-cbl-002", SKU: "SKU-CBL-002", NameEN: "BRAIDED USB-C POWER CABLE 2M (100W)", NameZH: "编织 USB-C 电源线 2米 (100W)",
			DescriptionEN: "Nylon braided USB-C to USB-C 100W PD charging cable",
			HSCode: "8544421100", OriginCountry: "CN", Unit: "PCS", DefaultCurrency: "USD",
			DefaultUnitPrice: "2.50", InternalCost: "1.10", UnitNetWeightKg: "0.070", UnitGrossWeightKg: "0.080",
			CartonLengthCm: "45", CartonWidthCm: "35", CartonHeightCm: "30", PcsPerCarton: 100,
		},
		{
			ID: "gds-hub-003", SKU: "SKU-HUB-003", NameEN: "ALUMINUM 7-IN-1 USB-C DOCKING STATION", NameZH: "铝合金 7合1 扩展坞",
			DescriptionEN: "Multi-port USB-C docking hub with HDMI 4K & Gigabit Ethernet",
			HSCode: "0805100010", OriginCountry: "CN", Unit: "PCS", DefaultCurrency: "USD",
			DefaultUnitPrice: "25.00", InternalCost: "14.50", UnitNetWeightKg: "0.220", UnitGrossWeightKg: "0.260",
			CartonLengthCm: "50", CartonWidthCm: "40", CartonHeightCm: "35", PcsPerCarton: 30,
		},
	}
	for _, g := range goods {
		if _, err := tx.Exec(`
			INSERT INTO goods (id, sku, name_en, name_zh, description_en, hs_code, origin_country, unit, default_currency, default_unit_price, internal_cost, unit_net_weight_kg, unit_gross_weight_kg, carton_length_cm, carton_width_cm, carton_height_cm, pcs_per_carton, is_active, version, created_at, updated_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?)`,
			g.ID, g.SKU, g.NameEN, g.NameZH, g.DescriptionEN, g.HSCode, g.OriginCountry, g.Unit, g.DefaultCurrency, g.DefaultUnitPrice, g.InternalCost, g.UnitNetWeightKg, g.UnitGrossWeightKg, g.CartonLengthCm, g.CartonWidthCm, g.CartonHeightCm, g.PcsPerCarton, now, now,
		); err != nil {
			return err
		}
	}

	// 3. Box Templates
	boxes := []model.BoxTemplate{
		{ID: "box-1m3", Code: "BOX-1M3", Name: "1m³ Standard Export Master Carton (100×100×100cm)", LengthCm: "100", WidthCm: "100", HeightCm: "100", TareWeightKg: "4.500", MaxGrossWeightKg: "80.000", PackageType: "CTN"},
		{ID: "box-std", Code: "BOX-STD", Name: "Medium Export Carton (60×40×50cm)", LengthCm: "60", WidthCm: "40", HeightCm: "50", TareWeightKg: "1.500", MaxGrossWeightKg: "30.000", PackageType: "CTN"},
		{ID: "box-plt", Code: "PLT-EUR", Name: "Euro Pallet ISPM-15 (120×80×100cm)", LengthCm: "120", WidthCm: "80", HeightCm: "100", TareWeightKg: "22.000", MaxGrossWeightKg: "500.000", PackageType: "PLT"},
	}
	for _, b := range boxes {
		if _, err := tx.Exec(`
			INSERT INTO box_templates (id, code, name, length_cm, width_cm, height_cm, tare_weight_kg, max_gross_weight_kg, package_type, is_active, created_at, updated_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
			b.ID, b.Code, b.Name, b.LengthCm, b.WidthCm, b.HeightCm, b.TareWeightKg, b.MaxGrossWeightKg, b.PackageType, now, now,
		); err != nil {
			return err
		}
	}

	// 4. Document Templates
	if _, err := tx.Exec(`
		INSERT INTO doc_templates (id, code, name, doc_type, lang, header_title, footer_note, show_logo, columns_json, custom_labels_json, is_default, is_active, version, created_at, updated_at)
		VALUES
		('tpl-bilingual-std', 'TPL-BI-01', 'Standard Export Four-Doc Set (EN/ZH)', 'ALL', 'bilingual', '{{shipper_name_en}}', 'We hereby certify that this invoice shows the actual price of the goods described and that all particulars are true and correct.', 1, '["sku","name_en","hs_code","origin_country","qty","unit","unit_price","line_amount"]', '{}', 1, 1, 1, ?, ?),
		('tpl-en-classic', 'TPL-EN-01', 'Classic English Export Layout (EN Only)', 'ALL', 'en', '{{shipper_name_en}}', 'Certified true and correct. Country of Origin: China.', 1, '["sku","name_en","hs_code","qty","unit","unit_price","line_amount"]', '{}', 0, 1, 1, ?, ?)`,
		now, now, now, now,
	); err != nil {
		return err
	}

	// 5. Source Orders (Including Batch-10 Integration Order ORD-202612-1001 = 1000.00)
	if _, err := tx.Exec(`
		INSERT INTO source_orders (id, order_no, customer_name, currency, total_amount, order_date, internal_notes, status, created_at, updated_at)
		VALUES
		('ord-1001', 'ORD-202612-1001', 'NORDIC HOME & LIGHTING AB', 'USD', '1000.00', '2026-12-10', 'Batch-10 integration order: gross sales 1000.00, internal target margin 38%.', 'open', ?, ?),
		('ord-1002', 'ORD-202612-1002', 'NORDIC HOME & LIGHTING AB', 'USD', '1250.00', '2026-12-12', 'Consolidate USB-C cables with first LED shipment; hubs in second split.', 'open', ?, ?),
		('ord-1003', 'ORD-202612-1003', 'PACIFIC COAST DISTRIBUTION INC.', 'USD', '2500.00', '2026-12-18', 'Priority US West Coast replenishment, internal cost check pending.', 'open', ?, ?)`,
		now, now, now, now, now, now,
	); err != nil {
		return err
	}

	if _, err := tx.Exec(`
		INSERT INTO source_order_lines (id, order_id, line_no, goods_id, sku, name_en, name_zh, hs_code, origin_country, unit, ordered_qty, unit_price, internal_cost, created_at)
		VALUES
		('ol-1001-1', 'ord-1001', 1, 'gds-led-001', 'SKU-LED-001', 'SMART LED DESK LAMP (DIMMABLE, 12W)', '智能调光 LED 台灯 (12W)', '9405210000', 'CN', 'PCS', '100', '10.00', '6.20', ?),
		('ol-1002-1', 'ord-1002', 1, 'gds-cbl-002', 'SKU-CBL-002', 'BRAIDED USB-C POWER CABLE 2M (100W)', '编织 USB-C 电源线 2米 (100W)', '8544421100', 'CN', 'PCS', '200', '2.50', '1.10', ?),
		('ol-1002-2', 'ord-1002', 2, 'gds-hub-003', 'SKU-HUB-003', 'ALUMINUM 7-IN-1 USB-C DOCKING STATION', '铝合金 7合1 扩展坞', '0805100010', 'CN', 'PCS', '30', '25.00', '14.50', ?),
		('ol-1003-1', 'ord-1003', 1, 'gds-hub-003', 'SKU-HUB-003', 'ALUMINUM 7-IN-1 USB-C DOCKING STATION', '铝合金 7合1 扩展坞', '0805100010', 'CN', 'PCS', '100', '25.00', '14.50', ?)`,
		now, now, now, now,
	); err != nil {
		return err
	}

	// 6. Seed Shipments
	// Shipment 1: Issued Rev #1 — Consolidates ORD-202612-1001 (60 PCS = $600) + ORD-202612-1002 (200 PCS = $500) in ONE 1m³ Mixed Carton!
	if _, err := tx.Exec(`
		INSERT INTO shipments (
			id, shipment_no, invoice_no, packing_list_no, si_no, status,
			shipper_id, consignee_id, notify_party_id, department_id,
			incoterm, incoterm_version, incoterm_place,
			port_of_loading, port_of_discharge, final_destination, destination_country,
			transport_mode, vessel_voyage, container_no, seal_no,
			currency, rounding_decimals, payment_terms, shipping_marks,
			etd, eta, cutoff_date, invoice_date,
			reviewer_user_id, owner_user_id, internal_notes, signature_label,
			dirty_docs_json, doc_overrides_json, current_revision, template_id, version, created_by, created_at, updated_at
		) VALUES
		(
			'shp-202612-001', 'SHP-202612-001', 'CI-202612-001', 'PL-202612-001', 'SI-202612-001', 'issued',
			'pty-shipper-sh', 'pty-consignee-se', 'pty-notify-se', 0,
			'FOB', 'Incoterms 2020', 'Shanghai',
			'Shanghai, China', 'Gothenburg, Sweden', 'Gothenburg, Sweden', 'Sweden',
			'SEA', 'MSC NORDIC / V.2648W', 'MSCU8492014', 'SL-884120',
			'USD', 2, 'T/T 30 DAYS AFTER B/L DATE', 'NORDIC HOME\nGOTHENBURG\nC/NO. 1',
			'2026-12-30', '2027-01-28', '2026-12-27', '2026-12-26',
			1, 1, 'Internal margin check passed (cost $592 vs invoice $1100). Never expose to forwarder.', 'Authorized Export Desk - Shanghai',
			'[]', '{}', 1, 'tpl-bilingual-std', 1, 1, ?, ?
		),
		(
			'shp-202612-002', 'SHP-202612-002', 'CI-202612-002', 'PL-202612-002', 'SI-202612-002', 'draft',
			'pty-shipper-sh', 'pty-consignee-se', 'pty-notify-se', 0,
			'CIF', 'Incoterms 2020', 'Gothenburg',
			'Shanghai, China', 'Gothenburg, Sweden', 'Gothenburg, Sweden', 'Sweden',
			'SEA', 'MAERSK BALTIC / V.2701W', 'MAEU4910283', 'SL-884390',
			'USD', 2, 'T/T 30 DAYS AFTER B/L DATE', 'NORDIC HOME\nGOTHENBURG\nC/NO. 1-2',
			'2027-01-05', '2027-02-04', '2027-01-02', '2026-12-29',
			1, 1, 'Second split of ORD-202612-1001 (remaining 40 PCS) + hubs from ORD-202612-1002.', '',
			'[]', '{}', 0, 'tpl-bilingual-std', 1, 1, ?, ?
		),
		(
			'shp-202612-003', 'SHP-202612-003', 'CI-202612-003', 'PL-202612-003', 'SI-202612-003', 'validation_failed',
			'pty-shipper-sz', 'pty-consignee-us', '', 0,
			'FOB', 'Incoterms 2020', 'Shenzhen',
			'Yantian, Shenzhen', 'Long Beach, USA', 'Los Angeles, USA', 'United States',
			'SEA', 'COSCO PACIFIC / V.2702E', 'CSNU7721904', 'SL-992104',
			'USD', 2, 'L/C AT SIGHT', 'PACIFIC COAST\nLONG BEACH\nC/NO. 1-2',
			'2027-01-08', '2027-01-25', '2027-01-04', '2026-12-29',
			1, 1, 'Demo draft with gross weight < net weight & CI/PL qty mismatch for validation showcase.', '',
			'["PL","SI","PD"]', '{}', 0, 'tpl-en-classic', 1, 1, ?, ?
		)`,
		now, now, now, now, now, now,
	); err != nil {
		return err
	}

	// Allocations
	if _, err := tx.Exec(`
		INSERT INTO source_allocations (id, shipment_id, order_id, order_line_id, order_no, goods_id, sku, name_en, name_zh, hs_code, origin_country, unit, allocated_qty, unit_price, currency, internal_cost, sort_order, created_at, updated_at)
		VALUES
		('alloc-001-1', 'shp-202612-001', 'ord-1001', 'ol-1001-1', 'ORD-202612-1001', 'gds-led-001', 'SKU-LED-001', 'SMART LED DESK LAMP (DIMMABLE, 12W)', '智能调光 LED 台灯 (12W)', '9405210000', 'CN', 'PCS', '60', '10.00', 'USD', '6.20', 1, ?, ?),
		('alloc-001-2', 'shp-202612-001', 'ord-1002', 'ol-1002-1', 'ORD-202612-1002', 'gds-cbl-002', 'SKU-CBL-002', 'BRAIDED USB-C POWER CABLE 2M (100W)', '编织 USB-C 电源线 2米 (100W)', '8544421100', 'CN', 'PCS', '200', '2.50', 'USD', '1.10', 2, ?, ?),
		('alloc-002-1', 'shp-202612-002', 'ord-1001', 'ol-1001-1', 'ORD-202612-1001', 'gds-led-001', 'SKU-LED-001', 'SMART LED DESK LAMP (DIMMABLE, 12W)', '智能调光 LED 台灯 (12W)', '9405210000', 'CN', 'PCS', '40', '10.00', 'USD', '6.20', 1, ?, ?),
		('alloc-002-2', 'shp-202612-002', 'ord-1002', 'ol-1002-2', 'ORD-202612-1002', 'gds-hub-003', 'SKU-HUB-003', 'ALUMINUM 7-IN-1 USB-C DOCKING STATION', '铝合金 7合1 扩展坞', '0805100010', 'CN', 'PCS', '30', '25.00', 'USD', '14.50', 2, ?, ?),
		('alloc-003-1', 'shp-202612-003', 'ord-1003', 'ol-1003-1', 'ORD-202612-1003', 'gds-hub-003', 'SKU-HUB-003', 'ALUMINUM 7-IN-1 USB-C DOCKING STATION', '铝合金 7合1 扩展坞', '0805100010', 'CN', 'PCS', '50', '25.00', 'USD', '14.50', 1, ?, ?)`,
		now, now, now, now, now, now, now, now, now, now,
	); err != nil {
		return err
	}

	// Packages:
	// Shipment 1: 1 mixed carton 100x100x100 cm (= 1.000 m³) containing TWO SKUs!
	// Shipment 2: 2 standard cartons (60x40x50 cm each = 0.240 m³ total)
	// Shipment 3: 1 carton with gross weight (10.0) < net weight (11.0) AND qty 48 vs 50 for validation demo
	if _, err := tx.Exec(`
		INSERT INTO packages (id, shipment_id, carton_no_from, carton_no_to, package_count, package_type, pallet_no, container_no, seal_no, length_cm, width_cm, height_cm, tare_weight_kg, net_weight_kg, gross_weight_kg, shipping_marks, remarks, sort_order, created_at, updated_at)
		VALUES
		('pkg-001-1', 'shp-202612-001', 1, 1, 1, 'CTN', 'PLT-01', 'MSCU8492014', 'SL-884120', '100', '100', '100', '4.500', '50.000', '54.500', 'NORDIC HOME C/NO.1', 'Mixed master carton (2 SKUs, header CBM = 1.000 m3)', 1, ?, ?),
		('pkg-002-1', 'shp-202612-002', 1, 1, 1, 'CTN', 'PLT-02', 'MAEU4910283', 'SL-884390', '60', '40', '50', '1.500', '24.000', '25.500', 'NORDIC HOME C/NO.1', 'LED Desk Lamps split batch', 1, ?, ?),
		('pkg-002-2', 'shp-202612-002', 2, 2, 1, 'CTN', 'PLT-02', 'MAEU4910283', 'SL-884390', '50', '40', '35', '1.200', '6.600', '7.800', 'NORDIC HOME C/NO.2', 'USB-C Hubs', 2, ?, ?),
		('pkg-003-1', 'shp-202612-003', 1, 2, 2, 'CTN', '', 'CSNU7721904', 'SL-992104', '50', '40', '35', '1.200', '11.000', '10.000', 'PACIFIC COAST C/NO.1-2', 'Intentional gross < net & qty 48 vs 50 error for validation showcase', 1, ?, ?)`,
		now, now, now, now, now, now, now, now,
	); err != nil {
		return err
	}

	if _, err := tx.Exec(`
		INSERT INTO package_lines (id, package_id, shipment_id, allocation_id, sku, name_en, name_zh, hs_code, qty, unit, net_weight_kg, sort_order, created_at)
		VALUES
		('pkgl-001-1', 'pkg-001-1', 'shp-202612-001', 'alloc-001-1', 'SKU-LED-001', 'SMART LED DESK LAMP (DIMMABLE, 12W)', '智能调光 LED 台灯 (12W)', '9405210000', '60', 'PCS', '36.000', 1, ?),
		('pkgl-001-2', 'pkg-001-1', 'shp-202612-001', 'alloc-001-2', 'SKU-CBL-002', 'BRAIDED USB-C POWER CABLE 2M (100W)', '编织 USB-C 电源线 2米 (100W)', '8544421100', '200', 'PCS', '14.000', 2, ?),
		('pkgl-002-1', 'pkg-002-1', 'shp-202612-002', 'alloc-002-1', 'SKU-LED-001', 'SMART LED DESK LAMP (DIMMABLE, 12W)', '智能调光 LED 台灯 (12W)', '9405210000', '40', 'PCS', '24.000', 1, ?),
		('pkgl-002-2', 'pkg-002-2', 'shp-202612-002', 'alloc-002-2', 'SKU-HUB-003', 'ALUMINUM 7-IN-1 USB-C DOCKING STATION', '铝合金 7合1 扩展坞', '0805100010', '30', 'PCS', '6.600', 1, ?),
		('pkgl-003-1', 'pkg-003-1', 'shp-202612-003', 'alloc-003-1', 'SKU-HUB-003', 'ALUMINUM 7-IN-1 USB-C DOCKING STATION', '铝合金 7合1 扩展坞', '0805100010', '48', 'PCS', '11.000', 1, ?)`,
		now, now, now, now, now,
	); err != nil {
		return err
	}

	if err := tx.Commit(); err != nil {
		return err
	}

	// Build & freeze Rev #1 snapshot for shp-202612-001 using the real docengine!
	detail, err := LoadShipmentDetail(database, "shp-202612-001")
	if err != nil {
		return err
	}
	snap, snapHash, err := docengine.BuildSnapshot(detail, 1, false, "Lin Wei (Docs Supervisor)", now)
	if err != nil {
		return err
	}
	snapJSON, err := json.Marshal(snap)
	if err != nil {
		return err
	}

	if _, err := database.Exec(`
		INSERT INTO doc_versions (id, shipment_id, revision_no, status, reason, issued_by, issued_by_name, issued_at, snapshot_json, snapshot_hash)
		VALUES ('ver-001-r1', 'shp-202612-001', 1, 'issued', 'Initial export documentation set for Gothenburg sailing', 1, 'Lin Wei (Docs Supervisor)', ?, ?, ?)`,
		now, string(snapJSON), snapHash,
	); err != nil {
		return err
	}

	if _, err := database.Exec(`
		INSERT INTO dispatches (id, shipment_id, doc_version_id, revision_no, channel, recipient_name, recipient_email, doc_types_json, notes, dispatched_by, dispatched_by_name, dispatched_at)
		VALUES ('dsp-001-1', 'shp-202612-001', 'ver-001-r1', 1, 'share_link', 'SCANDIA FREIGHT LOGISTICS AB', 'ops@scandiafreight.example', '["CI","PL","SI","PD"]', 'Initial forwarder pack before CY cutoff', 1, 'Lin Wei (Docs Supervisor)', ?)`,
		now,
	); err != nil {
		return err
	}

	// Seed a demo forwarder share grant (hashed token)
	demoToken := "td_demo_gothenburg_rev1_pack"
	sum := sha256.Sum256([]byte(demoToken))
	tokenHash := hex.EncodeToString(sum[:])
	expiresAt := time.Now().UTC().Add(30 * 24 * time.Hour).Format(time.RFC3339)
	if _, err := database.Exec(`
		INSERT INTO share_grants (id, shipment_id, doc_version_id, revision_no, token_hash, token_prefix, label, doc_types_json, lang, expires_at, max_views, view_count, created_by, created_by_name, created_at)
		VALUES ('shr-001-1', 'shp-202612-001', 'ver-001-r1', 1, ?, 'td_demo_', 'Scandia Freight Booking Pack', '["CI","PL","SI","PD"]', 'en', ?, 0, 1, 1, 'Lin Wei (Docs Supervisor)', ?)`,
		tokenHash, expiresAt, now,
	); err != nil {
		return err
	}

	InsertAuditLog(database, 1, "System Seed", "seed_initialized", "workspace", "trade-docs", "Initialized demo shippers, ORD-202612-1001 split shipment, 1m³ mixed carton, Rev #1 snapshot, and validation demo", "", "")
	return nil
}

func InsertAuditLog(database *sql.DB, actorID int64, actorName, action, entityType, entityID, summary, beforeState, afterState string) {
	if database == nil {
		return
	}
	_, _ = database.Exec(`
		INSERT INTO audit_logs (id, actor_id, actor_name, action, entity_type, entity_id, summary, before_state, after_state, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		"aud-"+uuid.NewString()[:12], actorID, actorName, action, entityType, entityID, summary, beforeState, afterState, time.Now().UTC().Format(time.RFC3339),
	)
}

func LoadParty(database *sql.DB, id string) (*model.Party, error) {
	if strings.TrimSpace(id) == "" {
		return nil, nil
	}
	var p model.Party
	var active int
	err := database.QueryRow(`
		SELECT id, party_type, code, name_en, name_zh, address_en, address_zh, country_code, country_name,
		       contact_name, phone, email, tax_id, bank_info, department_id, is_active, version, created_at, updated_at
		FROM parties WHERE id = ?`, id).Scan(
		&p.ID, &p.PartyType, &p.Code, &p.NameEN, &p.NameZH, &p.AddressEN, &p.AddressZH, &p.CountryCode, &p.CountryName,
		&p.ContactName, &p.Phone, &p.Email, &p.TaxID, &p.BankInfo, &p.DepartmentID, &active, &p.Version, &p.CreatedAt, &p.UpdatedAt,
	)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	p.IsActive = active != 0
	return &p, nil
}

func LoadTemplate(database *sql.DB, id string) (*model.DocTemplate, error) {
	if strings.TrimSpace(id) == "" {
		return nil, nil
	}
	var t model.DocTemplate
	var showLogo, isDefault, isActive int
	var colsJSON, labelsJSON string
	err := database.QueryRow(`
		SELECT id, code, name, doc_type, lang, header_title, footer_note, show_logo, columns_json, custom_labels_json,
		       is_default, is_active, version, created_at, updated_at
		FROM doc_templates WHERE id = ?`, id).Scan(
		&t.ID, &t.Code, &t.Name, &t.DocType, &t.Lang, &t.HeaderTitle, &t.FooterNote, &showLogo, &colsJSON, &labelsJSON,
		&isDefault, &isActive, &t.Version, &t.CreatedAt, &t.UpdatedAt,
	)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	t.ShowLogo = showLogo != 0
	t.IsDefault = isDefault != 0
	t.IsActive = isActive != 0
	_ = json.Unmarshal([]byte(colsJSON), &t.Columns)
	_ = json.Unmarshal([]byte(labelsJSON), &t.CustomLabels)
	if t.Columns == nil {
		t.Columns = []string{}
	}
	if t.CustomLabels == nil {
		t.CustomLabels = map[string]string{}
	}
	return &t, nil
}

func LoadShipmentDetail(database *sql.DB, shipmentID string) (*model.ShipmentDetail, error) {
	var s model.Shipment
	var dirtyJSON, overridesJSON string
	err := database.QueryRow(`
		SELECT id, shipment_no, invoice_no, packing_list_no, si_no, status,
		       shipper_id, consignee_id, notify_party_id, department_id,
		       incoterm, incoterm_version, incoterm_place,
		       port_of_loading, port_of_discharge, final_destination, destination_country,
		       transport_mode, vessel_voyage, container_no, seal_no,
		       currency, rounding_decimals, payment_terms, shipping_marks,
		       etd, eta, cutoff_date, invoice_date,
		       reviewer_user_id, owner_user_id, internal_notes, signature_label,
		       dirty_docs_json, doc_overrides_json, current_revision, template_id, version, created_by, created_at, updated_at
		FROM shipments WHERE id = ?`, shipmentID).Scan(
		&s.ID, &s.ShipmentNo, &s.InvoiceNo, &s.PackingListNo, &s.SINo, &s.Status,
		&s.ShipperID, &s.ConsigneeID, &s.NotifyPartyID, &s.DepartmentID,
		&s.Incoterm, &s.IncotermVersion, &s.IncotermPlace,
		&s.PortOfLoading, &s.PortOfDischarge, &s.FinalDestination, &s.DestinationCountry,
		&s.TransportMode, &s.VesselVoyage, &s.ContainerNo, &s.SealNo,
		&s.Currency, &s.RoundingDecimals, &s.PaymentTerms, &s.ShippingMarks,
		&s.ETD, &s.ETA, &s.CutoffDate, &s.InvoiceDate,
		&s.ReviewerUserID, &s.OwnerUserID, &s.InternalNotes, &s.SignatureLabel,
		&dirtyJSON, &overridesJSON, &s.CurrentRevision, &s.TemplateID, &s.Version, &s.CreatedBy, &s.CreatedAt, &s.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}
	_ = json.Unmarshal([]byte(dirtyJSON), &s.DirtyDocs)
	if s.DirtyDocs == nil {
		s.DirtyDocs = []string{}
	}
	_ = json.Unmarshal([]byte(overridesJSON), &s.DocOverrides)

	shipper, _ := LoadParty(database, s.ShipperID)
	consignee, _ := LoadParty(database, s.ConsigneeID)
	notifyParty, _ := LoadParty(database, s.NotifyPartyID)
	tpl, _ := LoadTemplate(database, s.TemplateID)
	if shipper != nil {
		s.ShipperName = shipper.NameEN
	}
	if consignee != nil {
		s.ConsigneeName = consignee.NameEN
	}

	// Load allocations
	allocRows, err := database.Query(`
		SELECT id, shipment_id, order_id, order_line_id, order_no, goods_id, sku, name_en, name_zh,
		       hs_code, origin_country, unit, allocated_qty, unit_price, currency, internal_cost, sort_order, created_at, updated_at
		FROM source_allocations WHERE shipment_id = ? ORDER BY sort_order ASC, created_at ASC`, shipmentID)
	if err != nil {
		return nil, err
	}
	defer allocRows.Close()
	allocs := []model.SourceAllocation{}
	for allocRows.Next() {
		var a model.SourceAllocation
		if err := allocRows.Scan(
			&a.ID, &a.ShipmentID, &a.OrderID, &a.OrderLineID, &a.OrderNo, &a.GoodsID, &a.SKU, &a.NameEN, &a.NameZH,
			&a.HSCode, &a.OriginCountry, &a.Unit, &a.AllocatedQty, &a.UnitPrice, &a.Currency, &a.InternalCost, &a.SortOrder, &a.CreatedAt, &a.UpdatedAt,
		); err != nil {
			return nil, err
		}
		allocs = append(allocs, a)
	}

	// Load packages
	pkgRows, err := database.Query(`
		SELECT id, shipment_id, carton_no_from, carton_no_to, package_count, package_type, pallet_no, container_no, seal_no,
		       length_cm, width_cm, height_cm, tare_weight_kg, net_weight_kg, gross_weight_kg, shipping_marks, remarks, sort_order, created_at, updated_at
		FROM packages WHERE shipment_id = ? ORDER BY carton_no_from ASC, sort_order ASC`, shipmentID)
	if err != nil {
		return nil, err
	}
	defer pkgRows.Close()
	pkgs := []model.Package{}
	pkgIdx := map[string]int{}
	for pkgRows.Next() {
		var p model.Package
		if err := pkgRows.Scan(
			&p.ID, &p.ShipmentID, &p.CartonNoFrom, &p.CartonNoTo, &p.PackageCount, &p.PackageType, &p.PalletNo, &p.ContainerNo, &p.SealNo,
			&p.LengthCm, &p.WidthCm, &p.HeightCm, &p.TareWeightKg, &p.NetWeightKg, &p.GrossWeightKg, &p.ShippingMarks, &p.Remarks, &p.SortOrder, &p.CreatedAt, &p.UpdatedAt,
		); err != nil {
			return nil, err
		}
		p.Lines = []model.PackageLine{}
		pkgIdx[p.ID] = len(pkgs)
		pkgs = append(pkgs, p)
	}

	lineRows, err := database.Query(`
		SELECT id, package_id, shipment_id, allocation_id, sku, name_en, name_zh, hs_code, qty, unit, net_weight_kg, sort_order, created_at
		FROM package_lines WHERE shipment_id = ? ORDER BY sort_order ASC, created_at ASC`, shipmentID)
	if err != nil {
		return nil, err
	}
	defer lineRows.Close()
	for lineRows.Next() {
		var ln model.PackageLine
		if err := lineRows.Scan(
			&ln.ID, &ln.PackageID, &ln.ShipmentID, &ln.AllocationID, &ln.SKU, &ln.NameEN, &ln.NameZH, &ln.HSCode, &ln.Qty, &ln.Unit, &ln.NetWeightKg, &ln.SortOrder, &ln.CreatedAt,
		); err != nil {
			return nil, err
		}
		if idx, ok := pkgIdx[ln.PackageID]; ok {
			pkgs[idx].Lines = append(pkgs[idx].Lines, ln)
		}
	}

	// Load versions metadata
	verRows, err := database.Query(`
		SELECT id, shipment_id, revision_no, status, reason, issued_by, issued_by_name, issued_at, voided_at, void_reason, snapshot_hash, snapshot_json
		FROM doc_versions WHERE shipment_id = ? ORDER BY revision_no DESC`, shipmentID)
	if err != nil {
		return nil, err
	}
	defer verRows.Close()
	versions := []model.DocVersionMeta{}
	for verRows.Next() {
		var vm model.DocVersionMeta
		var snapJSON string
		if err := verRows.Scan(
			&vm.ID, &vm.ShipmentID, &vm.RevisionNo, &vm.Status, &vm.Reason, &vm.IssuedBy, &vm.IssuedByName, &vm.IssuedAt, &vm.VoidedAt, &vm.VoidReason, &vm.SnapshotHash, &snapJSON,
		); err != nil {
			return nil, err
		}
		var snap model.DocSnapshot
		if json.Unmarshal([]byte(snapJSON), &snap) == nil {
			vm.ShipmentNo = snap.ShipmentNo
			vm.InvoiceNo = snap.InvoiceNo
			vm.TotalAmount = snap.Totals.TotalAmount
			vm.Currency = snap.Totals.Currency
			vm.TotalCBM = snap.Totals.TotalCBM
		}
		versions = append(versions, vm)
	}

	totals := docengine.CalculateTotals(&s, allocs, pkgs)
	s.Totals = &totals

	detail := &model.ShipmentDetail{
		Shipment:    s,
		Shipper:     shipper,
		Consignee:   consignee,
		NotifyParty: notifyParty,
		Template:    tpl,
		Allocations: allocs,
		Packages:    pkgs,
		Totals:      totals,
		Versions:    versions,
	}
	detail.Validation = docengine.ValidateDocumentSet(detail)
	detail.Shipment.ValidationCount = detail.Validation.ErrorCount
	return detail, nil
}
