package importer

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"sort"
	"strconv"
	"strings"

	"dootask-api-lab/internal/redact"
	"go.yaml.in/yaml/v3"
)

var (
	ErrRemoteRefForbidden = errors.New("remote $ref is strictly forbidden (local #/ references only)")
	ErrInvalidSpec        = errors.New("invalid specification document")
)

type ImportedExample struct {
	Name        string            `json:"name"`
	StatusCode  int               `json:"statusCode"`
	ContentType string            `json:"contentType"`
	Headers     []redact.KeyValue `json:"headers"`
	Body        string            `json:"body"`
}

type ImportedRequest struct {
	FolderName  string            `json:"folderName"`
	Name        string            `json:"name"`
	Description string            `json:"description"`
	Method      string            `json:"method"`
	Path        string            `json:"path"`
	Query       []redact.KeyValue `json:"query"`
	Headers     []redact.KeyValue `json:"headers"`
	BodyType    string            `json:"bodyType"` // none | json | form | text
	BodyContent string            `json:"bodyContent"`
	AuthType    string            `json:"authType"` // none | bearer | api_key | basic
	AuthConfig  map[string]string `json:"authConfig"`
	Examples    []ImportedExample `json:"examples"`
}

type SkippedScript struct {
	ItemName  string `json:"itemName"`
	Event     string `json:"event"` // prerequest | test
	LineCount int    `json:"lineCount"`
	Reason    string `json:"reason"`
}

type UnsupportedItem struct {
	Location    string `json:"location"`
	Feature     string `json:"feature"`
	Description string `json:"description"`
	RawPreserved string `json:"rawPreserved,omitempty"`
}

type ConflictItem struct {
	Method            string   `json:"method"`
	Path              string   `json:"path"`
	Action            string   `json:"action"` // create | update
	ExistingRequestID string   `json:"existingRequestId,omitempty"`
	ExistingName      string   `json:"existingName,omitempty"`
	IncomingName      string   `json:"incomingName"`
	ChangedFields     []string `json:"changedFields"`
}

type ExistingSummary struct {
	ID          string
	Name        string
	Method      string
	Path        string
	Description string
	BodyContent string
	AuthType    string
}

type ParseResult struct {
	Format           string            `json:"format"`
	SpecVersion      string            `json:"specVersion"`
	Title            string            `json:"title"`
	Description      string            `json:"description"`
	Requests         []ImportedRequest `json:"requests"`
	SkippedScripts   []SkippedScript   `json:"skippedScripts"`
	UnsupportedItems []UnsupportedItem `json:"unsupportedItems"`
	RedactedFields   []string          `json:"redactedFields"`
	Conflicts        []ConflictItem    `json:"conflicts"`
	CreateCount      int               `json:"createCount"`
	UpdateCount      int               `json:"updateCount"`
}

// Parse inspects and parses either an OpenAPI 3.0/3.1 (JSON/YAML) or Postman Collection v2.1 document.
func Parse(format, rawContent string, existing []ExistingSummary) (*ParseResult, error) {
	trimmed := strings.TrimSpace(rawContent)
	if trimmed == "" {
		return nil, fmt.Errorf("%w: empty content", ErrInvalidSpec)
	}
	if len(trimmed) > 8*1024*1024 {
		return nil, fmt.Errorf("%w: specification exceeds 8 MB limit", ErrInvalidSpec)
	}

	var res *ParseResult
	var err error
	switch strings.ToLower(strings.TrimSpace(format)) {
	case "openapi", "openapi3", "swagger":
		res, err = parseOpenAPI(trimmed)
	case "postman", "postman_v21":
		res, err = parsePostman(trimmed)
	default:
		// Auto-detect if format not explicitly set
		if strings.Contains(trimmed, `"info"`) && strings.Contains(trimmed, `"item"`) && !strings.Contains(trimmed, `"openapi"`) {
			res, err = parsePostman(trimmed)
		} else {
			res, err = parseOpenAPI(trimmed)
		}
	}
	if err != nil {
		return nil, err
	}

	computeConflicts(res, existing)
	return res, nil
}

