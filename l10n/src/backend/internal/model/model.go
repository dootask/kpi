package model

import (
	"github.com/dootask/l10n/internal/format"
	"github.com/dootask/l10n/internal/qa"
)

type User struct {
	ID             int64  `json:"id"`
	Nickname       string `json:"nickname"`
	Email          string `json:"email,omitempty"`
	Avatar         string `json:"avatar,omitempty"`
	Profession     string `json:"profession,omitempty"`
	DepartmentIDs  []int  `json:"departmentIds"`
	DepartmentName string `json:"departmentName,omitempty"`
	IsSystemAdmin  bool   `json:"isSystemAdmin"`
	IsAdmin        bool   `json:"isAdmin"`
	Token          string `json:"-"`
}

type Role string

const (
	RoleAdmin      Role = "admin"
	RoleDeveloper  Role = "developer"
	RoleTranslator Role = "translator"
	RoleReviewer   Role = "reviewer"
)

type Project struct {
	ID              string         `json:"id"`
	Slug            string         `json:"slug"`
	Name            string         `json:"name"`
	Description     string         `json:"description"`
	Branch          string         `json:"branch"`
	SourceLocale    string         `json:"sourceLocale"`
	TargetLocales   []string       `json:"targetLocales"`
	FallbackPolicy  string         `json:"fallbackPolicy"` // "block" | "source"
	DepartmentID    int            `json:"departmentId,omitempty"`
	NotifyDialogID  int            `json:"notifyDialogId,omitempty"`
	DueDate         string         `json:"dueDate,omitempty"`
	QARules         qa.RuleConfig  `json:"qaRules"`
	CreatedBy       int64          `json:"createdBy"`
	CreatedAt       string         `json:"createdAt"`
	UpdatedAt       string         `json:"updatedAt"`
	ComponentCount  int            `json:"componentCount,omitempty"`
	UnitCount       int            `json:"unitCount,omitempty"`
	CoveragePercent float64        `json:"coveragePercent,omitempty"`
	BlockingCount   int            `json:"blockingCount,omitempty"`
	MyRole          string         `json:"myRole,omitempty"`
	MyLocales       []string       `json:"myLocales,omitempty"`
}

type ProjectMember struct {
	ID             string   `json:"id"`
	ProjectID      string   `json:"projectId"`
	UserID         int64    `json:"userId"`
	UserName       string   `json:"userName"`
	Role           Role     `json:"role"`
	AllowedLocales []string `json:"allowedLocales"` // empty means all locales for admin/developer; required for translator/reviewer
	CreatedAt      string   `json:"createdAt"`
}

type Component struct {
	ID           string        `json:"id"`
	ProjectID    string        `json:"projectId"`
	Name         string        `json:"name"`
	Slug         string        `json:"slug"`
	Format       format.Format `json:"format"`
	FileTemplate string        `json:"fileTemplate"` // e.g. "locales/{locale}/checkout.json"
	CurrentRev   int           `json:"currentRev"`
	UnitCount    int           `json:"unitCount,omitempty"`
	CreatedAt    string        `json:"createdAt"`
	UpdatedAt    string        `json:"updatedAt"`
}

type FileRevision struct {
	ID          string        `json:"id"`
	ComponentID string        `json:"componentId"`
	RevNumber   int           `json:"revNumber"`
	Format      format.Format `json:"format"`
	Filename    string        `json:"filename"`
	Checksum    string        `json:"checksum"`
	HasBOM      bool          `json:"hasBom"`
	LineEnding  string        `json:"lineEnding"`
	RawContent  []byte        `json:"-"`
	SummaryJSON string        `json:"summaryJson,omitempty"`
	CreatedBy   int64         `json:"createdBy"`
	CreatedAt   string        `json:"createdAt"`
}

