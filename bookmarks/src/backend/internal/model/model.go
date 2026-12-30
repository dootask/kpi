package model

const (
	VisibilityAll        = "all"
	VisibilityDepartment = "department"
	VisibilityPersonal   = "personal"

	HealthUnknown = "unknown"
	HealthHealthy = "healthy"
	HealthWarning = "warning"
	HealthBroken  = "broken"
)

type User struct {
	ID             int64  `json:"id"`
	Nickname       string `json:"nickname"`
	Email          string `json:"email"`
	Avatar         string `json:"avatar"`
	Profession     string `json:"profession"`
	DepartmentIDs  []int  `json:"department_ids"`
	DepartmentName string `json:"department_name"`
	IsSystemAdmin  bool   `json:"is_system_admin"`
	IsAdmin        bool   `json:"is_admin"`
	Token          string `json:"-"`
}

type Department struct {
	ID          int    `json:"id"`
	Name        string `json:"name"`
	ParentID    int    `json:"parent_id"`
	Level       int    `json:"level"`
	MemberCount int    `json:"member_count"`
}

type Folder struct {
	ID            string `json:"id"`
	ParentID      string `json:"parent_id"`
	Name          string `json:"name"`
	Icon          string `json:"icon"`
	Color         string `json:"color"`
	SortOrder     int    `json:"sort_order"`
	BookmarkCount int    `json:"bookmark_count"`
	CreatedBy     int64  `json:"created_by"`
	CreatedAt     string `json:"created_at"`
	UpdatedAt     string `json:"updated_at"`
}

type Tag struct {
	ID            string `json:"id"`
	Name          string `json:"name"`
	Color         string `json:"color"`
	BookmarkCount int    `json:"bookmark_count"`
	CreatedAt     string `json:"created_at"`
}

type Bookmark struct {
	ID                  string   `json:"id"`
	Title               string   `json:"title"`
	URL                 string   `json:"url"`
	NormalizedURL       string   `json:"normalized_url,omitempty"`
	Shortcut            string   `json:"shortcut"`
	Description         string   `json:"description"`
	OGImage             string   `json:"og_image"`
	Favicon             string   `json:"favicon"`
	FolderID            string   `json:"folder_id"`
	FolderName          string   `json:"folder_name,omitempty"`
	Visibility          string   `json:"visibility"`
	DepartmentIDs       []int    `json:"department_ids"`
	Tags                []Tag    `json:"tags"`
	IsPinned            bool     `json:"is_pinned"`
	PinOrder            int      `json:"pin_order"`
	ClickCount          int64    `json:"click_count"`
	LastClickedAt       string   `json:"last_clicked_at"`
	HealthStatus        string   `json:"health_status"`
	HTTPStatus          int      `json:"http_status"`
	HealthError         string   `json:"health_error"`
	ConsecutiveFailures int      `json:"consecutive_failures"`
	LastCheckedAt       string   `json:"last_checked_at"`
	IsArchived          bool     `json:"is_archived"`
	CreatorID           int64    `json:"creator_id"`
	CreatorName         string   `json:"creator_name"`
	CreatorAvatar       string   `json:"creator_avatar"`
	CanEdit             bool     `json:"can_edit"`
	CreatedAt           string   `json:"created_at"`
	UpdatedAt           string   `json:"updated_at"`
}

type BookmarkStats struct {
	Total           int `json:"total"`
	Pinned          int `json:"pinned"`
	Broken          int `json:"broken"`
	Warning         int `json:"warning"`
	Healthy         int `json:"healthy"`
	Archived        int `json:"archived"`
	Personal        int `json:"personal"`
	DuplicateGroups int `json:"duplicate_groups"`
}

type Collection struct {
	ID            string     `json:"id"`
	Title         string     `json:"title"`
	Description   string     `json:"description"`
	Icon          string     `json:"icon"`
	Color         string     `json:"color"`
	IsPinned      bool       `json:"is_pinned"`
	IsPublic      bool       `json:"is_public"`
	ShareToken    string     `json:"share_token"`
	SortOrder     int        `json:"sort_order"`
	BookmarkIDs   []string   `json:"bookmark_ids"`
	BookmarkCount int        `json:"bookmark_count"`
	Bookmarks     []Bookmark `json:"bookmarks,omitempty"`
	CreatorID     int64      `json:"creator_id"`
	CreatorName   string     `json:"creator_name"`
	CanEdit       bool       `json:"can_edit"`
	CreatedAt     string     `json:"created_at"`
	UpdatedAt     string     `json:"updated_at"`
}

// PublicCollectionView exposes strictly non-private metadata for /c/:token.
type PublicCollectionView struct {
	ID          string               `json:"id"`
	Title       string               `json:"title"`
	Description string               `json:"description"`
	Icon        string               `json:"icon"`
	Color       string               `json:"color"`
	UpdatedAt   string               `json:"updated_at"`
	Bookmarks   []PublicBookmarkItem `json:"bookmarks"`
}

type PublicBookmarkItem struct {
	ID          string   `json:"id"`
	Title       string   `json:"title"`
	URL         string   `json:"url"`
	Shortcut    string   `json:"shortcut,omitempty"`
	Description string   `json:"description"`
	OGImage     string   `json:"og_image"`
	Favicon     string   `json:"favicon"`
	FolderName  string   `json:"folder_name,omitempty"`
	Tags        []string `json:"tags"`
	ClickCount  int64    `json:"click_count"`
}

type DuplicateGroup struct {
	NormalizedURL string     `json:"normalized_url"`
	Bookmarks     []Bookmark `json:"bookmarks"`
	CanMerge      bool       `json:"can_merge"`
}

type FetchedMeta struct {
	URL         string `json:"url"`
	FinalURL    string `json:"final_url"`
	Title       string `json:"title"`
	Description string `json:"description"`
	OGImage     string `json:"og_image"`
	Favicon     string `json:"favicon"`
	SiteName    string `json:"site_name"`
	Charset     string `json:"charset"`
	HTTPStatus  int    `json:"http_status"`
}

type HealthCheckRun struct {
	ID           string `json:"id"`
	Trigger      string `json:"trigger"`
	StartedAt    string `json:"started_at"`
	FinishedAt   string `json:"finished_at"`
	TotalChecked int    `json:"total_checked"`
	HealthyCount int    `json:"healthy_count"`
	WarningCount int    `json:"warning_count"`
	BrokenCount  int    `json:"broken_count"`
	Status       string `json:"status"`
}

type HealthCheckStatus struct {
	Running         bool            `json:"running"`
	IntervalMinutes int             `json:"interval_minutes"`
	LastRun         *HealthCheckRun `json:"last_run"`
	HealthyCount    int             `json:"healthy_count"`
	WarningCount    int             `json:"warning_count"`
	BrokenCount     int             `json:"broken_count"`
	UnknownCount    int             `json:"unknown_count"`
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
