package coords

import (
	"math"
	"testing"
)

func TestPDFRotation90AndCropBoxRoundTrip(t *testing.T) {
	// Non-zero origin CropBox [36, 48, 631, 890] (595x842 points) rotated 90° clockwise
	cb := CropBox{36, 48, 631, 890}
	rot := 90

	// Original point clicked on a 1.0x zoomed upright viewport
	vpW1, vpH1 := ViewportDimensions(cb, rot, 1.0)
	if math.Abs(vpW1-842) > 1e-6 || math.Abs(vpH1-595) > 1e-6 {
		t.Fatalf("expected rotated viewport 842x595, got %vx%v", vpW1, vpH1)
	}
	origVX, origVY := 274.5, 198.25
	nx, ny := ViewportToCanonical(origVX, origVY, vpW1, vpH1)

	// Convert to PDF user space and back to canonical
	ux, uy := CanonicalToPDFUserSpace(nx, ny, cb, rot)
	nx2, ny2 := PDFUserSpaceToCanonical(ux, uy, cb, rot)
	if math.Abs(nx-nx2) > 1e-9 || math.Abs(ny-ny2) > 1e-9 {
		t.Fatalf("PDF user-space roundtrip drift: (%v,%v) vs (%v,%v)", nx, ny, nx2, ny2)
	}

	// Simulate zooming to 2.25x, closing, reopening at 0.75x, and returning to 1.0x
	for _, scale := range []float64{2.25, 0.75, 1.5, 1.0} {
		vpW, vpH := ViewportDimensions(cb, rot, scale)
		vx, vy := CanonicalToViewport(nx2, ny2, vpW, vpH)
		reNX, reNY := ViewportToCanonical(vx, vy, vpW, vpH)
		if math.Abs(reNX-nx) > 1e-9 || math.Abs(reNY-ny) > 1e-9 {
			t.Fatalf("scale %v drift: (%v,%v) vs (%v,%v)", scale, reNX, reNY, nx, ny)
		}
		if scale == 1.0 {
			if math.Abs(vx-origVX) > 1e-6 || math.Abs(vy-origVY) > 1e-6 {
				t.Fatalf("1.0x reopen pixel drift: got (%v,%v), want (%v,%v)", vx, vy, origVX, origVY)
			}
		}
	}

	// Verify all 4 rotations are exact inverses
	for _, r := range []int{0, 90, 180, 270} {
		u1, v1 := CanonicalToPDFUserSpace(0.31, 0.77, cb, r)
		n1, n2 := PDFUserSpaceToCanonical(u1, v1, cb, r)
		if math.Abs(n1-0.31) > 1e-9 || math.Abs(n2-0.77) > 1e-9 {
			t.Fatalf("rotation %d roundtrip failed: (%v,%v)", r, n1, n2)
		}
	}
}

func TestEvaluateCarryOverVideoShortened(t *testing.T) {
	t0 := int64(20000)
	t1 := int64(25000)
	needs, reason := EvaluateCarryOver("video", 1920, 1080, 1, 30000, 1920, 1080, 1, 15000, 1, &t0, &t1)
	if !needs || reason != "duration_shorter" {
		t.Fatalf("expected needs_reposition=true reason=duration_shorter, got needs=%v reason=%q", needs, reason)
	}
}
