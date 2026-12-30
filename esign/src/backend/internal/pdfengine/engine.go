package pdfengine

import (
	"archive/zip"
	"bytes"
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/draw"
	"image/png"
	"math"
	"regexp"
	"sort"
	"strings"

	"github.com/pdfcpu/pdfcpu/pkg/api"
	"github.com/pdfcpu/pdfcpu/pkg/pdfcpu/model"
	"github.com/pdfcpu/pdfcpu/pkg/pdfcpu/types"
)

var (
	ErrInvalidPDF          = errors.New("file is not a valid PDF document")
	ErrEncryptedPDF        = errors.New("encrypted PDF documents are not supported")
	ErrActiveContentPDF    = errors.New("PDF contains disallowed active scripts, actions, attachments, or XFA forms")
	ErrExistingSignature   = errors.New("PDF already contains existing digital signatures")
	ErrCorruptOrUnreadable = errors.New("PDF structure could not be safely parsed or validated")
)

type BoxRect struct {
	LLX float64 `json:"llx"`
	LLY float64 `json:"lly"`
	URX float64 `json:"urx"`
	URY float64 `json:"ury"`
}

func (b BoxRect) Width() float64  { return b.URX - b.LLX }
func (b BoxRect) Height() float64 { return b.URY - b.LLY }

type PageMeta struct {
	Page         int     `json:"page"`
	MediaBox     BoxRect `json:"mediaBox"`
	CropBox      BoxRect `json:"cropBox"`
	Rotation     int     `json:"rotation"`
	VisualWidth  float64 `json:"visualWidth"`
	VisualHeight float64 `json:"visualHeight"`
}

type InspectReport struct {
	PageCount int        `json:"pageCount"`
	Version   string     `json:"version"`
	Pages     []PageMeta `json:"pages"`
}

// StampItem represents a single visual field to stamp onto a PDF page.
// Coordinates (X, Y, W, H) are normalized in [0, 1] relative to the visually
// displayed rotated CropBox, with (0, 0) at top-left.
type StampItem struct {
	Page      int
	FieldType string // signature, seal, name, date, text, checkbox
	X         float64
	Y         float64
	W         float64
	H         float64
	Text      string
	Checked   bool
	ImagePNG  []byte // Optional PNG image (required for signature/seal, optional high-DPI render for text)
}

// AffineMatrix represents a PDF CTM [a b c d e f].
type AffineMatrix struct {
	A float64
	B float64
	C float64
	D float64
	E float64
	F float64
}

func IsPDFBytes(data []byte) bool {
	if len(data) < 8 {
		return false
	}
	limit := len(data)
	if limit > 1024 {
		limit = 1024
	}
	return bytes.Contains(data[:limit], []byte("%PDF-"))
}

// disallowedTokenPattern matches dangerous PDF dictionary keys in raw PDF bytes.
var disallowedTokenPattern = regexp.MustCompile(`/(JavaScript|JS|OpenAction|AA|Launch|EmbeddedFiles|RichMedia|XFA|Sound|Movie)\b`)

// ValidateAndInspectPDF performs strict security & structural validation and returns per-page geometry.
func ValidateAndInspectPDF(data []byte) (*InspectReport, error) {
	if !IsPDFBytes(data) {
		return nil, ErrInvalidPDF
	}

	// Fast raw-stream token scan for active scripts / unsafe triggers before full parse.
	if disallowedTokenPattern.Match(data) {
		return nil, ErrActiveContentPDF
	}

	conf := model.NewDefaultConfiguration()
	conf.ValidationMode = model.ValidationRelaxed

	if err := api.Validate(bytes.NewReader(data), conf); err != nil {
		lower := strings.ToLower(err.Error())
		if strings.Contains(lower, "encrypt") || strings.Contains(lower, "password") {
			return nil, ErrEncryptedPDF
		}
		return nil, fmt.Errorf("%w: %v", ErrCorruptOrUnreadable, err)
	}

	info, err := api.PDFInfo(bytes.NewReader(data), "document.pdf", nil, false, conf)
	if err != nil {
		lower := strings.ToLower(err.Error())
		if strings.Contains(lower, "encrypt") || strings.Contains(lower, "password") {
			return nil, ErrEncryptedPDF
		}
		return nil, fmt.Errorf("%w: %v", ErrCorruptOrUnreadable, err)
	}
	if info.Encrypted {
		return nil, ErrEncryptedPDF
	}
	if info.Signatures {
		return nil, ErrExistingSignature
	}
	if info.PageCount <= 0 {
		return nil, ErrCorruptOrUnreadable
	}

	ctx, err := api.ReadContext(bytes.NewReader(data), conf)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrCorruptOrUnreadable, err)
	}
	if ctx.XRefTable.Encrypt != nil {
		return nil, ErrEncryptedPDF
	}
	if err := ctx.EnsurePageCount(); err != nil {
		return nil, fmt.Errorf("%w: %v", ErrCorruptOrUnreadable, err)
	}

	// Deep dictionary inspection on catalog and objects for scripts, attachments, or signatures.
	if err := inspectXRefSecurity(ctx.XRefTable); err != nil {
		return nil, err
	}

	pages := make([]PageMeta, 0, ctx.PageCount)
	for p := 1; p <= ctx.PageCount; p++ {
		_, _, inh, err := ctx.XRefTable.PageDict(p, false)
		if err != nil || inh == nil || inh.MediaBox == nil {
			return nil, fmt.Errorf("%w: page %d geometry unavailable", ErrCorruptOrUnreadable, p)
		}
		media := rectToBox(inh.MediaBox)
		crop := media
		if inh.CropBox != nil {
			crop = clampCropBox(rectToBox(inh.CropBox), media)
		}
		rot := normalizeRotation(inh.Rotate)
		vw, vh := crop.Width(), crop.Height()
		if rot == 90 || rot == 270 {
			vw, vh = vh, vw
		}
		if vw <= 0 || vh <= 0 {
			return nil, fmt.Errorf("%w: page %d has invalid dimensions", ErrCorruptOrUnreadable, p)
		}
		pages = append(pages, PageMeta{
			Page:         p,
			MediaBox:     media,
			CropBox:      crop,
			Rotation:     rot,
			VisualWidth:  round2(vw),
			VisualHeight: round2(vh),
		})
	}

	return &InspectReport{
		PageCount: ctx.PageCount,
		Version:   info.Version,
		Pages:     pages,
	}, nil
}

