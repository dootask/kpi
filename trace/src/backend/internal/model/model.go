package model

import (
	"math"
	"slices"
)

const (
	RoleAdmin           = "admin"
	RoleQuality         = "quality"
	RoleEngineer        = "engineer"
	RoleOperator        = "operator"
	RoleSupplierContact = "supplier_contact"
)

// Lot statuses
const (
	LotStatusOpen              = "open"
	LotStatusPartiallyConsumed = "partially_consumed"
	LotStatusConsumed          = "consumed"
	LotStatusQuarantined       = "quarantined"
	LotStatusReleased          = "released"
	LotStatusScrapped          = "scrapped"
)

// Lot types
const (
	LotTypeIncoming    = "incoming"
	LotTypeSubcontract = "subcontract"
	LotTypeWIP         = "wip"
	LotTypeFinished    = "finished"
	LotTypeRework      = "rework"
	LotTypeSplit       = "split"
	LotTypeMerged      = "merged"
)

// Data quality flags
const (
	DataQualityComplete   = "complete"
	DataQualityIncomplete = "incomplete"
	DataQualityConflict   = "conflict"
)

// Recall statuses
const (
	RecallStatusDraft     = "draft"
	RecallStatusAssessed  = "assessed"
	RecallStatusApproved  = "approved"
	RecallStatusExecuting = "executing"
	RecallStatusClosed    = "closed"
)

// Source record statuses
const (
	SourceStatusApplied          = "applied"
	SourceStatusDuplicateIgnored = "duplicate_ignored"
	SourceStatusConflict         = "conflict"
	SourceStatusResolved         = "resolved"
)

// RoundPrecision rounds v cleanly to precision decimal places (0..4) to prevent float drift.
func RoundPrecision(v float64, precision int) float64 {
	if precision < 0 {
		precision = 0
	}
	if precision > 4 {
		precision = 4
	}
	scale := math.Pow10(precision)
	return math.Round(v*scale) / scale
}

// ToUnits converts a decimal quantity into exact integer units at precision.
func ToUnits(v float64, precision int) int64 {
	if precision < 0 {
		precision = 0
	}
	if precision > 4 {
		precision = 4
	}
	scale := math.Pow10(precision)
	return int64(math.Round(v * scale))
}

// FromUnits converts exact integer units back into float64 at precision.
func FromUnits(u int64, precision int) float64 {
	if precision < 0 {
		precision = 0
	}
	if precision > 4 {
		precision = 4
	}
	scale := math.Pow10(precision)
	return float64(u) / scale
}

type User struct {
	ID             int64    `json:"id"`
	Nickname       string   `json:"nickname"`
	Email          string   `json:"email"`
	Avatar         string   `json:"avatar"`
	Profession     string   `json:"profession"`
	DepartmentIDs  []int    `json:"department_ids"`
	DepartmentName string   `json:"department_name"`
	IsSystemAdmin  bool     `json:"is_system_admin"`
	Roles          []string `json:"roles"`
	SupplierScope  string   `json:"supplier_scope,omitempty"`
	FactoryScope   string   `json:"factory_scope,omitempty"`
	Token          string   `json:"-"`
}

func (u *User) HasRole(role string) bool {
	if u == nil {
		return false
	}
	return slices.Contains(u.Roles, role)
}

func (u *User) CanManageConfig() bool {
	return u.HasRole(RoleAdmin)
}

func (u *User) CanApproveRecallOrQuarantine() bool {
	return u.HasRole(RoleAdmin) || u.HasRole(RoleQuality)
}

func (u *User) CanTransformOrSnapshot() bool {
	return u.HasRole(RoleAdmin) || u.HasRole(RoleQuality) || u.HasRole(RoleEngineer)
}

func (u *User) CanOperateLots() bool {
	return u.HasRole(RoleAdmin) || u.HasRole(RoleQuality) || u.HasRole(RoleEngineer) || u.HasRole(RoleOperator)
}

func (u *User) IsSupplierOnly() bool {
	return u != nil && u.HasRole(RoleSupplierContact) && !u.CanOperateLots()
}

type Department struct {
	ID          int    `json:"id"`
	Name        string `json:"name"`
	ParentID    int    `json:"parent_id"`
	Level       int    `json:"level"`
	MemberCount int    `json:"member_count"`
}

type RoleBinding struct {
	UserID        int64    `json:"user_id"`
	UserName      string   `json:"user_name"`
	Roles         []string `json:"roles"`
	SupplierScope string   `json:"supplier_scope"`
	FactoryScope  string   `json:"factory_scope"`
	UpdatedAt     string   `json:"updated_at"`
}

