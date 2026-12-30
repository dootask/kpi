package pdfops

import (
	"bytes"
	"errors"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/pdfcpu/pdfcpu/pkg/api"
	"github.com/pdfcpu/pdfcpu/pkg/pdfcpu/model"
)

var (
	ErrInvalidPDF      = errors.New("file is not a valid PDF document")
	ErrPasswordMissing = errors.New("password is required")
	ErrPagesMissing    = errors.New("page selection is required")
	ErrTooFewFiles     = errors.New("at least 2 PDF files are required for merging")
)

type EncryptOptions struct {
	UserPassword  string
	OwnerPassword string
	AllowPrint    bool
	AllowCopy     bool
	AllowModify   bool
	AllowAnnotate bool
}

type ProcessResult struct {
	Data         []byte
	OriginalSize int64
	OutputSize   int64
	SavedBytes   int64
	SavedPercent float64
	PageCount    int
	DurationMs   int64
}

type PageDimensionInfo struct {
	WidthPt  float64 `json:"widthPt"`
	HeightPt float64 `json:"heightPt"`
	WidthMm  float64 `json:"widthMm"`
	HeightMm float64 `json:"heightMm"`
	Label    string  `json:"label"`
}

type InspectResult struct {
	FileName           string              `json:"fileName"`
	FileSize           int64               `json:"fileSize"`
	Version            string              `json:"version"`
	PageCount          int                 `json:"pageCount"`
	Encrypted          bool                `json:"encrypted"`
	Linearized         bool                `json:"linearized"`
	Tagged             bool                `json:"tagged"`
	Watermarked        bool                `json:"watermarked"`
	HasForm            bool                `json:"hasForm"`
	HasSignatures      bool                `json:"hasSignatures"`
	HasBookmarks       bool                `json:"hasBookmarks"`
	UsingXRefStreams   bool                `json:"usingXRefStreams"`
	UsingObjectStreams bool                `json:"usingObjectStreams"`
	ValidStrict        bool                `json:"validStrict"`
	ValidRelaxed       bool                `json:"validRelaxed"`
	StrictError        string              `json:"strictError,omitempty"`
	RelaxedError       string              `json:"relaxedError,omitempty"`
	Title              string              `json:"title"`
	Author             string              `json:"author"`
	Subject            string              `json:"subject"`
	Creator            string              `json:"creator"`
	Producer           string              `json:"producer"`
	CreationDate       string              `json:"creationDate"`
	ModificationDate   string              `json:"modificationDate"`
	Keywords           []string            `json:"keywords"`
	PageSizes          []PageDimensionInfo `json:"pageSizes"`
	DurationMs         int64               `json:"durationMs"`
}

func IsPDFBytes(data []byte) bool {
	if len(data) < 5 {
		return false
	}
	// PDF header must appear within the first 1024 bytes per ISO 32000-1.
	limit := len(data)
	if limit > 1024 {
		limit = 1024
	}
	return bytes.Contains(data[:limit], []byte("%PDF-"))
}

func newBaseConfig() *model.Configuration {
	conf := model.NewDefaultConfiguration()
	conf.ValidationMode = model.ValidationRelaxed
	conf.WriteObjectStream = true
	conf.WriteXRefStream = true
	return conf
}

func Encrypt(input []byte, opts EncryptOptions) (*ProcessResult, error) {
	if !IsPDFBytes(input) {
		return nil, ErrInvalidPDF
	}
	userPW := opts.UserPassword
	ownerPW := opts.OwnerPassword
	if userPW == "" && ownerPW == "" {
		return nil, ErrPasswordMissing
	}
	if ownerPW == "" {
		ownerPW = userPW
	}

	start := time.Now()
	tmpDir, err := os.MkdirTemp("", "pdftools-enc-*")
	if err != nil {
		return nil, fmt.Errorf("create temp dir: %w", err)
	}
	defer os.RemoveAll(tmpDir)

	inPath := filepath.Join(tmpDir, "input.pdf")
	outPath := filepath.Join(tmpDir, "output.pdf")
	if err := os.WriteFile(inPath, input, 0o600); err != nil {
		return nil, fmt.Errorf("write input: %w", err)
	}

	pageCount, _ := api.PageCountFile(inPath)

	conf := model.NewAESConfiguration(userPW, ownerPW, 256)
	conf.ValidationMode = model.ValidationRelaxed

	perms := model.PermissionsNone
	if opts.AllowPrint {
		perms |= model.PermissionPrintRev2 | model.PermissionPrintRev3
	}
	if opts.AllowCopy {
		perms |= model.PermissionExtract | model.PermissionExtractRev3
	}
	if opts.AllowModify {
		perms |= model.PermissionModify | model.PermissionAssembleRev3
	}
	if opts.AllowAnnotate {
		perms |= model.PermissionModAnnFillForm | model.PermissionFillRev3
	}
	conf.Permissions = perms

	if err := api.EncryptFile(inPath, outPath, conf); err != nil {
		return nil, fmt.Errorf("encrypt pdf: %w", err)
	}

	outBytes, err := os.ReadFile(outPath)
	if err != nil {
		return nil, fmt.Errorf("read encrypted pdf: %w", err)
	}

	return &ProcessResult{
		Data:         outBytes,
		OriginalSize: int64(len(input)),
		OutputSize:   int64(len(outBytes)),
		PageCount:    pageCount,
		DurationMs:   time.Since(start).Milliseconds(),
	}, nil
}

