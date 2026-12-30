package imgproc

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/draw"
	"image/jpeg"
	"image/png"
	"math"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
)

var (
	ErrUnsafeSVG        = errors.New("unsafe SVG content rejected")
	ErrPixelBudget      = errors.New("image pixel count exceeds memory safety budget")
	ErrUnsupportedKind  = errors.New("file format is not eligible for local raster rendition")
	ErrInvalidDimension = errors.New("invalid target rendition dimensions")
)

type FileInspection struct {
	DetectedKind string // png | jpeg | svg | psd | ai | pdf | font | other
	MimeType     string
	Width        int
	Height       int
	SHA256       string
	Safe         bool
	UnsafeReason string
}

var (
	reSVGScript    = regexp.MustCompile(`(?is)<\s*(script|foreignobject|iframe|object|embed|applet|meta|link)\b`)
	reSVGEventAttr = regexp.MustCompile(`(?i)\bon[a-z]{2,32}\s*=`)
	reSVGScheme    = regexp.MustCompile(`(?i)(javascript\s*:|vbscript\s*:|data\s*:\s*text/html|data\s*:\s*application/)`)
	reSVGExtHref   = regexp.MustCompile(`(?i)(?:xlink:href|href)\s*=\s*["']\s*(?:https?:|//|ftp:|file:)`)
	reSVGExtURL    = regexp.MustCompile(`(?i)url\(\s*["']?\s*(?:https?:|//|ftp:|file:)`)
	reSVGImport    = regexp.MustCompile(`(?i)@import\b`)
	reSVGEntity    = regexp.MustCompile(`(?i)<!\s*(?:ENTITY|DOCTYPE)\b`)
)

// ValidateSafeSVG strictly validates SVG payloads against XSS, script injection,
// event handlers, external references, and XML entity expansion.
func ValidateSafeSVG(data []byte) error {
	trimmed := bytes.TrimSpace(data)
	if len(trimmed) == 0 {
		return fmt.Errorf("%w: empty svg", ErrUnsafeSVG)
	}
	lower := strings.ToLower(string(trimmed))
	if !strings.Contains(lower, "<svg") {
		return fmt.Errorf("%w: missing <svg> root element", ErrUnsafeSVG)
	}
	checks := []struct {
		re     *regexp.Regexp
		reason string
	}{
		{reSVGScript, "contains forbidden active element (<script>/<foreignObject>/<iframe>/<object>/<embed>)"},
		{reSVGEventAttr, "contains inline event handler attribute (on*=)"},
		{reSVGScheme, "contains dangerous URI scheme (javascript:/vbscript:/data:text/html)"},
		{reSVGExtHref, "contains external href/xlink:href reference"},
		{reSVGExtURL, "contains external CSS url() reference"},
		{reSVGImport, "contains CSS @import directive"},
		{reSVGEntity, "contains XML DOCTYPE/ENTITY declaration"},
	}
	for _, c := range checks {
		if c.re.Match(trimmed) {
			return fmt.Errorf("%w: %s", ErrUnsafeSVG, c.reason)
		}
	}
	return nil
}

