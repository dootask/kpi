package model

import "encoding/json"

type User struct {
	ID            int64  `json:"id"`
	Nickname      string `json:"nickname"`
	Email         string `json:"email,omitempty"`
	Avatar        string `json:"avatar,omitempty"`
	IsAdmin       bool   `json:"isAdmin"`
	IsSystemAdmin bool   `json:"isSystemAdmin"`
}

type Space struct {
	ID            string `json:"id"`
	Name          string `json:"name"`
	Description   string `json:"description"`
	Color         string `json:"color"`
	BoardCount    int    `json:"boardCount"`
	CreatedBy     int64  `json:"createdBy"`
	CreatedByName string `json:"createdByName"`
	CreatedAt     string `json:"createdAt"`
	UpdatedAt     string `json:"updatedAt"`
}

type PreviewShape struct {
	Type            string  `json:"type"`
	X               float64 `json:"x"`
	Y               float64 `json:"y"`
	Width           float64 `json:"width"`
	Height          float64 `json:"height"`
	StrokeColor     string  `json:"strokeColor,omitempty"`
	BackgroundColor string  `json:"backgroundColor,omitempty"`
}

type BoardSummary struct {
	ID               string         `json:"id"`
	SpaceID          string         `json:"spaceId"`
	Title            string         `json:"title"`
	Description      string         `json:"description"`
	Starred          bool           `json:"starred"`
	AccessMode       string         `json:"accessMode"`
	EditorIDs        []int64        `json:"editorIds"`
	CanEdit          bool           `json:"canEdit"`
	CanManage        bool           `json:"canManage"`
	ShareEnabled     bool           `json:"shareEnabled"`
	ShareToken       string         `json:"shareToken"`
	ShareMode        string         `json:"shareMode"`
	ShareHasPassword bool           `json:"shareHasPassword"`
	ElementCount     int            `json:"elementCount"`
	Version          int64          `json:"version"`
	OnlineCount      int            `json:"onlineCount"`
	CreatedBy        int64          `json:"createdBy"`
	CreatedByName    string         `json:"createdByName"`
	UpdatedBy        int64          `json:"updatedBy"`
	UpdatedByName    string         `json:"updatedByName"`
	CreatedAt        string         `json:"createdAt"`
	UpdatedAt        string         `json:"updatedAt"`
	DeletedAt        string         `json:"deletedAt,omitempty"`
	DeletedBy        int64          `json:"deletedBy,omitempty"`
	DeletedByName    string         `json:"deletedByName,omitempty"`
	PreviewShapes    []PreviewShape `json:"previewShapes,omitempty"`
}

type BoardDetail struct {
	BoardSummary
	Elements          json.RawMessage `json:"elements"`
	AppState          json.RawMessage `json:"appState"`
	Files             json.RawMessage `json:"files"`
	SharePasswordHash string          `json:"-"`
}

type PublicBoard struct {
	ID               string          `json:"id"`
	Title            string          `json:"title"`
	Description      string          `json:"description"`
	ShareMode        string          `json:"shareMode"`
	RequiresPassword bool            `json:"requiresPassword"`
	Elements         json.RawMessage `json:"elements,omitempty"`
	AppState         json.RawMessage `json:"appState,omitempty"`
	Files            json.RawMessage `json:"files,omitempty"`
	UpdatedAt        string          `json:"updatedAt,omitempty"`
}

type Snapshot struct {
	ID            string `json:"id"`
	BoardID       string `json:"boardId"`
	Label         string `json:"label"`
	Auto          bool   `json:"auto"`
	ElementCount  int    `json:"elementCount"`
	CreatedBy     int64  `json:"createdBy"`
	CreatedByName string `json:"createdByName"`
	CreatedAt     string `json:"createdAt"`
}

type Comment struct {
	ID         string `json:"id"`
	BoardID    string `json:"boardId"`
	UserID     int64  `json:"userId"`
	UserName   string `json:"userName"`
	UserAvatar string `json:"userAvatar,omitempty"`
	Content    string `json:"content"`
	CreatedAt  string `json:"createdAt"`
}

type TemplateItem struct {
	ID            string         `json:"id"`
	Key           string         `json:"key,omitempty"`
	Name          string         `json:"name"`
	NameEn        string         `json:"nameEn,omitempty"`
	Description   string         `json:"description"`
	DescriptionEn string         `json:"descriptionEn,omitempty"`
	Category      string         `json:"category"`
	Scope         string         `json:"scope"`
	BuiltIn       bool           `json:"builtIn"`
	ElementCount  int            `json:"elementCount"`
	CreatedBy     int64          `json:"createdBy"`
	CreatedByName string         `json:"createdByName"`
	CreatedAt     string         `json:"createdAt"`
	PreviewShapes []PreviewShape `json:"previewShapes,omitempty"`
}