func computeConflicts(res *ParseResult, existing []ExistingSummary) {
	byKey := make(map[string]ExistingSummary, len(existing))
	for _, ex := range existing {
		k := strings.ToUpper(strings.TrimSpace(ex.Method)) + " " + normalizeImportPath(ex.Path)
		byKey[k] = ex
	}

	res.Conflicts = make([]ConflictItem, 0, len(res.Requests))
	res.CreateCount = 0
	res.UpdateCount = 0
	for _, req := range res.Requests {
		k := strings.ToUpper(req.Method) + " " + normalizeImportPath(req.Path)
		if ex, ok := byKey[k]; ok {
			changes := make([]string, 0)
			if ex.Name != req.Name {
				changes = append(changes, "name")
			}
			if strings.TrimSpace(ex.Description) != strings.TrimSpace(req.Description) {
				changes = append(changes, "description")
			}
			if strings.TrimSpace(ex.BodyContent) != strings.TrimSpace(req.BodyContent) {
				changes = append(changes, "body")
			}
			if ex.AuthType != req.AuthType {
				changes = append(changes, "authType")
			}
			if len(changes) == 0 {
				changes = append(changes, "parameters/examples")
			}
			res.Conflicts = append(res.Conflicts, ConflictItem{
				Method:            req.Method,
				Path:              req.Path,
				Action:            "update",
				ExistingRequestID: ex.ID,
				ExistingName:      ex.Name,
				IncomingName:      req.Name,
				ChangedFields:     changes,
			})
			res.UpdateCount++
		} else {
			res.Conflicts = append(res.Conflicts, ConflictItem{
				Method:        req.Method,
				Path:          req.Path,
				Action:        "create",
				IncomingName:  req.Name,
				ChangedFields: make([]string, 0),
			})
			res.CreateCount++
		}
	}
}

// --- OpenAPI 3.0 / 3.1 (JSON or YAML) ---

