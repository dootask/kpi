package model

import "slices"

const (
	RoleAdmin        = "admin"
	RoleSupervisor   = "supervisor"
	RoleMerchandiser = "merchandiser"
	RoleSales        = "sales"
)

const (
	ShipmentStatusDraft            = "draft"
	ShipmentStatusValidationFailed = "validation_failed"
	ShipmentStatusPendingReview    = "pending_review"
	ShipmentStatusIssued           = "issued"
	ShipmentStatusRevised          = "revised"
	ShipmentStatusVoided           = "voided"
)

const (
	DocTypeCI = "CI" // Commercial Invoice
	DocTypePL = "PL" // Packing List
	DocTypeSI = "SI" // Shipping Instruction
	DocTypePD = "PD" // Packing Details
)

var AllDocTypes = []string{DocTypeCI, DocTypePL, DocTypeSI, DocTypePD}

type User struct {
	ID             int64    `json:"id"`
	Nickname       string   `json:"nickname"`
	Email          string   `json:"email,omitempty"`
	Avatar         string   `json:"avatar,omitempty"`
	Profession     string   `json:"profession,omitempty"`
	DepartmentIDs  []int    `json:"department_ids"`
	DepartmentName string   `json:"department_name,omitempty"`
	IsSystemAdmin  bool     `json:"is_system_admin"`
	Roles          []string `json:"roles"`
	Token          string   `json:"-"`
}

func (u *User) HasRole(role string) bool {
	if u == nil {
		return false
	}
	return slices.Contains(u.Roles, role)
}

func (u *User) CanManageMasters() bool {
	return u.HasRole(RoleAdmin) || u.HasRole(RoleSupervisor) || u.HasRole(RoleMerchandiser)
}

func (u *User) CanDraftShipment() bool {
	return u.HasRole(RoleAdmin) || u.HasRole(RoleSupervisor) || u.HasRole(RoleMerchandiser) || u.HasRole(RoleSales)
}

func (u *User) CanIssueOrShare() bool {
	return u.HasRole(RoleAdmin) || u.HasRole(RoleSupervisor)
}

func (u *User) CanVoid() bool {
	return u.HasRole(RoleAdmin) || u.HasRole(RoleSupervisor)
}

type Department struct {
	ID          int    `json:"id"`
	Name        string `json:"name"`
	ParentID    int    `json:"parent_id"`
	Level       int    `json:"level"`
	MemberCount int    `json:"member_count"`
}

type Party struct {
	ID           string `json:"id"`
	PartyType    string `json:"party_type"` // shipper | consignee | notify | forwarder
	Code         string `json:"code"`
	NameEN       string `json:"name_en"`
	NameZH       string `json:"name_zh"`
	AddressEN    string `json:"address_en"`
	AddressZH    string `json:"address_zh"`
	CountryCode  string `json:"country_code"`
	CountryName  string `json:"country_name"`
	ContactName  string `json:"contact_name"`
	Phone        string `json:"phone"`
	Email        string `json:"email"`
	TaxID        string `json:"tax_id"`
	BankInfo     string `json:"bank_info"`
	DepartmentID int    `json:"department_id"`
	IsActive     bool   `json:"is_active"`
	Version      int    `json:"version"`
	CreatedAt    string `json:"created_at"`
	UpdatedAt    string `json:"updated_at"`
}

type Goods struct {
	ID                 string `json:"id"`
	SKU                string `json:"sku"`
	NameEN             string `json:"name_en"`
	NameZH             string `json:"name_zh"`
	DescriptionEN      string `json:"description_en"`
	HSCode             string `json:"hs_code"`
	OriginCountry      string `json:"origin_country"`
	Unit               string `json:"unit"`
	DefaultCurrency    string `json:"default_currency"`
	DefaultUnitPrice   string `json:"default_unit_price"`
	InternalCost       string `json:"internal_cost"`
	UnitNetWeightKg    string `json:"unit_net_weight_kg"`
	UnitGrossWeightKg  string `json:"unit_gross_weight_kg"`
	CartonLengthCm     string `json:"carton_length_cm"`
	CartonWidthCm      string `json:"carton_width_cm"`
	CartonHeightCm     string `json:"carton_height_cm"`
	PcsPerCarton       int    `json:"pcs_per_carton"`
	IsActive           bool   `json:"is_active"`
	Version            int    `json:"version"`
	CreatedAt          string `json:"created_at"`
	UpdatedAt          string `json:"updated_at"`
}

