package importer

import (
	"bytes"
	"crypto/sha256"
	"database/sql"
	"encoding/csv"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/dootask/reconcile/internal/model"
	"github.com/google/uuid"
	"github.com/xuri/excelize/v2"
	"golang.org/x/text/encoding/simplifiedchinese"
	"golang.org/x/text/transform"
)

const (
	MaxImportRows  = 10000
	MaxImportBytes = 10 * 1024 * 1024 // 10 MB
)

var (
	refRegex        = regexp.MustCompile(`(?i)\b((?:ORD|INV|SO|PO|AR|AP|RF|EXP|PAY|BILL)[-_A-Z0-9]{3,32})\b`)
	multiSpaceRegex = regexp.MustCompile(`\s+`)
)

type ImportOptions struct {
	AccountID           string            `json:"account_id"`
	SourceType          string            `json:"source_type"` // bank | payment | open_items
	FileName            string            `json:"file_name"`
	SkipRows            int               `json:"skip_rows"`
	Encoding            string            `json:"encoding"`    // auto | utf-8 | gb18030
	AmountMode          string            `json:"amount_mode"` // auto | dual_dc | signed
	ColumnMap           map[string]string `json:"column_map"`
	CleanPatterns       []string          `json:"clean_patterns"`
	OpeningBalanceCents *int64            `json:"opening_balance_cents,omitempty"`
	ClosingBalanceCents *int64            `json:"closing_balance_cents,omitempty"`
	PeriodKey           string            `json:"period_key"`
	EntityName          string            `json:"entity_name"`
	Currency            string            `json:"currency"`
}

type ParsedBankRow struct {
	RowNum             int    `json:"row_num"`
	TxDate             string `json:"tx_date"`
	ValueDate          string `json:"value_date"`
	PeriodKey          string `json:"period_key"`
	BankTxNo           string `json:"bank_tx_no"`
	Direction          string `json:"direction"`
	AmountCents        int64  `json:"amount_cents"`
	Counterparty       string `json:"counterparty"`
	CounterpartyClean  string `json:"counterparty_clean"`
	Memo               string `json:"memo"`
	MemoClean          string `json:"memo_clean"`
	BusinessRef        string `json:"business_ref"`
	DuplicateTxNo      bool   `json:"duplicate_tx_no"`
	SuspectedDuplicate bool   `json:"suspected_duplicate"`
	SuspectedDupOf     string `json:"suspected_dup_of,omitempty"`
}

type ParsedOpenItemRow struct {
	RowNum            int    `json:"row_num"`
	DocNo             string `json:"doc_no"`
	OrderNo           string `json:"order_no"`
	ItemType          string `json:"item_type"`
	Direction         string `json:"direction"`
	TxDate            string `json:"tx_date"`
	DueDate           string `json:"due_date"`
	AmountCents       int64  `json:"amount_cents"`
	Currency          string `json:"currency"`
	Counterparty      string `json:"counterparty"`
	CounterpartyClean string `json:"counterparty_clean"`
	Memo              string `json:"memo"`
	DuplicateDocNo    bool   `json:"duplicate_doc_no"`
}

type RowError struct {
	RowNum  int    `json:"row_num"`
	Message string `json:"message"`
	Raw     string `json:"raw,omitempty"`
}

type PreviewResult struct {
	FileHash              string              `json:"file_hash"`
	DetectedEncoding      string              `json:"detected_encoding"`
	DetectedFormat        string              `json:"detected_format"` // csv | xlsx
	Headers               []string            `json:"headers"`
	ResolvedColumns       map[string]string   `json:"resolved_columns"`
	TotalRows             int                 `json:"total_rows"`
	ValidRows             int                 `json:"valid_rows"`
	DuplicateFile         bool                `json:"duplicate_file"`
	DuplicateTxCount      int                 `json:"duplicate_tx_count"`
	SuspectedDupCount     int                 `json:"suspected_dup_count"`
	ErrorRows             []RowError          `json:"error_rows"`
	OpeningBalanceCents   int64               `json:"opening_balance_cents"`
	NetInflowCents        int64               `json:"net_inflow_cents"`
	ComputedClosingCents  int64               `json:"computed_closing_cents"`
	DeclaredClosingCents  *int64              `json:"declared_closing_cents,omitempty"`
	BalanceCheckOK        bool                `json:"balance_check_ok"`
	BalanceDiffCents      int64               `json:"balance_diff_cents"`
	BankRows              []ParsedBankRow     `json:"bank_rows,omitempty"`
	OpenItemRows          []ParsedOpenItemRow `json:"open_item_rows,omitempty"`
	InferredPeriodKey     string              `json:"inferred_period_key"`
}

type CommitResult struct {
	Run              *model.StatementRun `json:"run,omitempty"`
	DuplicateFile    bool                `json:"duplicate_file"`
	InsertedRows     int                 `json:"inserted_rows"`
	SkippedRows      int                 `json:"skipped_rows"`
	ErrorRows        int                 `json:"error_rows"`
	SuspectedDupRows int                 `json:"suspected_dup_rows"`
	BalanceCheckOK   bool                `json:"balance_check_ok"`
	BalanceDiffCents int64               `json:"balance_diff_cents"`
	Errors           []RowError          `json:"errors,omitempty"`
}