func parseOpenAPI(raw string) (*ParseResult, error) {
	var doc map[string]any
	if err := yaml.Unmarshal([]byte(raw), &doc); err != nil {
		return nil, fmt.Errorf("%w: YAML/JSON parse failed: %v", ErrInvalidSpec, err)
	}
	if doc == nil {
		return nil, fmt.Errorf("%w: document must be an object", ErrInvalidSpec)
	}

	version := asString(doc["openapi"])
	if !strings.HasPrefix(version, "3.") {
		return nil, fmt.Errorf("%w: expected openapi 3.0.x or 3.1.x, got %q", ErrInvalidSpec, version)
	}

	// FIRST PASS: Strict anti-SSRF scan across the entire document for any non-local $ref.
	if badRef := findForbiddenRef(doc); badRef != "" {
		return nil, fmt.Errorf("%w: %s", ErrRemoteRefForbidden, badRef)
	}

	res := &ParseResult{
		Format:           "openapi",
		SpecVersion:      version,
		Requests:         make([]ImportedRequest, 0),
		SkippedScripts:   make([]SkippedScript, 0),
		UnsupportedItems: make([]UnsupportedItem, 0),
		RedactedFields:   make([]string, 0),
		Conflicts:        make([]ConflictItem, 0),
	}

	if info := asMap(doc["info"]); info != nil {
		res.Title = asString(info["title"])
		res.Description = asString(info["description"])
	}
	if res.Title == "" {
		res.Title = "Imported OpenAPI Collection"
	}

	// Detect OpenAPI 3.1 / advanced features and preserve raw structure
	if wh, ok := doc["webhooks"]; ok && wh != nil {
		b, _ := json.Marshal(wh)
		res.UnsupportedItems = append(res.UnsupportedItems, UnsupportedItem{
			Location:     "$.webhooks",
			Feature:      "openapi_3_1_webhooks",
			Description:  "OpenAPI 3.1 top-level webhooks are preserved as raw metadata and not imported as callable requests.",
			RawPreserved: truncateRaw(string(b), 500),
		})
	}
	if dialect := asString(doc["jsonSchemaDialect"]); dialect != "" {
		res.UnsupportedItems = append(res.UnsupportedItems, UnsupportedItem{
			Location:     "$.jsonSchemaDialect",
			Feature:      "openapi_3_1_jsonSchemaDialect",
			Description:  "Custom JSON Schema dialect is preserved for reference only.",
			RawPreserved: dialect,
		})
	}

	// Collect unsupported JSON Schema 3.1 keywords in components.schemas
	collectUnsupportedSchemaFeatures(doc, "$", &res.UnsupportedItems)

	// Extract security schemes to map default authType declarations (never secret values)
	secSchemes := make(map[string]map[string]any)
	if comps := asMap(doc["components"]); comps != nil {
		if ss := asMap(comps["securitySchemes"]); ss != nil {
			for k, v := range ss {
				if m := asMap(v); m != nil {
					secSchemes[k] = m
				}
			}
		}
	}
	rootSecurity := asSlice(doc["security"])

	pathsMap := asMap(doc["paths"])
	if len(pathsMap) == 0 {
		return res, nil
	}

	pathKeys := make([]string, 0, len(pathsMap))
	for p := range pathsMap {
		pathKeys = append(pathKeys, p)
	}
	sort.Strings(pathKeys)

	httpMethods := []string{"get", "post", "put", "patch", "delete", "head", "options"}
	redactedAll := make(map[string]struct{})

	for _, rawPath := range pathKeys {
		pathItemObj, err := resolveLocalRef(doc, pathsMap[rawPath], 0)
		if err != nil {
			return nil, err
		}
		pathItem := asMap(pathItemObj)
		if pathItem == nil {
			continue
		}
		pathParams := asSlice(pathItem["parameters"])

		for _, m := range httpMethods {
			opRaw, exists := pathItem[m]
			if !exists || opRaw == nil {
				continue
			}
			opObj, err := resolveLocalRef(doc, opRaw, 0)
			if err != nil {
				return nil, err
			}
			op := asMap(opObj)
			if op == nil {
				continue
			}

			method := strings.ToUpper(m)
			normPath := normalizeImportPath(rawPath)
			name := asString(op["summary"])
			if name == "" {
				name = asString(op["operationId"])
			}
			if name == "" {
				name = method + " " + normPath
			}
			folderName := ""
			if tags := asSlice(op["tags"]); len(tags) > 0 {
				folderName = asString(tags[0])
			}

			queryItems := make([]redact.KeyValue, 0)
			headerItems := make([]redact.KeyValue, 0)
			combinedParams := append(append([]any{}, pathParams...), asSlice(op["parameters"])...)
			for _, pr := range combinedParams {
				pObj, err := resolveLocalRef(doc, pr, 0)
				if err != nil {
					return nil, err
				}
				pm := asMap(pObj)
				if pm == nil {
					continue
				}
				pName := asString(pm["name"])
				pIn := strings.ToLower(asString(pm["in"]))
				pVal := extractParamExample(doc, pm)
				pDesc := asString(pm["description"])
				if pName == "" {
					continue
				}
				switch pIn {
				case "query":
					queryItems = append(queryItems, redact.KeyValue{
						Key: pName, Value: pVal, Enabled: true, Description: pDesc,
					})
				case "header":
					headerItems = append(headerItems, redact.KeyValue{
						Key: pName, Value: pVal, Enabled: true, Description: pDesc,
					})
				}
			}

			// Request body
			bodyType := "none"
			bodyContent := ""
			if rbRaw, ok := op["requestBody"]; ok && rbRaw != nil {
				rbObj, err := resolveLocalRef(doc, rbRaw, 0)
				if err != nil {
					return nil, err
				}
				if rbm := asMap(rbObj); rbm != nil {
					if content := asMap(rbm["content"]); content != nil {
						if jsonMedia := asMap(content["application/json"]); jsonMedia != nil {
							bodyType = "json"
							bodyContent = extractMediaExample(doc, jsonMedia)
						} else if formMedia := asMap(content["application/x-www-form-urlencoded"]); formMedia != nil {
							bodyType = "form"
							bodyContent = extractMediaExample(doc, formMedia)
						} else {
							for mt, mv := range content {
								if mm := asMap(mv); mm != nil {
									if strings.Contains(mt, "json") {
										bodyType = "json"
									} else {
										bodyType = "text"
									}
									bodyContent = extractMediaExample(doc, mm)
									break
								}
							}
						}
					}
				}
			}

			// Auth type declaration (no secret values!)
			opSec := asSlice(op["security"])
			if opSec == nil {
				opSec = rootSecurity
			}
			authType, authCfg := mapOpenAPIAuth(opSec, secSchemes)

			// Scrub request headers, query, and body
			cleanHeaders, rh := redact.ScrubHeadersForRequestTemplate(headerItems)
			cleanQuery, rq := redact.ScrubKeyValues(queryItems, "query.")
			cleanBody, rb := redact.ScrubJSONOrText(bodyContent)
			for _, k := range append(append(rh, rq...), rb...) {
				redactedAll[k] = struct{}{}
			}

			// Responses -> Examples
			examples := make([]ImportedExample, 0)
			if respMap := asMap(op["responses"]); respMap != nil {
				codes := make([]string, 0, len(respMap))
				for code := range respMap {
					codes = append(codes, code)
				}
				sort.Strings(codes)
				for _, codeStr := range codes {
					statusCode, err := strconv.Atoi(codeStr)
					if err != nil {
						if codeStr == "default" {
							statusCode = 200
						} else {
							continue
						}
					}
					rObj, err := resolveLocalRef(doc, respMap[codeStr], 0)
					if err != nil {
						return nil, err
					}
					rm := asMap(rObj)
					if rm == nil {
						continue
					}
					exBody := ""
					exCT := "application/json"
					if content := asMap(rm["content"]); content != nil {
						if jm := asMap(content["application/json"]); jm != nil {
							exBody = extractMediaExample(doc, jm)
							exCT = "application/json"
						} else {
							for ct, cv := range content {
								if cm := asMap(cv); cm != nil {
									exCT = ct
									exBody = extractMediaExample(doc, cm)
									break
								}
							}
						}
					}
					scrubExBody, re := redact.ScrubJSONOrText(exBody)
					for _, k := range re {
						redactedAll[k] = struct{}{}
					}
					exName := asString(rm["description"])
					if exName == "" {
						exName = fmt.Sprintf("HTTP %d Example", statusCode)
					}
					examples = append(examples, ImportedExample{
						Name:        exName,
						StatusCode:  statusCode,
						ContentType: exCT,
						Headers:     []redact.KeyValue{{Key: "Content-Type", Value: exCT, Enabled: true}},
						Body:        scrubExBody,
					})
				}
			}

			res.Requests = append(res.Requests, ImportedRequest{
				FolderName:  folderName,
				Name:        name,
				Description: asString(op["description"]),
				Method:      method,
				Path:        normPath,
				Query:       cleanQuery,
				Headers:     cleanHeaders,
				BodyType:    bodyType,
				BodyContent: cleanBody,
				AuthType:    authType,
				AuthConfig:  authCfg,
				Examples:    examples,
			})
		}
	}

	for k := range redactedAll {
		res.RedactedFields = append(res.RedactedFields, k)
	}
	sort.Strings(res.RedactedFields)
	return res, nil
}

