package coords

import "math"

// CropBox represents a PDF page CropBox [x0, y0, x1, y1] in PDF user-space points (bottom-left origin).
type CropBox [4]float64

// NormalizeRotation normalizes any rotation angle to {0, 90, 180, 270}.
func NormalizeRotation(rot int) int {
	r := ((rot % 360) + 360) % 360
	switch r {
	case 90, 180, 270:
		return r
	default:
		return 0
	}
}

// ViewportDimensions returns the upright display width & height (in CSS pixels)
// for a PDF page with the given CropBox, clockwise rotation (0/90/180/270), and zoom scale.
func ViewportDimensions(cb CropBox, rotation int, scale float64) (float64, float64) {
	if scale <= 0 {
		scale = 1
	}
	w := math.Abs(cb[2] - cb[0])
	h := math.Abs(cb[3] - cb[1])
	rot := NormalizeRotation(rotation)
	if rot == 90 || rot == 270 {
		return h * scale, w * scale
	}
	return w * scale, h * scale
}

// ViewportToCanonical converts a CSS viewport coordinate (vx, vy) on an upright rendered page
// of size (vpW, vpH) into canonical normalized coordinates (nx, ny) in [0, 1] x [0, 1],
// where (0, 0) is top-left and (1, 1) is bottom-right of the rotated CropBox.
func ViewportToCanonical(vx, vy, vpW, vpH float64) (float64, float64) {
	if vpW <= 0 || vpH <= 0 {
		return 0, 0
	}
	return clamp01(vx / vpW), clamp01(vy / vpH)
}

// CanonicalToViewport converts canonical normalized coordinates (nx, ny) back to CSS viewport pixels
// at any zoom scale / rendered page size (vpW, vpH).
func CanonicalToViewport(nx, ny, vpW, vpH float64) (float64, float64) {
	return nx * vpW, ny * vpH
}

// PDFUserSpaceToCanonical transforms a PDF user-space point (ux, uy) (bottom-left origin, unrotated)
// within CropBox [x0, y0, x1, y1] and clockwise page rotation into canonical upright normalized (nx, ny) in [0, 1].
func PDFUserSpaceToCanonical(ux, uy float64, cb CropBox, rotation int) (float64, float64) {
	w := cb[2] - cb[0]
	h := cb[3] - cb[1]
	if w <= 0 || h <= 0 {
		return 0, 0
	}
	// Normalized unrotated coordinates: u in [0,1] left->right, v in [0,1] bottom->top.
	u := (ux - cb[0]) / w
	v := (uy - cb[1]) / h

	switch NormalizeRotation(rotation) {
	case 90:
		// Clockwise 90°: bottom-left (u=0,v=0) goes to top-left (nx=0,ny=0)
		// top-left (u=0,v=1) goes to top-right (nx=1,ny=0)
		// bottom-right (u=1,v=0) goes to bottom-left (nx=0,ny=1)
		return v, u
	case 180:
		// Clockwise 180°: bottom-right (u=1,v=0) goes to top-left (nx=0,ny=0)
		return 1 - u, v
	case 270:
		// Clockwise 270°: top-right (u=1,v=1) goes to top-left (nx=0,ny=0)
		return 1 - v, 1 - u
	default:
		// 0°: top-left (u=0,v=1) goes to (nx=0,ny=0)
		return u, 1 - v
	}
}

// CanonicalToPDFUserSpace is the exact inverse of PDFUserSpaceToCanonical.
func CanonicalToPDFUserSpace(nx, ny float64, cb CropBox, rotation int) (float64, float64) {
	w := cb[2] - cb[0]
	h := cb[3] - cb[1]
	var u, v float64
	switch NormalizeRotation(rotation) {
	case 90:
		u = ny
		v = nx
	case 180:
		u = 1 - nx
		v = ny
	case 270:
		u = 1 - ny
		v = 1 - nx
	default:
		u = nx
		v = 1 - ny
	}
	return cb[0] + u*w, cb[1] + v*h
}

// EvaluateCarryOver determines whether an annotation carried from a previous version to a new version
// requires repositioning due to geometry, page count, or video duration mismatch.
// It NEVER marks an annotation as resolved.
func EvaluateCarryOver(
	mediaKind string,
	prevW, prevH, prevPages int,
	prevDurationMS int64,
	newW, newH, newPages int,
	newDurationMS int64,
	pageNum int,
	timeStartMS, timeEndMS *int64,
) (needsReposition bool, reason string) {
	switch mediaKind {
	case "video":
		if timeStartMS != nil && newDurationMS > 0 && *timeStartMS > newDurationMS {
			return true, "duration_shorter"
		}
		if timeEndMS != nil && newDurationMS > 0 && *timeEndMS > newDurationMS {
			return true, "duration_shorter"
		}
		if prevDurationMS > 0 && newDurationMS > 0 && prevDurationMS != newDurationMS {
			if newDurationMS < prevDurationMS {
				return true, "duration_shorter"
			}
			return true, "duration_changed"
		}
		if prevW > 0 && newW > 0 && (prevW != newW || prevH != newH) {
			return true, "dimensions_changed"
		}
	case "pdf":
		if newPages > 0 && pageNum > newPages {
			return true, "page_out_of_range"
		}
		if prevW > 0 && newW > 0 && (prevW != newW || prevH != newH) {
			return true, "dimensions_changed"
		}
	default: // image
		if prevW > 0 && newW > 0 && (prevW != newW || prevH != newH) {
			return true, "dimensions_changed"
		}
	}
	return false, ""
}

func clamp01(v float64) float64 {
	if v < 0 {
		return 0
	}
	if v > 1 {
		return 1
	}
	return v
}