type Lot struct {
	ID               string  `json:"id"`
	LotNo            string  `json:"lot_no"`
	Scope            string  `json:"scope"`
	LotType          string  `json:"lot_type"`
	ItemCode         string  `json:"item_code"`
	ItemName         string  `json:"item_name"`
	Spec             string  `json:"spec"`
	SupplierName     string  `json:"supplier_name"`
	FactoryName      string  `json:"factory_name"`
	MfgDate          string  `json:"mfg_date"`
	ExpiryDate       string  `json:"expiry_date"`
	UOM              string  `json:"uom"`
	Precision        int     `json:"precision"`
	OpeningQty       float64 `json:"opening_qty"`
	ReceivedQty      float64 `json:"received_qty"`
	ProducedQty      float64 `json:"produced_qty"`
	ReturnedQty      float64 `json:"returned_qty"`
	ConsumedQty      float64 `json:"consumed_qty"`
	ShippedQty       float64 `json:"shipped_qty"`
	ScrappedQty      float64 `json:"scrapped_qty"`
	ClosingQty       float64 `json:"closing_qty"`
	Status           string  `json:"status"`
	DataQuality      string  `json:"data_quality"`
	IncompleteReason string  `json:"incomplete_reason"`
	SourceSystem     string  `json:"source_system"`
	ExternalID       string  `json:"external_id"`
	SourceVersion    string  `json:"source_version"`
	ParentLotID      string  `json:"parent_lot_id"`
	QuarantineReason string  `json:"quarantine_reason"`
	Version          int     `json:"version"`
	CreatedBy        int64   `json:"created_by"`
	CreatedByName    string  `json:"created_by_name"`
	CreatedAt        string  `json:"created_at"`
	UpdatedAt        string  `json:"updated_at"`
	SerialCount      int     `json:"serial_count,omitempty"`
	MissingSerials   int     `json:"missing_serials,omitempty"`
	Conserved        bool    `json:"conserved"`
}

func (l *Lot) CheckConservation() bool {
	inflow := ToUnits(l.OpeningQty, l.Precision) +
		ToUnits(l.ReceivedQty, l.Precision) +
		ToUnits(l.ProducedQty, l.Precision) +
		ToUnits(l.ReturnedQty, l.Precision)
	outflow := ToUnits(l.ConsumedQty, l.Precision) +
		ToUnits(l.ShippedQty, l.Precision) +
		ToUnits(l.ScrappedQty, l.Precision) +
		ToUnits(l.ClosingQty, l.Precision)
	return inflow == outflow && ToUnits(l.ClosingQty, l.Precision) >= 0
}

type Serial struct {
	ID         string `json:"id"`
	SerialNo   string `json:"serial_no"`
	LotID      string `json:"lot_id"`
	LotNo      string `json:"lot_no,omitempty"`
	PackUnitID string `json:"pack_unit_id"`
	PackNo     string `json:"pack_no,omitempty"`
	ShipmentID string `json:"shipment_id"`
	ShipmentNo string `json:"shipment_no,omitempty"`
	Status     string `json:"status"`
	Missing    bool   `json:"missing"`
	Notes      string `json:"notes"`
	CreatedAt  string `json:"created_at"`
	UpdatedAt  string `json:"updated_at"`
}

type PackUnit struct {
	ID            string `json:"id"`
	PackNo        string `json:"pack_no"`
	PackType      string `json:"pack_type"`
	LotID         string `json:"lot_id"`
	LotNo         string `json:"lot_no,omitempty"`
	SerialCount   int    `json:"serial_count"`
	ExpectedCount int    `json:"expected_count"`
	MissingCount  int    `json:"missing_count"`
	Status        string `json:"status"`
	CreatedAt     string `json:"created_at"`
	UpdatedAt     string `json:"updated_at"`
}

type ConsumptionEdge struct {
	ID            string  `json:"id"`
	TransformID   string  `json:"transform_id"`
	EdgeType      string  `json:"edge_type"`
	InputLotID    string  `json:"input_lot_id"`
	InputLotNo    string  `json:"input_lot_no,omitempty"`
	OutputLotID   string  `json:"output_lot_id"`
	OutputLotNo   string  `json:"output_lot_no,omitempty"`
	WorkOrderNo   string  `json:"work_order_no"`
	ProcessStep   string  `json:"process_step"`
	Qty           float64 `json:"qty"`
	UOM           string  `json:"uom"`
	IsRework      bool    `json:"is_rework"`
	CycleDetected bool    `json:"cycle_detected,omitempty"`
	SourceSystem  string  `json:"source_system"`
	ExternalID    string  `json:"external_id"`
	SourceVersion string  `json:"source_version"`
	OccurredAt    string  `json:"occurred_at"`
	OperatorID    int64   `json:"operator_id"`
	OperatorName  string  `json:"operator_name"`
	Notes         string  `json:"notes"`
	CreatedAt     string  `json:"created_at"`
}

