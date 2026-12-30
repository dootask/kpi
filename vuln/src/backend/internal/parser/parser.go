package parser

import (
	"bytes"
	"crypto/sha256"
	"encoding/csv"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"regexp"
	"strconv"
	"strings"

	"github.com/dootask/vuln/internal/model"
)

const (
	MaxJSONDepth = 32
	MaxRowsCap   = 10000
	MaxBytesCap  = 10 * 1024 * 1024
)

var (
	reRemoteURL = regexp.MustCompile(`(?i)\b(?:https?|ftp|file|gopher|ldap)://[^\s"'<>)\]]+`)
	reSecrets   = []*regexp.Regexp{
		regexp.MustCompile(`(?i)\bBearer\s+[A-Za-z0-9\-._~+/]+=*`),
		regexp.MustCompile(`\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{6,}\b`),
		regexp.MustCompile(`\b(?:sk-[A-Za-z0-9]{12,}|ghp_[A-Za-z0-9]{16,}|gho_[A-Za-z0-9]{16,}|AKIA[0-9A-Z]{16}|dta_[A-Za-z0-9_-]{12,}|dts_[A-Za-z0-9_-]{12,})\b`),
		regexp.MustCompile(`(?i)\b(?:password|passwd|pwd|secret|api_?key|access_?token|auth_?token|private_?key)\s*[:=]\s*[^\s,;'"&}]+`),
		regexp.MustCompile(`-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----`),
	}
	reUserInfoURL = regexp.MustCompile(`(?i)([a-z][a-z0-9+.-]*://)([^/@\s]+)@`)
)

// RedactSensitive strips secrets/tokens and blocks remote URLs without making any network requests.
func RedactSensitive(raw string) (cleaned string, redactedSecrets int, blockedURLs int) {
	s := strings.TrimSpace(raw)
	if s == "" {
		return "", 0, 0
	}
	s = reUserInfoURL.ReplaceAllStringFunc(s, func(match string) string {
		redactedSecrets++
		return "[REDACTED_CREDENTIAL_URI]"
	})
	for _, re := range reSecrets {
		matches := re.FindAllStringIndex(s, -1)
		if len(matches) > 0 {
			redactedSecrets += len(matches)
			s = re.ReplaceAllString(s, "[REDACTED_SECRET]")
		}
	}
	urlMatches := reRemoteURL.FindAllStringIndex(s, -1)
	if len(urlMatches) > 0 {
		blockedURLs += len(urlMatches)
		s = reRemoteURL.ReplaceAllString(s, "[EXTERNAL_URL_NOT_FETCHED]")
	}
	return s, redactedSecrets, blockedURLs
}

// RedactLocator ensures locators never expose credentials or remote executable URLs.
func RedactLocator(raw string) (cleaned string, redactedSecrets int, blockedURLs int) {
	s := strings.TrimSpace(raw)
	if s == "" {
		return "unknown-locator", 0, 0
	}
	s, sec, urls := RedactSensitive(s)
	if len(s) > 180 {
		s = s[:180] + "..."
	}
	return s, sec, urls
}

// CheckJSONDepth verifies that raw JSON does not exceed MaxJSONDepth nesting.
// Pure streaming token check — no unbounded recursion.
func CheckJSONDepth(raw []byte, maxDepth int) error {
	if maxDepth <= 0 {
		maxDepth = MaxJSONDepth
	}
	dec := json.NewDecoder(bytes.NewReader(raw))
	depth := 0
	for {
		tok, err := dec.Token()
		if err == io.EOF {
			return nil
		}
		if err != nil {
			return fmt.Errorf("invalid JSON syntax: %w", err)
		}
		if delim, ok := tok.(json.Delim); ok {
			switch delim {
			case '{', '[':
				depth++
				if depth > maxDepth {
					return fmt.Errorf("JSON nesting depth exceeds maximum limit of %d", maxDepth)
				}
			case '}', ']':
				depth--
			}
		}
	}
}

