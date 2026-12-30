package service

import (
	"errors"

	"github.com/dootask/esign/internal/pdfengine"
)

var (
	ErrNotFound              = errors.New("resource not found")
	ErrForbidden             = errors.New("permission denied")
	ErrConflict              = errors.New("state conflict")
	ErrValidation            = errors.New("validation failed")
	ErrGone                  = errors.New("invitation link is no longer valid")
	ErrUnauthorizedChallenge = errors.New("verification passcode or code is invalid")
	ErrSigningKeyUnavailable = errors.New("organization signing key is not configured or disabled")
	ErrSealNotApproved       = errors.New("seal usage requires custodian approval for this document digest")
)

type UserContext struct {
	UserID   int64    `json:"userId"`
	Nickname string   `json:"nickname"`
	Email    string   `json:"email"`
	Avatar   string   `json:"avatar"`
	IsAdmin  bool     `json:"isAdmin"`
	Roles    []string `json:"roles"`
}

type RoleBinding struct {
	ID           string `json:"id"`
	UserID       int64  `json:"userId"`
	UserName     string `json:"userName"`
	Role         string `json:"role"`
	DepartmentID string `json:"departmentId"`
	CreatedBy    int64  `json:"createdBy"`
	CreatedAt    string `json:"createdAt"`
}

type SigningKeyInfo struct {
	ID           string `json:"id"`
	KeyID        string `json:"keyId"`
	Algorithm    string `json:"algorithm"`
	PublicKeyB64 string `json:"publicKeyB64"`
	PublicKeyPEM string `json:"publicKeyPem"`
	Fingerprint  string `json:"fingerprint"`
	Enabled      bool   `json:"enabled"`
	Status       string `json:"status"`
	CreatedAt    string `json:"createdAt"`
	RotatedAt    string `json:"rotatedAt,omitempty"`
}

type Seal struct {
	ID              string `json:"id"`
	Name            string `json:"name"`
	DepartmentID    string `json:"departmentId"`
	CustodianUserID int64  `json:"custodianUserId"`
	CustodianName   string `json:"custodianName"`
	ImageSHA256     string `json:"imageSha256"`
	Active          bool   `json:"active"`
	CreatedBy       int64  `json:"createdBy"`
	CreatedAt       string `json:"createdAt"`
	UpdatedAt       string `json:"updatedAt"`
}

type SealGrant struct {
	ID              string `json:"id"`
	EnvelopeID      string `json:"envelopeId"`
	EnvelopeNo      string `json:"envelopeNo,omitempty"`
	EnvelopeTitle   string `json:"envelopeTitle,omitempty"`
	SealID          string `json:"sealId"`
	SealName        string `json:"sealName,omitempty"`
	SourceSHA256    string `json:"sourceSha256"`
	RecipientID     string `json:"recipientId"`
	RecipientName   string `json:"recipientName,omitempty"`
	CustodianUserID int64  `json:"custodianUserId"`
	CustodianName   string `json:"custodianName"`
	Status          string `json:"status"`
	Note            string `json:"note"`
	DecidedAt       string `json:"decidedAt,omitempty"`
	CreatedAt       string `json:"createdAt"`
}

type TemplateRole struct {
	RoleKey   string `json:"roleKey"`
	RoleLabel string `json:"roleLabel"`
	RoleType  string `json:"roleType"` // signer | cc
	StepOrder int    `json:"stepOrder"`
	Color     string `json:"color"`
}

type TemplateVariable struct {
	Key          string `json:"key"`
	Label        string `json:"label"`
	DefaultValue string `json:"defaultValue"`
}

type TemplateField struct {
	ID           string  `json:"id"`
	TemplateID   string  `json:"templateId"`
	RoleKey      string  `json:"roleKey"`
	RoleLabel    string  `json:"roleLabel"`
	RoleColor    string  `json:"roleColor"`
	FieldType    string  `json:"fieldType"` // signature|name|date|text|checkbox|seal
	Label        string  `json:"label"`
	Page         int     `json:"page"`
	X            float64 `json:"x"`
	Y            float64 `json:"y"`
	W            float64 `json:"w"`
	H            float64 `json:"h"`
	Required     bool    `json:"required"`
	MaxLength    int     `json:"maxLength"`
	PrefillVar   string  `json:"prefillVar"`
	DefaultValue string  `json:"defaultValue"`
	SortOrder    int     `json:"sortOrder"`
}

