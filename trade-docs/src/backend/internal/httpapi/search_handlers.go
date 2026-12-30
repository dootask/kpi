package httpapi

import (
	"fmt"
	"math/big"
	"net/http"
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/dootask/trade-docs/internal/auth"
	"github.com/dootask/trade-docs/internal/docengine"
	"github.com/dootask/trade-docs/internal/model"
)

type scoredSearchEntry struct {
	entry     model.UnifiedSearchEntry
	score     int
	updatedAt string
}

func canViewShipment(user *model.User, sh *model.Shipment) bool {
	if user == nil || sh == nil {
		return false
	}
	if user.IsSystemAdmin || user.HasRole(model.RoleAdmin) || user.HasRole(model.RoleSupervisor) {
		return true
	}
	if !user.CanDraftShipment() && !user.CanManageMasters() {
		return false
	}
	if sh.DepartmentID <= 0 {
		return true
	}
	if sh.OwnerUserID == user.ID || sh.CreatedBy == user.ID || sh.ReviewerUserID == user.ID {
		return true
	}
	return slices.Contains(user.DepartmentIDs, sh.DepartmentID)
}

func canViewParty(user *model.User, p *model.Party) bool {
	if user == nil || p == nil || !p.IsActive {
		return false
	}
	if user.IsSystemAdmin || user.HasRole(model.RoleAdmin) || user.HasRole(model.RoleSupervisor) {
		return true
	}
	if !user.CanDraftShipment() && !user.CanManageMasters() {
		return false
	}
	if p.DepartmentID <= 0 {
		return true
	}
	return slices.Contains(user.DepartmentIDs, p.DepartmentID)
}

func canViewOrdersAndGoods(user *model.User) bool {
	if user == nil {
		return false
	}
	return user.IsSystemAdmin || user.CanIssueOrShare() || user.CanManageMasters() || user.CanDraftShipment()
}