type BoxTemplate struct {
	ID               string `json:"id"`
	Code             string `json:"code"`
	Name             string `json:"name"`
	LengthCm         string `json:"length_cm"`
	WidthCm          string `json:"width_cm"`
	HeightCm         string `json:"height_cm"`
	TareWeightKg     string `json:"tare_weight_kg"`
	MaxGrossWeightKg string `json:"max_gross_weight_kg"`
	PackageType      string `json:"package_type"` // CTN | PLT | WOODEN_CASE | DRUM
	IsActive         bool   `json:"is_active"`
	CreatedAt        string `json:"created_at"`
	UpdatedAt        string `json:"updated_at"`
}

type SourceOrder struct {
	ID            string            `json:"id"`
	OrderNo       string            `json:"order_no"`
	CustomerName  string            `json:"customer_name"`
	Currency      string            `json:"currency"`
	TotalAmount   string            `json:"total_amount"`
	OrderDate     string            `json:"order_date"`
	InternalNotes string            `json:"internal_notes"`
	Status        string            `json:"status"`
	Lines         []SourceOrderLine `json:"lines"`
	CreatedAt     string            `json:"created_at"`
	UpdatedAt     string            `json:"updated_at"`
}

type SourceOrderLine struct {
	ID            string `json:"id"`
	OrderID       string `json:"order_id"`
	OrderNo       string `json:"order_no,omitempty"`
	LineNo        int    `json:"line_no"`
	GoodsID       string `json:"goods_id"`
	SKU           string `json:"sku"`
	NameEN        string `json:"name_en"`
	NameZH        string `json:"name_zh"`
	HSCode        string `json:"hs_code"`
	OriginCountry string `json:"origin_country"`
	Unit          string `json:"unit"`
	OrderedQty    string `json:"ordered_qty"`
	AllocatedQty  string `json:"allocated_qty,omitempty"`
	RemainingQty  string `json:"remaining_qty,omitempty"`
	UnitPrice     string `json:"unit_price"`
	InternalCost  string `json:"internal_cost"`
	CreatedAt     string `json:"created_at"`
}

type DocOverrides struct {
	CICurrency      string `json:"ci_currency,omitempty"`
	CIIncoterm      string `json:"ci_incoterm,omitempty"`
	CIConsigneeName string `json:"ci_consignee_name,omitempty"`
	PLConsigneeName string `json:"pl_consignee_name,omitempty"`
	SIConsigneeName string `json:"si_consignee_name,omitempty"`
	SIIncoterm      string `json:"si_incoterm,omitempty"`
}

