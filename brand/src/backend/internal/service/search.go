package service

import (
	"context"
	"fmt"
	"strconv"
	"strings"

	"github.com/dootask/brand/internal/model"
)

func containsFoldAny(needle string, fields ...string) bool {
	if needle == "" {
		return false
	}
	for _, f := range fields {
		if f != "" && strings.Contains(strings.ToLower(f), needle) {
			return true
		}
	}
	return false
}

func joinNonEmpty(sep string, parts ...string) string {
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		if s := strings.TrimSpace(p); s != "" {
			out = append(out, s)
		}
	}
	return strings.Join(out, sep)
}

func truncateRunes(s string, maxRunes int) string {
	s = strings.TrimSpace(s)
	r := []rune(s)
	if len(r) <= maxRunes {
		return s
	}
	return string(r[:maxRunes]) + "…"
}

func assetTypeLabel(t string, isEN bool) string {
	switch strings.ToLower(strings.TrimSpace(t)) {
	case "logo":
		return "Logo"
	case "photo":
		if isEN {
			return "Photo"
		}
		return "图片"
	case "poster":
		if isEN {
			return "Poster"
		}
		return "海报"
	case "font":
		if isEN {
			return "Font"
		}
		return "字体"
	case "guideline":
		if isEN {
			return "Guideline"
		}
		return "规范"
	case "vector":
		if isEN {
			return "Vector"
		}
		return "矢量"
	case "source_file":
		if isEN {
			return "Source"
		}
		return "源文件"
	default:
		if isEN {
			return "Asset"
		}
		return "素材"
	}
}

func licenseStatusTag(status string, isEN bool) (string, string) {
	switch status {
	case "verified":
		if isEN {
			return "Verified", "success"
		}
		return "已核验", "success"
	case "expiring_soon":
		if isEN {
			return "Expiring", "warning"
		}
		return "临期", "warning"
	case "font_internal_only":
		if isEN {
			return "Internal Font", "warning"
		}
		return "仅内部字体", "warning"
	case "expired":
		if isEN {
			return "Expired", "danger"
		}
		return "已过期", "danger"
	case "revoked":
		if isEN {
			return "Revoked", "danger"
		}
		return "已撤销", "danger"
	default:
		if isEN {
			return "Unverified", "muted"
		}
		return "待复核", "muted"
	}
}