type TransformItem struct {
	LotID string  `json:"lot_id"`
	LotNo string  `json:"lot_no"`
	Qty   float64 `json:"qty"`
	UOM   string  `json:"uom"`
}

type Transformation struct {
	ID            string          `json:"id"`
	TransformNo   string          `json:"transform_no"`
	TransformType string          `json:"transform_type"`
	VendorName    string          `json:"vendor_name"`
	WorkOrderNo   string          `json:"work_order_no"`
	Inputs        []TransformItem `json:"inputs"`
	Outputs       []TransformItem `json:"outputs"`
	ScrapQty      float64         `json:"scrap_qty"`
	UOM           string          `json:"uom"`
	IsRework      bool            `json:"is_rework"`
	SourceSystem  string          `json:"source_system"`
	ExternalID    string          `json:"external_id"`
	SourceVersion string          `json:"source_version"`
	OccurredAt    string          `json:"occurred_at"`
	ActorID       int64           `json:"actor_id"`
	ActorName     string          `json:"actor_name"`
	Notes         string          `json:"notes"`
	CreatedAt     string          `json:"created_at"`
}

type Shipment struct {
	ID            string   `json:"id"`
	ShipmentNo    string   `json:"shipment_no"`
	SalesOrderNo  string   `json:"sales_order_no"`
	CustomerName  string   `json:"customer_name"`
	CustomerCode  string   `json:"customer_code"`
	Destination   string   `json:"destination"`
	CarrierRef    string   `json:"carrier_ref"`
	ShippedAt     string   `json:"shipped_at"`
	LotID         string   `json:"lot_id"`
	LotNo         string   `json:"lot_no,omitempty"`
	ItemCode      string   `json:"item_code,omitempty"`
	ItemName      string   `json:"item_name,omitempty"`
	Qty           float64  `json:"qty"`
	UOM           string   `json:"uom"`
	SerialCount   int      `json:"serial_count"`
	SerialSample  []string `json:"serial_sample,omitempty"`
	Status        string   `json:"status"`
	SourceSystem  string   `json:"source_system"`
	ExternalID    string   `json:"external_id"`
	SourceVersion string   `json:"source_version"`
	CreatedBy     int64    `json:"created_by"`
	CreatedByName string   `json:"created_by_name"`
	CreatedAt     string   `json:"created_at"`
}

type LotEvent struct {
	ID         string  `json:"id"`
	EventNo    string  `json:"event_no"`
	LotID      string  `json:"lot_id"`
	LotNo      string  `json:"lot_no,omitempty"`
	EventType  string  `json:"event_type"`
	Direction  string  `json:"direction"`
	QtyDelta   float64 `json:"qty_delta"`
	UOM        string  `json:"uom"`
	RefType    string  `json:"ref_type"`
	RefID      string  `json:"ref_id"`
	IsRework   bool    `json:"is_rework"`
	ActorID    int64   `json:"actor_id"`
	ActorName  string  `json:"actor_name"`
	OccurredAt string  `json:"occurred_at"`
	Reason     string  `json:"reason"`
	BeforeJSON string  `json:"before_json"`
	AfterJSON  string  `json:"after_json"`
	RequestID  string  `json:"request_id"`
	CreatedAt  string  `json:"created_at"`
}

type TraceNode struct {
	LotID            string  `json:"lot_id"`
	LotNo            string  `json:"lot_no"`
	LotType          string  `json:"lot_type"`
	ItemCode         string  `json:"item_code"`
	ItemName         string  `json:"item_name"`
	SupplierName     string  `json:"supplier_name"`
	FactoryName      string  `json:"factory_name"`
	Status           string  `json:"status"`
	UOM              string  `json:"uom"`
	ClosingQty       float64 `json:"closing_qty"`
	ShippedQty       float64 `json:"shipped_qty"`
	ProducedQty      float64 `json:"produced_qty"`
	ReceivedQty      float64 `json:"received_qty"`
	Depth            int     `json:"depth"`
	DataQuality      string  `json:"data_quality"`
	IncompleteReason string  `json:"incomplete_reason"`
	SourceSystem     string  `json:"source_system"`
	SerialCount      int     `json:"serial_count"`
	MissingSerials   int     `json:"missing_serials"`
}