// InspectFile detects true file type via magic bytes (with extension fallback for text/vector/fonts),
// validates safe SVG, and parses raster dimensions using lightweight DecodeConfig (no full pixel allocation).
func InspectFile(filename string, data []byte) (*FileInspection, error) {
	sum := sha256.Sum256(data)
	digest := hex.EncodeToString(sum[:])
	ext := strings.ToLower(filepath.Ext(filename))

	res := &FileInspection{
		SHA256: digest,
		Safe:   true,
	}

	// PNG magic: 89 50 4E 47 0D 0A 1A 0A
	if len(data) >= 8 && bytes.Equal(data[:8], []byte{0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a}) {
		cfg, _, err := image.DecodeConfig(bytes.NewReader(data))
		if err != nil {
			return nil, fmt.Errorf("invalid PNG header: %w", err)
		}
		res.DetectedKind = "png"
		res.MimeType = "image/png"
		res.Width = cfg.Width
		res.Height = cfg.Height
		return res, nil
	}

	// JPEG magic: FF D8 FF
	if len(data) >= 3 && data[0] == 0xff && data[1] == 0xd8 && data[2] == 0xff {
		cfg, _, err := image.DecodeConfig(bytes.NewReader(data))
		if err != nil {
			return nil, fmt.Errorf("invalid JPEG header: %w", err)
		}
		res.DetectedKind = "jpeg"
		res.MimeType = "image/jpeg"
		res.Width = cfg.Width
		res.Height = cfg.Height
		return res, nil
	}

	// PSD magic: 8BPS
	if len(data) >= 4 && string(data[:4]) == "8BPS" {
		res.DetectedKind = "psd"
		res.MimeType = "image/vnd.adobe.photoshop"
		if len(data) >= 22 {
			// PSD height is at bytes 14..17, width at 18..21 (big endian)
			h := int(data[14])<<24 | int(data[15])<<16 | int(data[16])<<8 | int(data[17])
			w := int(data[18])<<24 | int(data[19])<<16 | int(data[20])<<8 | int(data[21])
			if w > 0 && h > 0 && w < 100000 && h < 100000 {
				res.Width = w
				res.Height = h
			}
		}
		return res, nil
	}

	// PDF / AI magic: %PDF
	if len(data) >= 4 && string(data[:4]) == "%PDF" {
		if ext == ".ai" {
			res.DetectedKind = "ai"
			res.MimeType = "application/postscript"
		} else {
			res.DetectedKind = "pdf"
			res.MimeType = "application/pdf"
		}
		return res, nil
	}

	// Font magics: TTF (00 01 00 00), OTF (OTTO), WOFF (wOFF), WOFF2 (wOF2)
	if len(data) >= 4 {
		sig := data[:4]
		if bytes.Equal(sig, []byte{0x00, 0x01, 0x00, 0x00}) || string(sig) == "OTTO" || string(sig) == "wOFF" || string(sig) == "wOF2" || string(sig) == "true" {
			res.DetectedKind = "font"
			switch string(sig) {
			case "OTTO":
				res.MimeType = "font/otf"
			case "wOFF":
				res.MimeType = "font/woff"
			case "wOF2":
				res.MimeType = "font/woff2"
			default:
				res.MimeType = "font/ttf"
			}
			return res, nil
		}
	}

	// SVG check (by extension or content prefix)
	head := strings.ToLower(strings.TrimSpace(string(data[:min(len(data), 512)])))
	if ext == ".svg" || strings.HasPrefix(head, "<svg") || (strings.HasPrefix(head, "<?xml") && strings.Contains(head, "<svg")) {
		res.DetectedKind = "svg"
		res.MimeType = "image/svg+xml"
		if err := ValidateSafeSVG(data); err != nil {
			res.Safe = false
			res.UnsafeReason = err.Error()
			return res, err
		}
		return res, nil
	}

	// Extension fallback for font/source containers when demo payload uses simplified bytes
	switch ext {
	case ".ttf", ".otf", ".woff", ".woff2":
		res.DetectedKind = "font"
		res.MimeType = "font/otf"
		return res, nil
	case ".psd":
		res.DetectedKind = "psd"
		res.MimeType = "image/vnd.adobe.photoshop"
		return res, nil
	case ".ai", ".eps":
		res.DetectedKind = "ai"
		res.MimeType = "application/postscript"
		return res, nil
	case ".pdf":
		res.DetectedKind = "pdf"
		res.MimeType = "application/pdf"
		return res, nil
	case ".zip":
		res.DetectedKind = "other"
		res.MimeType = "application/zip"
		return res, nil
	case ".csv":
		res.DetectedKind = "other"
		res.MimeType = "text/csv; charset=utf-8"
		return res, nil
	}

	res.DetectedKind = "other"
	res.MimeType = "application/octet-stream"
	return res, nil
}

type RenditionParams struct {
	Width           int
	Height          int
	Fit             string  // crop | cover | contain
	FocalX          float64 // 0..1
	FocalY          float64 // 0..1
	Format          string  // png | jpeg
	Background      string  // #RRGGBB
	Quality         int     // 10..100
	WatermarkPolicy string  // none | subtle_text | corner_tag
	WatermarkText   string
}