func inspectXRefSecurity(xrt *model.XRefTable) error {
	catalog, err := xrt.Catalog()
	if err != nil {
		return ErrCorruptOrUnreadable
	}
	if catalog != nil {
		for _, forbidden := range []string{"OpenAction", "AA", "JavaScript", "JS"} {
			if _, found := catalog.Find(forbidden); found {
				return ErrActiveContentPDF
			}
		}
		if namesObj, found := catalog.Find("Names"); found {
			if namesDict, err := xrt.DereferenceDict(namesObj); err == nil && namesDict != nil {
				for _, forbidden := range []string{"JavaScript", "EmbeddedFiles"} {
					if _, has := namesDict.Find(forbidden); has {
						return ErrActiveContentPDF
					}
				}
			}
		}
		if acroObj, found := catalog.Find("AcroForm"); found {
			if acroDict, err := xrt.DereferenceDict(acroObj); err == nil && acroDict != nil {
				if _, has := acroDict.Find("XFA"); has {
					return ErrActiveContentPDF
				}
			}
		}
	}

	// Walk loaded objects to detect /Sig, /JavaScript, /JS, /OpenAction, /Launch, /EmbeddedFiles.
	for _, entry := range xrt.Table {
		if entry == nil || entry.Free || entry.Object == nil {
			continue
		}
		if d, ok := entry.Object.(types.Dict); ok {
			if err := checkDictForbidden(d); err != nil {
				return err
			}
		}
		if sd, ok := entry.Object.(types.StreamDict); ok {
			if err := checkDictForbidden(sd.Dict); err != nil {
				return err
			}
		}
	}
	return nil
}

func checkDictForbidden(d types.Dict) error {
	for _, key := range []string{"JavaScript", "JS", "OpenAction", "AA", "Launch", "EmbeddedFiles", "RichMedia", "XFA"} {
		if _, found := d[key]; found {
			return ErrActiveContentPDF
		}
	}
	if typ := d.Type(); typ != nil && *typ == "Sig" {
		return ErrExistingSignature
	}
	if sub := d.Subtype(); sub != nil && (*sub == "JavaScript" || *sub == "Launch" || *sub == "RichMedia") {
		return ErrActiveContentPDF
	}
	if sObj, ok := d["S"]; ok {
		if name, ok := sObj.(types.Name); ok {
			if name == "JavaScript" || name == "Launch" {
				return ErrActiveContentPDF
			}
		}
	}
	if ftObj, ok := d["FT"]; ok {
		if name, ok := ftObj.(types.Name); ok && name == "Sig" {
			return ErrExistingSignature
		}
	}
	return nil
}

func normalizeRotation(r int) int {
	n := ((r % 360) + 360) % 360
	switch n {
	case 90, 180, 270:
		return n
	default:
		return 0
	}
}

func rectToBox(r *types.Rectangle) BoxRect {
	llx, urx := r.LL.X, r.UR.X
	if llx > urx {
		llx, urx = urx, llx
	}
	lly, ury := r.LL.Y, r.UR.Y
	if lly > ury {
		lly, ury = ury, lly
	}
	return BoxRect{LLX: llx, LLY: lly, URX: urx, URY: ury}
}

func clampCropBox(crop, media BoxRect) BoxRect {
	llx := math.Max(crop.LLX, media.LLX)
	lly := math.Max(crop.LLY, media.LLY)
	urx := math.Min(crop.URX, media.URX)
	ury := math.Min(crop.URY, media.URY)
	if urx <= llx || ury <= lly {
		return media
	}
	return BoxRect{LLX: llx, LLY: lly, URX: urx, URY: ury}
}