func ComputeLocationHash(systemCode, assetKey, ruleNamespace, ruleKey, componentLocation string) string {
	norm := strings.ToLower(strings.TrimSpace(systemCode)) + "|" +
		strings.ToLower(strings.TrimSpace(assetKey)) + "|" +
		strings.ToLower(strings.TrimSpace(ruleNamespace)) + "|" +
		strings.ToLower(strings.TrimSpace(ruleKey)) + "|" +
		strings.ToLower(strings.TrimSpace(componentLocation))
	sum := sha256.Sum256([]byte(norm))
	return hex.EncodeToString(sum[:16])
}

func ComputeSourceFindingKey(source string, rowNo int, explicitKey, assetKey, ruleKey, location string) string {
	if k := strings.TrimSpace(explicitKey); k != "" {
		return k
	}
	raw := fmt.Sprintf("%s|%d|%s|%s|%s", strings.ToLower(source), rowNo, assetKey, ruleKey, location)
	sum := sha256.Sum256([]byte(raw))
	return "sfk-" + hex.EncodeToString(sum[:12])
}

func ParseCVSSScoreScaled(raw string) int {
	s := strings.TrimSpace(raw)
	if s == "" || strings.EqualFold(s, "unknown") || strings.EqualFold(s, "n/a") {
		return -1
	}
	f, err := strconv.ParseFloat(s, 64)
	if err != nil || math.IsNaN(f) || math.IsInf(f, 0) || f < 0 || f > 10 {
		return -1
	}
	return int(math.Round(f * 10))
}

func FormatCVSSScore(scaled int) string {
	if scaled < 0 {
		return "unknown"
	}
	return fmt.Sprintf("%.1f", float64(scaled)/10.0)
}

func NormalizeSeverity(raw string, cvssScaled int) string {
	s := strings.ToLower(strings.TrimSpace(raw))
	switch s {
	case "critical", "crit", "p0", "s1", "严重", "极高":
		return "critical"
	case "high", "error", "p1", "s2", "高", "高危":
		return "high"
	case "medium", "moderate", "warning", "warn", "p2", "s3", "中", "中危":
		return "medium"
	case "low", "note", "info", "p3", "s4", "低", "低危":
		return "low"
	}
	if cvssScaled >= 90 {
		return "critical"
	}
	if cvssScaled >= 70 {
		return "high"
	}
	if cvssScaled >= 40 {
		return "medium"
	}
	if cvssScaled >= 0 {
		return "low"
	}
	return "unknown"
}

// SanitizeCSVCell neutralizes spreadsheet formula injection while preserving leading zeros.
func SanitizeCSVCell(val string) string {
	if val == "" {
		return ""
	}
	// Strip secrets before any export
	cleaned, _, _ := RedactSensitive(val)
	if cleaned == "" {
		return ""
	}
	first := cleaned[0]
	if first == '=' || first == '+' || first == '-' || first == '@' || first == '\t' || first == '\r' {
		return "'" + cleaned
	}
	return cleaned
}

type ParseResult struct {
	Rows             []model.ImportPreviewRow
	TotalRows        int
	ValidRows        int
	ErrorRows        int
	RedactedCount    int
	RemoteURLBlocked int
	Warnings         []string
}

// ParseScanPayload parses CSV, JSON, or SARIF 2.1.0 payloads safely without any outbound network access.
func ParseScanPayload(format, source, defaultSystemCode string, payload []byte, maxBytes int64, maxRows int) (*ParseResult, error) {
	if maxBytes <= 0 {
		maxBytes = MaxBytesCap
	}
	if maxRows <= 0 {
		maxRows = MaxRowsCap
	}
	if int64(len(payload)) > maxBytes {
		return nil, model.NewError(413, "payload_too_large", fmt.Sprintf("import payload exceeds %d bytes limit", maxBytes))
	}
	trimmed := bytes.TrimSpace(bytes.TrimPrefix(payload, []byte{0xEF, 0xBB, 0xBF}))
	if len(trimmed) == 0 {
		return nil, model.NewError(422, "empty_payload", "import payload is empty")
	}

	switch strings.ToLower(strings.TrimSpace(format)) {
	case "csv":
		return parseCSV(source, defaultSystemCode, trimmed, maxRows)
	case "sarif", "sarif-2.1.0":
		return parseSARIF(source, defaultSystemCode, trimmed, maxRows)
	case "json":
		return parseJSON(source, defaultSystemCode, trimmed, maxRows)
	default:
		return nil, model.NewError(422, "unsupported_format", "format must be csv, json, or sarif")
	}
}