func ComputeParamsDigest(sourceDigest string, p RenditionParams) string {
	raw := fmt.Sprintf("src=%s|w=%d|h=%d|fit=%s|fx=%.4f|fy=%.4f|fmt=%s|bg=%s|q=%d|wm=%s",
		sourceDigest, p.Width, p.Height, strings.ToLower(p.Fit), p.FocalX, p.FocalY,
		strings.ToLower(p.Format), strings.ToUpper(strings.TrimSpace(p.Background)),
		p.Quality, strings.ToLower(p.WatermarkPolicy),
	)
	sum := sha256.Sum256([]byte(raw))
	return hex.EncodeToString(sum[:])
}

func ParseHexColor(hexStr string) color.RGBA {
	s := strings.TrimPrefix(strings.TrimSpace(hexStr), "#")
	if len(s) == 3 {
		s = string([]byte{s[0], s[0], s[1], s[1], s[2], s[2]})
	}
	if len(s) != 6 {
		return color.RGBA{255, 255, 255, 255}
	}
	r, err1 := strconv.ParseUint(s[0:2], 16, 8)
	g, err2 := strconv.ParseUint(s[2:4], 16, 8)
	b, err3 := strconv.ParseUint(s[4:6], 16, 8)
	if err1 != nil || err2 != nil || err3 != nil {
		return color.RGBA{255, 255, 255, 255}
	}
	return color.RGBA{uint8(r), uint8(g), uint8(b), 255}
}