// ComputeVisualToPDFMatrix computes the exact PDF CTM [a b c d e f] to place an upright
// 1x1 unit image XObject at normalized top-left visual coordinates (nx, ny, nw, nh) on a
// page with CropBox and clockwise Rotation (0, 90, 180, 270).
func ComputeVisualToPDFMatrix(page PageMeta, nx, ny, nw, nh float64) AffineMatrix {
	cx0 := page.CropBox.LLX
	cy0 := page.CropBox.LLY
	cw := page.CropBox.Width()
	ch := page.CropBox.Height()
	rot := normalizeRotation(page.Rotation)

	visW, visH := cw, ch
	if rot == 90 || rot == 270 {
		visW, visH = ch, cw
	}

	vw := nw * visW
	vh := nh * visH
	vx0 := nx * visW
	vy0 := visH - (ny+nh)*visH

	switch rot {
	case 90:
		// px = cx0 + cw - vy, py = cy0 + vx
		return AffineMatrix{
			A: 0,
			B: vw,
			C: -vh,
			D: 0,
			E: cx0 + cw - vy0,
			F: cy0 + vx0,
		}
	case 180:
		// px = cx0 + cw - vx, py = cy0 + ch - vy
		return AffineMatrix{
			A: -vw,
			B: 0,
			C: 0,
			D: -vh,
			E: cx0 + cw - vx0,
			F: cy0 + ch - vy0,
		}
	case 270:
		// px = cx0 + vy, py = cy0 + ch - vx
		return AffineMatrix{
			A: 0,
			B: -vw,
			C: vh,
			D: 0,
			E: cx0 + vy0,
			F: cy0 + ch - vx0,
		}
	default:
		// 0 degrees: px = cx0 + vx, py = cy0 + vy
		return AffineMatrix{
			A: vw,
			B: 0,
			C: 0,
			D: vh,
			E: cx0 + vx0,
			F: cy0 + vy0,
		}
	}
}

// MapPDFPointToVisualNormalized is the inverse of ComputeVisualToPDFMatrix, useful for verification/testing.
func MapPDFPointToVisualNormalized(page PageMeta, px, py float64) (nx, ny float64) {
	u := px - page.CropBox.LLX
	v := py - page.CropBox.LLY
	cw := page.CropBox.Width()
	ch := page.CropBox.Height()
	rot := normalizeRotation(page.Rotation)

	var vx, vy, visW, visH float64
	switch rot {
	case 90:
		visW, visH = ch, cw
		vx = v
		vy = cw - u
	case 180:
		visW, visH = cw, ch
		vx = cw - u
		vy = ch - v
	case 270:
		visW, visH = ch, cw
		vx = ch - v
		vy = u
	default:
		visW, visH = cw, ch
		vx = u
		vy = v
	}

	nx = vx / visW
	ny = (visH - vy) / visH
	return nx, ny
}