type Shipment struct {
	ID                 string       `json:"id"`
	ShipmentNo         string       `json:"shipment_no"`
	InvoiceNo          string       `json:"invoice_no"`
	PackingListNo      string       `json:"packing_list_no"`
	SINo               string       `json:"si_no"`
	Status             string       `json:"status"`
	ShipperID          string       `json:"shipper_id"`
	ConsigneeID        string       `json:"consignee_id"`
	NotifyPartyID      string       `json:"notify_party_id"`
	DepartmentID       int          `json:"department_id"`
	Incoterm           string       `json:"incoterm"`
	IncotermVersion    string       `json:"incoterm_version"`
	IncotermPlace      string       `json:"incoterm_place"`
	PortOfLoading      string       `json:"port_of_loading"`
	PortOfDischarge    string       `json:"port_of_discharge"`
	FinalDestination   string       `json:"final_destination"`
	DestinationCountry string       `json:"destination_country"`
	TransportMode      string       `json:"transport_mode"`
	VesselVoyage       string       `json:"vessel_voyage"`
	ContainerNo        string       `json:"container_no"`
	SealNo             string       `json:"seal_no"`
	Currency           string       `json:"currency"`
	RoundingDecimals   int          `json:"rounding_decimals"`
	PaymentTerms       string       `json:"payment_terms"`
	ShippingMarks      string       `json:"shipping_marks"`
	ETD                string       `json:"etd"`
	ETA                string       `json:"eta"`
	CutoffDate         string       `json:"cutoff_date"`
	InvoiceDate        string       `json:"invoice_date"`
	ReviewerUserID     int64        `json:"reviewer_user_id"`
	OwnerUserID        int64        `json:"owner_user_id"`
	InternalNotes      string       `json:"internal_notes"`
	SignatureLabel     string       `json:"signature_label"`
	DirtyDocs          []string     `json:"dirty_docs"`
	DocOverrides       DocOverrides `json:"doc_overrides"`
	CurrentRevision    int          `json:"current_revision"`
	TemplateID         string       `json:"template_id"`
	Version            int          `json:"version"`
	CreatedBy          int64        `json:"created_by"`
	CreatedAt          string       `json:"created_at"`
	UpdatedAt          string       `json:"updated_at"`

	// Enriched fields for list/detail display
	ShipperName     string          `json:"shipper_name,omitempty"`
	ConsigneeName   string          `json:"consignee_name,omitempty"`
	Totals          *ShipmentTotals `json:"totals,omitempty"`
	ValidationCount int             `json:"validation_error_count,omitempty"`
}

type SourceAllocation struct {
	ID            string `json:"id"`
	ShipmentID    string `json:"shipment_id"`
	OrderID       string `json:"order_id"`
	OrderLineID   string `json:"order_line_id"`
	OrderNo       string `json:"order_no"`
	GoodsID       string `json:"goods_id"`
	SKU           string `json:"sku"`
	NameEN        string `json:"name_en"`
	NameZH        string `json:"name_zh"`
	HSCode        string `json:"hs_code"`
	OriginCountry string `json:"origin_country"`
	Unit          string `json:"unit"`
	AllocatedQty  string `json:"allocated_qty"`
	UnitPrice     string `json:"unit_price"`
	LineAmount    string `json:"line_amount,omitempty"`
	Currency      string `json:"currency"`
	InternalCost  string `json:"internal_cost,omitempty"`
	SortOrder     int    `json:"sort_order"`
	CreatedAt     string `json:"created_at"`
	UpdatedAt     string `json:"updated_at"`
}

type Package struct {
	ID            string        `json:"id"`
	ShipmentID    string        `json:"shipment_id"`
	CartonNoFrom  int           `json:"carton_no_from"`
	CartonNoTo    int           `json:"carton_no_to"`
	PackageCount  int           `json:"package_count"`
	PackageType   string        `json:"package_type"`
	PalletNo      string        `json:"pallet_no"`
	ContainerNo   string        `json:"container_no"`
	SealNo        string        `json:"seal_no"`
	LengthCm      string        `json:"length_cm"`
	WidthCm       string        `json:"width_cm"`
	HeightCm      string        `json:"height_cm"`
	TareWeightKg  string        `json:"tare_weight_kg"`
	NetWeightKg   string        `json:"net_weight_kg"`
	GrossWeightKg string        `json:"gross_weight_kg"`
	CBM           string        `json:"cbm,omitempty"`
	IsMixed       bool          `json:"is_mixed,omitempty"`
	ShippingMarks string        `json:"shipping_marks"`
	Remarks       string        `json:"remarks"`
	SortOrder     int           `json:"sort_order"`
	Lines         []PackageLine `json:"lines"`
	CreatedAt     string        `json:"created_at"`
	UpdatedAt     string        `json:"updated_at"`
}

type PackageLine struct {
	ID           string `json:"id"`
	PackageID    string `json:"package_id"`
	ShipmentID   string `json:"shipment_id"`
	AllocationID string `json:"allocation_id"`
	SKU          string `json:"sku"`
	NameEN       string `json:"name_en"`
	NameZH       string `json:"name_zh"`
	HSCode       string `json:"hs_code"`
	Qty          string `json:"qty"`
	Unit         string `json:"unit"`
	NetWeightKg  string `json:"net_weight_kg"`
	SortOrder    int    `json:"sort_order"`
	CreatedAt    string `json:"created_at"`
}