type IncompleteWarning struct {
	Severity string `json:"severity"` // warning | error
	Code     string `json:"code"`     // incomplete_lot | source_conflict | missing_serial | depth_truncated
	LotID    string `json:"lot_id,omitempty"`
	LotNo    string `json:"lot_no,omitempty"`
	Message  string `json:"message"`
}

type TraceResult struct {
	RootLot            TraceNode           `json:"root_lot"`
	MatchedSerial      string              `json:"matched_serial,omitempty"`
	Direction          string              `json:"direction"`
	AsOf               string              `json:"as_of"`
	ComputedAt         string              `json:"computed_at"`
	MaxDepth           int                 `json:"max_depth"`
	DepthTruncated     bool                `json:"depth_truncated"`
	ReworkCyclesFound  int                 `json:"rework_cycles_found"`
	Page               int                 `json:"page"`
	PageSize           int                 `json:"page_size"`
	TotalNodes         int                 `json:"total_nodes"`
	Nodes              []TraceNode         `json:"nodes"`
	Edges              []ConsumptionEdge   `json:"edges"`
	Shipments          []Shipment          `json:"shipments"`
	TotalShippedQty    float64             `json:"total_shipped_qty"`
	TotalShippedOrders int                 `json:"total_shipped_orders"`
	TotalWIPQty        float64             `json:"total_wip_qty"`
	TotalFinishedQty   float64             `json:"total_finished_qty"`
	Suppliers          []string            `json:"suppliers"`
	Customers          []string            `json:"customers"`
	DataSources        []string            `json:"data_sources"`
	IncompleteWarnings []IncompleteWarning `json:"incomplete_warnings"`
}

type TraceSnapshot struct {
	ID                 string              `json:"id"`
	SnapshotNo         string              `json:"snapshot_no"`
	RootLotID          string              `json:"root_lot_id"`
	RootLotNo          string              `json:"root_lot_no"`
	Direction          string              `json:"direction"`
	AsOf               string              `json:"as_of"`
	MaxDepth           int                 `json:"max_depth"`
	ComputedAt         string              `json:"computed_at"`
	NodeCount          int                 `json:"node_count"`
	EdgeCount          int                 `json:"edge_count"`
	ShippedUnits       float64             `json:"shipped_units"`
	AffectedCustomers  int                 `json:"affected_customers"`
	IncompleteWarnings []IncompleteWarning `json:"incomplete_warnings"`
	DataSources        []string            `json:"data_sources"`
	Result             *TraceResult        `json:"result,omitempty"`
	SHA256             string              `json:"sha256"`
	CreatedBy          int64               `json:"created_by"`
	CreatedByName      string              `json:"created_by_name"`
	CreatedAt          string              `json:"created_at"`
}

type RecallEvidence struct {
	EvidenceType string   `json:"evidence_type"` // shipment | lot | edge | serial
	RefID        string   `json:"ref_id"`
	RefNo        string   `json:"ref_no"`
	LotID        string   `json:"lot_id"`
	LotNo        string   `json:"lot_no"`
	SalesOrderNo string   `json:"sales_order_no,omitempty"`
	CustomerName string   `json:"customer_name,omitempty"`
	Qty          float64  `json:"qty"`
	UOM          string   `json:"uom"`
	OccurredAt   string   `json:"occurred_at"`
	PathLotNos   []string `json:"path_lot_nos"`
	SerialRange  string   `json:"serial_range,omitempty"`
	Summary      string   `json:"summary"`
}

type RecallImpact struct {
	RootLotNo          string              `json:"root_lot_no"`
	AsOf               string              `json:"as_of"`
	ComputedAt         string              `json:"computed_at"`
	AffectedLotsCount  int                 `json:"affected_lots_count"`
	AffectedWIPQty     float64             `json:"affected_wip_qty"`
	AffectedFGQty      float64             `json:"affected_fg_qty"`
	AffectedShippedQty float64             `json:"affected_shipped_qty"`
	AffectedSerials    int                 `json:"affected_serials"`
	AffectedCustomers  int                 `json:"affected_customers"`
	AffectedLots       []TraceNode         `json:"affected_lots"`
	AffectedShipments  []Shipment          `json:"affected_shipments"`
	EvidenceChain      []RecallEvidence    `json:"evidence_chain"`
	DataSources        []string            `json:"data_sources"`
	IncompleteWarnings []IncompleteWarning `json:"incomplete_warnings"`
	Masked             bool                `json:"masked"`
}