type Template struct {
	ID            string               `json:"id"`
	Code          string               `json:"code"`
	Name          string               `json:"name"`
	Description   string               `json:"description"`
	Version       int                  `json:"version"`
	ParentID      string               `json:"parentId,omitempty"`
	Status        string               `json:"status"`
	PDFSHA256     string               `json:"pdfSha256"`
	PageCount     int                  `json:"pageCount"`
	Pages         []pdfengine.PageMeta `json:"pages"`
	Variables     []TemplateVariable   `json:"variables"`
	Roles         []TemplateRole       `json:"roles"`
	Fields        []TemplateField      `json:"fields"`
	CreatedBy     int64                `json:"createdBy"`
	CreatedByName string               `json:"createdByName"`
	CreatedAt     string               `json:"createdAt"`
	UpdatedAt     string               `json:"updatedAt"`
}

type ValidationIssue struct {
	Severity string `json:"severity"` // error | warning
	Code     string `json:"code"`
	FieldID  string `json:"fieldId,omitempty"`
	Page     int    `json:"page,omitempty"`
	Message  string `json:"message"`
}

type TemplateValidationResult struct {
	Valid    bool              `json:"valid"`
	Errors   []ValidationIssue `json:"errors"`
	Warnings []ValidationIssue `json:"warnings"`
}

type Recipient struct {
	ID                string `json:"id"`
	EnvelopeID        string `json:"envelopeId"`
	RoleKey           string `json:"roleKey"`
	RoleLabel         string `json:"roleLabel"`
	RoleType          string `json:"roleType"`
	StepOrder         int    `json:"stepOrder"`
	AuthLevel         string `json:"authLevel"`
	UserID            int64  `json:"userId"`
	Name              string `json:"name"`
	Email             string `json:"email"`
	Phone             string `json:"phone"`
	Status            string `json:"status"`
	InviteTokenHint   string `json:"inviteTokenHint,omitempty"`
	InviteToken       string `json:"inviteToken,omitempty"` // Only returned at creation/reinvite to sender
	HasPasscode       bool   `json:"hasPasscode"`
	ConsentAcceptedAt string `json:"consentAcceptedAt,omitempty"`
	SignedAt          string `json:"signedAt,omitempty"`
	DeclinedAt        string `json:"declinedAt,omitempty"`
	DeclineReason     string `json:"declineReason,omitempty"`
	RemindedAt        string `json:"remindedAt,omitempty"`
	LastIP            string `json:"lastIp,omitempty"`
	CreatedAt         string `json:"createdAt"`
	UpdatedAt         string `json:"updatedAt"`
}

type EnvelopeField struct {
	ID           string  `json:"id"`
	EnvelopeID   string  `json:"envelopeId"`
	RecipientID  string  `json:"recipientId"`
	RoleKey      string  `json:"roleKey"`
	FieldType    string  `json:"fieldType"`
	Label        string  `json:"label"`
	Page         int     `json:"page"`
	X            float64 `json:"x"`
	Y            float64 `json:"y"`
	W            float64 `json:"w"`
	H            float64 `json:"h"`
	Required     bool    `json:"required"`
	MaxLength    int     `json:"maxLength"`
	PrefillValue string  `json:"prefillValue"`
	SortOrder    int     `json:"sortOrder"`
	// Value fields (hydrated for authorized views)
	ValueText    string `json:"valueText,omitempty"`
	ValueBool    bool   `json:"valueBool,omitempty"`
	HasImage     bool   `json:"hasImage,omitempty"`
	ImageDataURL string `json:"imageDataUrl,omitempty"`
	SealID       string `json:"sealId,omitempty"`
	SealGrantID  string `json:"sealGrantId,omitempty"`
}