type DocTemplate struct {
	ID           string            `json:"id"`
	Code         string            `json:"code"`
	Name         string            `json:"name"`
	DocType      string            `json:"doc_type"` // ALL | CI | PL | SI | PD
	Lang         string            `json:"lang"`     // en | zh | bilingual
	HeaderTitle  string            `json:"header_title"`
	FooterNote   string            `json:"footer_note"`
	ShowLogo     bool              `json:"show_logo"`
	Columns      []string          `json:"columns"`
	CustomLabels map[string]string `json:"custom_labels"`
	IsDefault    bool              `json:"is_default"`
	IsActive     bool              `json:"is_active"`
	Version      int               `json:"version"`
	CreatedAt    string            `json:"created_at"`
	UpdatedAt    string            `json:"updated_at"`
}

type ShipmentTotals struct {
	Currency           string `json:"currency"`
	RoundingDecimals   int    `json:"rounding_decimals"`
	TotalAmount        string `json:"total_amount"`
	AmountInWords      string `json:"amount_in_words"`
	TotalInvoicedQty   string `json:"total_invoiced_qty"`
	TotalPackedQty     string `json:"total_packed_qty"`
	TotalPackages      int    `json:"total_packages"`
	MixedCartonCount   int    `json:"mixed_carton_count"`
	TotalNetWeightKg   string `json:"total_net_weight_kg"`
	TotalGrossWeightKg string `json:"total_gross_weight_kg"`
	TotalCBM           string `json:"total_cbm"`
	TotalCBMExact4     string `json:"total_cbm_4dp"`
	OrderCount         int    `json:"order_count"`
	SKUCount           int    `json:"sku_count"`
}

type ValidationIssue struct {
	Code         string   `json:"code"`
	Severity     string   `json:"severity"` // error | warning
	Field        string   `json:"field"`
	AffectedDocs []string `json:"affected_docs"`
	MessageEN    string   `json:"message_en"`
	MessageZH    string   `json:"message_zh"`
	Expected     string   `json:"expected,omitempty"`
	Actual       string   `json:"actual,omitempty"`
	TargetID     string   `json:"target_id,omitempty"`
}

type ValidationReport struct {
	Valid         bool              `json:"valid"`
	ErrorCount    int               `json:"error_count"`
	WarningCount  int               `json:"warning_count"`
	Issues        []ValidationIssue `json:"issues"`
	AffectedDocs  []string          `json:"affected_docs"`
	CheckedAt     string            `json:"checked_at"`
}

type ShipmentDetail struct {
	Shipment    Shipment           `json:"shipment"`
	Shipper     *Party             `json:"shipper"`
	Consignee   *Party             `json:"consignee"`
	NotifyParty *Party             `json:"notify_party,omitempty"`
	Template    *DocTemplate       `json:"template,omitempty"`
	Allocations []SourceAllocation `json:"allocations"`
	Packages    []Package          `json:"packages"`
	Totals      ShipmentTotals     `json:"totals"`
	Validation  ValidationReport   `json:"validation"`
	Versions    []DocVersionMeta   `json:"versions"`
}

// SnapshotParty omits internal governance fields from frozen/public snapshots.
type SnapshotParty struct {
	ID          string `json:"id"`
	Code        string `json:"code"`
	NameEN      string `json:"name_en"`
	NameZH      string `json:"name_zh"`
	AddressEN   string `json:"address_en"`
	AddressZH   string `json:"address_zh"`
	CountryCode string `json:"country_code"`
	CountryName string `json:"country_name"`
	ContactName string `json:"contact_name"`
	Phone       string `json:"phone"`
	Email       string `json:"email"`
	TaxID       string `json:"tax_id"`
	BankInfo    string `json:"bank_info"`
}