func findForbiddenRef(v any) string {
	switch cur := v.(type) {
	case map[string]any:
		if refVal, ok := cur["$ref"]; ok {
			if s, ok := refVal.(string); ok {
				trimmed := strings.TrimSpace(s)
				if trimmed != "" && !strings.HasPrefix(trimmed, "#/") {
					return trimmed
				}
			}
		}
		for _, child := range cur {
			if bad := findForbiddenRef(child); bad != "" {
				return bad
			}
		}
	case []any:
		for _, item := range cur {
			if bad := findForbiddenRef(item); bad != "" {
				return bad
			}
		}
	}
	return ""
}

func resolveLocalRef(root map[string]any, node any, depth int) (any, error) {
	if depth > 16 {
		return node, nil
	}
	m := asMap(node)
	if m == nil {
		return node, nil
	}
	refStr := strings.TrimSpace(asString(m["$ref"]))
	if refStr == "" {
		return node, nil
	}
	if !strings.HasPrefix(refStr, "#/") {
		return nil, fmt.Errorf("%w: %s", ErrRemoteRefForbidden, refStr)
	}
	pointer := strings.TrimPrefix(refStr, "#/")
	parts := strings.Split(pointer, "/")
	var cur any = root
	for _, rawPart := range parts {
		part := strings.ReplaceAll(strings.ReplaceAll(rawPart, "~1", "/"), "~0", "~")
		cm := asMap(cur)
		if cm == nil {
			return nil, fmt.Errorf("%w: broken local $ref %s", ErrInvalidSpec, refStr)
		}
		next, ok := cm[part]
		if !ok {
			return nil, fmt.Errorf("%w: unresolved local $ref %s", ErrInvalidSpec, refStr)
		}
		cur = next
	}
	return resolveLocalRef(root, cur, depth+1)
}