func Decrypt(input []byte, password string) (*ProcessResult, error) {
	if !IsPDFBytes(input) {
		return nil, ErrInvalidPDF
	}
	if password == "" {
		return nil, ErrPasswordMissing
	}

	start := time.Now()
	tmpDir, err := os.MkdirTemp("", "pdftools-dec-*")
	if err != nil {
		return nil, fmt.Errorf("create temp dir: %w", err)
	}
	defer os.RemoveAll(tmpDir)

	inPath := filepath.Join(tmpDir, "input.pdf")
	outPath := filepath.Join(tmpDir, "output.pdf")
	if err := os.WriteFile(inPath, input, 0o600); err != nil {
		return nil, fmt.Errorf("write input: %w", err)
	}

	conf := newBaseConfig()
	conf.UserPW = password
	conf.OwnerPW = password

	if err := api.DecryptFile(inPath, outPath, conf); err != nil {
		return nil, fmt.Errorf("decrypt pdf: %w", err)
	}

	pageCount, _ := api.PageCountFile(outPath)
	outBytes, err := os.ReadFile(outPath)
	if err != nil {
		return nil, fmt.Errorf("read decrypted pdf: %w", err)
	}

	return &ProcessResult{
		Data:         outBytes,
		OriginalSize: int64(len(input)),
		OutputSize:   int64(len(outBytes)),
		PageCount:    pageCount,
		DurationMs:   time.Since(start).Milliseconds(),
	}, nil
}

func Optimize(input []byte) (*ProcessResult, error) {
	if !IsPDFBytes(input) {
		return nil, ErrInvalidPDF
	}

	start := time.Now()
	tmpDir, err := os.MkdirTemp("", "pdftools-opt-*")
	if err != nil {
		return nil, fmt.Errorf("create temp dir: %w", err)
	}
	defer os.RemoveAll(tmpDir)

	inPath := filepath.Join(tmpDir, "input.pdf")
	outPath := filepath.Join(tmpDir, "output.pdf")
	if err := os.WriteFile(inPath, input, 0o600); err != nil {
		return nil, fmt.Errorf("write input: %w", err)
	}

	conf := newBaseConfig()
	conf.Optimize = true
	conf.OptimizeDuplicateContentStreams = true
	conf.OptimizeResourceDicts = true
	conf.OptimizeBeforeWriting = true
	conf.StatsFileName = ""

	if err := api.OptimizeFile(inPath, outPath, conf); err != nil {
		return nil, fmt.Errorf("optimize pdf: %w", err)
	}

	pageCount, _ := api.PageCountFile(outPath)
	outBytes, err := os.ReadFile(outPath)
	if err != nil {
		return nil, fmt.Errorf("read optimized pdf: %w", err)
	}

	origSize := int64(len(input))
	optSize := int64(len(outBytes))
	saved := origSize - optSize
	pct := 0.0
	if origSize > 0 {
		pct = math.Round((float64(saved)/float64(origSize))*1000) / 10
	}

	return &ProcessResult{
		Data:         outBytes,
		OriginalSize: origSize,
		OutputSize:   optSize,
		SavedBytes:   saved,
		SavedPercent: pct,
		PageCount:    pageCount,
		DurationMs:   time.Since(start).Milliseconds(),
	}, nil
}

