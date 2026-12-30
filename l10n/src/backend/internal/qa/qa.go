package qa

import (
	"fmt"
	"regexp"
	"sort"
	"strings"
)

type RuleConfig struct {
	Printf            bool `json:"printf"`
	BracesICU         bool `json:"bracesIcu"`
	HTMLTags          bool `json:"htmlTags"`
	Quotes            bool `json:"quotes"`
	WhitespaceNewline bool `json:"whitespaceNewline"`
	RequiredPlurals   bool `json:"requiredPlurals"`
	Glossary          bool `json:"glossary"`
	MaxLength         bool `json:"maxLength"`
}

func DefaultRuleConfig() RuleConfig {
	return RuleConfig{
		Printf:            true,
		BracesICU:         true,
		HTMLTags:          true,
		Quotes:            true,
		WhitespaceNewline: true,
		RequiredPlurals:   true,
		Glossary:          true,
		MaxLength:         true,
	}
}

type GlossaryRule struct {
	Term           string
	Target         string
	DoNotTranslate bool
	Forbidden      bool
}

type CheckInput struct {
	Source         string
	PluralSource   string
	Target         string
	PluralTargets  map[string]string
	Locale         string
	MaxLength      int
	Rules          RuleConfig
	Glossary       []GlossaryRule
}

type Issue struct {
	Code     string `json:"code"`
	Severity string `json:"severity"` // "error" (hard blocker) | "warning" (waivable with reason)
	Message  string `json:"message"`
	Detail   string `json:"detail,omitempty"`
}

type Result struct {
	Issues       []Issue `json:"issues"`
	HardErrors   int     `json:"hardErrors"`
	SoftWarnings int     `json:"softWarnings"`
	Passed       bool    `json:"passed"`
}

var (
	// Matches printf placeholders: %s, %d, %1$s, %.2f, %+d, etc. (ignores %%)
	rePrintf = regexp.MustCompile(`%(?:(\d+)\$)?[-+# 0]*(?:\*|\d+)?(?:\.(?:\*|\d+))?[hlL]?[diuoxXfFeEgGaAcspv]`)
	// Matches HTML open/close/self-closing tags
	reHTMLTag = regexp.MustCompile(`<\s*(/?)\s*([a-zA-Z][a-zA-Z0-9]*)(?:\s[^<>]*?)?\s*(/?)\s*>`)
	// Matches {var}, {{var}}, {count, plural, ...}
	reDoubleBrace = regexp.MustCompile(`\{\{\s*([a-zA-Z0-9_.\-]+)\s*\}\}`)
	reSingleBrace = regexp.MustCompile(`\{\s*([a-zA-Z0-9_.\-]+)(?:\s*,\s*(?:plural|select|selectordinal|number|date|time)[^}]*)?\}`)
)

// RequiredPluralForms returns required plural keys for a locale when a unit has plural forms.
func RequiredPluralForms(locale string) []string {
	lang := strings.ToLower(strings.SplitN(strings.ReplaceAll(locale, "_", "-"), "-", 2)[0])
	switch lang {
	case "zh", "ja", "ko", "vi", "th":
		return []string{"other"}
	case "ar":
		return []string{"zero", "one", "two", "few", "many", "other"}
	case "ru", "uk", "pl":
		return []string{"one", "few", "many", "other"}
	default:
		// en, de, fr, es, pt, it, nl, etc.
		return []string{"one", "other"}
	}
}