type AuditEvent struct {
	Seq        int64  `json:"seq"`
	ID         string `json:"id"`
	EnvelopeID string `json:"envelopeId"`
	ActorType  string `json:"actorType"`
	ActorID    string `json:"actorId"`
	ActorName  string `json:"actorName"`
	Action     string `json:"action"`
	PrevState  string `json:"prevState"`
	NextState  string `json:"nextState"`
	DetailJSON string `json:"detailJson"`
	IP         string `json:"ip"`
	PrevHash   string `json:"prevHash"`
	EntryHash  string `json:"entryHash"`
	CreatedAt  string `json:"createdAt"`
}

type Envelope struct {
	ID              string               `json:"id"`
	EnvelopeNo      string               `json:"envelopeNo"`
	Title           string               `json:"title"`
	Message         string               `json:"message"`
	TemplateID      string               `json:"templateId,omitempty"`
	TemplateVersion int                  `json:"templateVersion,omitempty"`
	SourceSHA256    string               `json:"sourceSha256"`
	PageCount       int                  `json:"pageCount"`
	Pages           []pdfengine.PageMeta `json:"pages"`
	Status          string               `json:"status"`
	Revision        int                  `json:"revision"`
	ExpiresAt       string               `json:"expiresAt,omitempty"`
	SenderUserID    int64                `json:"senderUserId"`
	SenderName      string               `json:"senderName"`
	BatchID         string               `json:"batchId,omitempty"`
	VoidReason      string               `json:"voidReason,omitempty"`
	DeclineReason   string               `json:"declineReason,omitempty"`
	VerifyCode      string               `json:"verifyCode"`
	FinalSHA256     string               `json:"finalSha256,omitempty"`
	CertSHA256      string               `json:"certSha256,omitempty"`
	SignatureB64    string               `json:"signatureB64,omitempty"`
	SigningKeyID    string               `json:"signingKeyId,omitempty"`
	CompletedAt     string               `json:"completedAt,omitempty"`
	CreatedAt       string               `json:"createdAt"`
	UpdatedAt       string               `json:"updatedAt"`
	Recipients      []Recipient          `json:"recipients,omitempty"`
	Fields          []EnvelopeField      `json:"fields,omitempty"`
	SealGrants      []SealGrant          `json:"sealGrants,omitempty"`
	AuditEvents     []AuditEvent         `json:"auditEvents,omitempty"`
	TrustSummary    *TrustSummary        `json:"trustSummary,omitempty"`
}

type TrustSummary struct {
	DigestMatch       bool   `json:"digestMatch"`
	OrgSignatureValid bool   `json:"orgSignatureValid"`
	AuditChainValid   bool   `json:"auditChainValid"`
	CATrustStatus     string `json:"caTrustStatus"` // always "unknown" for self-hosted org Ed25519
	SigningKeyID      string `json:"signingKeyId,omitempty"`
	PublicKeyFP       string `json:"publicKeyFingerprint,omitempty"`
}

type DashboardStats struct {
	PendingMySign     int `json:"pendingMySign"`
	PendingSealGrants int `json:"pendingSealGrants"`
	SentInProgress    int `json:"sentInProgress"`
	CompletedTotal    int `json:"completedTotal"`
	DeclinedOrVoided  int `json:"declinedOrVoided"`
	TemplatesActive   int `json:"templatesActive"`
	CompletionRatePct int `json:"completionRatePct"`
}

type CreateRecipientInput struct {
	RoleKey   string `json:"roleKey"`
	RoleLabel string `json:"roleLabel"`
	RoleType  string `json:"roleType"` // signer | cc
	StepOrder int    `json:"stepOrder"`
	AuthLevel string `json:"authLevel"` // internal_host | external_passcode | external_otp
	UserID    int64  `json:"userId"`
	Name      string `json:"name"`
	Email     string `json:"email"`
	Phone     string `json:"phone"`
	Passcode  string `json:"passcode"`
}