// DetectAndDecode decodes UTF-8 (with or without BOM) or GB18030 text cleanly.
func DetectAndDecode(raw []byte, hint string) (string, string, error) {
	if len(raw) == 0 {
		return "", "utf-8", nil
	}
	if bytes.HasPrefix(raw, []byte{0xEF, 0xBB, 0xBF}) {
		return string(raw[3:]), "utf-8-bom", nil
	}
	switch strings.ToLower(strings.TrimSpace(hint)) {
	case "gb18030", "gbk", "gb2312":
		decoded, err := decodeGB18030(raw)
		if err != nil {
			return "", "gb18030", err
		}
		return decoded, "gb18030", nil
	case "utf-8", "utf8":
		if utf8.Valid(raw) {
			return string(raw), "utf-8", nil
		}
	}
	if utf8.Valid(raw) {
		return string(raw), "utf-8", nil
	}
	decoded, err := decodeGB18030(raw)
	if err != nil {
		return "", "gb18030", err
	}
	return decoded, "gb18030", nil
}

func decodeGB18030(raw []byte) (string, error) {
	reader := transform.NewReader(bytes.NewReader(raw), simplifiedchinese.GB18030.NewDecoder())
	out, err := io.ReadAll(reader)
	if err != nil {
		return "", err
	}
	return string(out), nil
}

func isXLSX(fileName string, raw []byte) bool {
	lower := strings.ToLower(strings.TrimSpace(fileName))
	if strings.HasSuffix(lower, ".xlsx") {
		return true
	}
	return len(raw) >= 4 && raw[0] == 0x50 && raw[1] == 0x4B && raw[2] == 0x03 && raw[3] == 0x04
}

func readTable(fileName string, raw []byte, encodingHint string) ([][]string, string, string, error) {
	if len(raw) > MaxImportBytes {
		return nil, "", "", fmt.Errorf("file exceeds maximum limit of %d MB", MaxImportBytes/(1024*1024))
	}
	if isXLSX(fileName, raw) {
		f, err := excelize.OpenReader(bytes.NewReader(raw))
		if err != nil {
			return nil, "", "xlsx", fmt.Errorf("open xlsx: %w", err)
		}
		defer f.Close()
		sheets := f.GetSheetList()
		if len(sheets) == 0 {
			return nil, "xlsx", "xlsx", errors.New("workbook has no sheets")
		}
		rowsIter, err := f.Rows(sheets[0])
		if err != nil {
			return nil, "xlsx", "xlsx", fmt.Errorf("stream xlsx rows: %w", err)
		}
		defer rowsIter.Close()
		var rows [][]string
		for rowsIter.Next() {
			cols, err := rowsIter.Columns()
			if err != nil {
				return nil, "xlsx", "xlsx", err
			}
			rows = append(rows, cols)
			if len(rows) > MaxImportRows+50 {
				return nil, "xlsx", "xlsx", fmt.Errorf("file exceeds %d row limit; split into smaller batches", MaxImportRows)
			}
		}
		return rows, "xlsx", "xlsx", nil
	}

	text, enc, err := DetectAndDecode(raw, encodingHint)
	if err != nil {
		return nil, enc, "csv", fmt.Errorf("decode csv: %w", err)
	}
	// Strip CR anomalies while preserving standard csv parsing
	r := csv.NewReader(strings.NewReader(text))
	r.FieldsPerRecord = -1
	r.LazyQuotes = true
	var rows [][]string
	for {
		rec, err := r.Read()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return nil, enc, "csv", fmt.Errorf("parse csv row %d: %w", len(rows)+1, err)
		}
		rows = append(rows, rec)
		if len(rows) > MaxImportRows+50 {
			return nil, enc, "csv", fmt.Errorf("file exceeds %d row limit; split into smaller batches", MaxImportRows)
		}
	}
	return rows, enc, "csv", nil
}

// ParseMinorUnits parses decimal currency strings (e.g. "1,234.56", "-3.00", "¥997")
// into exact int64 minor units without floating-point inaccuracy.
func ParseMinorUnits(raw string, minorUnit int) (int64, error) {
	s := strings.TrimSpace(raw)
	if s == "" || s == "-" || s == "--" {
		return 0, nil
	}
	// Handle accounting parentheses like (100.00) -> -100.00
	neg := false
	if strings.HasPrefix(s, "(") && strings.HasSuffix(s, ")") {
		neg = true
		s = strings.TrimSpace(s[1 : len(s)-1])
	}
	// Remove currency symbols, commas, spaces
	replacer := strings.NewReplacer(",", "", " ", "", "¥", "", "￥", "", "$", "", "€", "", "£", "", "CNY", "", "USD", "", "EUR", "", "HKD", "")
	s = replacer.Replace(s)
	if strings.HasPrefix(s, "+") {
		s = s[1:]
	} else if strings.HasPrefix(s, "-") {
		neg = !neg
		s = s[1:]
	}
	if s == "" {
		return 0, errors.New("empty numeric value")
	}
	parts := strings.Split(s, ".")
	if len(parts) > 2 {
		return 0, fmt.Errorf("invalid amount format: %q", raw)
	}
	wholeStr := parts[0]
	if wholeStr == "" {
		wholeStr = "0"
	}
	whole, err := strconv.ParseInt(wholeStr, 10, 64)
	if err != nil || whole < 0 {
		return 0, fmt.Errorf("invalid amount: %q", raw)
	}
	scale := int64(1)
	for i := 0; i < minorUnit; i++ {
		scale *= 10
	}
	var frac int64
	if len(parts) == 2 && parts[1] != "" {
		fStr := parts[1]
		for _, ch := range fStr {
			if ch < '0' || ch > '9' {
				return 0, fmt.Errorf("invalid decimal digits: %q", raw)
			}
		}
		if minorUnit == 0 {
			// Check non-zero decimal when minorUnit is 0
			for _, ch := range fStr {
				if ch != '0' {
					return 0, fmt.Errorf("fractional amount not allowed for zero-decimal currency: %q", raw)
				}
			}
		} else {
			if len(fStr) > minorUnit {
				// Reject silent truncation if excess digits are non-zero; round only if exact trailing zeros
				for _, ch := range fStr[minorUnit:] {
					if ch != '0' {
						return 0, fmt.Errorf("amount precision exceeds %d decimals: %q", minorUnit, raw)
					}
				}
				fStr = fStr[:minorUnit]
			}
			for len(fStr) < minorUnit {
				fStr += "0"
			}
			frac, err = strconv.ParseInt(fStr, 10, 64)
			if err != nil {
				return 0, fmt.Errorf("invalid fraction: %q", raw)
			}
		}
	}
	total := whole*scale + frac
	if neg {
		total = -total
	}
	return total, nil
}