func finalizeRow(row *model.ImportPreviewRow, source, defaultSystemCode string) {
	if row.SystemCode == "" {
		row.SystemCode = strings.TrimSpace(defaultSystemCode)
	}
	if row.RuleNamespace == "" {
		row.RuleNamespace = "synthetic"
	}
	// Redact all text fields
	var sec, urls int
	cleanField := func(v string) string {
		c, s, u := RedactSensitive(v)
		sec += s
		urls += u
		return c
	}
	row.Title = cleanField(row.Title)
	row.EvidenceRedacted = cleanField(row.EvidenceRedacted)
	row.ComponentLocation = cleanField(row.ComponentLocation)
	row.FixedVersion = cleanField(row.FixedVersion)
	loc, s2, u2 := RedactLocator(row.LocatorRedacted)
	row.LocatorRedacted = loc
	sec += s2
	urls += u2
	row.RedactedSecrets += sec
	row.BlockedURLs += urls

	row.RawSeverity = NormalizeSeverity(row.RawSeverity, row.CVSSScoreScaled)

	// Validate required fields
	var missing []string
	if strings.TrimSpace(row.SystemCode) == "" {
		missing = append(missing, "system_code")
	}
	if strings.TrimSpace(row.AssetExternalKey) == "" {
		missing = append(missing, "asset_external_key")
	}
	if strings.TrimSpace(row.RuleKey) == "" {
		missing = append(missing, "rule_key")
	}
	if strings.TrimSpace(row.ComponentLocation) == "" {
		missing = append(missing, "component_location")
	}
	if len(missing) > 0 {
		row.Valid = false
		row.Error = "missing required fields: " + strings.Join(missing, ", ")
		return
	}

	if row.Title == "" {
		row.Title = row.RuleKey
	}
	if row.LocatorRedacted == "" || row.LocatorRedacted == "unknown-locator" {
		row.LocatorRedacted = row.AssetExternalKey
	}
	row.LocationHash = ComputeLocationHash(row.SystemCode, row.AssetExternalKey, row.RuleNamespace, row.RuleKey, row.ComponentLocation)
	row.SourceFindingKey = ComputeSourceFindingKey(source, row.RowNo, row.SourceFindingKey, row.AssetExternalKey, row.RuleKey, row.ComponentLocation)
	row.Valid = true
}