func (s *Server) handleUnifiedSearch(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	if user == nil {
		writeError(w, http.StatusUnauthorized, "unauthorized", "Authentication required")
		return
	}

	q := r.URL.Query()
	term := strings.TrimSpace(q.Get("term"))
	if term == "" {
		term = strings.TrimSpace(q.Get("q"))
	}

	limit := 10
	if raw := strings.TrimSpace(q.Get("limit")); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil {
			limit = n
		}
	}
	if limit < 1 {
		limit = 1
	} else if limit > 50 {
		limit = 50
	}

	offset := 0
	if raw := strings.TrimSpace(q.Get("cursor")); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil && n >= 0 {
			offset = n
		}
	}

	isEN := strings.HasPrefix(strings.ToLower(strings.TrimSpace(r.Header.Get("Accept-Language"))), "en")

	resp := model.UnifiedSearchResponse{
		Entries:     []model.UnifiedSearchEntry{},
		IsPaginated: false,
		Cursor:      "",
	}
	if term == "" {
		writeJSON(w, http.StatusOK, resp)
		return
	}

	needle := strings.ToLower(term)
	candidates := make([]scoredSearchEntry, 0, 32)

	// 1. Load parties (used both to enrich shipments and to search active visible parties)
	partyByID := make(map[string]model.Party)
	partyRows, err := s.db.Query(`
		SELECT id, party_type, code, name_en, name_zh, address_en, address_zh, country_code, country_name,
		       contact_name, email, tax_id, department_id, is_active, updated_at
		FROM parties ORDER BY updated_at DESC, code ASC`)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	for partyRows.Next() {
		var p model.Party
		var active int
		if err := partyRows.Scan(
			&p.ID, &p.PartyType, &p.Code, &p.NameEN, &p.NameZH, &p.AddressEN, &p.AddressZH,
			&p.CountryCode, &p.CountryName, &p.ContactName, &p.Email, &p.TaxID,
			&p.DepartmentID, &active, &p.UpdatedAt,
		); err != nil {
			continue
		}
		p.IsActive = active != 0
		partyByID[p.ID] = p

		if !canViewParty(user, &p) {
			continue
		}
		score := matchScore(needle,
			[]string{p.Code, p.TaxID},
			[]string{p.NameEN, p.NameZH},
			[]string{p.CountryName, p.CountryCode, p.ContactName, p.Email, p.AddressEN, p.AddressZH, p.PartyType},
		)
		if score <= 0 {
			continue
		}

		title := p.NameEN
		if !isEN && p.NameZH != "" {
			title = p.NameZH
		}
		if p.Code != "" {
			title = p.Code + " · " + title
		}

		descParts := make([]string, 0, 4)
		if !isEN && p.NameZH != "" && p.NameEN != "" {
			descParts = append(descParts, p.NameEN)
		} else if isEN && p.NameZH != "" {
			descParts = append(descParts, p.NameZH)
		}
		if p.CountryName != "" {
			descParts = append(descParts, p.CountryName)
		}
		if p.ContactName != "" {
			descParts = append(descParts, p.ContactName)
		}
		if p.TaxID != "" {
			descParts = append(descParts, "TAX "+p.TaxID)
		}

		tags := make([]model.UnifiedSearchTag, 0, 3)
		tags = append(tags, model.UnifiedSearchTag{
			Name: pickLang(isEN, "Party", "往来抬头"),
			Tone: "info",
		})
		ptLabel, ptTone := partyTypeTag(p.PartyType, isEN)
		tags = append(tags, model.UnifiedSearchTag{Name: ptLabel, Tone: ptTone})
		if p.CountryCode != "" && len(tags) < 3 {
			tags = append(tags, model.UnifiedSearchTag{Name: p.CountryCode, Tone: "muted"})
		}

		candidates = append(candidates, scoredSearchEntry{
			entry: model.UnifiedSearchEntry{
				ID:       "party:" + p.ID,
				Title:    cleanPlainText(title, 120),
				Desc:     cleanPlainText(strings.Join(descParts, " · "), 160),
				Activity: formatActivityTime(p.UpdatedAt),
				Tags:     tags,
				Open: &model.UnifiedSearchOpen{
					Key: "home",
					Query: map[string]any{
						"tab":        "masters",
						"master_tab": "parties",
						"party_id":   p.ID,
					},
				},
			},
			score:     score + 10,
			updatedAt: p.UpdatedAt,
		})
	}
	partyRows.Close()

	// 2. Search Shipments (never selecting or exposing internal_notes or internal_cost)
	type allocSummary struct {
		tokens      []string
		totalAmount *big.Rat
		orderNos    []string
	}
	allocByShip := make(map[string]*allocSummary)
	if aRows, err := s.db.Query(`
		SELECT shipment_id, order_no, sku, name_en, name_zh, hs_code, allocated_qty, unit_price
		FROM source_allocations ORDER BY sort_order ASC`); err == nil {
		for aRows.Next() {
			var shipID, orderNo, sku, nameEN, nameZH, hsCode, qty, price string
			if aRows.Scan(&shipID, &orderNo, &sku, &nameEN, &nameZH, &hsCode, &qty, &price) != nil {
				continue
			}
			acc := allocByShip[shipID]
			if acc == nil {
				acc = &allocSummary{totalAmount: new(big.Rat)}
				allocByShip[shipID] = acc
			}
			acc.tokens = append(acc.tokens, orderNo, sku, nameEN, nameZH, hsCode)
			if orderNo != "" && !slices.Contains(acc.orderNos, orderNo) {
				acc.orderNos = append(acc.orderNos, orderNo)
			}
			qRat := docengine.MustRat(qty)
			pRat := docengine.MustRat(price)
			acc.totalAmount.Add(acc.totalAmount, new(big.Rat).Mul(qRat, pRat))
		}
		aRows.Close()
	}

	type pkgSummary struct {
		totalPackages int
		tokens        []string
	}
	pkgByShip := make(map[string]*pkgSummary)
	if pkRows, err := s.db.Query(`
		SELECT shipment_id, package_count, pallet_no, container_no, seal_no, shipping_marks
		FROM packages`); err == nil {
		for pkRows.Next() {
			var shipID, palletNo, containerNo, sealNo, marks string
			var pkgCount int
			if pkRows.Scan(&shipID, &pkgCount, &palletNo, &containerNo, &sealNo, &marks) != nil {
				continue
			}
			acc := pkgByShip[shipID]
			if acc == nil {
				acc = &pkgSummary{}
				pkgByShip[shipID] = acc
			}
			acc.totalPackages += pkgCount
			acc.tokens = append(acc.tokens, palletNo, containerNo, sealNo, marks)
		}
		pkRows.Close()
	}

	shipRows, err := s.db.Query(`
		SELECT id, shipment_no, invoice_no, packing_list_no, si_no, status,
		       shipper_id, consignee_id, notify_party_id, department_id,
		       incoterm, incoterm_place, port_of_loading, port_of_discharge,
		       final_destination, destination_country, transport_mode, vessel_voyage,
		       container_no, seal_no, currency, rounding_decimals, payment_terms,
		       shipping_marks, etd, eta, cutoff_date, invoice_date,
		       reviewer_user_id, owner_user_id, current_revision, created_by, updated_at
		FROM shipments ORDER BY updated_at DESC`)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	for shipRows.Next() {
		var sh model.Shipment
		if err := shipRows.Scan(
			&sh.ID, &sh.ShipmentNo, &sh.InvoiceNo, &sh.PackingListNo, &sh.SINo, &sh.Status,
			&sh.ShipperID, &sh.ConsigneeID, &sh.NotifyPartyID, &sh.DepartmentID,
			&sh.Incoterm, &sh.IncotermPlace, &sh.PortOfLoading, &sh.PortOfDischarge,
			&sh.FinalDestination, &sh.DestinationCountry, &sh.TransportMode, &sh.VesselVoyage,
			&sh.ContainerNo, &sh.SealNo, &sh.Currency, &sh.RoundingDecimals, &sh.PaymentTerms,
			&sh.ShippingMarks, &sh.ETD, &sh.ETA, &sh.CutoffDate, &sh.InvoiceDate,
			&sh.ReviewerUserID, &sh.OwnerUserID, &sh.CurrentRevision, &sh.CreatedBy, &sh.UpdatedAt,
		); err != nil {
			continue
		}
		if !canViewShipment(user, &sh) {
			continue
		}

		shipper := partyByID[sh.ShipperID]
		consignee := partyByID[sh.ConsigneeID]
		notify := partyByID[sh.NotifyPartyID]

		secondary := []string{
			shipper.NameEN, shipper.NameZH, shipper.Code,
			consignee.NameEN, consignee.NameZH, consignee.Code,
			notify.NameEN, notify.NameZH,
			sh.PortOfLoading, sh.PortOfDischarge, sh.FinalDestination, sh.DestinationCountry,
			sh.Incoterm, sh.IncotermPlace, sh.TransportMode, sh.VesselVoyage,
			sh.ContainerNo, sh.SealNo, sh.PaymentTerms, sh.ShippingMarks, sh.Currency,
		}
		if acc := allocByShip[sh.ID]; acc != nil {
			secondary = append(secondary, acc.tokens...)
		}
		if pk := pkgByShip[sh.ID]; pk != nil {
			secondary = append(secondary, pk.tokens...)
		}

		score := matchScore(needle,
			[]string{sh.ShipmentNo, sh.InvoiceNo, sh.PackingListNo, sh.SINo, sh.ContainerNo},
			[]string{consignee.NameEN, consignee.NameZH, shipper.NameEN, shipper.NameZH},
			secondary,
		)
		if score <= 0 {
			continue
		}

		consigneeLabel := consignee.NameEN
		if !isEN && consignee.NameZH != "" {
			consigneeLabel = consignee.NameZH
		}
		title := sh.ShipmentNo
		if consigneeLabel != "" {
			title += " · " + consigneeLabel
		}

		descParts := make([]string, 0, 5)
		if sh.InvoiceNo != "" {
			descParts = append(descParts, sh.InvoiceNo)
		}
		if sh.PortOfLoading != "" || sh.PortOfDischarge != "" {
			descParts = append(descParts, fmt.Sprintf("%s → %s", defaultStr(sh.PortOfLoading, "—"), defaultStr(sh.PortOfDischarge, "—")))
		}
		if acc := allocByShip[sh.ID]; acc != nil && acc.totalAmount.Sign() > 0 {
			dec := sh.RoundingDecimals
			if dec <= 0 || dec > 4 {
				dec = 2
			}
			descParts = append(descParts, fmt.Sprintf("%s %s", sh.Currency, docengine.FormatRat(acc.totalAmount, dec)))
		}
		if pk := pkgByShip[sh.ID]; pk != nil && pk.totalPackages > 0 {
			descParts = append(descParts, fmt.Sprintf("%d PKGS", pk.totalPackages))
		}
		if sh.ETD != "" {
			descParts = append(descParts, "ETD "+sh.ETD)
		}

		tags := make([]model.UnifiedSearchTag, 0, 3)
		tags = append(tags, model.UnifiedSearchTag{
			Name: pickLang(isEN, "Shipment", "出运单证"),
			Tone: "info",
		})
		stLabel, stTone := shipmentStatusTag(sh.Status, isEN)
		tags = append(tags, model.UnifiedSearchTag{Name: stLabel, Tone: stTone})
		if sh.CurrentRevision > 0 {
			tags = append(tags, model.UnifiedSearchTag{
				Name: fmt.Sprintf("Rev #%d", sh.CurrentRevision),
				Tone: "muted",
			})
		} else if sh.Incoterm != "" {
			tags = append(tags, model.UnifiedSearchTag{
				Name: sh.Incoterm,
				Tone: "muted",
			})
		}

		entityBonus := 25
		if sh.Status == model.ShipmentStatusVoided {
			entityBonus = 12
		}

		candidates = append(candidates, scoredSearchEntry{
			entry: model.UnifiedSearchEntry{
				ID:       "shipment:" + sh.ID,
				Title:    cleanPlainText(title, 120),
				Desc:     cleanPlainText(strings.Join(descParts, " · "), 160),
				Activity: formatActivityTime(sh.UpdatedAt),
				Tags:     tags,
				Open: &model.UnifiedSearchOpen{
					Key: "home",
					Query: map[string]any{
						"tab":         "workbench",
						"shipment_id": sh.ID,
					},
				},
			},
			score:     score + entityBonus,
			updatedAt: sh.UpdatedAt,
		})
	}
	shipRows.Close()

	// 3. Search Source Orders & Goods (if user has read scope)
	if canViewOrdersAndGoods(user) {
		// 3a. Source Orders (never selecting internal_notes or internal_cost)
		type orderLineInfo struct {
			tokens  []string
			skus    []string
			ordered *big.Rat
		}
		orderLinesByOrder := make(map[string]*orderLineInfo)
		if olRows, err := s.db.Query(`
			SELECT order_id, sku, name_en, name_zh, hs_code, ordered_qty
			FROM source_order_lines ORDER BY line_no ASC`); err == nil {
			for olRows.Next() {
				var oid, sku, nameEN, nameZH, hsCode, qty string
				if olRows.Scan(&oid, &sku, &nameEN, &nameZH, &hsCode, &qty) != nil {
					continue
				}
				info := orderLinesByOrder[oid]
				if info == nil {
					info = &orderLineInfo{ordered: new(big.Rat)}
					orderLinesByOrder[oid] = info
				}
				info.tokens = append(info.tokens, sku, nameEN, nameZH, hsCode)
				if sku != "" && !slices.Contains(info.skus, sku) {
					info.skus = append(info.skus, sku)
				}
				info.ordered.Add(info.ordered, docengine.MustRat(qty))
			}
			olRows.Close()
		}

		oRows, err := s.db.Query(`
			SELECT id, order_no, customer_name, currency, total_amount, order_date, status, updated_at
			FROM source_orders ORDER BY updated_at DESC, order_no ASC`)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "db_error", err.Error())
			return
		}
		for oRows.Next() {
			var o model.SourceOrder
			if oRows.Scan(&o.ID, &o.OrderNo, &o.CustomerName, &o.Currency, &o.TotalAmount, &o.OrderDate, &o.Status, &o.UpdatedAt) != nil {
				continue
			}
			extra := []string{o.Currency, o.OrderDate, o.Status}
			var skus []string
			if info := orderLinesByOrder[o.ID]; info != nil {
				extra = append(extra, info.tokens...)
				skus = info.skus
			}
			score := matchScore(needle,
				[]string{o.OrderNo},
				[]string{o.CustomerName},
				extra,
			)
			if score <= 0 {
				continue
			}

			title := o.OrderNo
			if o.CustomerName != "" {
				title += " · " + o.CustomerName
			}
			descParts := []string{fmt.Sprintf("%s %s", o.Currency, o.TotalAmount)}
			if o.OrderDate != "" {
				descParts = append(descParts, o.OrderDate)
			}
			if len(skus) > 0 {
				descParts = append(descParts, strings.Join(skus, ", "))
			}

			tags := make([]model.UnifiedSearchTag, 0, 3)
			tags = append(tags, model.UnifiedSearchTag{
				Name: pickLang(isEN, "Order", "来源订单"),
				Tone: "info",
			})
			oLabel, oTone := orderStatusTag(o.Status, isEN)
			tags = append(tags, model.UnifiedSearchTag{Name: oLabel, Tone: oTone})
			if o.Currency != "" && o.TotalAmount != "" {
				tags = append(tags, model.UnifiedSearchTag{
					Name: o.Currency + " " + o.TotalAmount,
					Tone: "muted",
				})
			}

			candidates = append(candidates, scoredSearchEntry{
				entry: model.UnifiedSearchEntry{
					ID:       "order:" + o.ID,
					Title:    cleanPlainText(title, 120),
					Desc:     cleanPlainText(strings.Join(descParts, " · "), 160),
					Activity: formatActivityTime(o.UpdatedAt),
					Tags:     tags,
					Open: &model.UnifiedSearchOpen{
						Key: "home",
						Query: map[string]any{
							"tab":        "masters",
							"master_tab": "orders",
							"order_id":   o.ID,
						},
					},
				},
				score:     score + 18,
				updatedAt: o.UpdatedAt,
			})
		}
		oRows.Close()

		// 3b. Active Goods (never selecting or exposing internal_cost)
		gRows, err := s.db.Query(`
			SELECT id, sku, name_en, name_zh, description_en, hs_code, origin_country, unit, default_currency, default_unit_price, updated_at
			FROM goods WHERE is_active = 1 ORDER BY updated_at DESC, sku ASC`)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "db_error", err.Error())
			return
		}
		for gRows.Next() {
			var g model.Goods
			if gRows.Scan(&g.ID, &g.SKU, &g.NameEN, &g.NameZH, &g.DescriptionEN, &g.HSCode, &g.OriginCountry, &g.Unit, &g.DefaultCurrency, &g.DefaultUnitPrice, &g.UpdatedAt) != nil {
				continue
			}
			score := matchScore(needle,
				[]string{g.SKU, g.HSCode},
				[]string{g.NameEN, g.NameZH},
				[]string{g.DescriptionEN, g.OriginCountry, g.Unit},
			)
			if score <= 0 {
				continue
			}

			name := g.NameEN
			if !isEN && g.NameZH != "" {
				name = g.NameZH
			}
			title := g.SKU + " · " + name

			descParts := make([]string, 0, 4)
			if !isEN && g.NameZH != "" && g.NameEN != "" {
				descParts = append(descParts, g.NameEN)
			} else if g.DescriptionEN != "" {
				descParts = append(descParts, g.DescriptionEN)
			}
			if g.HSCode != "" {
				descParts = append(descParts, "HS "+g.HSCode)
			}
			if g.DefaultUnitPrice != "" {
				descParts = append(descParts, fmt.Sprintf("%s %s/%s", g.DefaultCurrency, g.DefaultUnitPrice, defaultStr(g.Unit, "PCS")))
			}

			tags := make([]model.UnifiedSearchTag, 0, 3)
			tags = append(tags, model.UnifiedSearchTag{
				Name: pickLang(isEN, "Goods", "商品目录"),
				Tone: "info",
			})
			if g.HSCode != "" {
				tags = append(tags, model.UnifiedSearchTag{Name: "HS " + g.HSCode, Tone: "muted"})
			}
			if g.OriginCountry != "" && len(tags) < 3 {
				tags = append(tags, model.UnifiedSearchTag{Name: g.OriginCountry, Tone: "muted"})
			}

			candidates = append(candidates, scoredSearchEntry{
				entry: model.UnifiedSearchEntry{
					ID:       "goods:" + g.ID,
					Title:    cleanPlainText(title, 120),
					Desc:     cleanPlainText(strings.Join(descParts, " · "), 160),
					Activity: formatActivityTime(g.UpdatedAt),
					Tags:     tags,
					Open: &model.UnifiedSearchOpen{
						Key: "home",
						Query: map[string]any{
							"tab":        "masters",
							"master_tab": "goods",
							"goods_id":   g.ID,
						},
					},
				},
				score:     score + 5,
				updatedAt: g.UpdatedAt,
			})
		}
		gRows.Close()
	}

	// Deterministic sort: highest score first, then newest updatedAt, then entry ID
	sort.Slice(candidates, func(i, j int) bool {
		if candidates[i].score != candidates[j].score {
			return candidates[i].score > candidates[j].score
		}
		if candidates[i].updatedAt != candidates[j].updatedAt {
			return candidates[i].updatedAt > candidates[j].updatedAt
		}
		return candidates[i].entry.ID < candidates[j].entry.ID
	})

	if offset >= len(candidates) {
		writeJSON(w, http.StatusOK, resp)
		return
	}

	end := offset + limit
	if end < len(candidates) {
		resp.IsPaginated = true
		resp.Cursor = strconv.Itoa(end)
	} else {
		end = len(candidates)
	}

	for _, c := range candidates[offset:end] {
		resp.Entries = append(resp.Entries, c.entry)
	}
	writeJSON(w, http.StatusOK, resp)
}