func ParseDate(raw string) (string, error) {
	s := strings.TrimSpace(raw)
	if s == "" {
		return "", errors.New("empty date")
	}
	// Strip time suffix if present (e.g. "2026-12-10 14:32:01" or "2026-12-10T14:32:01Z")
	if idx := strings.IndexAny(s, " T"); idx >= 8 {
		s = s[:idx]
	}
	layouts := []string{
		"2006-01-02",
		"2006/01/02",
		"2006.01.02",
		"20060102",
		"2006-1-2",
		"2006/1/2",
		"01/02/2006",
		"02-01-2006",
	}
	for _, layout := range layouts {
		if t, err := time.Parse(layout, s); err == nil {
			return t.Format("2006-01-02"), nil
		}
	}
	// Handle Excel serial date numbers (e.g., 46000)
	if serial, err := strconv.ParseFloat(s, 64); err == nil && serial > 20000 && serial < 90000 {
		if t, err := excelize.ExcelDateToTime(serial, false); err == nil {
			return t.Format("2006-01-02"), nil
		}
	}
	return "", fmt.Errorf("unrecognized date format: %q", raw)
}

func CleanText(raw string, extraPatterns []string) string {
	s := strings.TrimSpace(raw)
	for _, p := range extraPatterns {
		p = strings.TrimSpace(p)
		if p != "" {
			s = strings.ReplaceAll(s, p, "")
		}
	}
	s = strings.TrimSpace(multiSpaceRegex.ReplaceAllString(s, " "))
	return s
}

func ExtractBusinessRef(memo, txNo string) string {
	if m := refRegex.FindStringSubmatch(memo); len(m) > 1 {
		return strings.ToUpper(m[1])
	}
	if m := refRegex.FindStringSubmatch(txNo); len(m) > 1 {
		return strings.ToUpper(m[1])
	}
	return ""
}

func autoDetectColumn(headers []string, explicit string, aliases []string) int {
	if explicit != "" {
		// Support 0-based numeric index string as well as header name
		if idx, err := strconv.Atoi(explicit); err == nil && idx >= 0 && idx < len(headers) {
			return idx
		}
		expLower := strings.ToLower(strings.TrimSpace(explicit))
		for i, h := range headers {
			if strings.ToLower(strings.TrimSpace(h)) == expLower {
				return i
			}
		}
	}
	for _, alias := range aliases {
		al := strings.ToLower(alias)
		for i, h := range headers {
			hl := strings.ToLower(strings.TrimSpace(h))
			if hl == al || strings.Contains(hl, al) {
				return i
			}
		}
	}
	return -1
}

func cellAt(row []string, idx int) string {
	if idx < 0 || idx >= len(row) {
		return ""
	}
	return strings.TrimSpace(row[idx])
}

func HashBytes(raw []byte) string {
	sum := sha256.Sum256(raw)
	return hex.EncodeToString(sum[:])
}

func Preview(database *sql.DB, raw []byte, opts ImportOptions) (*PreviewResult, error) {
	if opts.SourceType == "" {
		opts.SourceType = "bank"
	}
	fileHash := HashBytes(raw)
	table, enc, format, err := readTable(opts.FileName, raw, opts.Encoding)
	if err != nil {
		return nil, err
	}
	if opts.SkipRows < 0 {
		opts.SkipRows = 0
	}
	if len(table) <= opts.SkipRows {
		return nil, errors.New("file contains no header row after skip_rows")
	}

	headers := table[opts.SkipRows]
	for i := range headers {
		headers[i] = strings.TrimSpace(strings.TrimPrefix(headers[i], "\uFEFF"))
	}
	dataRows := table[opts.SkipRows+1:]

	// Fetch account details if bank/payment import
	currency := strings.ToUpper(strings.TrimSpace(opts.Currency))
	minorUnit := model.CurrencyMinorUnit(currency)
	var accOpening int64
	if opts.SourceType != "open_items" && opts.AccountID != "" && database != nil {
		var dbCur string
		var dbMinor int
		var dbOpen int64
		if err := database.QueryRow(`SELECT currency, minor_unit, opening_balance_cents FROM accounts WHERE id = ?`, opts.AccountID).Scan(&dbCur, &dbMinor, &dbOpen); err == nil {
			currency = dbCur
			minorUnit = dbMinor
			accOpening = dbOpen
		}
	}
	if currency == "" {
		currency = "CNY"
		minorUnit = 2
	}

	res := &PreviewResult{
		FileHash:         fileHash,
		DetectedEncoding: enc,
		DetectedFormat:   format,
		Headers:          headers,
		ResolvedColumns:  make(map[string]string),
		ErrorRows:        []RowError{},
		BalanceCheckOK:   true,
	}

	// Check duplicate file hash
	if database != nil && opts.AccountID != "" {
		var existingID string
		err := database.QueryRow(`SELECT id FROM statement_runs WHERE account_id = ? AND source_type = ? AND file_hash = ?`,
			opts.AccountID, opts.SourceType, fileHash).Scan(&existingID)
		if err == nil && existingID != "" {
			res.DuplicateFile = true
		}
	}

	if opts.SourceType == "open_items" {
		return previewOpenItems(database, dataRows, headers, opts, res, currency, minorUnit)
	}
	return previewBankLines(database, dataRows, headers, opts, res, currency, minorUnit, accOpening)
}