func collectUnsupportedSchemaFeatures(node any, path string, out *[]UnsupportedItem) {
	if len(*out) >= 25 {
		return
	}
	switch cur := node.(type) {
	case map[string]any:
		for _, kw := range []string{"$dynamicRef", "$dynamicAnchor", "patternProperties", "unevaluatedProperties", "prefixItems"} {
			if val, ok := cur[kw]; ok {
				b, _ := json.Marshal(val)
				*out = append(*out, UnsupportedItem{
					Location:     path + "." + kw,
					Feature:      "json_schema_3_1_" + kw,
					Description:  fmt.Sprintf("JSON Schema / OpenAPI 3.1 keyword %q is preserved in raw report.", kw),
					RawPreserved: truncateRaw(string(b), 300),
				})
			}
		}
		// OpenAPI 3.1 type array (e.g. ["string", "null"])
		if tArr, ok := cur["type"].([]any); ok && len(tArr) > 1 {
			b, _ := json.Marshal(tArr)
			*out = append(*out, UnsupportedItem{
				Location:     path + ".type",
				Feature:      "openapi_3_1_type_array",
				Description:  "OpenAPI 3.1 multi-type array preserved; primary non-null type used for sample generation.",
				RawPreserved: string(b),
			})
		}
		for k, v := range cur {
			if k == "webhooks" {
				continue
			}
			collectUnsupportedSchemaFeatures(v, path+"."+k, out)
		}
	case []any:
		for i, item := range cur {
			collectUnsupportedSchemaFeatures(item, fmt.Sprintf("%s[%d]", path, i), out)
		}
	}
}

func extractParamExample(root map[string]any, pm map[string]any) string {
	if ex, ok := pm["example"]; ok && ex != nil {
		return fmt.Sprintf("%v", ex)
	}
	if scRaw, ok := pm["schema"]; ok && scRaw != nil {
		scObj, err := resolveLocalRef(root, scRaw, 0)
		if err == nil {
			if sm := asMap(scObj); sm != nil {
				if ex, ok := sm["example"]; ok && ex != nil {
					return fmt.Sprintf("%v", ex)
				}
				if def, ok := sm["default"]; ok && def != nil {
					return fmt.Sprintf("%v", def)
				}
				if enums := asSlice(sm["enum"]); len(enums) > 0 {
					return fmt.Sprintf("%v", enums[0])
				}
			}
		}
	}
	return ""
}

func extractMediaExample(root map[string]any, media map[string]any) string {
	if ex, ok := media["example"]; ok && ex != nil {
		return marshalPretty(ex)
	}
	if examples := asMap(media["examples"]); len(examples) > 0 {
		for _, ev := range examples {
			exObj, err := resolveLocalRef(root, ev, 0)
			if err == nil {
				if em := asMap(exObj); em != nil {
					if val, ok := em["value"]; ok && val != nil {
						return marshalPretty(val)
					}
				}
			}
		}
	}
	if scRaw, ok := media["schema"]; ok && scRaw != nil {
		sample := synthesizeSchemaExample(root, scRaw, 0)
		if sample != nil {
			return marshalPretty(sample)
		}
	}
	return ""
}

func synthesizeSchemaExample(root map[string]any, node any, depth int) any {
	if depth > 6 {
		return nil
	}
	resolved, err := resolveLocalRef(root, node, 0)
	if err != nil {
		return nil
	}
	sm := asMap(resolved)
	if sm == nil {
		return nil
	}
	if ex, ok := sm["example"]; ok && ex != nil {
		return ex
	}
	if exs := asSlice(sm["examples"]); len(exs) > 0 {
		return exs[0]
	}
	if def, ok := sm["default"]; ok && def != nil {
		return def
	}
	if enums := asSlice(sm["enum"]); len(enums) > 0 {
		return enums[0]
	}

	t := primarySchemaType(sm["type"])
	if t == "" && sm["properties"] != nil {
		t = "object"
	}
	switch t {
	case "object":
		props := asMap(sm["properties"])
		obj := make(map[string]any, len(props))
		for k, pv := range props {
			obj[k] = synthesizeSchemaExample(root, pv, depth+1)
		}
		return obj
	case "array":
		if items, ok := sm["items"]; ok {
			return []any{synthesizeSchemaExample(root, items, depth+1)}
		}
		return []any{}
	case "integer":
		return 0
	case "number":
		return 0.0
	case "boolean":
		return true
	case "string":
		format := asString(sm["format"])
		switch format {
		case "date-time":
			return "2026-01-01T00:00:00Z"
		case "date":
			return "2026-01-01"
		case "email":
			return "demo@example.internal"
		case "uuid":
			return "00000000-0000-0000-0000-000000000000"
		default:
			return "string"
		}
	default:
		return nil
	}
}

func primarySchemaType(v any) string {
	if s, ok := v.(string); ok {
		return s
	}
	if arr, ok := v.([]any); ok {
		for _, item := range arr {
			if s, ok := item.(string); ok && s != "null" {
				return s
			}
		}
	}
	return ""
}