// RenderRaster executes a memory- and pixel-bounded local PNG/JPEG rendition.
// It inspects image headers BEFORE decoding full pixel buffers so oversized images
// cannot trigger OOM (satisfies BR-01).
func RenderRaster(ctx context.Context, srcBytes []byte, maxPixels int64, maxDim int, p RenditionParams) ([]byte, int, int, error) {
	if p.Width <= 0 || p.Height <= 0 || p.Width > 4096 || p.Height > 4096 {
		return nil, 0, 0, ErrInvalidDimension
	}
	cfg, format, err := image.DecodeConfig(bytes.NewReader(srcBytes))
	if err != nil {
		return nil, 0, 0, fmt.Errorf("%w: %v", ErrUnsupportedKind, err)
	}
	if format != "png" && format != "jpeg" {
		return nil, 0, 0, fmt.Errorf("%w: format %s", ErrUnsupportedKind, format)
	}
	if cfg.Width <= 0 || cfg.Height <= 0 {
		return nil, 0, 0, ErrInvalidDimension
	}
	if maxDim > 0 && (cfg.Width > maxDim || cfg.Height > maxDim) {
		return nil, 0, 0, fmt.Errorf("%w: dimension %dx%d exceeds limit %d", ErrPixelBudget, cfg.Width, cfg.Height, maxDim)
	}
	totalPixels := int64(cfg.Width) * int64(cfg.Height)
	if maxPixels > 0 && totalPixels > maxPixels {
		return nil, 0, 0, fmt.Errorf("%w: %dx%d (%d pixels) exceeds budget %d", ErrPixelBudget, cfg.Width, cfg.Height, totalPixels, maxPixels)
	}
	if err := ctx.Err(); err != nil {
		return nil, 0, 0, err
	}

	srcImg, _, err := image.Decode(bytes.NewReader(srcBytes))
	if err != nil {
		return nil, 0, 0, fmt.Errorf("decode raster image: %w", err)
	}

	srcRGBA := toRGBA(srcImg)
	dst := image.NewRGBA(image.Rect(0, 0, p.Width, p.Height))
	bg := ParseHexColor(p.Background)

	fit := strings.ToLower(strings.TrimSpace(p.Fit))
	if fit == "" {
		fit = "crop"
	}

	switch fit {
	case "contain":
		// Fill canvas with background color (transparent if PNG and background=="transparent")
		if strings.EqualFold(p.Format, "png") && strings.EqualFold(strings.TrimSpace(p.Background), "transparent") {
			draw.Draw(dst, dst.Bounds(), &image.Uniform{color.RGBA{0, 0, 0, 0}}, image.Point{}, draw.Src)
		} else {
			draw.Draw(dst, dst.Bounds(), &image.Uniform{bg}, image.Point{}, draw.Src)
		}
		scaleX := float64(p.Width) / float64(cfg.Width)
		scaleY := float64(p.Height) / float64(cfg.Height)
		scale := math.Min(scaleX, scaleY)
		scaledW := max(1, int(math.Round(float64(cfg.Width)*scale)))
		scaledH := max(1, int(math.Round(float64(cfg.Height)*scale)))
		if scaledW > p.Width {
			scaledW = p.Width
		}
		if scaledH > p.Height {
			scaledH = p.Height
		}
		offX := (p.Width - scaledW) / 2
		offY := (p.Height - scaledH) / 2
		if err := resampleBilinear(ctx, srcRGBA, srcRGBA.Bounds(), dst, image.Rect(offX, offY, offX+scaledW, offY+scaledH)); err != nil {
			return nil, 0, 0, err
		}
	default: // crop / cover with focal point
		fx := clampFloat(p.FocalX, 0, 1)
		fy := clampFloat(p.FocalY, 0, 1)
		targetRatio := float64(p.Width) / float64(p.Height)
		srcRatio := float64(cfg.Width) / float64(cfg.Height)

		var cropW, cropH int
		if srcRatio > targetRatio {
			cropH = cfg.Height
			cropW = max(1, int(math.Round(float64(cropH)*targetRatio)))
		} else {
			cropW = cfg.Width
			cropH = max(1, int(math.Round(float64(cropW)/targetRatio)))
		}
		if cropW > cfg.Width {
			cropW = cfg.Width
		}
		if cropH > cfg.Height {
			cropH = cfg.Height
		}
		centerX := fx * float64(cfg.Width)
		centerY := fy * float64(cfg.Height)
		x0 := int(math.Round(centerX - float64(cropW)/2.0))
		y0 := int(math.Round(centerY - float64(cropH)/2.0))
		if x0 < 0 {
			x0 = 0
		}
		if y0 < 0 {
			y0 = 0
		}
		if x0+cropW > cfg.Width {
			x0 = cfg.Width - cropW
		}
		if y0+cropH > cfg.Height {
			y0 = cfg.Height - cropH
		}
		cropRect := image.Rect(x0, y0, x0+cropW, y0+cropH)
		if err := resampleBilinear(ctx, srcRGBA, cropRect, dst, dst.Bounds()); err != nil {
			return nil, 0, 0, err
		}
	}

	if p.WatermarkPolicy == "subtle_text" || p.WatermarkPolicy == "corner_tag" {
		applySubtleWatermark(dst, p.WatermarkPolicy)
	}

	var buf bytes.Buffer
	outFmt := strings.ToLower(strings.TrimSpace(p.Format))
	switch outFmt {
	case "jpeg", "jpg":
		q := p.Quality
		if q < 10 || q > 100 {
			q = 90
		}
		if err := jpeg.Encode(&buf, dst, &jpeg.Options{Quality: q}); err != nil {
			return nil, 0, 0, err
		}
	default:
		enc := png.Encoder{CompressionLevel: png.BestSpeed}
		if err := enc.Encode(&buf, dst); err != nil {
			return nil, 0, 0, err
		}
	}
	return buf.Bytes(), p.Width, p.Height, nil
}

func toRGBA(src image.Image) *image.RGBA {
	if rgba, ok := src.(*image.RGBA); ok && rgba.Bounds().Min == (image.Point{}) {
		return rgba
	}
	b := src.Bounds()
	dst := image.NewRGBA(image.Rect(0, 0, b.Dx(), b.Dy()))
	draw.Draw(dst, dst.Bounds(), src, b.Min, draw.Src)
	return dst
}