func previewBankLines(
	database *sql.DB,
	dataRows [][]string,
	headers []string,
	opts ImportOptions,
	res *PreviewResult,
	currency string,
	minorUnit int,
	accOpening int64,
) (*PreviewResult, error) {
	idxDate := autoDetectColumn(headers, opts.ColumnMap["tx_date"], []string{"交易日期", "入账日期", "记账日期", "日期", "tx_date", "date"})
	idxValDate := autoDetectColumn(headers, opts.ColumnMap["value_date"], []string{"起息日", "value_date"})
	idxTxNo := autoDetectColumn(headers, opts.ColumnMap["bank_tx_no"], []string{"流水号", "交易流水号", "银行交易号", "商户订单", "tx_no", "bank_tx_no", "reference"})
	idxCP := autoDetectColumn(headers, opts.ColumnMap["counterparty"], []string{"对方户名", "对方名称", "交易对方", "买家", "counterparty", "payer", "payee"})
	idxMemo := autoDetectColumn(headers, opts.ColumnMap["memo"], []string{"摘要", "备注", "附言", "用途", "商品", "memo", "description", "remark"})
	idxDebit := autoDetectColumn(headers, opts.ColumnMap["debit"], []string{"支出", "借方", "付款", "出账", "debit", "outflow"})
	idxCredit := autoDetectColumn(headers, opts.ColumnMap["credit"], []string{"收入", "贷方", "收款", "入账", "credit", "inflow"})
	idxAmount := autoDetectColumn(headers, opts.ColumnMap["amount"], []string{"金额", "实收净额", "发生额", "交易金额", "amount"})
	idxDir := autoDetectColumn(headers, opts.ColumnMap["direction"], []string{"收支", "方向", "借贷标志", "direction", "dc"})

	if idxDate >= 0 {
		res.ResolvedColumns["tx_date"] = headers[idxDate]
	}
	if idxTxNo >= 0 {
		res.ResolvedColumns["bank_tx_no"] = headers[idxTxNo]
	}
	if idxCP >= 0 {
		res.ResolvedColumns["counterparty"] = headers[idxCP]
	}
	if idxMemo >= 0 {
		res.ResolvedColumns["memo"] = headers[idxMemo]
	}
	if idxDebit >= 0 {
		res.ResolvedColumns["debit"] = headers[idxDebit]
	}
	if idxCredit >= 0 {
		res.ResolvedColumns["credit"] = headers[idxCredit]
	}
	if idxAmount >= 0 {
		res.ResolvedColumns["amount"] = headers[idxAmount]
	}
	if idxDir >= 0 {
		res.ResolvedColumns["direction"] = headers[idxDir]
	}

	if idxDate < 0 {
		return nil, errors.New("could not locate transaction date column; specify column mapping")
	}
	useDualDC := opts.AmountMode == "dual_dc" || (opts.AmountMode != "signed" && idxDebit >= 0 && idxCredit >= 0)
	if !useDualDC && idxAmount < 0 {
		return nil, errors.New("could not locate amount or debit/credit columns; specify column mapping")
	}

	// Load existing bank_tx_no and dup signatures for this account
	existingTxNos := make(map[string]bool)
	existingSig := make(map[string]string)
	if database != nil && opts.AccountID != "" {
		rows, err := database.Query(`SELECT id, bank_tx_no, tx_date, direction, amount_cents, counterparty_clean FROM bank_lines WHERE account_id = ?`, opts.AccountID)
		if err == nil {
			defer rows.Close()
			for rows.Next() {
				var id, txNo, dt, dir, cpClean string
				var amt int64
				if rows.Scan(&id, &txNo, &dt, &dir, &amt, &cpClean) == nil {
					if txNo != "" {
						existingTxNos[txNo] = true
					}
					sig := fmt.Sprintf("%s|%s|%d|%s", dt, dir, amt, cpClean)
					if _, exists := existingSig[sig]; !exists {
						existingSig[sig] = id
					}
				}
			}
		}
	}

	// Load alias & noise rules for cleaning
	aliasMap := make(map[string]string)
	cleanPats := append([]string{}, opts.CleanPatterns...)
	if database != nil {
		rows, err := database.Query(`SELECT rule_type, pattern, target_value FROM rules WHERE enabled = 1 ORDER BY priority ASC`)
		if err == nil {
			defer rows.Close()
			for rows.Next() {
				var rtype, pat, target string
				if rows.Scan(&rtype, &pat, &target) == nil {
					if rtype == "alias" && pat != "" && target != "" {
						aliasMap[strings.ToLower(strings.TrimSpace(pat))] = strings.TrimSpace(target)
					} else if rtype == "ignore_noise" && pat != "" {
						cleanPats = append(cleanPats, pat)
					}
				}
			}
		}
	}

	seenTxInFile := make(map[string]bool)
	seenSigInFile := make(map[string]string)
	var netInflow int64
	periodCounts := make(map[string]int)

	for i, row := range dataRows {
		rowNum := opts.SkipRows + i + 2
		// Skip completely empty rows
		allEmpty := true
		for _, c := range row {
			if strings.TrimSpace(c) != "" {
				allEmpty = false
				break
			}
		}
		if allEmpty {
			continue
		}
		res.TotalRows++

		dateStr := cellAt(row, idxDate)
		txDate, err := ParseDate(dateStr)
		if err != nil {
			res.ErrorRows = append(res.ErrorRows, RowError{RowNum: rowNum, Message: err.Error(), Raw: strings.Join(row, ",")})
			continue
		}
		valDate := txDate
		if idxValDate >= 0 && cellAt(row, idxValDate) != "" {
			if vd, err := ParseDate(cellAt(row, idxValDate)); err == nil {
				valDate = vd
			}
		}

		var dir string
		var amountCents int64
		if useDualDC {
			debitRaw := cellAt(row, idxDebit)
			creditRaw := cellAt(row, idxCredit)
			debitVal, errD := ParseMinorUnits(debitRaw, minorUnit)
			creditVal, errC := ParseMinorUnits(creditRaw, minorUnit)
			if errD != nil || errC != nil {
				res.ErrorRows = append(res.ErrorRows, RowError{RowNum: rowNum, Message: "invalid debit/credit amount", Raw: strings.Join(row, ",")})
				continue
			}
			if debitVal < 0 {
				debitVal = -debitVal
			}
			if creditVal < 0 {
				creditVal = -creditVal
			}
			if creditVal > 0 && debitVal > 0 {
				res.ErrorRows = append(res.ErrorRows, RowError{RowNum: rowNum, Message: "both debit and credit are non-zero", Raw: strings.Join(row, ",")})
				continue
			}
			if creditVal > 0 {
				dir = model.DirectionIn
				amountCents = creditVal
			} else if debitVal > 0 {
				dir = model.DirectionOut
				amountCents = debitVal
			} else {
				res.ErrorRows = append(res.ErrorRows, RowError{RowNum: rowNum, Message: "amount is zero", Raw: strings.Join(row, ",")})
				continue
			}
		} else {
			amtRaw := cellAt(row, idxAmount)
			amtVal, errA := ParseMinorUnits(amtRaw, minorUnit)
			if errA != nil || amtVal == 0 {
				res.ErrorRows = append(res.ErrorRows, RowError{RowNum: rowNum, Message: "invalid or zero amount", Raw: strings.Join(row, ",")})
				continue
			}
			dirRaw := strings.ToLower(cellAt(row, idxDir))
			if dirRaw != "" {
				if strings.Contains(dirRaw, "支") || strings.Contains(dirRaw, "借") || strings.Contains(dirRaw, "出") || dirRaw == "out" || dirRaw == "debit" || dirRaw == "dr" || dirRaw == "-" {
					dir = model.DirectionOut
					if amtVal < 0 {
						amtVal = -amtVal
					}
				} else {
					dir = model.DirectionIn
					if amtVal < 0 {
						amtVal = -amtVal
					}
				}
			} else if amtVal < 0 {
				dir = model.DirectionOut
				amtVal = -amtVal
			} else {
				dir = model.DirectionIn
			}
			amountCents = amtVal
		}

		txNo := cellAt(row, idxTxNo)
		cpRaw := cellAt(row, idxCP)
		cpClean := CleanText(cpRaw, cleanPats)
		if mapped, ok := aliasMap[strings.ToLower(cpClean)]; ok {
			cpClean = mapped
		}
		memoRaw := cellAt(row, idxMemo)
		memoClean := CleanText(memoRaw, cleanPats)
		bizRef := ExtractBusinessRef(memoClean, txNo)
		periodKey := opts.PeriodKey
		if periodKey == "" && len(txDate) >= 7 {
			periodKey = txDate[:7]
		}
		periodCounts[periodKey]++

		dupTx := false
		if txNo != "" {
			if existingTxNos[txNo] || seenTxInFile[txNo] {
				dupTx = true
				res.DuplicateTxCount++
			}
			seenTxInFile[txNo] = true
		}

		susDup := false
		susDupOf := ""
		if !dupTx && txNo == "" {
			sig := fmt.Sprintf("%s|%s|%d|%s", txDate, dir, amountCents, cpClean)
			if existingID, ok := existingSig[sig]; ok {
				susDup = true
				susDupOf = existingID
				res.SuspectedDupCount++
			} else if fileRef, ok := seenSigInFile[sig]; ok {
				susDup = true
				susDupOf = fileRef
				res.SuspectedDupCount++
			} else {
				seenSigInFile[sig] = fmt.Sprintf("row-%d", rowNum)
			}
		}

		if !dupTx {
			if dir == model.DirectionIn {
				netInflow += amountCents
			} else {
				netInflow -= amountCents
			}
		}

		res.BankRows = append(res.BankRows, ParsedBankRow{
			RowNum:             rowNum,
			TxDate:             txDate,
			ValueDate:          valDate,
			PeriodKey:          periodKey,
			BankTxNo:           txNo,
			Direction:          dir,
			AmountCents:        amountCents,
			Counterparty:       cpRaw,
			CounterpartyClean:  cpClean,
			Memo:               memoRaw,
			MemoClean:          memoClean,
			BusinessRef:        bizRef,
			DuplicateTxNo:      dupTx,
			SuspectedDuplicate: susDup,
			SuspectedDupOf:     susDupOf,
		})
		res.ValidRows++
	}

	// Infer dominant period
	maxCount := 0
	for p, c := range periodCounts {
		if c > maxCount {
			maxCount = c
			res.InferredPeriodKey = p
		}
	}
	if opts.PeriodKey != "" {
		res.InferredPeriodKey = opts.PeriodKey
	}

	opening := accOpening
	if opts.OpeningBalanceCents != nil {
		opening = *opts.OpeningBalanceCents
	}
	res.OpeningBalanceCents = opening
	res.NetInflowCents = netInflow
	res.ComputedClosingCents = opening + netInflow
	if opts.ClosingBalanceCents != nil {
		res.DeclaredClosingCents = opts.ClosingBalanceCents
		res.BalanceDiffCents = *opts.ClosingBalanceCents - res.ComputedClosingCents
		res.BalanceCheckOK = res.BalanceDiffCents == 0
	} else {
		res.BalanceCheckOK = true
		res.BalanceDiffCents = 0
	}

	return res, nil
}

