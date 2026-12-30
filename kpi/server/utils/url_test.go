package utils

import "testing"

func TestGetFileURL_AlwaysSameOriginRelative(t *testing.T) {
	cases := []struct {
		name     string
		baseURL  string
		filePath string
		want     string
	}{
		{
			name:     "relative prefix",
			baseURL:  "/apps/kpi",
			filePath: "/api/download/exports/export_123",
			want:     "/apps/kpi/api/download/exports/export_123",
		},
		{
			name:     "relative prefix with trailing slash",
			baseURL:  "/apps/kpi/",
			filePath: "api/download/backups/backup_1.sql",
			want:     "/apps/kpi/api/download/backups/backup_1.sql",
		},
		{
			name:     "empty base returns root relative",
			baseURL:  "",
			filePath: "/api/download/exports/export_123",
			want:     "/api/download/exports/export_123",
		},
		{
			name:     "root slash base returns root relative",
			baseURL:  "/",
			filePath: "/api/download/exports/export_123",
			want:     "/api/download/exports/export_123",
		},
		{
			name:     "strips hardcoded https scheme and host from baseURL",
			baseURL:  "https://192.168.1.10:2222/apps/kpi",
			filePath: "/api/download/exports/export_123",
			want:     "/apps/kpi/api/download/exports/export_123",
		},
		{
			name:     "strips hardcoded http scheme and host without path",
			baseURL:  "http://localhost:8080",
			filePath: "/api/download/backups/backup_1.sql",
			want:     "/api/download/backups/backup_1.sql",
		},
		{
			name:     "preserves external full filePath",
			baseURL:  "/apps/kpi",
			filePath: "https://cdn.example.com/file.xlsx",
			want:     "https://cdn.example.com/file.xlsx",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := GetFileURL(tc.baseURL, tc.filePath); got != tc.want {
				t.Fatalf("GetFileURL(%q, %q) = %q, want %q", tc.baseURL, tc.filePath, got, tc.want)
			}
		})
	}
}