func mapOpenAPIAuth(opSec []any, schemes map[string]map[string]any) (string, map[string]string) {
	cfg := make(map[string]string)
	for _, entry := range opSec {
		m := asMap(entry)
		for schemeName := range m {
			sc := schemes[schemeName]
			if sc == nil {
				continue
			}
			t := strings.ToLower(asString(sc["type"]))
			switch t {
			case "http":
				sub := strings.ToLower(asString(sc["scheme"]))
				if sub == "bearer" {
					cfg["headerName"] = "Authorization"
					cfg["prefix"] = "Bearer"
					return "bearer", cfg
				}
				if sub == "basic" {
					cfg["headerName"] = "Authorization"
					cfg["prefix"] = "Basic"
					return "basic", cfg
				}
			case "apikey":
				cfg["headerName"] = asString(sc["name"])
				cfg["in"] = asString(sc["in"])
				if cfg["headerName"] == "" {
					cfg["headerName"] = "X-API-Key"
				}
				return "api_key", cfg
			}
		}
	}
	return "none", cfg
}

// --- Postman Collection v2.1 Subset Parser (ZERO Script Execution) ---

func parsePostman(raw string) (*ParseResult, error) {
	var doc map[string]any
	if err := json.Unmarshal([]byte(raw), &doc); err != nil {
		return nil, fmt.Errorf("%w: Postman JSON parse failed: %v", ErrInvalidSpec, err)
	}
	info := asMap(doc["info"])
	if info == nil {
		return nil, fmt.Errorf("%w: missing Postman collection info object", ErrInvalidSpec)
	}

	res := &ParseResult{
		Format:           "postman",
		SpecVersion:      "v2.1",
		Title:            asString(info["name"]),
		Description:      asString(info["description"]),
		Requests:         make([]ImportedRequest, 0),
		SkippedScripts:   make([]SkippedScript, 0),
		UnsupportedItems: make([]UnsupportedItem, 0),
		RedactedFields:   make([]string, 0),
		Conflicts:        make([]ConflictItem, 0),
	}
	if res.Title == "" {
		res.Title = "Imported Postman Collection"
	}

	// Collect collection-level skipped scripts (NEVER executed!)
	collectPostmanScripts(doc["event"], res.Title+" (collection)", &res.SkippedScripts)

	redactedAll := make(map[string]struct{})
	walkPostmanItems(asSlice(doc["item"]), "", res, redactedAll)

	for k := range redactedAll {
		res.RedactedFields = append(res.RedactedFields, k)
	}
	sort.Strings(res.RedactedFields)
	return res, nil
}