func parseCSV(source, defaultSystemCode string, payload []byte, maxRows int) (*ParseResult, error) {
	r := csv.NewReader(bytes.NewReader(payload))
	r.FieldsPerRecord = -1
	r.LazyQuotes = true

	header, err := r.Read()
	if err != nil {
		return nil, model.NewError(422, "invalid_csv", "failed to read CSV header: "+err.Error())
	}
	colIdx := make(map[string]int, len(header))
	for i, h := range header {
		key := strings.ToLower(strings.TrimSpace(strings.TrimPrefix(h, "\uFEFF")))
		colIdx[key] = i
	}
	get := func(rec []string, keys ...string) string {
		for _, k := range keys {
			if idx, ok := colIdx[k]; ok && idx < len(rec) {
				if v := strings.TrimSpace(rec[idx]); v != "" {
					return v
				}
			}
		}
		return ""
	}

	res := &ParseResult{Warnings: []string{}}
	rowNo := 1
	for {
		rec, err := r.Read()
		if err == io.EOF {
			break
		}
		rowNo++
		if res.TotalRows >= maxRows {
			res.Warnings = append(res.Warnings, fmt.Sprintf("truncated at max %d rows", maxRows))
			break
		}
		res.TotalRows++
		if err != nil {
			res.ErrorRows++
			res.Rows = append(res.Rows, model.ImportPreviewRow{
				RowNo: rowNo,
				Valid: false,
				Error: "malformed CSV row: " + err.Error(),
			})
			continue
		}

		cvssScaled := ParseCVSSScoreScaled(get(rec, "cvss_score", "cvss", "score"))
		row := model.ImportPreviewRow{
			RowNo:             rowNo,
			SystemCode:        get(rec, "system_code", "system"),
			AssetExternalKey:  get(rec, "asset_external_key", "asset_key", "asset", "host"),
			LocatorRedacted:   get(rec, "locator_redacted", "locator", "endpoint", "host"),
			RuleNamespace:     get(rec, "rule_namespace", "namespace", "scanner"),
			RuleKey:           get(rec, "rule_key", "rule_id", "rule", "vuln_id"),
			Title:             get(rec, "title", "name", "summary"),
			CVE:               get(rec, "cve", "cve_id"),
			CWE:               get(rec, "cwe", "cwe_id"),
			CVSSVersion:       get(rec, "cvss_version"),
			CVSSVector:        get(rec, "cvss_vector"),
			CVSSScoreScaled:   cvssScaled,
			ComponentLocation: get(rec, "component_location", "location", "component", "file_path"),
			SourceFindingKey:  get(rec, "source_finding_key", "finding_id", "external_id"),
			EvidenceRedacted:  get(rec, "evidence_redacted", "evidence", "message", "detail"),
			FixedVersion:      get(rec, "fixed_version", "fix_version"),
			RawSeverity:       get(rec, "severity", "raw_severity", "level"),
		}
		finalizeRow(&row, source, defaultSystemCode)
		if row.Valid {
			res.ValidRows++
		} else {
			res.ErrorRows++
		}
		res.RedactedCount += row.RedactedSecrets
		res.RemoteURLBlocked += row.BlockedURLs
		res.Rows = append(res.Rows, row)
	}
	if res.RedactedCount > 0 {
		res.Warnings = append(res.Warnings, fmt.Sprintf("redacted %d sensitive secret/token pattern(s)", res.RedactedCount))
	}
	if res.RemoteURLBlocked > 0 {
		res.Warnings = append(res.Warnings, fmt.Sprintf("neutralized %d remote URL reference(s) without fetching", res.RemoteURLBlocked))
	}
	return res, nil
}

type jsonFinding struct {
	SystemCode        string `json:"system_code"`
	AssetExternalKey  string `json:"asset_external_key"`
	AssetKey          string `json:"asset_key"`
	LocatorRedacted   string `json:"locator_redacted"`
	Locator           string `json:"locator"`
	RuleNamespace     string `json:"rule_namespace"`
	RuleKey           string `json:"rule_key"`
	RuleID            string `json:"rule_id"`
	Title             string `json:"title"`
	CVE               string `json:"cve"`
	CWE               string `json:"cwe"`
	CVSSVersion       string `json:"cvss_version"`
	CVSSVector        string `json:"cvss_vector"`
	CVSSScore         any    `json:"cvss_score"`
	ComponentLocation string `json:"component_location"`
	Location          string `json:"location"`
	SourceFindingKey  string `json:"source_finding_key"`
	FindingID         string `json:"finding_id"`
	Evidence          string `json:"evidence"`
	EvidenceRedacted  string `json:"evidence_redacted"`
	Message           string `json:"message"`
	FixedVersion      string `json:"fixed_version"`
	Severity          string `json:"severity"`
	HelpURI           string `json:"help_uri"`
	RawToken          string `json:"token"`
	RawSecret         string `json:"secret"`
}

func firstNonEmpty(vals ...string) string {
	for _, v := range vals {
		if t := strings.TrimSpace(v); t != "" {
			return t
		}
	}
	return ""
}