func matchScore(needle string, primaryCodes, titles, secondary []string) int {
	best := 0
	for _, raw := range primaryCodes {
		v := strings.ToLower(strings.TrimSpace(raw))
		if v == "" {
			continue
		}
		if v == needle {
			return 100
		}
		if strings.HasPrefix(v, needle) && best < 70 {
			best = 70
		} else if strings.Contains(v, needle) && best < 50 {
			best = 50
		}
	}
	for _, raw := range titles {
		v := strings.ToLower(strings.TrimSpace(raw))
		if v == "" {
			continue
		}
		if v == needle && best < 80 {
			best = 80
		} else if strings.HasPrefix(v, needle) && best < 55 {
			best = 55
		} else if strings.Contains(v, needle) && best < 35 {
			best = 35
		}
	}
	if best == 0 {
		for _, raw := range secondary {
			v := strings.ToLower(strings.TrimSpace(raw))
			if v != "" && strings.Contains(v, needle) {
				best = 15
				break
			}
		}
	}
	return best
}

func pickLang(isEN bool, en, zh string) string {
	if isEN {
		return en
	}
	return zh
}

func shipmentStatusTag(status string, isEN bool) (string, string) {
	switch status {
	case model.ShipmentStatusIssued:
		return pickLang(isEN, "Issued", "已发放"), "success"
	case model.ShipmentStatusRevised:
		return pickLang(isEN, "Revised", "已修订"), "success"
	case model.ShipmentStatusPendingReview:
		return pickLang(isEN, "Pending Review", "待复核"), "warning"
	case model.ShipmentStatusValidationFailed:
		return pickLang(isEN, "Validation Failed", "校验失败"), "danger"
	case model.ShipmentStatusVoided:
		return pickLang(isEN, "Voided", "已作废"), "danger"
	default:
		return pickLang(isEN, "Draft", "草稿"), "muted"
	}
}