func (s *Service) UnifiedSearch(ctx context.Context, u *model.User, term string, limit, offset int, isEN bool) (*model.UnifiedSearchResponse, error) {
	if limit < 1 {
		limit = 1
	} else if limit > 50 {
		limit = 50
	}
	if offset < 0 {
		offset = 0
	}

	resp := &model.UnifiedSearchResponse{
		Entries:     []model.UnifiedSearchEntry{},
		IsPaginated: false,
		Cursor:      nil,
	}
	needle := strings.ToLower(strings.TrimSpace(term))
	if needle == "" {
		return resp, nil
	}

	all := make([]model.UnifiedSearchEntry, 0, 16)

	// 1. Brand Assets (workspace/domain isolated via ListAssets)
	if assets, err := s.ListAssets(ctx, u, AssetFilter{Limit: 100}); err == nil {
		for _, a := range assets {
			matched := containsFoldAny(needle,
				a.Code, a.Title, a.Series, a.CampaignTag, a.BrandCode, a.BrandTitle,
				a.AuthorName, a.SourceOrigin, a.Type, a.LicenseSummary,
			)
			if !matched {
				matched = containsFoldAny(needle, a.Tags...)
			}
			if !matched {
				continue
			}
			tags := make([]model.UnifiedSearchTag, 0, 3)
			tags = append(tags, model.UnifiedSearchTag{
				Name: assetTypeLabel(a.Type, isEN),
				Tone: "info",
			})
			licName, licTone := licenseStatusTag(a.LicenseStatus, isEN)
			tags = append(tags, model.UnifiedSearchTag{Name: licName, Tone: licTone})
			if a.BrandTitle != "" {
				tags = append(tags, model.UnifiedSearchTag{Name: a.BrandTitle, Tone: "muted"})
			} else if a.Code != "" {
				tags = append(tags, model.UnifiedSearchTag{Name: a.Code, Tone: "muted"})
			}

			desc := joinNonEmpty(" · ", a.Code, a.Series, a.LicenseSummary)
			if desc == "" {
				desc = a.BrandTitle
			}
			all = append(all, model.UnifiedSearchEntry{
				ID:       a.ID,
				Title:    a.Title,
				Desc:     truncateRunes(desc, 160),
				Activity: a.UpdatedAt,
				Icon:     "",
				Tags:     tags,
				Open: &model.UnifiedSearchOpen{
					Key: "home",
					Query: map[string]any{
						"tab":      "assets",
						"asset_id": a.ID,
					},
				},
			})
		}
	}

	// 2. VI Guidelines & Color Swatches
	if guidelines, err := s.ListGuidelines(ctx, u, ""); err == nil {
		for _, g := range guidelines {
			matchedSwatch := ""
			for _, c := range g.Rules.Colors {
				if containsFoldAny(needle, c.Name, c.Role, c.Hex, c.Usage) {
					matchedSwatch = joinNonEmpty(" ", c.Name, c.Hex, c.Role)
					break
				}
			}
			matched := matchedSwatch != "" || containsFoldAny(needle,
				g.Title, g.BrandTitle, g.AuthorName, g.Rules.TypographyNote, g.Rules.ClearSpace, g.Rules.MinSize,
			) || containsFoldAny(needle, g.Rules.LogoVariants...) ||
				containsFoldAny(needle, g.Rules.DoRules...) ||
				containsFoldAny(needle, g.Rules.DontRules...)
			if !matched {
				continue
			}

			tags := make([]model.UnifiedSearchTag, 0, 3)
			if isEN {
				tags = append(tags, model.UnifiedSearchTag{Name: "Guideline", Tone: "info"})
			} else {
				tags = append(tags, model.UnifiedSearchTag{Name: "品牌规范", Tone: "info"})
			}
			switch g.Status {
			case "published":
				if isEN {
					tags = append(tags, model.UnifiedSearchTag{Name: "Published", Tone: "success"})
				} else {
					tags = append(tags, model.UnifiedSearchTag{Name: "已发布", Tone: "success"})
				}
			case "draft":
				if isEN {
					tags = append(tags, model.UnifiedSearchTag{Name: "Draft", Tone: "muted"})
				} else {
					tags = append(tags, model.UnifiedSearchTag{Name: "草稿", Tone: "muted"})
				}
			default:
				if isEN {
					tags = append(tags, model.UnifiedSearchTag{Name: "Archived", Tone: "muted"})
				} else {
					tags = append(tags, model.UnifiedSearchTag{Name: "已归档", Tone: "muted"})
				}
			}
			tags = append(tags, model.UnifiedSearchTag{Name: fmt.Sprintf("v%d", g.VersionNo), Tone: "muted"})

			desc := matchedSwatch
			if desc == "" {
				swatchNames := make([]string, 0, len(g.Rules.Colors))
				for _, c := range g.Rules.Colors {
					swatchNames = append(swatchNames, c.Name+" "+c.Hex)
				}
				desc = joinNonEmpty(" · ", g.BrandTitle, strings.Join(swatchNames, " / "))
				if desc == "" {
					desc = g.Rules.TypographyNote
				}
			}
			all = append(all, model.UnifiedSearchEntry{
				ID:       g.ID,
				Title:    g.Title,
				Desc:     truncateRunes(desc, 160),
				Activity: g.UpdatedAt,
				Icon:     "",
				Tags:     tags,
				Open: &model.UnifiedSearchOpen{
					Key: "home",
					Query: map[string]any{
						"tab":          "guidelines",
						"guideline_id": g.ID,
					},
				},
			})
		}
	}

	// 3. Collections / Material Packs
	if colls, err := s.ListCollections(ctx, u); err == nil {
		for _, c := range colls {
			matched := containsFoldAny(needle, c.Code, c.Title, c.Description, c.CampaignName, c.OwnerName)
			if !matched {
				for _, it := range c.Items {
					if containsFoldAny(needle, it.AssetCode, it.AssetTitle) {
						matched = true
						break
					}
				}
			}
			if !matched {
				continue
			}
			tags := make([]model.UnifiedSearchTag, 0, 3)
			if isEN {
				tags = append(tags, model.UnifiedSearchTag{Name: "Collection", Tone: "info"})
				tags = append(tags, model.UnifiedSearchTag{Name: fmt.Sprintf("%d items", len(c.Items)), Tone: "muted"})
			} else {
				tags = append(tags, model.UnifiedSearchTag{Name: "素材精选集", Tone: "info"})
				tags = append(tags, model.UnifiedSearchTag{Name: fmt.Sprintf("%d 项素材", len(c.Items)), Tone: "muted"})
			}
			if c.ActiveShares > 0 {
				if isEN {
					tags = append(tags, model.UnifiedSearchTag{Name: "Shared", Tone: "success"})
				} else {
					tags = append(tags, model.UnifiedSearchTag{Name: "外链生效", Tone: "success"})
				}
			}

			desc := c.Description
			if desc == "" {
				desc = joinNonEmpty(" · ", c.Code, c.CampaignName)
			}
			all = append(all, model.UnifiedSearchEntry{
				ID:       c.ID,
				Title:    c.Title,
				Desc:     truncateRunes(desc, 160),
				Activity: c.UpdatedAt,
				Icon:     "",
				Tags:     tags,
				Open: &model.UnifiedSearchOpen{
					Key: "home",
					Query: map[string]any{
						"tab":           "collections",
						"collection_id": c.ID,
					},
				},
			})
		}
	}

	// 4. Licenses
	if licenses, err := s.ListLicenses(ctx, u, ""); err == nil {
		for _, l := range licenses {
			matched := containsFoldAny(needle, l.Code, l.Title, l.Holder, l.ProjectScope) ||
				containsFoldAny(needle, l.Territory...) ||
				containsFoldAny(needle, l.Media...)
			if !matched {
				continue
			}
			tags := make([]model.UnifiedSearchTag, 0, 3)
			if isEN {
				tags = append(tags, model.UnifiedSearchTag{Name: "License", Tone: "info"})
			} else {
				tags = append(tags, model.UnifiedSearchTag{Name: "版权许可", Tone: "info"})
			}
			stName, stTone := licenseStatusTag(l.Status, isEN)
			tags = append(tags, model.UnifiedSearchTag{Name: stName, Tone: stTone})
			if l.ValidTo != "" {
				tags = append(tags, model.UnifiedSearchTag{Name: l.ValidTo, Tone: "muted"})
			}

			desc := joinNonEmpty(" · ", l.Code, l.Holder, l.ProjectScope)
			all = append(all, model.UnifiedSearchEntry{
				ID:       l.ID,
				Title:    l.Title,
				Desc:     truncateRunes(desc, 160),
				Activity: l.UpdatedAt,
				Icon:     "",
				Tags:     tags,
				Open: &model.UnifiedSearchOpen{
					Key: "home",
					Query: map[string]any{
						"tab":        "rights",
						"license_id": l.ID,
					},
				},
			})
		}
	}

	// 5. Rendition Presets
	if presets, err := s.ListRenditionPresets(ctx, u); err == nil {
		for _, p := range presets {
			if !containsFoldAny(needle, p.Code, p.Title, p.Format, p.Fit) {
				continue
			}
			tags := make([]model.UnifiedSearchTag, 0, 3)
			if isEN {
				tags = append(tags, model.UnifiedSearchTag{Name: "Preset", Tone: "info"})
			} else {
				tags = append(tags, model.UnifiedSearchTag{Name: "衍生预设", Tone: "info"})
			}
			tags = append(tags, model.UnifiedSearchTag{Name: fmt.Sprintf("%d×%d", p.Width, p.Height), Tone: "muted"})
			if p.Format != "" {
				tags = append(tags, model.UnifiedSearchTag{Name: strings.ToUpper(p.Format), Tone: "muted"})
			}
			desc := fmt.Sprintf("%s · %d×%d %s (%s)", p.Code, p.Width, p.Height, strings.ToUpper(p.Format), p.Fit)
			all = append(all, model.UnifiedSearchEntry{
				ID:       p.ID,
				Title:    p.Title,
				Desc:     desc,
				Activity: p.UpdatedAt,
				Icon:     "",
				Tags:     tags,
				Open: &model.UnifiedSearchOpen{
					Key: "home",
					Query: map[string]any{
						"tab":       "jobs",
						"preset_id": p.ID,
					},
				},
			})
		}
	}

	if offset >= len(all) {
		return resp, nil
	}
	end := offset + limit
	if end < len(all) {
		resp.IsPaginated = true
		next := strconv.Itoa(end)
		resp.Cursor = &next
	} else {
		end = len(all)
	}
	resp.Entries = all[offset:end]
	return resp, nil
}