func Inspect(input []byte, fileName, password string) (*InspectResult, error) {
	if !IsPDFBytes(input) {
		return nil, ErrInvalidPDF
	}

	start := time.Now()
	tmpDir, err := os.MkdirTemp("", "pdftools-ins-*")
	if err != nil {
		return nil, fmt.Errorf("create temp dir: %w", err)
	}
	defer os.RemoveAll(tmpDir)

	inPath := filepath.Join(tmpDir, "input.pdf")
	if err := os.WriteFile(inPath, input, 0o600); err != nil {
		return nil, fmt.Errorf("write input: %w", err)
	}

	strictConf := model.NewDefaultConfiguration()
	strictConf.ValidationMode = model.ValidationStrict
	if password != "" {
		strictConf.UserPW = password
		strictConf.OwnerPW = password
	}
	strictErr := api.ValidateFile(inPath, strictConf)

	relaxedConf := model.NewDefaultConfiguration()
	relaxedConf.ValidationMode = model.ValidationRelaxed
	if password != "" {
		relaxedConf.UserPW = password
		relaxedConf.OwnerPW = password
	}
	relaxedErr := api.ValidateFile(inPath, relaxedConf)

	infoConf := model.NewDefaultConfiguration()
	infoConf.ValidationMode = model.ValidationRelaxed
	if password != "" {
		infoConf.UserPW = password
		infoConf.OwnerPW = password
	}

	info, infoErr := api.PDFInfo(bytes.NewReader(input), fileName, nil, false, infoConf)
	if infoErr != nil && relaxedErr != nil {
		// Check if it failed specifically due to missing/wrong password on encrypted PDF.
		res := &InspectResult{
			FileName:     fileName,
			FileSize:     int64(len(input)),
			Encrypted:    strings.Contains(strings.ToLower(infoErr.Error()), "password") || strings.Contains(strings.ToLower(infoErr.Error()), "encrypt"),
			ValidStrict:  false,
			ValidRelaxed: false,
			StrictError:  errText(strictErr),
			RelaxedError: errText(relaxedErr),
			Keywords:     []string{},
			PageSizes:    []PageDimensionInfo{},
			DurationMs:   time.Since(start).Milliseconds(),
		}
		return res, nil
	}

	res := &InspectResult{
		FileName:     fileName,
		FileSize:     int64(len(input)),
		ValidStrict:  strictErr == nil,
		ValidRelaxed: relaxedErr == nil,
		StrictError:  errText(strictErr),
		RelaxedError: errText(relaxedErr),
		Keywords:     []string{},
		PageSizes:    []PageDimensionInfo{},
		DurationMs:   time.Since(start).Milliseconds(),
	}

	if info != nil {
		res.Version = info.Version
		res.PageCount = info.PageCount
		res.Encrypted = info.Encrypted
		res.Linearized = info.Linearized
		res.Tagged = info.Tagged
		res.Watermarked = info.Watermarked
		res.HasForm = info.Form
		res.HasSignatures = info.Signatures
		res.HasBookmarks = info.Outlines
		res.UsingXRefStreams = info.UsingXRefStreams
		res.UsingObjectStreams = info.UsingObjectStreams
		res.Title = strings.TrimSpace(info.Title)
		res.Author = strings.TrimSpace(info.Author)
		res.Subject = strings.TrimSpace(info.Subject)
		res.Creator = strings.TrimSpace(info.Creator)
		res.Producer = strings.TrimSpace(info.Producer)
		res.CreationDate = strings.TrimSpace(info.CreationDate)
		res.ModificationDate = strings.TrimSpace(info.ModificationDate)
		if len(info.Keywords) > 0 {
			res.Keywords = info.Keywords
		}

		dimSet := make(map[[2]float64]struct{})
		dims := make([]PageDimensionInfo, 0, len(info.PageDimensions)+len(info.Dimensions))
		addDim := func(wPt, hPt, wMm, hMm float64) {
			key := [2]float64{wPt, hPt}
			if _, exists := dimSet[key]; exists {
				return
			}
			dimSet[key] = struct{}{}
			dims = append(dims, PageDimensionInfo{
				WidthPt:  wPt,
				HeightPt: hPt,
				WidthMm:  wMm,
				HeightMm: hMm,
				Label:    classifyPageSize(wMm, hMm),
			})
		}
		for d := range info.PageDimensions {
			mm := d.ToMillimetres()
			addDim(round1(d.Width), round1(d.Height), round1(mm.Width), round1(mm.Height))
		}
		for _, d := range info.Dimensions {
			mm := d.ToMillimetres()
			addDim(round1(d.Width), round1(d.Height), round1(mm.Width), round1(mm.Height))
		}
		sort.Slice(dims, func(i, j int) bool {
			if dims[i].WidthPt != dims[j].WidthPt {
				return dims[i].WidthPt < dims[j].WidthPt
			}
			return dims[i].HeightPt < dims[j].HeightPt
		})
		res.PageSizes = dims
	}

	return res, nil
}