func resampleBilinear(ctx context.Context, src *image.RGBA, srcRect image.Rectangle, dst *image.RGBA, dstRect image.Rectangle) error {
	sw := srcRect.Dx()
	sh := srcRect.Dy()
	dw := dstRect.Dx()
	dh := dstRect.Dy()
	if sw <= 0 || sh <= 0 || dw <= 0 || dh <= 0 {
		return nil
	}
	xRatio := float64(sw) / float64(dw)
	yRatio := float64(sh) / float64(dh)

	for dy := 0; dy < dh; dy++ {
		if dy%128 == 0 {
			if err := ctx.Err(); err != nil {
				return err
			}
		}
		sy := float64(srcRect.Min.Y) + (float64(dy)+0.5)*yRatio - 0.5
		if sy < float64(srcRect.Min.Y) {
			sy = float64(srcRect.Min.Y)
		}
		if sy > float64(srcRect.Max.Y-1) {
			sy = float64(srcRect.Max.Y - 1)
		}
		y0 := int(math.Floor(sy))
		y1 := min(y0+1, srcRect.Max.Y-1)
		wy := sy - float64(y0)
		wyInv := 1.0 - wy

		for dx := 0; dx < dw; dx++ {
			sx := float64(srcRect.Min.X) + (float64(dx)+0.5)*xRatio - 0.5
			if sx < float64(srcRect.Min.X) {
				sx = float64(srcRect.Min.X)
			}
			if sx > float64(srcRect.Max.X-1) {
				sx = float64(srcRect.Max.X - 1)
			}
			x0 := int(math.Floor(sx))
			x1 := min(x0+1, srcRect.Max.X-1)
			wx := sx - float64(x0)
			wxInv := 1.0 - wx

			o00 := src.PixOffset(x0, y0)
			o10 := src.PixOffset(x1, y0)
			o01 := src.PixOffset(x0, y1)
			o11 := src.PixOffset(x1, y1)

			w00 := wxInv * wyInv
			w10 := wx * wyInv
			w01 := wxInv * wy
			w11 := wx * wy

			doff := dst.PixOffset(dstRect.Min.X+dx, dstRect.Min.Y+dy)
			for c := 0; c < 4; c++ {
				val := float64(src.Pix[o00+c])*w00 +
					float64(src.Pix[o10+c])*w10 +
					float64(src.Pix[o01+c])*w01 +
					float64(src.Pix[o11+c])*w11
				if val < 0 {
					val = 0
				} else if val > 255 {
					val = 255
				}
				dst.Pix[doff+c] = uint8(math.Round(val))
			}
		}
	}
	return nil
}

func applySubtleWatermark(dst *image.RGBA, policy string) {
	b := dst.Bounds()
	w, h := b.Dx(), b.Dy()
	if policy == "corner_tag" {
		bw := max(48, w/8)
		bh := max(16, h/24)
		x0 := max(0, w-bw-12)
		y0 := max(0, h-bh-12)
		for y := y0; y < min(h, y0+bh); y++ {
			for x := x0; x < min(w, x0+bw); x++ {
				blendPixel(dst, x, y, color.RGBA{255, 255, 255, 72})
			}
		}
		return
	}
	// subtle diagonal grid line watermark
	step := max(64, min(w, h)/6)
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			if (x+y)%step < 2 {
				blendPixel(dst, x, y, color.RGBA{255, 255, 255, 36})
			}
		}
	}
}

func blendPixel(img *image.RGBA, x, y int, over color.RGBA) {
	off := img.PixOffset(x, y)
	alpha := float64(over.A) / 255.0
	inv := 1.0 - alpha
	img.Pix[off+0] = uint8(float64(img.Pix[off+0])*inv + float64(over.R)*alpha)
	img.Pix[off+1] = uint8(float64(img.Pix[off+1])*inv + float64(over.G)*alpha)
	img.Pix[off+2] = uint8(float64(img.Pix[off+2])*inv + float64(over.B)*alpha)
}

func clampFloat(v, lo, hi float64) float64 {
	if v < lo {
		return lo
	}
	if v > hi {
		return hi
	}
	return v
}