// SnapshotLine intentionally excludes internal_cost.
type SnapshotLine struct {
	OrderNo       string `json:"order_no"`
	SKU           string `json:"sku"`
	NameEN        string `json:"name_en"`
	NameZH        string `json:"name_zh"`
	HSCode        string `json:"hs_code"`
	OriginCountry string `json:"origin_country"`
	Unit          string `json:"unit"`
	Qty           string `json:"qty"`
	UnitPrice     string `json:"unit_price"`
	LineAmount    string `json:"line_amount"`
	Currency      string `json:"currency"`
}

type SnapshotPackageLine struct {
	SKU         string `json:"sku"`
	NameEN      string `json:"name_en"`
	NameZH      string `json:"name_zh"`
	HSCode      string `json:"hs_code"`
	Qty         string `json:"qty"`
	Unit        string `json:"unit"`
	NetWeightKg string `json:"net_weight_kg"`
}

type SnapshotPackage struct {
	CartonNoFrom  int                   `json:"carton_no_from"`
	CartonNoTo    int                   `json:"carton_no_to"`
	PackageCount  int                   `json:"package_count"`
	PackageType   string                `json:"package_type"`
	PalletNo      string                `json:"pallet_no"`
	ContainerNo   string                `json:"container_no"`
	SealNo        string                `json:"seal_no"`
	LengthCm      string                `json:"length_cm"`
	WidthCm       string                `json:"width_cm"`
	HeightCm      string                `json:"height_cm"`
	TareWeightKg  string                `json:"tare_weight_kg"`
	NetWeightKg   string                `json:"net_weight_kg"`
	GrossWeightKg string                `json:"gross_weight_kg"`
	CBM           string                `json:"cbm"`
	IsMixed       bool                  `json:"is_mixed"`
	ShippingMarks string                `json:"shipping_marks"`
	Remarks       string                `json:"remarks"`
	Lines         []SnapshotPackageLine `json:"lines"`
}

// DocSnapshot is the immutable single source of truth shared across A4 Print, XLSX, ZIP, and Forwarder Shares.
// It NEVER contains internal_cost or internal_notes.
type DocSnapshot struct {
	ShipmentID         string            `json:"shipment_id"`
	ShipmentNo         string            `json:"shipment_no"`
	InvoiceNo          string            `json:"invoice_no"`
	PackingListNo      string            `json:"packing_list_no"`
	SINo               string            `json:"si_no"`
	RevisionNo         int               `json:"revision_no"`
	IsDraft            bool              `json:"is_draft"`
	IssuedAt           string            `json:"issued_at,omitempty"`
	IssuedByName       string            `json:"issued_by_name,omitempty"`
	InvoiceDate        string            `json:"invoice_date"`
	ETD                string            `json:"etd"`
	ETA                string            `json:"eta"`
	CutoffDate         string            `json:"cutoff_date"`
	Incoterm           string            `json:"incoterm"`
	IncotermVersion    string            `json:"incoterm_version"`
	IncotermPlace      string            `json:"incoterm_place"`
	PortOfLoading      string            `json:"port_of_loading"`
	PortOfDischarge    string            `json:"port_of_discharge"`
	FinalDestination   string            `json:"final_destination"`
	DestinationCountry string            `json:"destination_country"`
	TransportMode      string            `json:"transport_mode"`
	VesselVoyage       string            `json:"vessel_voyage"`
	ContainerNo        string            `json:"container_no"`
	SealNo             string            `json:"seal_no"`
	Currency           string            `json:"currency"`
	RoundingDecimals   int               `json:"rounding_decimals"`
	PaymentTerms       string            `json:"payment_terms"`
	ShippingMarks      string            `json:"shipping_marks"`
	SignatureLabel     string            `json:"signature_label"`
	Shipper            *SnapshotParty    `json:"shipper"`
	Consignee          *SnapshotParty    `json:"consignee"`
	NotifyParty        *SnapshotParty    `json:"notify_party,omitempty"`
	TemplateName       string            `json:"template_name"`
	TemplateLang       string            `json:"template_lang"`
	TemplateHeader     string            `json:"template_header"`
	TemplateFooter     string            `json:"template_footer"`
	Lines              []SnapshotLine    `json:"lines"`
	Packages           []SnapshotPackage `json:"packages"`
	Totals             ShipmentTotals    `json:"totals"`
	SnapshotHash       string            `json:"snapshot_hash,omitempty"`
}