func previewOpenItems(
	database *sql.DB,
	dataRows [][]string,
	headers []string,
	opts ImportOptions,
	res *PreviewResult,
	defaultCurrency string,
	defaultMinor int,
) (*PreviewResult, error) {
	idxDoc := autoDetectColumn(headers, opts.ColumnMap["doc_no"], []string{"单据编号", "单号", "发票号", "doc_no", "invoice_no"})
	idxOrder := autoDetectColumn(headers, opts.ColumnMap["order_no"], []string{"订单号", "业务号", "order_no", "ref"})
	idxType := autoDetectColumn(headers, opts.ColumnMap["item_type"], []string{"类型", "单据类型", "item_type", "type"})
	idxCP := autoDetectColumn(headers, opts.ColumnMap["counterparty"], []string{"往来单位", "客户", "供应商", "对方", "counterparty"})
	idxDate := autoDetectColumn(headers, opts.ColumnMap["tx_date"], []string{"单据日期", "日期", "tx_date", "date"})
	idxDue := autoDetectColumn(headers, opts.ColumnMap["due_date"], []string{"到期日", "due_date"})
	idxAmt := autoDetectColumn(headers, opts.ColumnMap["amount"], []string{"金额", "应收", "应付", "amount"})
	idxCur := autoDetectColumn(headers, opts.ColumnMap["currency"], []string{"币种", "currency"})
	idxMemo := autoDetectColumn(headers, opts.ColumnMap["memo"], []string{"备注", "摘要", "memo"})

	if idxDoc < 0 || idxAmt < 0 {
		return nil, errors.New("open items import requires doc_no and amount columns")
	}

	existingDocs := make(map[string]bool)
	if database != nil {
		rows, err := database.Query(`SELECT doc_no FROM open_items WHERE source_system = 'import'`)
		if err == nil {
			defer rows.Close()
			for rows.Next() {
				var d string
				if rows.Scan(&d) == nil {
					existingDocs[d] = true
				}
			}
		}
	}

	seenDocs := make(map[string]bool)
	for i, row := range dataRows {
		rowNum := opts.SkipRows + i + 2
		allEmpty := true
		for _, c := range row {
			if strings.TrimSpace(c) != "" {
				allEmpty = false
				break
			}
		}
		if allEmpty {
			continue
		}
		res.TotalRows++

		docNo := cellAt(row, idxDoc)
		if docNo == "" {
			res.ErrorRows = append(res.ErrorRows, RowError{RowNum: rowNum, Message: "missing doc_no", Raw: strings.Join(row, ",")})
			continue
		}
		cur := strings.ToUpper(cellAt(row, idxCur))
		if cur == "" {
			cur = defaultCurrency
		}
		minor := model.CurrencyMinorUnit(cur)
		if cur == defaultCurrency {
			minor = defaultMinor
		}
		amt, err := ParseMinorUnits(cellAt(row, idxAmt), minor)
		if err != nil || amt == 0 {
			res.ErrorRows = append(res.ErrorRows, RowError{RowNum: rowNum, Message: "invalid amount", Raw: strings.Join(row, ",")})
			continue
		}

		itemTypeRaw := strings.ToLower(cellAt(row, idxType))
		itemType := "receivable"
		dir := model.DirectionIn
		switch {
		case strings.Contains(itemTypeRaw, "退") || itemTypeRaw == "refund":
			itemType = "refund"
			dir = model.DirectionOut
		case strings.Contains(itemTypeRaw, "付") || itemTypeRaw == "payable":
			itemType = "payable"
			dir = model.DirectionOut
		case strings.Contains(itemTypeRaw, "费") || itemTypeRaw == "expense":
			itemType = "expense"
			dir = model.DirectionOut
		default:
			if amt < 0 {
				itemType = "payable"
				dir = model.DirectionOut
			}
		}
		if amt < 0 {
			amt = -amt
		}

		txDate := time.Now().Format("2006-01-02")
		if idxDate >= 0 && cellAt(row, idxDate) != "" {
			parsed, err := ParseDate(cellAt(row, idxDate))
			if err != nil {
				res.ErrorRows = append(res.ErrorRows, RowError{RowNum: rowNum, Message: err.Error(), Raw: strings.Join(row, ",")})
				continue
			}
			txDate = parsed
		}
		dueDate := txDate
		if idxDue >= 0 && cellAt(row, idxDue) != "" {
			if pd, err := ParseDate(cellAt(row, idxDue)); err == nil {
				dueDate = pd
			}
		}

		dup := existingDocs[docNo] || seenDocs[docNo]
		if dup {
			res.DuplicateTxCount++
		}
		seenDocs[docNo] = true

		cp := cellAt(row, idxCP)
		res.OpenItemRows = append(res.OpenItemRows, ParsedOpenItemRow{
			RowNum:            rowNum,
			DocNo:             docNo,
			OrderNo:           cellAt(row, idxOrder),
			ItemType:          itemType,
			Direction:         dir,
			TxDate:            txDate,
			DueDate:           dueDate,
			AmountCents:       amt,
			Currency:          cur,
			Counterparty:      cp,
			CounterpartyClean: CleanText(cp, opts.CleanPatterns),
			Memo:              cellAt(row, idxMemo),
			DuplicateDocNo:    dup,
		})
		res.ValidRows++
	}
	return res, nil
}