func parseJSON(source, defaultSystemCode string, payload []byte, maxRows int) (*ParseResult, error) {
	if err := CheckJSONDepth(payload, MaxJSONDepth); err != nil {
		return nil, model.NewError(422, "json_depth_or_syntax_error", err.Error())
	}

	var rawItems []json.RawMessage
	if payload[0] == '[' {
		if err := json.Unmarshal(payload, &rawItems); err != nil {
			return nil, model.NewError(422, "invalid_json", "failed to decode JSON array: "+err.Error())
		}
	} else {
		var wrapper struct {
			Findings []json.RawMessage `json:"findings"`
			Items    []json.RawMessage `json:"items"`
			Results  []json.RawMessage `json:"results"`
		}
		if err := json.Unmarshal(payload, &wrapper); err != nil {
			return nil, model.NewError(422, "invalid_json", "failed to decode JSON object: "+err.Error())
		}
		switch {
		case len(wrapper.Findings) > 0:
			rawItems = wrapper.Findings
		case len(wrapper.Items) > 0:
			rawItems = wrapper.Items
		case len(wrapper.Results) > 0:
			rawItems = wrapper.Results
		}
	}

	res := &ParseResult{Warnings: []string{}}
	for idx, rawItem := range rawItems {
		if res.TotalRows >= maxRows {
			res.Warnings = append(res.Warnings, fmt.Sprintf("truncated at max %d rows", maxRows))
			break
		}
		res.TotalRows++
		rowNo := idx + 1
		var f jsonFinding
		if err := json.Unmarshal(rawItem, &f); err != nil {
			res.ErrorRows++
			res.Rows = append(res.Rows, model.ImportPreviewRow{
				RowNo: rowNo,
				Valid: false,
				Error: "invalid finding object: " + err.Error(),
			})
			continue
		}

		scoreStr := ""
		switch v := f.CVSSScore.(type) {
		case float64:
			scoreStr = strconv.FormatFloat(v, 'f', 1, 64)
		case string:
			scoreStr = v
		}
		evidence := firstNonEmpty(f.EvidenceRedacted, f.Evidence, f.Message)
		extraBlocked := 0
		extraRedacted := 0
		if f.HelpURI != "" {
			_, s, u := RedactSensitive(f.HelpURI)
			extraRedacted += s
			extraBlocked += u
		}
		if f.RawToken != "" || f.RawSecret != "" {
			// Explicitly count and discard top-level secret fields so they never persist
			extraRedacted++
		}

		row := model.ImportPreviewRow{
			RowNo:             rowNo,
			SystemCode:        strings.TrimSpace(f.SystemCode),
			AssetExternalKey:  firstNonEmpty(f.AssetExternalKey, f.AssetKey),
			LocatorRedacted:   firstNonEmpty(f.LocatorRedacted, f.Locator, f.AssetExternalKey, f.AssetKey),
			RuleNamespace:     strings.TrimSpace(f.RuleNamespace),
			RuleKey:           firstNonEmpty(f.RuleKey, f.RuleID),
			Title:             strings.TrimSpace(f.Title),
			CVE:               strings.TrimSpace(f.CVE),
			CWE:               strings.TrimSpace(f.CWE),
			CVSSVersion:       strings.TrimSpace(f.CVSSVersion),
			CVSSVector:        strings.TrimSpace(f.CVSSVector),
			CVSSScoreScaled:   ParseCVSSScoreScaled(scoreStr),
			ComponentLocation: firstNonEmpty(f.ComponentLocation, f.Location),
			SourceFindingKey:  firstNonEmpty(f.SourceFindingKey, f.FindingID),
			EvidenceRedacted:  evidence,
			FixedVersion:      strings.TrimSpace(f.FixedVersion),
			RawSeverity:       strings.TrimSpace(f.Severity),
			RedactedSecrets:   extraRedacted,
			BlockedURLs:       extraBlocked,
		}
		finalizeRow(&row, source, defaultSystemCode)
		if row.Valid {
			res.ValidRows++
		} else {
			res.ErrorRows++
		}
		res.RedactedCount += row.RedactedSecrets
		res.RemoteURLBlocked += row.BlockedURLs
		res.Rows = append(res.Rows, row)
	}
	if res.RedactedCount > 0 {
		res.Warnings = append(res.Warnings, fmt.Sprintf("redacted %d sensitive secret/token pattern(s)", res.RedactedCount))
	}
	if res.RemoteURLBlocked > 0 {
		res.Warnings = append(res.Warnings, fmt.Sprintf("neutralized %d remote URL reference(s) without fetching", res.RemoteURLBlocked))
	}
	return res, nil
}