func Merge(inputs [][]byte) (*ProcessResult, error) {
	if len(inputs) < 2 {
		return nil, ErrTooFewFiles
	}
	var totalOrig int64
	for i, b := range inputs {
		if !IsPDFBytes(b) {
			return nil, fmt.Errorf("file #%d: %w", i+1, ErrInvalidPDF)
		}
		totalOrig += int64(len(b))
	}

	start := time.Now()
	tmpDir, err := os.MkdirTemp("", "pdftools-mrg-*")
	if err != nil {
		return nil, fmt.Errorf("create temp dir: %w", err)
	}
	defer os.RemoveAll(tmpDir)

	inPaths := make([]string, 0, len(inputs))
	for i, b := range inputs {
		p := filepath.Join(tmpDir, fmt.Sprintf("in-%03d.pdf", i))
		if err := os.WriteFile(p, b, 0o600); err != nil {
			return nil, fmt.Errorf("write input #%d: %w", i+1, err)
		}
		inPaths = append(inPaths, p)
	}
	outPath := filepath.Join(tmpDir, "merged.pdf")

	conf := newBaseConfig()
	if err := api.MergeCreateFile(inPaths, outPath, false, conf); err != nil {
		return nil, fmt.Errorf("merge pdfs: %w", err)
	}

	pageCount, _ := api.PageCountFile(outPath)
	outBytes, err := os.ReadFile(outPath)
	if err != nil {
		return nil, fmt.Errorf("read merged pdf: %w", err)
	}

	return &ProcessResult{
		Data:         outBytes,
		OriginalSize: totalOrig,
		OutputSize:   int64(len(outBytes)),
		PageCount:    pageCount,
		DurationMs:   time.Since(start).Milliseconds(),
	}, nil
}

func SplitExtract(input []byte, pagesSpec string) (*ProcessResult, error) {
	if !IsPDFBytes(input) {
		return nil, ErrInvalidPDF
	}
	pages := parsePageSpecList(pagesSpec)
	if len(pages) == 0 {
		return nil, ErrPagesMissing
	}

	start := time.Now()
	tmpDir, err := os.MkdirTemp("", "pdftools-spl-*")
	if err != nil {
		return nil, fmt.Errorf("create temp dir: %w", err)
	}
	defer os.RemoveAll(tmpDir)

	inPath := filepath.Join(tmpDir, "input.pdf")
	outPath := filepath.Join(tmpDir, "extracted.pdf")
	if err := os.WriteFile(inPath, input, 0o600); err != nil {
		return nil, fmt.Errorf("write input: %w", err)
	}

	conf := newBaseConfig()
	if err := api.CollectFile(inPath, outPath, pages, conf); err != nil {
		return nil, fmt.Errorf("extract pages: %w", err)
	}

	pageCount, _ := api.PageCountFile(outPath)
	outBytes, err := os.ReadFile(outPath)
	if err != nil {
		return nil, fmt.Errorf("read extracted pdf: %w", err)
	}

	return &ProcessResult{
		Data:         outBytes,
		OriginalSize: int64(len(input)),
		OutputSize:   int64(len(outBytes)),
		PageCount:    pageCount,
		DurationMs:   time.Since(start).Milliseconds(),
	}, nil
}

func parsePageSpecList(raw string) []string {
	raw = strings.ReplaceAll(raw, "，", ",")
	parts := strings.Split(raw, ",")
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		p = strings.TrimSpace(p)
		if p != "" {
			out = append(out, p)
		}
	}
	return out
}

func errText(err error) string {
	if err == nil {
		return ""
	}
	return err.Error()
}

func round1(v float64) float64 {
	return math.Round(v*10) / 10
}

func classifyPageSize(wMm, hMm float64) string {
	short, long := wMm, hMm
	orient := "Portrait"
	if wMm > hMm {
		short, long = hMm, wMm
		orient = "Landscape"
	}
	near := func(a, b float64) bool {
		return math.Abs(a-b) <= 3.0
	}
	switch {
	case near(short, 210) && near(long, 297):
		return "A4 " + orient
	case near(short, 297) && near(long, 420):
		return "A3 " + orient
	case near(short, 148) && near(long, 210):
		return "A5 " + orient
	case near(short, 215.9) && near(long, 279.4):
		return "Letter " + orient
	case near(short, 215.9) && near(long, 355.6):
		return "Legal " + orient
	case near(short, 176) && near(long, 250):
		return "B5 " + orient
	default:
		return fmt.Sprintf("%.0f×%.0f mm", wMm, hMm)
	}
}