func Evaluate(in CheckInput) Result {
	res := Result{Issues: []Issue{}}
	add := func(code, severity, msg, detail string) {
		res.Issues = append(res.Issues, Issue{
			Code:     code,
			Severity: severity,
			Message:  msg,
			Detail:   detail,
		})
		if severity == "error" {
			res.HardErrors++
		} else {
			res.SoftWarnings++
		}
	}

	// Required plural forms check
	if in.Rules.RequiredPlurals && in.PluralSource != "" {
		reqForms := RequiredPluralForms(in.Locale)
		for _, form := range reqForms {
			val := strings.TrimSpace(in.PluralTargets[form])
			if val == "" {
				// Also accept gettext numeric indices "0"/"1" for one/other
				if form == "one" && strings.TrimSpace(in.PluralTargets["0"]) != "" {
					continue
				}
				if form == "other" && (strings.TrimSpace(in.PluralTargets["1"]) != "" || (len(reqForms) == 1 && strings.TrimSpace(in.PluralTargets["0"]) != "")) {
					continue
				}
				if form == "other" && len(in.PluralTargets) == 0 && strings.TrimSpace(in.Target) != "" && len(reqForms) == 1 {
					continue
				}
				add("missing_plural_form", "error",
					fmt.Sprintf("Missing required plural form '%s' for locale %s", form, in.Locale),
					form)
			}
		}
	}

	target := in.Target
	if target == "" && in.PluralSource != "" {
		if v := in.PluralTargets["other"]; v != "" {
			target = v
		} else if v := in.PluralTargets["1"]; v != "" {
			target = v
		}
	}

	// Skip text-level checks if completely untranslated (empty)
	if target == "" {
		res.Passed = res.HardErrors == 0
		return res
	}

	// 1. Printf placeholders
	if in.Rules.Printf {
		checkPrintf(in.Source, target, add)
	}

	// 2. Braces & ICU placeholders
	if in.Rules.BracesICU {
		checkBracesICU(in.Source, target, add)
	}

	// 3. HTML tags
	if in.Rules.HTMLTags {
		checkHTMLTags(in.Source, target, add)
	}

	// 4. Glossary (do-not-translate & forbidden terms -> hard error; preferred term -> warning)
	if in.Rules.Glossary && len(in.Glossary) > 0 {
		checkGlossary(in.Source, target, in.Glossary, add)
	}

	// 5. Paired quotes (soft warning)
	if in.Rules.Quotes {
		checkQuotes(target, add)
	}

	// 6. Leading/trailing whitespace & newlines (soft warning)
	if in.Rules.WhitespaceNewline {
		checkWhitespaceNewline(in.Source, target, add)
	}

	// 7. Max length (soft warning)
	if in.Rules.MaxLength && in.MaxLength > 0 {
		runeLen := len([]rune(target))
		if runeLen > in.MaxLength {
			add("max_length_exceeded", "warning",
				fmt.Sprintf("Translation length (%d) exceeds limit (%d)", runeLen, in.MaxLength),
				fmt.Sprintf("%d/%d", runeLen, in.MaxLength))
		}
	}

	res.Passed = res.HardErrors == 0
	return res
}

func extractPrintf(s string) (positional map[string]string, sequential []string) {
	cleaned := strings.ReplaceAll(s, "%%", "")
	positional = make(map[string]string)
	matches := rePrintf.FindAllStringSubmatch(cleaned, -1)
	for _, m := range matches {
		full := m[0]
		posIdx := m[1]
		verb := full[len(full)-1:]
		if posIdx != "" {
			positional[posIdx] = verb
		} else {
			sequential = append(sequential, verb)
		}
	}
	return
}

func checkPrintf(src, tgt string, add func(string, string, string, string)) {
	srcPos, srcSeq := extractPrintf(src)
	tgtPos, tgtSeq := extractPrintf(tgt)

	// Convert sequential to positional view if target uses positional reordering
	if len(srcPos) == 0 && len(tgtPos) > 0 && len(srcSeq) > 0 {
		for i, verb := range srcSeq {
			idx := fmt.Sprintf("%d", i+1)
			if tVerb, ok := tgtPos[idx]; !ok {
				add("printf_mismatch", "error", fmt.Sprintf("Missing printf placeholder %%%s$%s", idx, verb), idx)
			} else if tVerb != verb {
				add("printf_mismatch", "error", fmt.Sprintf("Printf type mismatch for %%%s$: expected %s, got %s", idx, verb, tVerb), idx)
			}
		}
		if len(tgtPos) > len(srcSeq) {
			add("printf_mismatch", "error", "Extra positional printf placeholder in translation", "")
		}
		return
	}

	for idx, verb := range srcPos {
		tVerb, ok := tgtPos[idx]
		if !ok {
			add("printf_mismatch", "error", fmt.Sprintf("Missing positional printf placeholder %%%s$%s", idx, verb), idx)
		} else if tVerb != verb {
			add("printf_mismatch", "error", fmt.Sprintf("Printf placeholder %%%s$ type mismatch: expected %s, got %s", idx, verb, tVerb), idx)
		}
	}
	for idx := range tgtPos {
		if _, ok := srcPos[idx]; !ok {
			add("printf_mismatch", "error", fmt.Sprintf("Unexpected positional printf placeholder %%%s$", idx), idx)
		}
	}

	if len(srcSeq) != len(tgtSeq) {
		add("printf_mismatch", "error",
			fmt.Sprintf("Printf placeholder count mismatch: source has %d, translation has %d", len(srcSeq), len(tgtSeq)),
			fmt.Sprintf("%v vs %v", srcSeq, tgtSeq))
		return
	}
	for i := range srcSeq {
		if srcSeq[i] != tgtSeq[i] {
			add("printf_mismatch", "error",
				fmt.Sprintf("Printf placeholder #%d type/order mismatch: expected %%%s, got %%%s", i+1, srcSeq[i], tgtSeq[i]),
				fmt.Sprintf("#%d", i+1))
		}
	}
}