func partyTypeTag(partyType string, isEN bool) (string, string) {
	switch strings.ToLower(strings.TrimSpace(partyType)) {
	case "shipper":
		return pickLang(isEN, "Shipper", "发货人"), "success"
	case "consignee":
		return pickLang(isEN, "Consignee", "收货人"), "info"
	case "notify":
		return pickLang(isEN, "Notify Party", "通知人"), "warning"
	case "forwarder":
		return pickLang(isEN, "Forwarder", "货代"), "muted"
	default:
		return pickLang(isEN, "Party", "抬头"), "muted"
	}
}

func orderStatusTag(status string, isEN bool) (string, string) {
	switch strings.ToLower(strings.TrimSpace(status)) {
	case "completed", "closed", "allocated":
		return pickLang(isEN, "Completed", "已完成"), "success"
	case "cancelled", "voided":
		return pickLang(isEN, "Cancelled", "已取消"), "danger"
	default:
		return pickLang(isEN, "Open", "待分运"), "warning"
	}
}

func cleanPlainText(raw string, maxRunes int) string {
	s := strings.ReplaceAll(raw, "\r", " ")
	s = strings.ReplaceAll(s, "\n", " ")
	s = strings.ReplaceAll(s, "\t", " ")
	s = strings.Join(strings.Fields(s), " ")
	if maxRunes > 0 && utf8.RuneCountInString(s) > maxRunes {
		runes := []rune(s)
		return strings.TrimSpace(string(runes[:maxRunes-1])) + "…"
	}
	return s
}

func formatActivityTime(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	if t, err := time.Parse(time.RFC3339, s); err == nil {
		return t.UTC().Format("2006-01-02 15:04:05")
	}
	if t, err := time.Parse(time.RFC3339Nano, s); err == nil {
		return t.UTC().Format("2006-01-02 15:04:05")
	}
	return s
}