type DocVersionMeta struct {
	ID           string `json:"id"`
	ShipmentID   string `json:"shipment_id"`
	ShipmentNo   string `json:"shipment_no,omitempty"`
	InvoiceNo    string `json:"invoice_no,omitempty"`
	RevisionNo   int    `json:"revision_no"`
	Status       string `json:"status"` // issued | superseded | voided
	Reason       string `json:"reason"`
	IssuedBy     int64  `json:"issued_by"`
	IssuedByName string `json:"issued_by_name"`
	IssuedAt     string `json:"issued_at"`
	VoidedAt     string `json:"voided_at,omitempty"`
	VoidReason   string `json:"void_reason,omitempty"`
	SnapshotHash string `json:"snapshot_hash"`
	TotalAmount  string `json:"total_amount,omitempty"`
	Currency     string `json:"currency,omitempty"`
	TotalCBM     string `json:"total_cbm,omitempty"`
}

type DocVersion struct {
	DocVersionMeta
	Snapshot DocSnapshot `json:"snapshot"`
}

type DiffEntry struct {
	Section string `json:"section"` // header | totals | lines | packages
	Field   string `json:"field"`
	Before  string `json:"before"`
	After   string `json:"after"`
}

type RevisionDiff struct {
	ShipmentID string      `json:"shipment_id"`
	FromLabel  string      `json:"from_label"`
	ToLabel    string      `json:"to_label"`
	FromRev    int         `json:"from_rev"`
	ToRev      int         `json:"to_rev"`
	Changed    bool        `json:"changed"`
	Changes    []DiffEntry `json:"changes"`
}

type DispatchRecord struct {
	ID               string   `json:"id"`
	ShipmentID       string   `json:"shipment_id"`
	ShipmentNo       string   `json:"shipment_no,omitempty"`
	DocVersionID     string   `json:"doc_version_id"`
	RevisionNo       int      `json:"revision_no"`
	Channel          string   `json:"channel"` // share_link | xlsx_export | zip_pack | print_pdf | email_record
	RecipientName    string   `json:"recipient_name"`
	RecipientEmail   string   `json:"recipient_email"`
	DocTypes         []string `json:"doc_types"`
	Notes            string   `json:"notes"`
	DispatchedBy     int64    `json:"dispatched_by"`
	DispatchedByName string   `json:"dispatched_by_name"`
	DispatchedAt     string   `json:"dispatched_at"`
}

type ShareGrant struct {
	ID            string   `json:"id"`
	ShipmentID    string   `json:"shipment_id"`
	ShipmentNo    string   `json:"shipment_no,omitempty"`
	DocVersionID  string   `json:"doc_version_id"`
	RevisionNo    int      `json:"revision_no"`
	TokenPrefix   string   `json:"token_prefix"`
	RawToken      string   `json:"raw_token,omitempty"` // Only returned once upon creation!
	Label         string   `json:"label"`
	DocTypes      []string `json:"doc_types"`
	Lang          string   `json:"lang"`
	ExpiresAt     string   `json:"expires_at"`
	MaxViews      int      `json:"max_views"`
	ViewCount     int      `json:"view_count"`
	RevokedAt     string   `json:"revoked_at,omitempty"`
	IsActive      bool     `json:"is_active"`
	CreatedBy     int64    `json:"created_by"`
	CreatedByName string   `json:"created_by_name"`
	CreatedAt     string   `json:"created_at"`
}

type AuditLog struct {
	ID          string `json:"id"`
	ActorID     int64  `json:"actor_id"`
	ActorName   string `json:"actor_name"`
	Action      string `json:"action"`
	EntityType  string `json:"entity_type"`
	EntityID    string `json:"entity_id"`
	Summary     string `json:"summary"`
	BeforeState string `json:"before_state,omitempty"`
	AfterState  string `json:"after_state,omitempty"`
	CreatedAt   string `json:"created_at"`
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