func extractBraceVars(s string) (map[string]int, bool) {
	// Check balanced braces
	depth := 0
	balanced := true
	for _, r := range s {
		if r == '{' {
			depth++
		} else if r == '}' {
			depth--
			if depth < 0 {
				balanced = false
				break
			}
		}
	}
	if depth != 0 {
		balanced = false
	}

	vars := make(map[string]int)
	// Extract {{var}} first and strip them so single-brace regex doesn't double match
	stripped := reDoubleBrace.ReplaceAllStringFunc(s, func(m string) string {
		sub := reDoubleBrace.FindStringSubmatch(m)
		if len(sub) > 1 {
			vars["{{"+sub[1]+"}}"]++
		}
		return ""
	})

	// Scan top-level single-brace tokens {name} or {count, plural, ...}
	i := 0
	for i < len(stripped) {
		if stripped[i] == '{' {
			start := i
			d := 1
			i++
			for i < len(stripped) && d > 0 {
				if stripped[i] == '{' {
					d++
				} else if stripped[i] == '}' {
					d--
				}
				i++
			}
			if d == 0 {
				expr := stripped[start:i]
				inner := strings.TrimSpace(expr[1 : len(expr)-1])
				if inner != "" {
					comma := strings.IndexByte(inner, ',')
					name := inner
					if comma > 0 {
						name = strings.TrimSpace(inner[:comma])
					}
					if isValidVarName(name) {
						vars["{"+name+"}"]++
					}
				}
			}
			continue
		}
		i++
	}
	return vars, balanced
}