// GenerateDemoPNG creates a crisp, clean, high-compression synthetic product PNG
// at exact width x height (e.g. 4000x3000) for demo seed assets without bloating disk.
func GenerateDemoPNG(width, height int, style string) ([]byte, error) {
	img := image.NewRGBA(image.Rect(0, 0, width, height))

	// Base soft studio backdrop
	var bgTop, bgBot, accent, accent2 color.RGBA
	switch style {
	case "cup":
		bgTop = color.RGBA{244, 246, 242, 255}
		bgBot = color.RGBA{226, 234, 224, 255}
		accent = color.RGBA{46, 107, 78, 255}   // HeGuang pine green
		accent2 = color.RGBA{235, 231, 220, 255} // Warm sand ceramic
	case "poster":
		bgTop = color.RGBA{238, 245, 240, 255}
		bgBot = color.RGBA{214, 232, 220, 255}
		accent = color.RGBA{37, 99, 235, 255}
		accent2 = color.RGBA{132, 197, 106, 255}
	default:
		bgTop = color.RGBA{245, 240, 234, 255}
		bgBot = color.RGBA{231, 220, 206, 255}
		accent = color.RGBA{160, 94, 42, 255}
		accent2 = color.RGBA{245, 165, 36, 255}
	}

	// Horizontal band gradient (quantized to 16 steps for fast PNG compression at 4000x3000!)
	steps := 16
	for y := 0; y < height; y++ {
		band := (y * steps) / height
		t := float64(band) / float64(steps-1)
		r := uint8(float64(bgTop.R)*(1-t) + float64(bgBot.R)*t)
		g := uint8(float64(bgTop.G)*(1-t) + float64(bgBot.G)*t)
		b := uint8(float64(bgTop.B)*(1-t) + float64(bgBot.B)*t)
		rowOff := y * img.Stride
		for x := 0; x < width; x++ {
			off := rowOff + x*4
			img.Pix[off+0] = r
			img.Pix[off+1] = g
			img.Pix[off+2] = b
			img.Pix[off+3] = 255
		}
	}

	// Draw clean geometric product silhouette in the center
	cx, cy := width/2, height/2
	bodyW := width / 4
	bodyH := (height * 54) / 100
	x0 := cx - bodyW/2
	y0 := cy - bodyH/2 + height/20
	lidH := bodyH / 7

	// Pedestal shadow bar
	drawRect(img, cx-bodyW, y0+bodyH-bodyH/16, bodyW*2, bodyH/10, color.RGBA{204, 212, 202, 255})
	// Main vessel body
	drawRect(img, x0, y0+lidH, bodyW, bodyH-lidH, accent)
	// Highlight band
	drawRect(img, x0+bodyW/8, y0+lidH+bodyH/12, bodyW/6, bodyH-lidH-bodyH/5, color.RGBA{
		uint8(min(255, int(accent.R)+28)),
		uint8(min(255, int(accent.G)+28)),
		uint8(min(255, int(accent.B)+28)),
		255,
	})
	// Lid / collar
	drawRect(img, x0+bodyW/12, y0, bodyW-bodyW/6, lidH, accent2)
	// Center emblem square
	emblem := min(bodyW, bodyH) / 4
	drawRect(img, cx-emblem/2, cy-emblem/2+height/16, emblem, emblem, accent2)

	var buf bytes.Buffer
	enc := png.Encoder{CompressionLevel: png.BestSpeed}
	if err := enc.Encode(&buf, img); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

func drawRect(img *image.RGBA, x0, y0, w, h int, c color.RGBA) {
	b := img.Bounds()
	minX := max(b.Min.X, x0)
	minY := max(b.Min.Y, y0)
	maxX := min(b.Max.X, x0+w)
	maxY := min(b.Max.Y, y0+h)
	for y := minY; y < maxY; y++ {
		rowOff := y * img.Stride
		for x := minX; x < maxX; x++ {
			off := rowOff + x*4
			img.Pix[off+0] = c.R
			img.Pix[off+1] = c.G
			img.Pix[off+2] = c.B
			img.Pix[off+3] = c.A
		}
	}
}