func walkPostmanItems(items []any, folderPrefix string, res *ParseResult, redactedAll map[string]struct{}) {
	for _, rawItem := range items {
		im := asMap(rawItem)
		if im == nil {
			continue
		}
		itemName := asString(im["name"])
		if itemName == "" {
			itemName = "Unnamed Item"
		}

		// Record any pre-request/test scripts without ever running them
		collectPostmanScripts(im["event"], itemName, &res.SkippedScripts)

		// Folder if it contains nested items and no request object
		if subItems := asSlice(im["item"]); subItems != nil && im["request"] == nil {
			nextFolder := itemName
			if folderPrefix != "" {
				nextFolder = folderPrefix + " / " + itemName
			}
			walkPostmanItems(subItems, nextFolder, res, redactedAll)
			continue
		}

		reqObj := asMap(im["request"])
		if reqObj == nil {
			continue
		}

		method := strings.ToUpper(asString(reqObj["method"]))
		if method == "" {
			method = "GET"
		}
		reqPath, queryItems := parsePostmanURL(reqObj["url"])

		// Headers
		headerItems := make([]redact.KeyValue, 0)
		for _, hRaw := range asSlice(reqObj["header"]) {
			hm := asMap(hRaw)
			if hm == nil {
				continue
			}
			key := asString(hm["key"])
			if key == "" {
				continue
			}
			disabled, _ := hm["disabled"].(bool)
			headerItems = append(headerItems, redact.KeyValue{
				Key:         key,
				Value:       asString(hm["value"]),
				Enabled:     !disabled,
				Description: asString(hm["description"]),
			})
		}

		// Body
		bodyType := "none"
		bodyContent := ""
		if bm := asMap(reqObj["body"]); bm != nil {
			mode := strings.ToLower(asString(bm["mode"]))
			switch mode {
			case "raw":
				bodyContent = asString(bm["raw"])
				bodyType = "text"
				if opts := asMap(bm["options"]); opts != nil {
					if rawOpt := asMap(opts["raw"]); rawOpt != nil && strings.EqualFold(asString(rawOpt["language"]), "json") {
						bodyType = "json"
					}
				}
				if bodyType == "text" && strings.HasPrefix(strings.TrimSpace(bodyContent), "{") {
					bodyType = "json"
				}
			case "urlencoded":
				bodyType = "form"
				pairs := make([]string, 0)
				for _, fRaw := range asSlice(bm["urlencoded"]) {
					if fm := asMap(fRaw); fm != nil {
						pairs = append(pairs, asString(fm["key"])+"="+asString(fm["value"]))
					}
				}
				bodyContent = strings.Join(pairs, "&")
			case "formdata":
				bodyType = "form"
				pairs := make([]string, 0)
				for _, fRaw := range asSlice(bm["formdata"]) {
					if fm := asMap(fRaw); fm != nil {
						pairs = append(pairs, asString(fm["key"])+"="+asString(fm["value"]))
					}
				}
				bodyContent = strings.Join(pairs, "&")
			}
		}

		// Auth type declaration ONLY (never import secret values!)
		authType, authCfg, authRedacted := parsePostmanAuth(reqObj["auth"])
		for _, k := range authRedacted {
			redactedAll[k] = struct{}{}
		}

		cleanHeaders, rh := redact.ScrubHeadersForRequestTemplate(headerItems)
		cleanQuery, rq := redact.ScrubKeyValues(queryItems, "query.")
		cleanBody, rb := redact.ScrubJSONOrText(bodyContent)
		for _, k := range append(append(rh, rq...), rb...) {
			redactedAll[k] = struct{}{}
		}

		// Saved Postman responses -> redacted examples
		examples := make([]ImportedExample, 0)
		for _, respRaw := range asSlice(im["response"]) {
			rm := asMap(respRaw)
			if rm == nil {
				continue
			}
			code := int(asFloat(rm["code"]))
			if code == 0 {
				code = 200
			}
			respBody, re := redact.ScrubJSONOrText(asString(rm["body"]))
			for _, k := range re {
				redactedAll[k] = struct{}{}
			}
			exHeaders := make([]redact.KeyValue, 0)
			for _, eh := range asSlice(rm["header"]) {
				if ehm := asMap(eh); ehm != nil {
					exHeaders = append(exHeaders, redact.KeyValue{
						Key: asString(ehm["key"]), Value: asString(ehm["value"]), Enabled: true,
					})
				}
			}
			scrubExHeaders, reh := redact.ScrubKeyValues(exHeaders, "example.header.")
			for _, k := range reh {
				redactedAll[k] = struct{}{}
			}
			exName := asString(rm["name"])
			if exName == "" {
				exName = fmt.Sprintf("Response %d", code)
			}
			examples = append(examples, ImportedExample{
				Name:        exName,
				StatusCode:  code,
				ContentType: "application/json",
				Headers:     scrubExHeaders,
				Body:        respBody,
			})
		}

		res.Requests = append(res.Requests, ImportedRequest{
			FolderName:  folderPrefix,
			Name:        itemName,
			Description: asString(reqObj["description"]),
			Method:      method,
			Path:        reqPath,
			Query:       cleanQuery,
			Headers:     cleanHeaders,
			BodyType:    bodyType,
			BodyContent: cleanBody,
			AuthType:    authType,
			AuthConfig:  authCfg,
			Examples:    examples,
		})
	}
}

func collectPostmanScripts(eventsRaw any, itemName string, out *[]SkippedScript) {
	for _, evRaw := range asSlice(eventsRaw) {
		em := asMap(evRaw)
		if em == nil {
			continue
		}
		listen := strings.ToLower(asString(em["listen"]))
		if listen == "" {
			listen = "script"
		}
		scriptMap := asMap(em["script"])
		if scriptMap == nil {
			continue
		}
		execLines := asSlice(scriptMap["exec"])
		nonEmpty := 0
		for _, line := range execLines {
			if strings.TrimSpace(asString(line)) != "" {
				nonEmpty++
			}
		}
		if nonEmpty == 0 {
			continue
		}
		*out = append(*out, SkippedScript{
			ItemName:  itemName,
			Event:     listen,
			LineCount: nonEmpty,
			Reason:    "Dynamic script execution is strictly disabled for security; script skipped.",
		})
	}
}