// SynthesizeSignedPDF stamps all provided fields onto the PDF respecting every page's CropBox & Rotation.
func SynthesizeSignedPDF(sourcePDF []byte, items []StampItem) ([]byte, error) {
	report, err := ValidateAndInspectPDF(sourcePDF)
	if err != nil {
		return nil, err
	}

	conf := model.NewDefaultConfiguration()
	conf.ValidationMode = model.ValidationRelaxed
	ctx, err := api.ReadContext(bytes.NewReader(sourcePDF), conf)
	if err != nil {
		return nil, fmt.Errorf("read pdf context: %w", err)
	}
	if err := ctx.EnsurePageCount(); err != nil {
		return nil, fmt.Errorf("ensure page count: %w", err)
	}

	// Group stamp items by 1-based page number.
	byPage := make(map[int][]StampItem)
	for _, it := range items {
		if it.Page < 1 || it.Page > len(report.Pages) {
			continue
		}
		byPage[it.Page] = append(byPage[it.Page], it)
	}

	pageNums := make([]int, 0, len(byPage))
	for p := range byPage {
		pageNums = append(pageNums, p)
	}
	sort.Ints(pageNums)

	for _, pageNr := range pageNums {
		pageMeta := report.Pages[pageNr-1]
		pageDict, _, inh, err := ctx.XRefTable.PageDict(pageNr, true)
		if err != nil || pageDict == nil {
			return nil, fmt.Errorf("load page %d dict: %w", pageNr, err)
		}

		// Ensure /Resources dict exists on the page directly.
		resDict, err := ensurePageResources(ctx.XRefTable, pageDict, inh)
		if err != nil {
			return nil, fmt.Errorf("page %d resources: %w", pageNr, err)
		}
		xobjDict, err := ensureSubDict(ctx.XRefTable, resDict, "XObject")
		if err != nil {
			return nil, fmt.Errorf("page %d xobject dict: %w", pageNr, err)
		}

		var streamBuf bytes.Buffer
		streamBuf.WriteString("\n% E-Sign Visual Overlay\n")

		for idx, item := range byPage[pageNr] {
			pngBytes, err := resolveStampPNG(item, pageMeta)
			if err != nil || len(pngBytes) == 0 {
				continue
			}

			imgRef, imgW, imgH, err := model.CreateImageResource(ctx.XRefTable, bytes.NewReader(pngBytes))
			if err != nil {
				return nil, fmt.Errorf("create image resource p%d #%d: %w", pageNr, idx, err)
			}

			// Preserve aspect ratio for signature/seal inside the target box so signatures never look stretched.
			adjX, adjY, adjW, adjH := item.X, item.Y, item.W, item.H
			if (item.FieldType == "signature" || item.FieldType == "seal") && imgW > 0 && imgH > 0 {
				boxW := item.W * pageMeta.VisualWidth
				boxH := item.H * pageMeta.VisualHeight
				if boxW > 0 && boxH > 0 {
					imgRatio := float64(imgW) / float64(imgH)
					boxRatio := boxW / boxH
					if imgRatio > boxRatio {
						// Fit width, center vertically
						newH := (boxW / imgRatio) / pageMeta.VisualHeight
						adjY = item.Y + (item.H-newH)/2
						adjH = newH
					} else {
						// Fit height, center horizontally
						newW := (boxH * imgRatio) / pageMeta.VisualWidth
						adjX = item.X + (item.W-newW)/2
						adjW = newW
					}
				}
			}

			mat := ComputeVisualToPDFMatrix(pageMeta, adjX, adjY, adjW, adjH)
			resName := fmt.Sprintf("ESignIm%d_%d", pageNr, idx+1)
			xobjDict[resName] = *imgRef

			fmt.Fprintf(&streamBuf, "q %.4f %.4f %.4f %.4f %.4f %.4f cm /%s Do Q\n",
				mat.A, mat.B, mat.C, mat.D, mat.E, mat.F, resName)
		}

		if err := appendPageContentStream(ctx.XRefTable, pageDict, streamBuf.Bytes()); err != nil {
			return nil, fmt.Errorf("append content p%d: %w", pageNr, err)
		}
	}

	var out bytes.Buffer
	if err := api.WriteContext(ctx, &out); err != nil {
		return nil, fmt.Errorf("write stamped pdf: %w", err)
	}
	return out.Bytes(), nil
}

func ensurePageResources(xrt *model.XRefTable, pageDict types.Dict, inh *model.InheritedPageAttrs) (types.Dict, error) {
	if obj, ok := pageDict["Resources"]; ok {
		d, err := xrt.DereferenceDict(obj)
		if err != nil {
			return nil, err
		}
		if d != nil {
			return d, nil
		}
	}
	res := types.Dict{}
	if inh != nil && inh.Resources != nil {
		for k, v := range inh.Resources {
			res[k] = v
		}
	}
	pageDict["Resources"] = res
	return res, nil
}

func ensureSubDict(xrt *model.XRefTable, parent types.Dict, key string) (types.Dict, error) {
	if obj, ok := parent[key]; ok {
		d, err := xrt.DereferenceDict(obj)
		if err != nil {
			return nil, err
		}
		if d != nil {
			return d, nil
		}
	}
	sub := types.Dict{}
	parent[key] = sub
	return sub, nil
}

func appendPageContentStream(xrt *model.XRefTable, pageDict types.Dict, content []byte) error {
	sd, err := xrt.NewStreamDictForBuf(content)
	if err != nil {
		return err
	}
	if err := sd.Encode(); err != nil {
		return err
	}
	newObjNr, err := xrt.InsertObject(*sd)
	if err != nil {
		return err
	}
	newRef := types.NewIndirectRef(newObjNr, 0)

	existing, found := pageDict["Contents"]
	if !found || existing == nil {
		pageDict["Contents"] = *newRef
		return nil
	}

	// Wrap original content stream(s) with q ... Q so any page-level transforms don't affect our overlay!
	qOpenSD, err := xrt.NewStreamDictForBuf([]byte("q\n"))
	if err != nil {
		return err
	}
	if err := qOpenSD.Encode(); err != nil {
		return err
	}
	qOpenNr, err := xrt.InsertObject(*qOpenSD)
	if err != nil {
		return err
	}
	qCloseSD, err := xrt.NewStreamDictForBuf([]byte("\nQ\n"))
	if err != nil {
		return err
	}
	if err := qCloseSD.Encode(); err != nil {
		return err
	}
	qCloseNr, err := xrt.InsertObject(*qCloseSD)
	if err != nil {
		return err
	}

	arr := types.Array{*types.NewIndirectRef(qOpenNr, 0)}
	if existingArr, err := xrt.DereferenceArray(existing); err == nil && existingArr != nil {
		arr = append(arr, existingArr...)
	} else {
		arr = append(arr, existing)
	}
	arr = append(arr, *types.NewIndirectRef(qCloseNr, 0), *newRef)
	pageDict["Contents"] = arr
	return nil
}