// SARIF 2.1.0 subset structures (strictly defensive static analysis subset; never fetches helpUri or external artifacts)
type sarifLog struct {
	Version string     `json:"version"`
	Runs    []sarifRun `json:"runs"`
}

type sarifRun struct {
	Tool struct {
		Driver struct {
			Name  string      `json:"name"`
			Rules []sarifRule `json:"rules"`
		} `json:"driver"`
	} `json:"tool"`
	Properties map[string]any `json:"properties"`
	Results    []sarifResult  `json:"results"`
}

type sarifRule struct {
	ID               string `json:"id"`
	Name             string `json:"name"`
	HelpURI          string `json:"helpUri"`
	ShortDescription struct {
		Text string `json:"text"`
	} `json:"shortDescription"`
	Properties map[string]any `json:"properties"`
}

type sarifResult struct {
	RuleID              string            `json:"ruleId"`
	Level               string            `json:"level"`
	Message             struct{ Text string `json:"text"` } `json:"message"`
	PartialFingerprints map[string]string `json:"partialFingerprints"`
	Properties          map[string]any    `json:"properties"`
	Locations           []struct {
		PhysicalLocation struct {
			ArtifactLocation struct {
				URI string `json:"uri"`
			} `json:"artifactLocation"`
			Region struct {
				StartLine int `json:"startLine"`
			} `json:"region"`
		} `json:"physicalLocation"`
	} `json:"locations"`
}

func propString(m map[string]any, key string) string {
	if m == nil {
		return ""
	}
	v, ok := m[key]
	if !ok || v == nil {
		return ""
	}
	switch t := v.(type) {
	case string:
		return strings.TrimSpace(t)
	case float64:
		return strconv.FormatFloat(t, 'f', -1, 64)
	default:
		return strings.TrimSpace(fmt.Sprintf("%v", t))
	}
}