func isValidVarName(s string) bool {
	if s == "" {
		return false
	}
	for _, r := range s {
		if !((r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') || r == '_' || r == '.' || r == '-') {
			return false
		}
	}
	return true
}

func checkBracesICU(src, tgt string, add func(string, string, string, string)) {
	srcVars, srcBalanced := extractBraceVars(src)
	tgtVars, tgtBalanced := extractBraceVars(tgt)
	if srcBalanced && !tgtBalanced {
		add("unbalanced_braces", "error", "Unbalanced curly braces '{' / '}' in translation", "")
	}

	srcKeys := make([]string, 0, len(srcVars))
	for k := range srcVars {
		srcKeys = append(srcKeys, k)
	}
	sort.Strings(srcKeys)
	for _, k := range srcKeys {
		if tgtVars[k] < srcVars[k] {
			add("missing_brace_var", "error", fmt.Sprintf("Missing placeholder variable %s", k), k)
		} else if tgtVars[k] > srcVars[k] {
			add("extra_brace_var", "error", fmt.Sprintf("Duplicate/extra placeholder variable %s", k), k)
		}
	}

	tgtKeys := make([]string, 0, len(tgtVars))
	for k := range tgtVars {
		tgtKeys = append(tgtKeys, k)
	}
	sort.Strings(tgtKeys)
	for _, k := range tgtKeys {
		if srcVars[k] == 0 {
			add("extra_brace_var", "error", fmt.Sprintf("Unexpected placeholder variable %s not in source", k), k)
		}
	}
}

var voidHTMLTags = map[string]bool{
	"br": true, "hr": true, "img": true, "input": true, "meta": true, "link": true, "wbr": true,
}

func parseHTMLTagCounts(s string) (counts map[string]int, balanced bool) {
	counts = make(map[string]int)
	balanced = true
	var stack []string
	matches := reHTMLTag.FindAllStringSubmatch(s, -1)
	for _, m := range matches {
		isClose := m[1] == "/"
		tag := strings.ToLower(m[2])
		isSelf := m[3] == "/" || voidHTMLTags[tag]
		if isSelf {
			counts["<"+tag+"/>"]++
			continue
		}
		if isClose {
			if len(stack) == 0 || stack[len(stack)-1] != tag {
				balanced = false
			} else {
				stack = stack[:len(stack)-1]
			}
		} else {
			counts["<"+tag+">"]++
			stack = append(stack, tag)
		}
	}
	if len(stack) > 0 {
		balanced = false
	}
	return counts, balanced
}

func checkHTMLTags(src, tgt string, add func(string, string, string, string)) {
	srcCounts, srcBal := parseHTMLTagCounts(src)
	tgtCounts, tgtBal := parseHTMLTagCounts(tgt)
	if srcBal && !tgtBal {
		add("html_tag_unbalanced", "error", "Unpaired or improperly nested HTML tags in translation", "")
	}
	for tag, cnt := range srcCounts {
		if tgtCounts[tag] != cnt {
			add("html_tag_mismatch", "error",
				fmt.Sprintf("HTML tag %s count mismatch: expected %d, got %d", tag, cnt, tgtCounts[tag]),
				tag)
		}
	}
	for tag, cnt := range tgtCounts {
		if srcCounts[tag] == 0 && cnt > 0 {
			add("html_tag_mismatch", "error",
				fmt.Sprintf("Unexpected HTML tag %s not present in source", tag),
				tag)
		}
	}
}

func checkGlossary(src, tgt string, rules []GlossaryRule, add func(string, string, string, string)) {
	srcLower := strings.ToLower(src)
	tgtLower := strings.ToLower(tgt)
	for _, g := range rules {
		term := strings.TrimSpace(g.Term)
		if term == "" {
			continue
		}
		if g.Forbidden {
			if strings.Contains(tgtLower, strings.ToLower(term)) {
				add("forbidden_term", "error",
					fmt.Sprintf("Contains forbidden term '%s'", term),
					term)
			}
			continue
		}
		if !strings.Contains(srcLower, strings.ToLower(term)) {
			continue
		}
		if g.DoNotTranslate {
			if !strings.Contains(tgt, term) {
				add("dnt_missing", "error",
					fmt.Sprintf("Do-not-translate term '%s' must be kept verbatim", term),
					term)
			}
		} else if pref := strings.TrimSpace(g.Target); pref != "" {
			if !strings.Contains(tgtLower, strings.ToLower(pref)) {
				add("glossary_mismatch", "warning",
					fmt.Sprintf("Preferred glossary term for '%s' is '%s'", term, pref),
					fmt.Sprintf("%s -> %s", term, pref))
			}
		}
	}
}

func checkQuotes(tgt string, add func(string, string, string, string)) {
	pairs := [][2]rune{
		{'“', '”'},
		{'「', '」'},
		{'『', '』'},
		{'«', '»'},
	}
	for _, pr := range pairs {
		openCnt := strings.Count(tgt, string(pr[0]))
		closeCnt := strings.Count(tgt, string(pr[1]))
		if openCnt != closeCnt {
			add("unbalanced_quotes", "warning",
				fmt.Sprintf("Unpaired quotation marks %c...%c (%d vs %d)", pr[0], pr[1], openCnt, closeCnt),
				string([]rune{pr[0], pr[1]}))
		}
	}
	if strings.Count(tgt, "\"")%2 != 0 {
		add("unbalanced_quotes", "warning", "Odd number of straight double quotes '\"'", "\"")
	}
}

func checkWhitespaceNewline(src, tgt string, add func(string, string, string, string)) {
	srcLead := len(src) > 0 && (src[0] == ' ' || src[0] == '\t')
	tgtLead := len(tgt) > 0 && (tgt[0] == ' ' || tgt[0] == '\t')
	if srcLead != tgtLead {
		add("leading_whitespace", "warning", "Leading whitespace differs from source text", "")
	}
	srcTrail := len(src) > 0 && (src[len(src)-1] == ' ' || src[len(src)-1] == '\t')
	tgtTrail := len(tgt) > 0 && (tgt[len(tgt)-1] == ' ' || tgt[len(tgt)-1] == '\t')
	if srcTrail != tgtTrail {
		add("trailing_whitespace", "warning", "Trailing whitespace differs from source text", "")
	}
	srcNL := strings.Count(src, "\n")
	tgtNL := strings.Count(tgt, "\n")
	if srcNL != tgtNL {
		add("newline_mismatch", "warning",
			fmt.Sprintf("Line break count differs: source has %d, translation has %d", srcNL, tgtNL),
			fmt.Sprintf("%d vs %d", srcNL, tgtNL))
	}
}