type Unit struct {
	ID            string            `json:"id"`
	ProjectID     string            `json:"projectId"`
	ComponentID   string            `json:"componentId"`
	ComponentName string            `json:"componentName,omitempty"`
	Format        string            `json:"format,omitempty"`
	KeyPath       string            `json:"keyPath"`
	Context       string            `json:"context"`
	SourceText    string            `json:"sourceText"`
	PluralSource  string            `json:"pluralSource,omitempty"`
	SourceRev     int               `json:"sourceRev"`
	MaxLength     int               `json:"maxLength"`
	ScreenshotURL string            `json:"screenshotUrl,omitempty"`
	Status        string            `json:"status"` // "active" | "deprecated"
	Version       int               `json:"version"`
	CreatedAt     string            `json:"createdAt"`
	UpdatedAt     string            `json:"updatedAt"`
	Translation   *Translation      `json:"translation,omitempty"`
	CommentCount  int               `json:"commentCount,omitempty"`
}

type Translation struct {
	ID               string            `json:"id"`
	UnitID           string            `json:"unitId"`
	ProjectID        string            `json:"projectId"`
	Locale           string            `json:"locale"`
	Text             string            `json:"text"`
	PluralForms      map[string]string `json:"pluralForms,omitempty"`
	Status           string            `json:"status"` // untranslated | draft | pending_review | approved | rejected | needs_update
	SourceRevAtEdit  int               `json:"sourceRevAtEdit"`
	BaseSourceText   string            `json:"baseSourceText,omitempty"`
	Version          int               `json:"version"`
	QAIssues         []qa.Issue        `json:"qaIssues"`
	HardErrorCount   int               `json:"hardErrorCount"`
	SoftWarningCount int               `json:"softWarningCount"`
	WaiverReason     string            `json:"waiverReason,omitempty"`
	AssigneeID       int64             `json:"assigneeId,omitempty"`
	AssigneeName     string            `json:"assigneeName,omitempty"`
	UpdatedBy        int64             `json:"updatedBy,omitempty"`
	UpdatedByName    string            `json:"updatedByName,omitempty"`
	ReviewedBy       int64             `json:"reviewedBy,omitempty"`
	ReviewedByName   string            `json:"reviewedByName,omitempty"`
	ReviewComment    string            `json:"reviewComment,omitempty"`
	UpdatedAt        string            `json:"updatedAt"`
}

type TranslationHistory struct {
	ID            string `json:"id"`
	TranslationID string `json:"translationId"`
	UnitID        string `json:"unitId"`
	Locale        string `json:"locale"`
	PrevStatus    string `json:"prevStatus"`
	NextStatus    string `json:"nextStatus"`
	PrevText      string `json:"prevText"`
	NextText      string `json:"nextText"`
	Note          string `json:"note,omitempty"`
	ActorID       int64  `json:"actorId"`
	ActorName     string `json:"actorName"`
	CreatedAt     string `json:"createdAt"`
}

type UnitComment struct {
	ID         string `json:"id"`
	UnitID     string `json:"unitId"`
	Locale     string `json:"locale,omitempty"`
	AuthorID   int64  `json:"authorId"`
	AuthorName string `json:"authorName"`
	Body       string `json:"body"`
	CreatedAt  string `json:"createdAt"`
}

type GlossaryTerm struct {
	ID             string `json:"id"`
	ProjectID      string `json:"projectId"`
	Term           string `json:"term"`
	TargetLocale   string `json:"targetLocale"` // "*" for all locales (e.g. DNT/forbidden) or specific locale
	Translation    string `json:"translation"`
	Description    string `json:"description"`
	DoNotTranslate bool   `json:"doNotTranslate"`
	Forbidden      bool   `json:"forbidden"`
	CreatedBy      int64  `json:"createdBy"`
	CreatedAt      string `json:"createdAt"`
	UpdatedAt      string `json:"updatedAt"`
}

type TMEntry struct {
	ID            string  `json:"id"`
	ProjectID     string  `json:"projectId"`
	SourceLocale  string  `json:"sourceLocale"`
	TargetLocale  string  `json:"targetLocale"`
	SourceText    string  `json:"sourceText"`
	TargetText    string  `json:"targetText"`
	OriginKeyPath string  `json:"originKeyPath"`
	OriginComp    string  `json:"originComponent"`
	UsageCount    int     `json:"usageCount"`
	UpdatedAt     string  `json:"updatedAt"`
}