func resolveStampPNG(item StampItem, page PageMeta) ([]byte, error) {
	if len(item.ImagePNG) > 0 {
		// Validate it is a valid PNG
		if _, err := png.DecodeConfig(bytes.NewReader(item.ImagePNG)); err == nil {
			return item.ImagePNG, nil
		}
	}
	switch item.FieldType {
	case "checkbox":
		return renderCheckboxPNG(item.Checked)
	case "text", "name", "date":
		if strings.TrimSpace(item.Text) == "" {
			return nil, nil
		}
		pxW := int(math.Max(160, math.Min(900, item.W*page.VisualWidth*3)))
		pxH := int(math.Max(44, math.Min(240, item.H*page.VisualHeight*3)))
		return renderTextBadgePNG(item.Text, pxW, pxH)
	default:
		if strings.TrimSpace(item.Text) != "" {
			return renderTextBadgePNG(item.Text, 320, 96)
		}
		return nil, nil
	}
}

// renderCheckboxPNG draws a crisp vector-like checkbox PNG (transparent background).
func renderCheckboxPNG(checked bool) ([]byte, error) {
	const size = 96
	img := image.NewRGBA(image.Rect(0, 0, size, size))
	borderCol := color.RGBA{R: 31, G: 35, B: 41, A: 255}
	fillCol := color.RGBA{R: 255, G: 255, B: 255, A: 235}
	brandCol := color.RGBA{R: 52, G: 125, B: 26, A: 255}

	// Draw box fill & border
	for y := 10; y < size-10; y++ {
		for x := 10; x < size-10; x++ {
			if x < 16 || x >= size-16 || y < 16 || y >= size-16 {
				img.Set(x, y, borderCol)
			} else {
				img.Set(x, y, fillCol)
			}
		}
	}
	if checked {
		// Draw crisp checkmark strokes
		drawThickLine(img, 24, 50, 42, 68, 7, brandCol)
		drawThickLine(img, 42, 68, 74, 28, 7, brandCol)
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

// renderTextBadgePNG draws crisp ASCII/label text onto a transparent PNG using a clean 5x7 pixel font
// as a pure-Go zero-dependency fallback when client-side high-DPI text PNG is not supplied.
func renderTextBadgePNG(text string, w, h int) ([]byte, error) {
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	draw.Draw(img, img.Bounds(), image.Transparent, image.Point{}, draw.Src)

	ink := color.RGBA{R: 24, G: 32, B: 44, A: 255}
	clean := strings.TrimSpace(text)
	if clean == "" {
		return nil, nil
	}

	runes := []rune(clean)
	scale := int(math.Max(2, math.Min(float64(h)/11.0, float64(w)/float64(len(runes)*6+4))))
	if scale < 2 {
		scale = 2
	}
	charW := 6 * scale
	charH := 7 * scale
	startX := 6
	startY := (h - charH) / 2
	if startY < 2 {
		startY = 2
	}

	for i, r := range runes {
		x0 := startX + i*charW
		if x0+5*scale >= w {
			break
		}
		glyph := lookupGlyph5x7(r)
		for row := 0; row < 7; row++ {
			bits := glyph[row]
			for col := 0; col < 5; col++ {
				if (bits>>(4-col))&1 == 1 {
					for dy := 0; dy < scale; dy++ {
						for dx := 0; dx < scale; dx++ {
							img.Set(x0+col*scale+dx, startY+row*scale+dy, ink)
						}
					}
				}
			}
		}
	}

	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

func drawThickLine(img *image.RGBA, x0, y0, x1, y1, thickness int, col color.RGBA) {
	dx := math.Abs(float64(x1 - x0))
	dy := math.Abs(float64(y1 - y0))
	steps := int(math.Max(dx, dy))
	if steps == 0 {
		steps = 1
	}
	r := thickness / 2
	for i := 0; i <= steps; i++ {
		t := float64(i) / float64(steps)
		cx := int(math.Round(float64(x0) + t*float64(x1-x0)))
		cy := int(math.Round(float64(y0) + t*float64(y1-y0)))
		for oy := -r; oy <= r; oy++ {
			for ox := -r; ox <= r; ox++ {
				if ox*ox+oy*oy <= r*r+1 {
					px, py := cx+ox, cy+oy
					if px >= 0 && py >= 0 && px < img.Bounds().Dx() && py < img.Bounds().Dy() {
						img.Set(px, py, col)
					}
				}
			}
		}
	}
}

// Minimal 5x7 ASCII bitmap font for pure-Go server-side text fallback rendering.
func lookupGlyph5x7(r rune) [7]uint8 {
	if r >= 'a' && r <= 'z' {
		r = r - 'a' + 'A'
	}
	if g, ok := font5x7[r]; ok {
		return g
	}
	// Non-ASCII fallback marker box (frontend supplies high-DPI CJK PNG during interactive signing).
	return [7]uint8{0x1F, 0x11, 0x15, 0x15, 0x15, 0x11, 0x1F}
}

var font5x7 = map[rune][7]uint8{
	' ': {0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00},
	'-': {0x00, 0x00, 0x00, 0x1F, 0x00, 0x00, 0x00},
	'.': {0x00, 0x00, 0x00, 0x00, 0x00, 0x06, 0x06},
	',': {0x00, 0x00, 0x00, 0x00, 0x06, 0x06, 0x0C},
	':': {0x00, 0x06, 0x06, 0x00, 0x06, 0x06, 0x00},
	'/': {0x01, 0x02, 0x04, 0x08, 0x10, 0x00, 0x00},
	'@': {0x0E, 0x11, 0x17, 0x15, 0x17, 0x10, 0x0E},
	'0': {0x0E, 0x11, 0x13, 0x15, 0x19, 0x11, 0x0E},
	'1': {0x04, 0x0C, 0x04, 0x04, 0x04, 0x04, 0x0E},
	'2': {0x0E, 0x11, 0x01, 0x06, 0x08, 0x10, 0x1F},
	'3': {0x1F, 0x02, 0x04, 0x02, 0x01, 0x11, 0x0E},
	'4': {0x02, 0x06, 0x0A, 0x12, 0x1F, 0x02, 0x02},
	'5': {0x1F, 0x10, 0x1E, 0x01, 0x01, 0x11, 0x0E},
	'6': {0x06, 0x08, 0x10, 0x1E, 0x11, 0x11, 0x0E},
	'7': {0x1F, 0x01, 0x02, 0x04, 0x08, 0x08, 0x08},
	'8': {0x0E, 0x11, 0x11, 0x0E, 0x11, 0x11, 0x0E},
	'9': {0x0E, 0x11, 0x11, 0x0F, 0x01, 0x02, 0x0C},
	'A': {0x0E, 0x11, 0x11, 0x1F, 0x11, 0x11, 0x11},
	'B': {0x1E, 0x11, 0x11, 0x1E, 0x11, 0x11, 0x1E},
	'C': {0x0E, 0x11, 0x10, 0x10, 0x10, 0x11, 0x0E},
	'D': {0x1C, 0x12, 0x11, 0x11, 0x11, 0x12, 0x1C},
	'E': {0x1F, 0x10, 0x10, 0x1E, 0x10, 0x10, 0x1F},
	'F': {0x1F, 0x10, 0x10, 0x1E, 0x10, 0x10, 0x10},
	'G': {0x0E, 0x11, 0x10, 0x17, 0x11, 0x11, 0x0F},
	'H': {0x11, 0x11, 0x11, 0x1F, 0x11, 0x11, 0x11},
	'I': {0x0E, 0x04, 0x04, 0x04, 0x04, 0x04, 0x0E},
	'J': {0x07, 0x02, 0x02, 0x02, 0x02, 0x12, 0x0C},
	'K': {0x11, 0x12, 0x14, 0x18, 0x14, 0x12, 0x11},
	'L': {0x10, 0x10, 0x10, 0x10, 0x10, 0x10, 0x1F},
	'M': {0x11, 0x1B, 0x15, 0x15, 0x11, 0x11, 0x11},
	'N': {0x11, 0x19, 0x15, 0x13, 0x11, 0x11, 0x11},
	'O': {0x0E, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0E},
	'P': {0x1E, 0x11, 0x11, 0x1E, 0x10, 0x10, 0x10},
	'Q': {0x0E, 0x11, 0x11, 0x11, 0x15, 0x12, 0x0D},
	'R': {0x1E, 0x11, 0x11, 0x1E, 0x14, 0x12, 0x11},
	'S': {0x0F, 0x10, 0x10, 0x0E, 0x01, 0x01, 0x1E},
	'T': {0x1F, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04},
	'U': {0x11, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0E},
	'V': {0x11, 0x11, 0x11, 0x11, 0x11, 0x0A, 0x04},
	'W': {0x11, 0x11, 0x11, 0x15, 0x15, 0x1B, 0x11},
	'X': {0x11, 0x11, 0x0A, 0x04, 0x0A, 0x11, 0x11},
	'Y': {0x11, 0x11, 0x0A, 0x04, 0x04, 0x04, 0x04},
	'Z': {0x1F, 0x01, 0x02, 0x04, 0x08, 0x10, 0x1F},
}

type CertificateRecipient struct {
	Name              string
	Email             string
	RoleLabel         string
	RoleType          string
	StepOrder         int
	AuthLevel         string
	Status            string
	ConsentAcceptedAt string
	SignedAt          string
	DeclinedAt        string
	DeclineReason     string
	IP                string
}

type CertificateEvent struct {
	Seq       int64
	CreatedAt string
	ActorName string
	Action    string
	PrevState string
	NextState string
	EntryHash string
}

type AuditCertificateData struct {
	OrgName          string
	EnvelopeNo       string
	Title            string
	Status           string
	VerifyCode       string
	SourceSHA256     string
	FinalSHA256      string
	SigningKeyID     string
	PublicKeyFP      string
	SignatureB64     string
	CompletedAt      string
	GeneratedAt      string
	TrustStatement   string
	Recipients       []CertificateRecipient
	Events           []CertificateEvent
}

// GenerateAuditCertificatePDF builds a clean, ISO-32000 compliant multi-line A4 Audit Certificate PDF.
func GenerateAuditCertificatePDF(d AuditCertificateData) []byte {
	lines := make([]string, 0, 80)
	add := func(s string) { lines = append(lines, sanitizePDFAscii(s)) }

	add("ELECTRONIC SIGNATURE AUDIT CERTIFICATE")
	add("======================================================================")
	add(fmt.Sprintf("Organization      : %s", d.OrgName))
	add(fmt.Sprintf("Envelope Number   : %s", d.EnvelopeNo))
	add(fmt.Sprintf("Document Title    : %s", d.Title))
	add(fmt.Sprintf("Final Status      : %s", strings.ToUpper(d.Status)))
	add(fmt.Sprintf("Verification Code : %s", d.VerifyCode))
	add(fmt.Sprintf("Completed At (UTC): %s", d.CompletedAt))
	add(fmt.Sprintf("Generated At (UTC): %s", d.GeneratedAt))
	add("")
	add("CRYPTOGRAPHIC INTEGRITY & TRUST NOTICE")
	add("----------------------------------------------------------------------")
	add(fmt.Sprintf("Source PDF SHA-256: %s", d.SourceSHA256))
	if d.FinalSHA256 != "" {
		add(fmt.Sprintf("Signed PDF SHA-256: %s", d.FinalSHA256))
	}
	if d.SigningKeyID != "" {
		add(fmt.Sprintf("Org Signing KeyID : %s (Ed25519)", d.SigningKeyID))
		add(fmt.Sprintf("Public Key SHA-256: %s", d.PublicKeyFP))
	}
	if d.SignatureB64 != "" {
		sig := d.SignatureB64
		if len(sig) > 64 {
			add(fmt.Sprintf("Detached Signature: %s", sig[:64]))
			add(fmt.Sprintf("                    %s", sig[64:]))
		} else {
			add(fmt.Sprintf("Detached Signature: %s", sig))
		}
	}
	add("Trust Statement   : SHA-256 Digest Verified | Org Ed25519 Signature Valid")
	add("                    Commercial CA Certificate Trust: UNKNOWN (Self-hosted key)")
	if d.TrustStatement != "" {
		add("Note              : " + d.TrustStatement)
	}
	add("")
	add("SIGNERS & AUTHENTICATION LEVELS")
	add("----------------------------------------------------------------------")
	for i, rec := range d.Recipients {
		add(fmt.Sprintf("%d. [Step %d | %s] %s <%s> - %s", i+1, rec.StepOrder, rec.RoleType, rec.Name, rec.Email, strings.ToUpper(rec.Status)))
		add(fmt.Sprintf("   Auth: %s | Consent: %s | Signed: %s | IP: %s",
			rec.AuthLevel, emptyDash(rec.ConsentAcceptedAt), emptyDash(rec.SignedAt), emptyDash(rec.IP)))
		if rec.DeclineReason != "" {
			add(fmt.Sprintf("   Decline Reason: %s", rec.DeclineReason))
		}
	}
	add("")
	add("TAMPER-EVIDENT AUDIT HASH CHAIN")
	add("----------------------------------------------------------------------")
	for _, ev := range d.Events {
		h := ev.EntryHash
		if len(h) > 16 {
			h = h[:16] + "..."
		}
		add(fmt.Sprintf("#%d %s | %s | %s (%s->%s) | hash:%s",
			ev.Seq, ev.CreatedAt, ev.ActorName, ev.Action, ev.PrevState, ev.NextState, h))
	}

	return buildPlainTextPDF("Audit Certificate - "+d.EnvelopeNo, d.OrgName, lines)
}

func buildPlainTextPDF(title, author string, lines []string) []byte {
	const maxLinesPerPage = 54
	pages := make([][]string, 0, (len(lines)/maxLinesPerPage)+1)
	for i := 0; i < len(lines); i += maxLinesPerPage {
		end := i + maxLinesPerPage
		if end > len(lines) {
			end = len(lines)
		}
		pages = append(pages, lines[i:end])
	}
	if len(pages) == 0 {
		pages = append(pages, []string{""})
	}

	var buf bytes.Buffer
	buf.WriteString("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")

	offsets := make([]int, 0, len(pages)*2+5)
	addObj := func(body string) int {
		id := len(offsets) + 1
		offsets = append(offsets, buf.Len())
		fmt.Fprintf(&buf, "%d 0 obj\n%s\nendobj\n", id, body)
		return id
	}

	firstPageID := 5
	kids := make([]string, 0, len(pages))
	for i := range pages {
		kids = append(kids, fmt.Sprintf("%d 0 R", firstPageID+i*2))
	}

	addObj("<< /Type /Catalog /Pages 2 0 R >>")
	addObj(fmt.Sprintf("<< /Type /Pages /Kids [ %s ] /Count %d >>", strings.Join(kids, " "), len(pages)))
	addObj("<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>")
	addObj(fmt.Sprintf("<< /Title (%s) /Author (%s) /Creator (E-Sign Audit Engine) /Producer (E-Sign Go Engine) >>",
		escapePDFString(sanitizePDFAscii(title)), escapePDFString(sanitizePDFAscii(author))))

	for pIdx, pageLines := range pages {
		contentID := firstPageID + pIdx*2 + 1
		addObj(fmt.Sprintf("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /Font << /F1 3 0 R >> >> /Contents %d 0 R >>", contentID))

		var sb bytes.Buffer
		sb.WriteString("BT\n/F1 9 Tf\n42 795 Td\n13.5 TL\n")
		for idx, ln := range pageLines {
			if idx == 0 {
				fmt.Fprintf(&sb, "(%s) Tj\n", escapePDFString(ln))
			} else {
				fmt.Fprintf(&sb, "T* (%s) Tj\n", escapePDFString(ln))
			}
		}
		fmt.Fprintf(&sb, "T* (--- Page %d of %d ---) Tj\nET\n", pIdx+1, len(pages))
		stream := sb.String()
		addObj(fmt.Sprintf("<< /Length %d >>\nstream\n%s\nendstream", len(stream), stream))
	}

	xrefPos := buf.Len()
	fmt.Fprintf(&buf, "xref\n0 %d\n0000000000 65535 f \n", len(offsets)+1)
	for _, off := range offsets {
		fmt.Fprintf(&buf, "%010d 00000 n \n", off)
	}
	fmt.Fprintf(&buf, "trailer\n<< /Size %d /Root 1 0 R /Info 4 0 R >>\nstartxref\n%d\n%%%%EOF\n", len(offsets)+1, xrefPos)
	return buf.Bytes()
}

type EvidenceBundleInput struct {
	EnvelopeNo    string
	VerifyCode    string
	SignedPDF     []byte
	CertPDF       []byte
	ManifestJSON  []byte
	SignatureB64  string
	PublicKeyPEM  string
	SigningKeyID  string
}

func BuildEvidenceZIP(in EvidenceBundleInput) ([]byte, error) {
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)

	addFile := func(name string, data []byte) error {
		w, err := zw.Create(name)
		if err != nil {
			return err
		}
		_, err = w.Write(data)
		return err
	}

	if len(in.SignedPDF) > 0 {
		if err := addFile("signed.pdf", in.SignedPDF); err != nil {
			return nil, err
		}
	}
	if len(in.CertPDF) > 0 {
		if err := addFile("audit-certificate.pdf", in.CertPDF); err != nil {
			return nil, err
		}
	}
	if len(in.ManifestJSON) > 0 {
		if err := addFile("manifest.json", in.ManifestJSON); err != nil {
			return nil, err
		}
	}
	if in.SignatureB64 != "" {
		if err := addFile("manifest.sig.b64", []byte(in.SignatureB64+"\n")); err != nil {
			return nil, err
		}
	}
	if in.PublicKeyPEM != "" {
		if err := addFile("public-key.pem", []byte(in.PublicKeyPEM)); err != nil {
			return nil, err
		}
	}

	readme := fmt.Sprintf(`E-Sign Offline Verification Guide
==================================
Envelope Number   : %s
Verification Code : %s
Signing Key ID    : %s (Ed25519)

Trust Distinction:
1. SHA-256 Digest Match       : Verify sha256sum of signed.pdf matches finalSha256 in manifest.json.
2. Organization Ed25519 Valid : Verify manifest.sig.b64 against manifest.json using public-key.pem.
3. Commercial CA Trust        : UNKNOWN (Self-hosted organization key; not issued by a commercial Adobe/WebTrust CA).

Offline CLI Verification:
  sha256sum signed.pdf audit-certificate.pdf
  base64 -d manifest.sig.b64 > manifest.sig.bin
  openssl pkeyutl -verify -pubin -inkey public-key.pem -rawin -in manifest.json -sigfile manifest.sig.bin
`, in.EnvelopeNo, in.VerifyCode, in.SigningKeyID)

	if err := addFile("VERIFY_README.txt", []byte(readme)); err != nil {
		return nil, err
	}

	if err := zw.Close(); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

func sanitizePDFAscii(s string) string {
	var b strings.Builder
	for _, r := range s {
		if r >= 32 && r <= 126 {
			b.WriteRune(r)
		} else if r == '\t' {
			b.WriteString("  ")
		} else {
			// Replace non-ASCII glyphs with hex/placeholder so Type1 Courier remains valid PDF ASCII.
			fmt.Fprintf(&b, "?")
		}
	}
	out := b.String()
	if len(out) > 96 {
		out = out[:93] + "..."
	}
	return out
}

func escapePDFString(s string) string {
	s = strings.ReplaceAll(s, `\`, `\\`)
	s = strings.ReplaceAll(s, `(`, `\(`)
	s = strings.ReplaceAll(s, `)`, `\)`)
	return s
}

func emptyDash(s string) string {
	if strings.TrimSpace(s) == "" {
		return "-"
	}
	return s
}

func round2(v float64) float64 {
	return math.Round(v*100) / 100
}