type CreateEnvelopeInput struct {
	Title       string                 `json:"title"`
	Message     string                 `json:"message"`
	TemplateID  string                 `json:"templateId"`
	ExpiresAt   string                 `json:"expiresAt"`
	SendNow     bool                   `json:"sendNow"`
	Variables   map[string]string      `json:"variables"`
	Recipients  []CreateRecipientInput `json:"recipients"`
	Fields      []TemplateField        `json:"fields"` // Optional override/direct fields
	SourcePDF   []byte                 `json:"-"`      // Optional direct PDF upload when no templateId
	BatchID     string                 `json:"-"`
}

type FieldValueInput struct {
	FieldID      string `json:"fieldId"`
	ValueText    string `json:"valueText"`
	ValueBool    bool   `json:"valueBool"`
	ImageDataURL string `json:"imageDataUrl"` // PNG data URL (signature or rendered CJK text)
	SealID       string `json:"sealId"`
	SealGrantID  string `json:"sealGrantId"`
}

type SubmitSignInput struct {
	ConsentAccepted bool              `json:"consentAccepted"`
	ConsentText     string            `json:"consentText"`
	Passcode        string            `json:"passcode"`
	OTPCode         string            `json:"otpCode"`
	Values          []FieldValueInput `json:"values"`
	IP              string            `json:"-"`
	UserAgent       string            `json:"-"`
}

type VerificationResult struct {
	Valid             bool   `json:"valid"`
	DigestMatch       bool   `json:"digestMatch"`
	OrgSignatureValid bool   `json:"orgSignatureValid"`
	AuditChainValid   bool   `json:"auditChainValid"`
	CATrustStatus     string `json:"caTrustStatus"` // "unknown"
	Status            string `json:"status,omitempty"`
	EnvelopeNo        string `json:"envelopeNo,omitempty"`
	Title             string `json:"title,omitempty"`
	VerifyCode        string `json:"verifyCode,omitempty"`
	UploadedSHA256    string `json:"uploadedSha256,omitempty"`
	ExpectedSHA256    string `json:"expectedSha256,omitempty"`
	SigningKeyID      string `json:"signingKeyId,omitempty"`
	PublicKeyFP       string `json:"publicKeyFingerprint,omitempty"`
	CompletedAt       string `json:"completedAt,omitempty"`
	SignerCount       int    `json:"signerCount,omitempty"`
	Reason            string `json:"reason"`
}

type CSVBatchRow struct {
	RowNumber   int                    `json:"rowNumber"`
	Title       string                 `json:"title"`
	Recipients  []CreateRecipientInput `json:"recipients"`
	Variables   map[string]string      `json:"variables"`
	Valid       bool                   `json:"valid"`
	Errors      []string               `json:"errors,omitempty"`
	Status      string                 `json:"status"` // pending | success | failed
	EnvelopeID  string                 `json:"envelopeId,omitempty"`
	EnvelopeNo  string                 `json:"envelopeNo,omitempty"`
	ErrorDetail string                 `json:"errorDetail,omitempty"`
}

type CSVBatch struct {
	ID           string        `json:"id"`
	TemplateID   string        `json:"templateId"`
	TemplateName string        `json:"templateName"`
	SenderUserID int64         `json:"senderUserId"`
	SenderName   string        `json:"senderName"`
	TotalRows    int           `json:"totalRows"`
	SuccessCount int           `json:"successCount"`
	FailedCount  int           `json:"failedCount"`
	Rows         []CSVBatchRow `json:"rows"`
	CreatedAt    string        `json:"createdAt"`
	UpdatedAt    string        `json:"updatedAt"`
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
	Desc     string             `json:"desc"`
	Activity string             `json:"activity"`
	Icon     string             `json:"icon"`
	Tags     []UnifiedSearchTag `json:"tags"`
	Open     *UnifiedSearchOpen `json:"open"`
}

type UnifiedSearchResponse struct {
	Entries     []UnifiedSearchEntry `json:"entries"`
	IsPaginated bool                 `json:"isPaginated"`
	Cursor      string               `json:"cursor"`
}