type TMSuggestion struct {
	ID                 string  `json:"id"`
	ProjectID          string  `json:"projectId"`
	SourceText         string  `json:"sourceText"`
	TargetText         string  `json:"targetText"`
	OriginKeyPath      string  `json:"originKeyPath"`
	OriginComponent    string  `json:"originComponent"`
	Score              float64 `json:"score"`
	MatchType          string  `json:"matchType"` // "exact" | "fuzzy"
	AutoApproveAllowed bool    `json:"autoApproveAllowed"`
	UpdatedAt          string  `json:"updatedAt"`
}

type LocaleCoverage struct {
	Locale           string  `json:"locale"`
	TotalActive      int     `json:"totalActive"`
	Approved         int     `json:"approved"`
	PendingReview    int     `json:"pendingReview"`
	Draft            int     `json:"draft"`
	NeedsUpdate      int     `json:"needsUpdate"`
	Rejected         int     `json:"rejected"`
	Untranslated     int     `json:"untranslated"`
	HardErrors       int     `json:"hardErrors"`
	SoftWarnings     int     `json:"softWarnings"`
	CoveragePercent  float64 `json:"coveragePercent"`
	ReadyForRelease  bool    `json:"readyForRelease"`
}

type ReleaseBlocker struct {
	UnitID        string `json:"unitId"`
	ComponentName string `json:"componentName"`
	KeyPath       string `json:"keyPath"`
	Locale        string `json:"locale"`
	Status        string `json:"status"`
	Reason        string `json:"reason"`
	HardErrors    int    `json:"hardErrors"`
}

type ReleaseCoverageReport struct {
	ProjectID        string           `json:"projectId"`
	ProjectName      string           `json:"projectName"`
	SourceLocale     string           `json:"sourceLocale"`
	FallbackPolicy   string           `json:"fallbackPolicy"`
	TotalActiveUnits int              `json:"totalActiveUnits"`
	OverallCoverage  float64          `json:"overallCoverage"`
	Locales          []LocaleCoverage `json:"locales"`
	Blockers         []ReleaseBlocker `json:"blockers"`
	CanFreezeStrict  bool             `json:"canFreezeStrict"`
	CanFreezeWithFB  bool             `json:"canFreezeWithFallback"`
}

type Release struct {
	ID              string           `json:"id"`
	ProjectID       string           `json:"projectId"`
	VersionTag      string           `json:"versionTag"`
	Notes           string           `json:"notes"`
	FallbackPolicy  string           `json:"fallbackPolicy"`
	Frozen          bool             `json:"frozen"`
	OverallCoverage float64          `json:"overallCoverage"`
	LocaleStats     []LocaleCoverage `json:"localeStats"`
	SnapshotJSON    string           `json:"-"`
	CreatedBy       int64            `json:"createdBy"`
	CreatedByName   string           `json:"createdByName"`
	CreatedAt       string           `json:"createdAt"`
}

type ConflictDiff struct {
	Code               string `json:"code"`
	Message            string `json:"message"`
	BaseSource         string `json:"baseSource"`
	CurrentSource      string `json:"currentSource"`
	CurrentTranslation string `json:"currentTranslation"`
	YourTranslation    string `json:"yourTranslation"`
	ServerVersion      int    `json:"serverVersion"`
	CurrentSourceRev   int    `json:"currentSourceRev"`
	ServerStatus       string `json:"serverStatus"`
}

type DashboardStats struct {
	ProjectCount     int     `json:"projectCount"`
	TotalActiveUnits int     `json:"totalActiveUnits"`
	ApprovedCount    int     `json:"approvedCount"`
	PendingReview    int     `json:"pendingReview"`
	NeedsUpdate      int     `json:"needsUpdate"`
	HardErrorCount   int     `json:"hardErrorCount"`
	OverallCoverage  float64 `json:"overallCoverage"`
	FrozenReleases   int     `json:"frozenReleases"`
}

type AuditEvent struct {
	ID         string `json:"id"`
	ProjectID  string `json:"projectId"`
	EntityType string `json:"entityType"`
	EntityID   string `json:"entityId"`
	Action     string `json:"action"`
	ActorID    int64  `json:"actorId"`
	ActorName  string `json:"actorName"`
	Detail     string `json:"detail"`
	CreatedAt  string `json:"createdAt"`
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