func parsePostmanURL(urlRaw any) (string, []redact.KeyValue) {
	queries := make([]redact.KeyValue, 0)
	if s, ok := urlRaw.(string); ok {
		return extractPathAndQueryFromString(s)
	}
	um := asMap(urlRaw)
	if um == nil {
		return "/", queries
	}
	pathSegs := make([]string, 0)
	for _, seg := range asSlice(um["path"]) {
		s := strings.TrimSpace(asString(seg))
		if s == "" {
			continue
		}
		// Convert Postman :id path variables to {id}
		if strings.HasPrefix(s, ":") && len(s) > 1 {
			s = "{" + s[1:] + "}"
		}
		pathSegs = append(pathSegs, s)
	}
	for _, qRaw := range asSlice(um["query"]) {
		if qm := asMap(qRaw); qm != nil {
			key := asString(qm["key"])
			if key == "" {
				continue
			}
			disabled, _ := qm["disabled"].(bool)
			queries = append(queries, redact.KeyValue{
				Key: key, Value: asString(qm["value"]), Enabled: !disabled, Description: asString(qm["description"]),
			})
		}
	}
	if len(pathSegs) > 0 {
		return "/" + strings.Join(pathSegs, "/"), queries
	}
	rawStr := asString(um["raw"])
	if rawStr != "" {
		p, parsedQ := extractPathAndQueryFromString(rawStr)
		if len(queries) == 0 {
			queries = parsedQ
		}
		return p, queries
	}
	return "/", queries
}

func extractPathAndQueryFromString(raw string) (string, []redact.KeyValue) {
	queries := make([]redact.KeyValue, 0)
	cleaned := strings.TrimSpace(raw)
	// Strip leading {{baseUrl}} or scheme://host
	if strings.HasPrefix(cleaned, "{{") {
		if idx := strings.Index(cleaned, "}}"); idx > 0 {
			cleaned = cleaned[idx+2:]
		}
	} else if strings.Contains(cleaned, "://") {
		if u, err := url.Parse(cleaned); err == nil {
			cleaned = u.Path
			if u.RawQuery != "" {
				cleaned += "?" + u.RawQuery
			}
		}
	}
	pathPart, qPart, _ := strings.Cut(cleaned, "?")
	if qPart != "" {
		if vals, err := url.ParseQuery(qPart); err == nil {
			for k, vs := range vals {
				for _, v := range vs {
					queries = append(queries, redact.KeyValue{Key: k, Value: v, Enabled: true})
				}
			}
		}
	}
	return normalizeImportPath(pathPart), queries
}

func parsePostmanAuth(authRaw any) (string, map[string]string, []string) {
	cfg := make(map[string]string)
	redacted := make([]string, 0)
	am := asMap(authRaw)
	if am == nil {
		return "none", cfg, redacted
	}
	t := strings.ToLower(asString(am["type"]))
	switch t {
	case "bearer":
		cfg["headerName"] = "Authorization"
		cfg["prefix"] = "Bearer"
		redacted = append(redacted, "auth.bearer.token")
		return "bearer", cfg, redacted
	case "apikey":
		cfg["headerName"] = "X-API-Key"
		cfg["in"] = "header"
		for _, kv := range asSlice(am["apikey"]) {
			if m := asMap(kv); m != nil {
				if asString(m["key"]) == "key" && asString(m["value"]) != "" {
					cfg["headerName"] = asString(m["value"])
				}
				if asString(m["key"]) == "value" && asString(m["value"]) != "" {
					redacted = append(redacted, "auth.apikey.value")
				}
			}
		}
		return "api_key", cfg, redacted
	case "basic":
		cfg["headerName"] = "Authorization"
		cfg["prefix"] = "Basic"
		redacted = append(redacted, "auth.basic.credentials")
		return "basic", cfg, redacted
	default:
		return "none", cfg, redacted
	}
}

func normalizeImportPath(p string) string {
	p = strings.TrimSpace(p)
	if p == "" {
		return "/"
	}
	if !strings.HasPrefix(p, "/") {
		p = "/" + p
	}
	return p
}

func asMap(v any) map[string]any {
	if m, ok := v.(map[string]any); ok {
		return m
	}
	return nil
}

func asSlice(v any) []any {
	if s, ok := v.([]any); ok {
		return s
	}
	return nil
}

func asString(v any) string {
	if s, ok := v.(string); ok {
		return s
	}
	return ""
}

func asFloat(v any) float64 {
	switch n := v.(type) {
	case float64:
		return n
	case int:
		return float64(n)
	default:
		return 0
	}
}

func marshalPretty(v any) string {
	if s, ok := v.(string); ok {
		return s
	}
	b, err := json.MarshalIndent(v, "", "  ")
	if err != nil {
		return ""
	}
	return string(b)
}

func truncateRaw(s string, maxLen int) string {
	if len(s) <= maxLen {
		return s
	}
	return s[:maxLen] + "..."
}
