package engine

import (
	"bytes"
	"encoding/csv"
	"fmt"
	"strconv"
	"strings"

	"github.com/dootask/analytics/internal/model"
)

const KAnonymityMinSessions = 10

// SuppressDimensionRows applies k-anonymity suppression: any row with sessions < minSessions
// has all numeric metrics masked (nil) and Suppressed=true so it cannot be reverse-engineered.
func SuppressDimensionRows(rows []model.DimensionRow, minSessions int) []model.DimensionRow {
	if minSessions <= 0 {
		minSessions = KAnonymityMinSessions
	}
	out := make([]model.DimensionRow, 0, len(rows))
	for _, r := range rows {
		cp := r
		sess := 0
		if cp.Sessions != nil {
			sess = *cp.Sessions
		}
		if sess < minSessions {
			cp.Suppressed = true
			cp.Pageviews = nil
			cp.Sessions = nil
			cp.Visitors = nil
			cp.GoalConversions = nil
			cp.ConversionRate = nil
		}
		out = append(out, cp)
	}
	return out
}

// SanitizeCSVCell defends against spreadsheet formula injection (=, +, -, @, tab, CR).
func SanitizeCSVCell(s string) string {
	if s == "" {
		return ""
	}
	first := s[0]
	if first == '=' || first == '+' || first == '-' || first == '@' || first == '\t' || first == '\r' {
		return "'" + s
	}
	return s
}

// BuildChannelsCSV builds a UTF-8 BOM CSV export of channel metrics.
// When suppressSmallSamples is true, any row with sessions < 10 is explicitly masked as "< 10 (suppressed)".
func BuildChannelsCSV(
	rows []model.DimensionRow,
	suppressSmallSamples bool,
	siteName string,
	dateFrom string,
	dateTo string,
	timezone string,
) []byte {
	targetRows := rows
	if suppressSmallSamples {
		targetRows = SuppressDimensionRows(rows, KAnonymityMinSessions)
	}

	var buf bytes.Buffer
	// UTF-8 BOM for spreadsheet compatibility
	buf.Write([]byte{0xEF, 0xBB, 0xBF})

	w := csv.NewWriter(&buf)
	_ = w.Write([]string{
		"site", "date_from", "date_to", "timezone",
		"channel", "sessions", "visitors", "pageviews", "goal_conversions", "conversion_rate_pct", "privacy_status",
	})

	for _, r := range targetRows {
		if r.Suppressed {
			_ = w.Write([]string{
				SanitizeCSVCell(siteName),
				dateFrom,
				dateTo,
				timezone,
				SanitizeCSVCell(r.Label),
				fmt.Sprintf("< %d (suppressed)", KAnonymityMinSessions),
				fmt.Sprintf("< %d (suppressed)", KAnonymityMinSessions),
				fmt.Sprintf("< %d (suppressed)", KAnonymityMinSessions),
				fmt.Sprintf("< %d (suppressed)", KAnonymityMinSessions),
				"—",
				"suppressed_k_anonymity",
			})
			continue
		}
		sess := intPtrStr(r.Sessions)
		vis := intPtrStr(r.Visitors)
		pv := intPtrStr(r.Pageviews)
		conv := intPtrStr(r.GoalConversions)
		rate := "—"
		if r.ConversionRate != nil {
			rate = fmt.Sprintf("%.1f", *r.ConversionRate)
		}
		_ = w.Write([]string{
			SanitizeCSVCell(siteName),
			dateFrom,
			dateTo,
			timezone,
			SanitizeCSVCell(r.Label),
			sess,
			vis,
			pv,
			conv,
			rate,
			"visible",
		})
	}
	w.Flush()
	return buf.Bytes()
}

func intPtrStr(v *int) string {
	if v == nil {
		return "0"
	}
	return strconv.Itoa(*v)
}

// ComputeDeltaPct calculates percentage change; returns nil when previous == 0 ("—").
func ComputeDeltaPct(current, previous float64) *float64 {
	if previous == 0 {
		return nil
	}
	pct := round1((current - previous) * 100.0 / previous)
	return &pct
}

// IsValidDate checks YYYY-MM-DD syntax.
func IsValidDate(s string) bool {
	if len(s) != 10 {
		return false
	}
	parts := strings.Split(s, "-")
	return len(parts) == 3 && len(parts[0]) == 4 && len(parts[1]) == 2 && len(parts[2]) == 2
}