type RecallCase struct {
	ID                     string              `json:"id"`
	RecallNo               string              `json:"recall_no"`
	Title                  string              `json:"title"`
	Reason                 string              `json:"reason"`
	Severity               string              `json:"severity"`
	Mode                   string              `json:"mode"`
	Status                 string              `json:"status"`
	RootLotID              string              `json:"root_lot_id"`
	RootLotNo              string              `json:"root_lot_no"`
	AsOf                   string              `json:"as_of"`
	AffectedLotsCount      int                 `json:"affected_lots_count"`
	AffectedWIPQty         float64             `json:"affected_wip_qty"`
	AffectedFGQty          float64             `json:"affected_fg_qty"`
	AffectedShippedQty     float64             `json:"affected_shipped_qty"`
	AffectedSerialsCount   int                 `json:"affected_serials_count"`
	AffectedCustomersCount int                 `json:"affected_customers_count"`
	NoticeDraft            string              `json:"notice_draft"`
	IncompleteWarnings     []IncompleteWarning `json:"incomplete_warnings"`
	CreatedBy              int64               `json:"created_by"`
	CreatedByName          string              `json:"created_by_name"`
	AssessedBy             int64               `json:"assessed_by"`
	AssessedByName         string              `json:"assessed_by_name"`
	AssessedAt             string              `json:"assessed_at"`
	ApprovedBy             int64               `json:"approved_by"`
	ApprovedByName         string              `json:"approved_by_name"`
	ApprovedAt             string              `json:"approved_at"`
	ApprovalNote           string              `json:"approval_note"`
	ExecutedAt             string              `json:"executed_at"`
	ClosedAt               string              `json:"closed_at"`
	CloseReason            string              `json:"close_reason"`
	Version                int                 `json:"version"`
	CreatedAt              string              `json:"created_at"`
	UpdatedAt              string              `json:"updated_at"`
	Impact                 *RecallImpact       `json:"impact,omitempty"`
}

type SourceRecord struct {
	ID             string `json:"id"`
	SourceSystem   string `json:"source_system"`
	ExternalID     string `json:"external_id"`
	SourceVersion  string `json:"source_version"`
	Priority       int    `json:"priority"`
	EntityType     string `json:"entity_type"`
	EntityID       string `json:"entity_id"`
	LotNo          string `json:"lot_no"`
	PayloadHash    string `json:"payload_hash"`
	PayloadJSON    string `json:"payload_json"`
	Status         string `json:"status"`
	ConflictReason string `json:"conflict_reason"`
	ResolutionNote string `json:"resolution_note"`
	ResolvedBy     int64  `json:"resolved_by"`
	ResolvedByName string `json:"resolved_by_name"`
	ResolvedAt     string `json:"resolved_at"`
	CreatedAt      string `json:"created_at"`
}

type Attachment struct {
	ID             string `json:"id"`
	EntityType     string `json:"entity_type"`
	EntityID       string `json:"entity_id"`
	FileName       string `json:"file_name"`
	MimeType       string `json:"mime_type"`
	SizeBytes      int64  `json:"size_bytes"`
	SHA256         string `json:"sha256"`
	UploadedBy     int64  `json:"uploaded_by"`
	UploadedByName string `json:"uploaded_by_name"`
	CreatedAt      string `json:"created_at"`
}

type OutboxEvent struct {
	ID            string `json:"id"`
	Topic         string `json:"topic"`
	AggregateType string `json:"aggregate_type"`
	AggregateID   string `json:"aggregate_id"`
	PayloadJSON   string `json:"payload_json"`
	Status        string `json:"status"`
	Attempts      int    `json:"attempts"`
	LastError     string `json:"last_error"`
	CreatedAt     string `json:"created_at"`
	UpdatedAt     string `json:"updated_at"`
}

type UnifiedSearchTag struct {
	Name string `json:"name"`
	Tone string `json:"tone"`
}

type UnifiedSearchOpen struct {
	Key   string         `json:"key"`
	Query map[string]any `json:"query,omitempty"`
}

type UnifiedSearchEntry struct {
	ID       string             `json:"id"`
	Title    string             `json:"title"`
	Desc     string             `json:"desc,omitempty"`
	Activity string             `json:"activity,omitempty"`
	Icon     string             `json:"icon,omitempty"`
	Tags     []UnifiedSearchTag `json:"tags,omitempty"`
	Open     *UnifiedSearchOpen `json:"open,omitempty"`
}

type UnifiedSearchResponse struct {
	Entries     []UnifiedSearchEntry `json:"entries"`
	IsPaginated bool                 `json:"isPaginated"`
	Cursor      string               `json:"cursor"`
}