func parseSARIF(source, defaultSystemCode string, payload []byte, maxRows int) (*ParseResult, error) {
	if err := CheckJSONDepth(payload, MaxJSONDepth); err != nil {
		return nil, model.NewError(422, "sarif_depth_or_syntax_error", err.Error())
	}

	var doc sarifLog
	if err := json.Unmarshal(payload, &doc); err != nil {
		return nil, model.NewError(422, "invalid_sarif", "failed to decode SARIF 2.1.0 payload: "+err.Error())
	}
	if doc.Version != "" && !strings.HasPrefix(doc.Version, "2.1") {
		return nil, model.NewError(422, "unsupported_sarif_version", "only SARIF 2.1.0 subset is supported")
	}

	res := &ParseResult{Warnings: []string{}}
	rowNo := 0
	for _, run := range doc.Runs {
		driverName := firstNonEmpty(run.Tool.Driver.Name, source, "sarif")
		runSystem := firstNonEmpty(propString(run.Properties, "system_code"), defaultSystemCode)
		runAsset := propString(run.Properties, "asset_external_key")

		ruleMap := make(map[string]sarifRule, len(run.Tool.Driver.Rules))
		for _, rl := range run.Tool.Driver.Rules {
			ruleMap[rl.ID] = rl
			if rl.HelpURI != "" {
				_, sec, urls := RedactSensitive(rl.HelpURI)
				res.RedactedCount += sec
				res.RemoteURLBlocked += urls
			}
		}

		for _, r := range run.Results {
			if res.TotalRows >= maxRows {
				res.Warnings = append(res.Warnings, fmt.Sprintf("truncated at max %d rows", maxRows))
				break
			}
			rowNo++
			res.TotalRows++

			rl := ruleMap[r.RuleID]
			loc := ""
			if len(r.Locations) > 0 {
				uri := strings.TrimSpace(r.Locations[0].PhysicalLocation.ArtifactLocation.URI)
				line := r.Locations[0].PhysicalLocation.Region.StartLine
				if uri != "" {
					if line > 0 {
						loc = fmt.Sprintf("%s:%d", uri, line)
					} else {
						loc = uri
					}
				}
			}
			if loc == "" {
				loc = propString(r.Properties, "component_location")
			}
			assetKey := firstNonEmpty(
				propString(r.Properties, "asset_external_key"),
				propString(r.Properties, "asset_key"),
				runAsset,
			)
			sysCode := firstNonEmpty(propString(r.Properties, "system_code"), runSystem)
			title := firstNonEmpty(rl.ShortDescription.Text, rl.Name, r.RuleID)
			cve := firstNonEmpty(propString(r.Properties, "cve"), propString(rl.Properties, "cve"))
			cwe := firstNonEmpty(propString(r.Properties, "cwe"), propString(rl.Properties, "cwe"))
			cvssScore := firstNonEmpty(propString(r.Properties, "cvss_score"), propString(rl.Properties, "security-severity"))
			cvssVector := firstNonEmpty(propString(r.Properties, "cvss_vector"), propString(rl.Properties, "cvss_vector"))
			fixedVer := propString(r.Properties, "fixed_version")

			sfk := ""
			if len(r.PartialFingerprints) > 0 {
				if v := r.PartialFingerprints["primaryLocationLineHash"]; v != "" {
					sfk = v
				} else {
					for _, v := range r.PartialFingerprints {
						if v != "" {
							sfk = v
							break
						}
					}
				}
			}
			if sfk == "" {
				sfk = propString(r.Properties, "source_finding_key")
			}

			extraSec := 0
			if propString(r.Properties, "token") != "" || propString(r.Properties, "secret") != "" {
				extraSec++
			}

			row := model.ImportPreviewRow{
				RowNo:             rowNo,
				SystemCode:        sysCode,
				AssetExternalKey:  assetKey,
				LocatorRedacted:   firstNonEmpty(propString(r.Properties, "locator_redacted"), assetKey),
				RuleNamespace:     firstNonEmpty(propString(r.Properties, "rule_namespace"), driverName),
				RuleKey:           strings.TrimSpace(r.RuleID),
				Title:             title,
				CVE:               cve,
				CWE:               cwe,
				CVSSVersion:       firstNonEmpty(propString(r.Properties, "cvss_version"), "3.1"),
				CVSSVector:        cvssVector,
				CVSSScoreScaled:   ParseCVSSScoreScaled(cvssScore),
				ComponentLocation: loc,
				SourceFindingKey:  sfk,
				EvidenceRedacted:  strings.TrimSpace(r.Message.Text),
				FixedVersion:      fixedVer,
				RawSeverity:       firstNonEmpty(propString(r.Properties, "severity"), r.Level),
				RedactedSecrets:   extraSec,
			}
			finalizeRow(&row, driverName, defaultSystemCode)
			if row.Valid {
				res.ValidRows++
			} else {
				res.ErrorRows++
			}
			res.RedactedCount += row.RedactedSecrets
			res.RemoteURLBlocked += row.BlockedURLs
			res.Rows = append(res.Rows, row)
		}
	}

	if res.RedactedCount > 0 {
		res.Warnings = append(res.Warnings, fmt.Sprintf("redacted %d sensitive secret/token pattern(s)", res.RedactedCount))
	}
	if res.RemoteURLBlocked > 0 {
		res.Warnings = append(res.Warnings, fmt.Sprintf("neutralized %d remote URL reference(s) without fetching", res.RemoteURLBlocked))
	}
	return res, nil
}