// Commit parses, verifies duplicate file/tx_no protection, and writes inside a single SQLite transaction.
func Commit(database *sql.DB, raw []byte, opts ImportOptions, user *model.User) (*CommitResult, error) {
	preview, err := Preview(database, raw, opts)
	if err != nil {
		return nil, err
	}
	if preview.DuplicateFile {
		return &CommitResult{
			DuplicateFile:    true,
			InsertedRows:     0,
			SkippedRows:      preview.TotalRows,
			ErrorRows:        len(preview.ErrorRows),
			BalanceCheckOK:   preview.BalanceCheckOK,
			BalanceDiffCents: preview.BalanceDiffCents,
		}, nil
	}

	now := time.Now().UTC().Format(time.RFC3339)
	runID := "run-" + uuid.NewString()[:12]
	var userID int64
	userName := "System"
	if user != nil {
		userID = user.ID
		userName = user.Nickname
	}

	tx, err := database.Begin()
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	if opts.SourceType == "open_items" {
		inserted := 0
		skipped := 0
		entity := strings.TrimSpace(opts.EntityName)
		for _, r := range preview.OpenItemRows {
			if r.DuplicateDocNo {
				skipped++
				continue
			}
			resExec, err := tx.Exec(
				`INSERT OR IGNORE INTO open_items (
					id, entity_name, item_type, doc_no, order_no, source_system, external_ref,
					counterparty, counterparty_clean, tx_date, due_date, direction, amount_cents,
					currency, allocated_cents, remaining_cents, status, memo, owner_id, owner_name,
					department_id, version, created_at, updated_at
				) VALUES (?, ?, ?, ?, ?, 'import', ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'open', ?, ?, ?, 0, 1, ?, ?)`,
				"oi-"+uuid.NewString()[:12], entity, r.ItemType, r.DocNo, r.OrderNo, r.OrderNo,
				r.Counterparty, r.CounterpartyClean, r.TxDate, r.DueDate, r.Direction, r.AmountCents,
				r.Currency, r.AmountCents, r.Memo, userID, userName, now, now,
			)
			if err != nil {
				return nil, err
			}
			aff, _ := resExec.RowsAffected()
			if aff > 0 {
				inserted++
			} else {
				skipped++
			}
		}
		if _, err := tx.Exec(
			`INSERT INTO audit_logs (id, request_id, user_id, user_name, action, entity_type, entity_id, after_json, reason, source, created_at)
			 VALUES (?, '', ?, ?, 'import.open_items', 'statement_run', ?, ?, ?, 'ui', ?)`,
			"aud-"+uuid.NewString()[:12], userID, userName, runID,
			fmt.Sprintf(`{"file":%q,"inserted":%d,"skipped":%d}`, opts.FileName, inserted, skipped),
			"Import business open items", now,
		); err != nil {
			return nil, err
		}
		if err := tx.Commit(); err != nil {
			return nil, err
		}
		return &CommitResult{
			InsertedRows:   inserted,
			SkippedRows:    skipped,
			ErrorRows:      len(preview.ErrorRows),
			BalanceCheckOK: true,
			Errors:         preview.ErrorRows,
		}, nil
	}

	// Bank / Payment statement commit
	if opts.AccountID == "" {
		return nil, errors.New("account_id is required for bank/payment statement import")
	}
	var currency string
	var deptID int
	if err := tx.QueryRow(`SELECT currency, department_id FROM accounts WHERE id = ?`, opts.AccountID).Scan(&currency, &deptID); err != nil {
		return nil, fmt.Errorf("account not found: %w", err)
	}

	// Double-check file hash inside transaction
	var dupRunID string
	if err := tx.QueryRow(`SELECT id FROM statement_runs WHERE account_id = ? AND source_type = ? AND file_hash = ?`,
		opts.AccountID, opts.SourceType, preview.FileHash).Scan(&dupRunID); err == nil && dupRunID != "" {
		return &CommitResult{
			DuplicateFile: true,
			InsertedRows:  0,
			SkippedRows:   preview.TotalRows,
		}, nil
	}

	closingCents := preview.ComputedClosingCents
	if preview.DeclaredClosingCents != nil {
		closingCents = *preview.DeclaredClosingCents
	}

	inserted := 0
	skipped := 0
	susDups := 0
	insertedIDByRow := make(map[string]string)

	for _, r := range preview.BankRows {
		if r.DuplicateTxNo {
			skipped++
			continue
		}
		lineID := "bl-" + uuid.NewString()[:12]
		susDupOf := r.SuspectedDupOf
		if strings.HasPrefix(susDupOf, "row-") {
			if resolved, ok := insertedIDByRow[susDupOf]; ok {
				susDupOf = resolved
			}
		}
		susFlag := 0
		if r.SuspectedDuplicate {
			susFlag = 1
			susDups++
		}
		resExec, err := tx.Exec(
			`INSERT OR IGNORE INTO bank_lines (
				id, account_id, statement_run_id, period_key, tx_date, value_date, bank_tx_no,
				direction, amount_cents, currency, counterparty, counterparty_clean,
				memo, memo_clean, business_ref, status, allocated_cents, adjusted_cents, remaining_cents,
				suspected_duplicate, suspected_dup_of, department_id, version, created_at, updated_at
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0, 0, ?, ?, ?, ?, 1, ?, ?)`,
			lineID, opts.AccountID, runID, r.PeriodKey, r.TxDate, r.ValueDate, r.BankTxNo,
			r.Direction, r.AmountCents, currency, r.Counterparty, r.CounterpartyClean,
			r.Memo, r.MemoClean, r.BusinessRef, r.AmountCents,
			susFlag, susDupOf, deptID, now, now,
		)
		if err != nil {
			return nil, err
		}
		aff, _ := resExec.RowsAffected()
		if aff > 0 {
			inserted++
			insertedIDByRow[fmt.Sprintf("row-%d", r.RowNum)] = lineID
		} else {
			skipped++
		}
	}

	balOKInt := 0
	if preview.BalanceCheckOK {
		balOKInt = 1
	}
	run := &model.StatementRun{
		ID:                  runID,
		AccountID:           opts.AccountID,
		SourceType:          opts.SourceType,
		FileName:            opts.FileName,
		FileHash:            preview.FileHash,
		PeriodKey:           preview.InferredPeriodKey,
		Encoding:            preview.DetectedEncoding,
		OpeningBalanceCents: preview.OpeningBalanceCents,
		ClosingBalanceCents: closingCents,
		NetInflowCents:      preview.NetInflowCents,
		BalanceCheckOK:      preview.BalanceCheckOK,
		BalanceDiffCents:    preview.BalanceDiffCents,
		TotalRows:           preview.TotalRows,
		InsertedRows:        inserted,
		SkippedRows:         skipped,
		ErrorRows:           len(preview.ErrorRows),
		SuspectedDupRows:    susDups,
		Status:              "completed",
		CreatedBy:           userID,
		CreatedByName:       userName,
		CreatedAt:           now,
	}

	if _, err := tx.Exec(
		`INSERT INTO statement_runs (
			id, account_id, source_type, file_name, file_hash, period_key, encoding,
			opening_balance_cents, closing_balance_cents, net_inflow_cents, balance_check_ok, balance_diff_cents,
			total_rows, inserted_rows, skipped_rows, error_rows, suspected_dup_rows, status,
			created_by, created_by_name, created_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		run.ID, run.AccountID, run.SourceType, run.FileName, run.FileHash, run.PeriodKey, run.Encoding,
		run.OpeningBalanceCents, run.ClosingBalanceCents, run.NetInflowCents, balOKInt, run.BalanceDiffCents,
		run.TotalRows, run.InsertedRows, run.SkippedRows, run.ErrorRows, run.SuspectedDupRows, run.Status,
		run.CreatedBy, run.CreatedByName, run.CreatedAt,
	); err != nil {
		return nil, err
	}

	// Ensure a period row exists for the imported period_key
	if run.PeriodKey != "" {
		_, _ = tx.Exec(
			`INSERT OR IGNORE INTO periods (
				id, account_id, period_key, status, opening_balance_cents, expected_opening_cents,
				statement_closing_cents, book_closing_cents, version, updated_at
			) VALUES (?, ?, ?, 'open', ?, ?, ?, ?, 1, ?)`,
			"per-"+uuid.NewString()[:12], run.AccountID, run.PeriodKey,
			run.OpeningBalanceCents, run.OpeningBalanceCents, closingCents, run.OpeningBalanceCents, now,
		)
	}

	if _, err := tx.Exec(
		`INSERT INTO audit_logs (id, request_id, user_id, user_name, action, entity_type, entity_id, after_json, reason, source, created_at)
		 VALUES (?, '', ?, ?, 'import.statement', 'statement_run', ?, ?, ?, 'ui', ?)`,
		"aud-"+uuid.NewString()[:12], userID, userName, run.ID,
		fmt.Sprintf(`{"file":%q,"inserted":%d,"skipped":%d,"balance_ok":%v}`, run.FileName, inserted, skipped, run.BalanceCheckOK),
		"Statement import commit", now,
	); err != nil {
		return nil, err
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}

	return &CommitResult{
		Run:              run,
		InsertedRows:     inserted,
		SkippedRows:      skipped,
		ErrorRows:        len(preview.ErrorRows),
		SuspectedDupRows: susDups,
		BalanceCheckOK:   preview.BalanceCheckOK,
		BalanceDiffCents: preview.BalanceDiffCents,
		Errors:           preview.ErrorRows,
	}, nil
}
