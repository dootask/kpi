package index

import (
	"database/sql"
	"strings"
	"unicode"
)

func isCJK(r rune) bool {
	return unicode.Is(unicode.Han, r)
}

func isWordRune(r rune) bool {
	return unicode.IsLetter(r) || unicode.IsDigit(r)
}

// Tokenize extracts CJK bigrams and lowercase alphanumeric tokens with frequencies.
// Short single CJK characters are handled via short-term LIKE fallback during search.
func Tokenize(text string) map[string]int {
	freq := make(map[string]int)
	if strings.TrimSpace(text) == "" {
		return freq
	}

	runes := []rune(strings.ToLower(text))
	var cjkBuf []rune
	var wordBuf []rune

	flushCJK := func() {
		if len(cjkBuf) >= 2 {
			for i := 0; i < len(cjkBuf)-1; i++ {
				bg := string(cjkBuf[i : i+2])
				freq[bg]++
			}
		} else if len(cjkBuf) == 1 {
			// Also store single isolated CJK rune so 1-char exact terms can match
			freq[string(cjkBuf)]++
		}
		cjkBuf = cjkBuf[:0]
	}

	flushWord := func() {
		if len(wordBuf) >= 2 {
			w := string(wordBuf)
			freq[w]++
			// If long identifier (e.g. cert number / code), index 4-char prefixes/chunks
			if len(w) >= 8 && len(w) <= 64 {
				freq[w[:4]]++
				freq[w[len(w)-4:]]++
			}
		}
		wordBuf = wordBuf[:0]
	}

	for _, r := range runes {
		if isCJK(r) {
			flushWord()
			cjkBuf = append(cjkBuf, r)
		} else if isWordRune(r) || r == '-' || r == '_' {
			flushCJK()
			if r == '-' || r == '_' {
				flushWord()
			} else {
				wordBuf = append(wordBuf, r)
			}
		} else {
			flushCJK()
			flushWord()
		}
	}
	flushCJK()
	flushWord()
	return freq
}

// QueryTokens returns deduplicated tokens for a search query.
func QueryTokens(query string) []string {
	m := Tokenize(query)
	out := make([]string, 0, len(m))
	for tok := range m {
		out = append(out, tok)
	}
	return out
}

// RebuildPagePostingsTx replaces postings for a single revision page inside an active transaction.
func RebuildPagePostingsTx(tx *sql.Tx, documentID, revisionID string, pageNo int, text string) error {
	if _, err := tx.Exec(`DELETE FROM postings WHERE revision_id = ? AND page_no = ?`, revisionID, pageNo); err != nil {
		return err
	}
	tokens := Tokenize(text)
	if len(tokens) == 0 {
		return nil
	}
	stmt, err := tx.Prepare(`INSERT INTO postings(token, document_id, revision_id, page_no, freq) VALUES(?, ?, ?, ?, ?)`)
	if err != nil {
		return err
	}
	defer stmt.Close()
	for tok, f := range tokens {
		if _, err := stmt.Exec(tok, documentID, revisionID, pageNo, f); err != nil {
			return err
		}
	}
	return nil
}

// RebuildRevisionPostingsTx rebuilds all page postings for a revision and refreshes indexed_pages & ocr_status.
func RebuildRevisionPostingsTx(tx *sql.Tx, documentID, revisionID string) (totalPages int, indexedPages int, ocrStatus string, err error) {
	if _, err = tx.Exec(`DELETE FROM postings WHERE revision_id = ?`, revisionID); err != nil {
		return 0, 0, "none", err
	}

	rows, err := tx.Query(`SELECT page_no, text_content FROM page_text WHERE revision_id = ? ORDER BY page_no ASC`, revisionID)
	if err != nil {
		return 0, 0, "none", err
	}
	type pageRow struct {
		pageNo int
		text   string
	}
	var pages []pageRow
	for rows.Next() {
		var p pageRow
		if scanErr := rows.Scan(&p.pageNo, &p.text); scanErr != nil {
			rows.Close()
			return 0, 0, "none", scanErr
		}
		pages = append(pages, p)
	}
	rows.Close()

	stmt, err := tx.Prepare(`INSERT INTO postings(token, document_id, revision_id, page_no, freq) VALUES(?, ?, ?, ?, ?)`)
	if err != nil {
		return 0, 0, "none", err
	}
	defer stmt.Close()

	totalPages = len(pages)
	for _, p := range pages {
		trimmed := strings.TrimSpace(p.text)
		if trimmed != "" {
			indexedPages++
			tokens := Tokenize(trimmed)
			for tok, f := range tokens {
				if _, err = stmt.Exec(tok, documentID, revisionID, p.pageNo, f); err != nil {
					return 0, 0, "none", err
				}
			}
		}
	}

	if totalPages == 0 {
		totalPages = 1
	}
	switch {
	case indexedPages == 0:
		ocrStatus = "none"
	case indexedPages < totalPages:
		ocrStatus = "partial"
	default:
		ocrStatus = "complete"
	}

	_, err = tx.Exec(
		`UPDATE revisions SET total_pages = ?, indexed_pages = ?, ocr_status = ? WHERE id = ?`,
		totalPages, indexedPages, ocrStatus, revisionID,
	)
	return totalPages, indexedPages, ocrStatus, err
}

// BuildSnippet creates a readable excerpt centered on the first occurrence of any query phrase/term.
func BuildSnippet(text, query string, maxRunes int) string {
	cleaned := strings.Join(strings.Fields(text), " ")
	if cleaned == "" {
		return ""
	}
	if maxRunes <= 0 {
		maxRunes = 140
	}
	runes := []rune(cleaned)
	if len(runes) <= maxRunes {
		return cleaned
	}

	lowerText := strings.ToLower(cleaned)
	qLower := strings.ToLower(strings.TrimSpace(query))
	posByte := -1
	if qLower != "" {
		posByte = strings.Index(lowerText, qLower)
		if posByte < 0 {
			for _, tok := range QueryTokens(qLower) {
				if idx := strings.Index(lowerText, tok); idx >= 0 {
					posByte = idx
					break
				}
			}
		}
	}

	startRune := 0
	if posByte > 0 {
		posRune := len([]rune(lowerText[:posByte]))
		startRune = posRune - maxRunes/3
		if startRune < 0 {
			startRune = 0
		}
	}
	endRune := startRune + maxRunes
	if endRune > len(runes) {
		endRune = len(runes)
		startRune = endRune - maxRunes
		if startRune < 0 {
			startRune = 0
		}
	}

	var b strings.Builder
	if startRune > 0 {
		b.WriteString("…")
	}
	b.WriteString(string(runes[startRune:endRune]))
	if endRune < len(runes) {
		b.WriteString("…")
	}
	return b.String()
}
