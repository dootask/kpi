package httpapi

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/dootask/trace/internal/exporter"
	"github.com/dootask/trace/internal/model"
)

func escapeLikePattern(raw string) string {
	r := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)
	return "%" + r.Replace(strings.ToLower(raw)) + "%"
}

func formatSearchActivity(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	if t, err := time.Parse(time.RFC3339, s); err == nil {
		return t.UTC().Format("2006-01-02 15:04:05")
	}
	if len(s) >= 19 && s[10] == 'T' {
		return s[:10] + " " + s[11:19]
	}
	return s
}

func formatSearchQty(qty float64, uom string) string {
	val := strconv.FormatFloat(qty, 'f', -1, 64)
	if uom != "" {
		return val + " " + uom
	}
	return val
}

func lotTypeTag(lotType string, isEN bool) model.UnifiedSearchTag {
	switch lotType {
	case model.LotTypeIncoming:
		if isEN {
			return model.UnifiedSearchTag{Name: "Incoming Lot", Tone: "info"}
		}
		return model.UnifiedSearchTag{Name: "来料批次", Tone: "info"}
	case model.LotTypeSubcontract:
		if isEN {
			return model.UnifiedSearchTag{Name: "Subcontract", Tone: "info"}
		}
		return model.UnifiedSearchTag{Name: "外协批次", Tone: "info"}
	case model.LotTypeWIP:
		if isEN {
			return model.UnifiedSearchTag{Name: "WIP Lot", Tone: "info"}
		}
		return model.UnifiedSearchTag{Name: "在制批次", Tone: "info"}
	case model.LotTypeFinished:
		if isEN {
			return model.UnifiedSearchTag{Name: "Finished Lot", Tone: "info"}
		}
		return model.UnifiedSearchTag{Name: "成品批次", Tone: "info"}
	case model.LotTypeRework:
		if isEN {
			return model.UnifiedSearchTag{Name: "Rework Lot", Tone: "warning"}
		}
		return model.UnifiedSearchTag{Name: "返工批次", Tone: "warning"}
	case model.LotTypeSplit:
		if isEN {
			return model.UnifiedSearchTag{Name: "Split Lot", Tone: "info"}
		}
		return model.UnifiedSearchTag{Name: "拆分批次", Tone: "info"}
	case model.LotTypeMerged:
		if isEN {
			return model.UnifiedSearchTag{Name: "Merged Lot", Tone: "info"}
		}
		return model.UnifiedSearchTag{Name: "合批批次", Tone: "info"}
	default:
		if isEN {
			return model.UnifiedSearchTag{Name: "Lot", Tone: "info"}
		}
		return model.UnifiedSearchTag{Name: "批次", Tone: "info"}
	}
}

func lotStatusTag(status string, isEN bool) model.UnifiedSearchTag {
	switch status {
	case model.LotStatusOpen:
		if isEN {
			return model.UnifiedSearchTag{Name: "Open", Tone: "success"}
		}
		return model.UnifiedSearchTag{Name: "在库可用", Tone: "success"}
	case model.LotStatusReleased:
		if isEN {
			return model.UnifiedSearchTag{Name: "Released", Tone: "success"}
		}
		return model.UnifiedSearchTag{Name: "已放行", Tone: "success"}
	case model.LotStatusPartiallyConsumed:
		if isEN {
			return model.UnifiedSearchTag{Name: "Partial", Tone: "info"}
		}
		return model.UnifiedSearchTag{Name: "部分消耗", Tone: "info"}
	case model.LotStatusConsumed:
		if isEN {
			return model.UnifiedSearchTag{Name: "Consumed", Tone: "muted"}
		}
		return model.UnifiedSearchTag{Name: "已耗尽", Tone: "muted"}
	case model.LotStatusQuarantined:
		if isEN {
			return model.UnifiedSearchTag{Name: "Quarantined", Tone: "danger"}
		}
		return model.UnifiedSearchTag{Name: "已隔离", Tone: "danger"}
	case model.LotStatusScrapped:
		if isEN {
			return model.UnifiedSearchTag{Name: "Scrapped", Tone: "danger"}
		}
		return model.UnifiedSearchTag{Name: "已报废", Tone: "danger"}
	default:
		return model.UnifiedSearchTag{Name: status, Tone: "muted"}
	}
}

func recallStatusTag(status string, isEN bool) model.UnifiedSearchTag {
	switch status {
	case model.RecallStatusDraft:
		if isEN {
			return model.UnifiedSearchTag{Name: "Draft", Tone: "muted"}
		}
		return model.UnifiedSearchTag{Name: "草稿", Tone: "muted"}
	case model.RecallStatusAssessed:
		if isEN {
			return model.UnifiedSearchTag{Name: "Assessed", Tone: "info"}
		}
		return model.UnifiedSearchTag{Name: "已评估", Tone: "info"}
	case model.RecallStatusApproved:
		if isEN {
			return model.UnifiedSearchTag{Name: "Approved", Tone: "warning"}
		}
		return model.UnifiedSearchTag{Name: "已批准", Tone: "warning"}
	case model.RecallStatusExecuting:
		if isEN {
			return model.UnifiedSearchTag{Name: "Executing", Tone: "danger"}
		}
		return model.UnifiedSearchTag{Name: "执行中", Tone: "danger"}
	case model.RecallStatusClosed:
		if isEN {
			return model.UnifiedSearchTag{Name: "Closed", Tone: "success"}
		}
		return model.UnifiedSearchTag{Name: "已关闭", Tone: "success"}
	default:
		return model.UnifiedSearchTag{Name: status, Tone: "muted"}
	}
}

func transformTypeTag(trType string, isEN bool) model.UnifiedSearchTag {
	switch trType {
	case "subcontract":
		if isEN {
			return model.UnifiedSearchTag{Name: "Subcontract", Tone: "info"}
		}
		return model.UnifiedSearchTag{Name: "外协加工", Tone: "info"}
	case "assembly":
		if isEN {
			return model.UnifiedSearchTag{Name: "Assembly", Tone: "info"}
		}
		return model.UnifiedSearchTag{Name: "合流装配", Tone: "info"}
	case "rework":
		if isEN {
			return model.UnifiedSearchTag{Name: "Rework", Tone: "warning"}
		}
		return model.UnifiedSearchTag{Name: "返工", Tone: "warning"}
	case "split":
		if isEN {
			return model.UnifiedSearchTag{Name: "Split", Tone: "muted"}
		}
		return model.UnifiedSearchTag{Name: "拆批", Tone: "muted"}
	case "merge":
		if isEN {
			return model.UnifiedSearchTag{Name: "Merge", Tone: "info"}
		}
		return model.UnifiedSearchTag{Name: "合批", Tone: "info"}
	default:
		return model.UnifiedSearchTag{Name: trType, Tone: "muted"}
	}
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

func truncateText(s string, maxRunes int) string {
	s = strings.TrimSpace(s)
	runes := []rune(s)
	if len(runes) <= maxRunes {
		return s
	}
	return string(runes[:maxRunes-1]) + "…"
}

func (s *Server) handleUnifiedSearch(w http.ResponseWriter, r *http.Request, u *model.User) {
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

	pat := escapeLikePattern(term)
	scopeSQL, scopeArgs := lotScopeSQL(u, "l")
	maskCustomer := u.IsSupplierOnly()

	all := make([]model.UnifiedSearchEntry, 0, 32)

	// 1. Lots (核心实体：批号、物料编码/名称、规格、供应商、工厂、外部单号、状态)
	{
		args := append(append([]any{}, scopeArgs...), pat, pat, pat, pat, pat, pat, pat, pat, pat, pat)
		rows, err := s.db.Query(`
			SELECT l.id, l.lot_no, l.lot_type, l.item_code, l.item_name, l.spec,
			       l.supplier_name, l.factory_name, l.uom, l.closing_qty, l.status, l.data_quality, l.updated_at
			FROM lots l
			WHERE `+scopeSQL+`
			  AND (
			    LOWER(l.lot_no) LIKE ? ESCAPE '\'
			    OR LOWER(l.item_code) LIKE ? ESCAPE '\'
			    OR LOWER(l.item_name) LIKE ? ESCAPE '\'
			    OR LOWER(l.spec) LIKE ? ESCAPE '\'
			    OR LOWER(l.supplier_name) LIKE ? ESCAPE '\'
			    OR LOWER(l.factory_name) LIKE ? ESCAPE '\'
			    OR LOWER(l.external_id) LIKE ? ESCAPE '\'
			    OR LOWER(l.status) LIKE ? ESCAPE '\'
			    OR LOWER(l.lot_type) LIKE ? ESCAPE '\'
			    OR LOWER(l.incomplete_reason) LIKE ? ESCAPE '\'
			  )
			ORDER BY CASE WHEN LOWER(l.lot_no) = LOWER(?) THEN 0 ELSE 1 END, l.updated_at DESC, l.lot_no ASC
			LIMIT 50`, append(args, term)...)
		if err == nil {
			for rows.Next() {
				var id, lotNo, lotType, itemCode, itemName, spec, supplier, factory, uom, status, dq, updatedAt string
				var closingQty float64
				if rows.Scan(&id, &lotNo, &lotType, &itemCode, &itemName, &spec, &supplier, &factory, &uom, &closingQty, &status, &dq, &updatedAt) != nil {
					continue
				}
				tags := make([]model.UnifiedSearchTag, 0, 3)
				tags = append(tags, lotTypeTag(lotType, isEN))
				tags = append(tags, lotStatusTag(status, isEN))
				if dq == model.DataQualityConflict {
					lbl := "来源冲突"
					if isEN {
						lbl = "Conflict"
					}
					tags = append(tags, model.UnifiedSearchTag{Name: lbl, Tone: "danger"})
				} else if dq == model.DataQualityIncomplete {
					lbl := "数据不完整"
					if isEN {
						lbl = "Incomplete"
					}
					tags = append(tags, model.UnifiedSearchTag{Name: lbl, Tone: "warning"})
				}

				balText := "结存 " + formatSearchQty(closingQty, uom)
				if isEN {
					balText = "Bal " + formatSearchQty(closingQty, uom)
				}
				title := joinNonEmpty(" · ", lotNo, itemName)
				desc := truncateText(joinNonEmpty(" · ", itemCode, supplier, factory, balText), 140)
				all = append(all, model.UnifiedSearchEntry{
					ID:       "lot:" + id,
					Title:    title,
					Desc:     desc,
					Activity: formatSearchActivity(updatedAt),
					Tags:     tags,
					Open: &model.UnifiedSearchOpen{
						Key:   "home",
						Query: map[string]any{"tab": "lots", "lot_id": id},
					},
				})
			}
			rows.Close()
		}
	}

	// 2. Recall Cases (召回演练 / 正式召回单，按根批次可见范围过滤)
	{
		args := append(append([]any{}, scopeArgs...), pat, pat, pat, pat, pat, pat, pat)
		rows, err := s.db.Query(`
			SELECT rc.id, rc.recall_no, rc.title, rc.reason, rc.severity, rc.mode, rc.status,
			       rc.root_lot_no, rc.affected_shipped_qty, rc.affected_customers_count, rc.updated_at
			FROM recall_cases rc
			INNER JOIN lots l ON l.id = rc.root_lot_id
			WHERE `+scopeSQL+`
			  AND (
			    LOWER(rc.recall_no) LIKE ? ESCAPE '\'
			    OR LOWER(rc.title) LIKE ? ESCAPE '\'
			    OR LOWER(rc.reason) LIKE ? ESCAPE '\'
			    OR LOWER(rc.root_lot_no) LIKE ? ESCAPE '\'
			    OR LOWER(rc.severity) LIKE ? ESCAPE '\'
			    OR LOWER(rc.mode) LIKE ? ESCAPE '\'
			    OR LOWER(rc.status) LIKE ? ESCAPE '\'
			  )
			ORDER BY rc.updated_at DESC, rc.recall_no ASC
			LIMIT 30`, args...)
		if err == nil {
			for rows.Next() {
				var id, recallNo, title, reason, severity, mode, status, rootLotNo, updatedAt string
				var shippedQty float64
				var customers int
				if rows.Scan(&id, &recallNo, &title, &reason, &severity, &mode, &status, &rootLotNo, &shippedQty, &customers, &updatedAt) != nil {
					continue
				}
				tags := make([]model.UnifiedSearchTag, 0, 3)
				if mode == "formal" {
					lbl := "正式召回"
					if isEN {
						lbl = "Formal Recall"
					}
					tags = append(tags, model.UnifiedSearchTag{Name: lbl, Tone: "danger"})
				} else {
					lbl := "召回演练"
					if isEN {
						lbl = "Recall Drill"
					}
					tags = append(tags, model.UnifiedSearchTag{Name: lbl, Tone: "info"})
				}
				sevTone := "info"
				if severity == "S1" {
					sevTone = "danger"
				} else if severity == "S2" {
					sevTone = "warning"
				}
				if severity != "" {
					tags = append(tags, model.UnifiedSearchTag{Name: severity, Tone: sevTone})
				}
				tags = append(tags, recallStatusTag(status, isEN))

				var summary string
				if isEN {
					summary = fmt.Sprintf("Root %s · Shipped %s · %d customers", rootLotNo, formatSearchQty(shippedQty, ""), customers)
				} else {
					summary = fmt.Sprintf("根批 %s · 出货 %s · %d 家客户", rootLotNo, formatSearchQty(shippedQty, ""), customers)
				}
				all = append(all, model.UnifiedSearchEntry{
					ID:       "recall:" + id,
					Title:    joinNonEmpty(" · ", recallNo, title),
					Desc:     truncateText(joinNonEmpty(" · ", summary, reason), 140),
					Activity: formatSearchActivity(updatedAt),
					Tags:     tags,
					Open: &model.UnifiedSearchOpen{
						Key:   "home",
						Query: map[string]any{"tab": "recalls", "recall_id": id},
					},
				})
			}
			rows.Close()
		}
	}

	// 3. Shipments (出货记录，供应商视角不匹配/不暴露未脱敏客户名)
	{
		var shipWhere string
		var args []any
		if maskCustomer {
			shipWhere = `(
			    LOWER(sh.shipment_no) LIKE ? ESCAPE '\'
			    OR LOWER(sh.sales_order_no) LIKE ? ESCAPE '\'
			    OR LOWER(sh.carrier_ref) LIKE ? ESCAPE '\'
			    OR LOWER(l.lot_no) LIKE ? ESCAPE '\'
			    OR LOWER(l.item_code) LIKE ? ESCAPE '\'
			    OR LOWER(l.item_name) LIKE ? ESCAPE '\'
			)`
			args = append(append([]any{}, scopeArgs...), pat, pat, pat, pat, pat, pat)
		} else {
			shipWhere = `(
			    LOWER(sh.shipment_no) LIKE ? ESCAPE '\'
			    OR LOWER(sh.sales_order_no) LIKE ? ESCAPE '\'
			    OR LOWER(sh.customer_name) LIKE ? ESCAPE '\'
			    OR LOWER(sh.customer_code) LIKE ? ESCAPE '\'
			    OR LOWER(sh.destination) LIKE ? ESCAPE '\'
			    OR LOWER(sh.carrier_ref) LIKE ? ESCAPE '\'
			    OR LOWER(l.lot_no) LIKE ? ESCAPE '\'
			    OR LOWER(l.item_code) LIKE ? ESCAPE '\'
			    OR LOWER(l.item_name) LIKE ? ESCAPE '\'
			)`
			args = append(append([]any{}, scopeArgs...), pat, pat, pat, pat, pat, pat, pat, pat, pat)
		}

		rows, err := s.db.Query(`
			SELECT sh.id, sh.shipment_no, sh.sales_order_no, sh.customer_name, sh.destination,
			       sh.shipped_at, sh.lot_id, COALESCE(l.lot_no,''), sh.qty, sh.uom, sh.status
			FROM shipments sh
			INNER JOIN lots l ON l.id = sh.lot_id
			WHERE `+scopeSQL+` AND `+shipWhere+`
			ORDER BY sh.shipped_at DESC, sh.shipment_no ASC
			LIMIT 30`, args...)
		if err == nil {
			for rows.Next() {
				var id, shipNo, soNo, customer, dest, shippedAt, lotID, lotNo, uom, status string
				var qty float64
				if rows.Scan(&id, &shipNo, &soNo, &customer, &dest, &shippedAt, &lotID, &lotNo, &qty, &uom, &status) != nil {
					continue
				}
				if maskCustomer {
					customer = exporter.MaskName(customer)
					dest = ""
				}
				tags := make([]model.UnifiedSearchTag, 0, 2)
				if isEN {
					tags = append(tags, model.UnifiedSearchTag{Name: "Shipment", Tone: "info"})
				} else {
					tags = append(tags, model.UnifiedSearchTag{Name: "客户出货", Tone: "info"})
				}
				switch status {
				case "delivered":
					lbl := "已签收"
					if isEN {
						lbl = "Delivered"
					}
					tags = append(tags, model.UnifiedSearchTag{Name: lbl, Tone: "success"})
				case "shipped":
					lbl := "已发运"
					if isEN {
						lbl = "Shipped"
					}
					tags = append(tags, model.UnifiedSearchTag{Name: lbl, Tone: "info"})
				default:
					if status != "" {
						tags = append(tags, model.UnifiedSearchTag{Name: status, Tone: "muted"})
					}
				}
				all = append(all, model.UnifiedSearchEntry{
					ID:       "shipment:" + id,
					Title:    joinNonEmpty(" · ", shipNo, customer),
					Desc:     truncateText(joinNonEmpty(" · ", soNo, lotNo, formatSearchQty(qty, uom), dest), 140),
					Activity: formatSearchActivity(shippedAt),
					Tags:     tags,
					Open: &model.UnifiedSearchOpen{
						Key:   "home",
						Query: map[string]any{"tab": "operations", "sub": "shipments"},
					},
				})
			}
			rows.Close()
		}
	}

	// 4. Transformations (加工转换 / 生产工单 / 外协 / 返工)
	{
		trWhere := []string{`(
			LOWER(t.transform_no) LIKE ? ESCAPE '\'
			OR LOWER(t.transform_type) LIKE ? ESCAPE '\'
			OR LOWER(t.vendor_name) LIKE ? ESCAPE '\'
			OR LOWER(t.work_order_no) LIKE ? ESCAPE '\'
			OR LOWER(t.external_id) LIKE ? ESCAPE '\'
			OR LOWER(t.notes) LIKE ? ESCAPE '\'
			OR LOWER(t.inputs_json) LIKE ? ESCAPE '\'
			OR LOWER(t.outputs_json) LIKE ? ESCAPE '\'
		)`}
		args := []any{pat, pat, pat, pat, pat, pat, pat, pat}
		if len(scopeArgs) > 0 {
			trWhere = append(trWhere, `EXISTS (
				SELECT 1 FROM consumptions c
				INNER JOIN lots l ON (l.id = c.input_lot_id OR l.id = c.output_lot_id)
				WHERE c.transform_id = t.id AND `+scopeSQL+`
			)`)
			args = append(args, scopeArgs...)
		}
		rows, err := s.db.Query(`
			SELECT t.id, t.transform_no, t.transform_type, t.vendor_name, t.work_order_no,
			       t.inputs_json, t.outputs_json, t.is_rework, t.occurred_at, t.notes
			FROM transformations t
			WHERE `+strings.Join(trWhere, " AND ")+`
			ORDER BY t.occurred_at DESC, t.transform_no ASC
			LIMIT 30`, args...)
		if err == nil {
			for rows.Next() {
				var id, trNo, trType, vendor, woNo, inJ, outJ, occurredAt, notes string
				var rwk int
				if rows.Scan(&id, &trNo, &trType, &vendor, &woNo, &inJ, &outJ, &rwk, &occurredAt, &notes) != nil {
					continue
				}
				tags := make([]model.UnifiedSearchTag, 0, 3)
				if isEN {
					tags = append(tags, model.UnifiedSearchTag{Name: "Transform", Tone: "info"})
				} else {
					tags = append(tags, model.UnifiedSearchTag{Name: "加工转换", Tone: "info"})
				}
				tags = append(tags, transformTypeTag(trType, isEN))
				if rwk == 1 && trType != "rework" {
					lbl := "返工"
					if isEN {
						lbl = "Rework"
					}
					tags = append(tags, model.UnifiedSearchTag{Name: lbl, Tone: "warning"})
				}

				desc := notes
				if strings.TrimSpace(desc) == "" {
					var ins, outs []model.TransformItem
					_ = json.Unmarshal([]byte(inJ), &ins)
					_ = json.Unmarshal([]byte(outJ), &outs)
					inNames := make([]string, 0, len(ins))
					for _, it := range ins {
						if it.LotNo != "" {
							inNames = append(inNames, it.LotNo)
						}
					}
					outNames := make([]string, 0, len(outs))
					for _, it := range outs {
						if it.LotNo != "" {
							outNames = append(outNames, it.LotNo)
						}
					}
					if len(inNames) > 0 || len(outNames) > 0 {
						desc = strings.Join(inNames, ", ") + " → " + strings.Join(outNames, ", ")
					}
				}
				titleExtra := woNo
				if titleExtra == "" {
					titleExtra = vendor
				}
				all = append(all, model.UnifiedSearchEntry{
					ID:       "transform:" + id,
					Title:    joinNonEmpty(" · ", trNo, titleExtra),
					Desc:     truncateText(joinNonEmpty(" · ", vendor, desc), 140),
					Activity: formatSearchActivity(occurredAt),
					Tags:     tags,
					Open: &model.UnifiedSearchOpen{
						Key:   "home",
						Query: map[string]any{"tab": "operations", "sub": "transforms"},
					},
				})
			}
			rows.Close()
		}
	}

	// 5. Trace Snapshots (可重现追溯快照)
	{
		args := append(append([]any{}, scopeArgs...), pat, pat, pat, pat, pat)
		rows, err := s.db.Query(`
			SELECT ts.id, ts.snapshot_no, ts.root_lot_no, ts.direction, ts.as_of,
			       ts.node_count, ts.shipped_units, ts.created_at
			FROM trace_snapshots ts
			INNER JOIN lots l ON l.id = ts.root_lot_id
			WHERE `+scopeSQL+`
			  AND (
			    LOWER(ts.snapshot_no) LIKE ? ESCAPE '\'
			    OR LOWER(ts.root_lot_no) LIKE ? ESCAPE '\'
			    OR LOWER(ts.direction) LIKE ? ESCAPE '\'
			    OR LOWER(ts.as_of) LIKE ? ESCAPE '\'
			    OR LOWER(l.item_name) LIKE ? ESCAPE '\'
			  )
			ORDER BY ts.created_at DESC, ts.snapshot_no ASC
			LIMIT 20`, args...)
		if err == nil {
			for rows.Next() {
				var id, snapNo, rootLotNo, dir, asOf, createdAt string
				var nodeCnt int
				var shipped float64
				if rows.Scan(&id, &snapNo, &rootLotNo, &dir, &asOf, &nodeCnt, &shipped, &createdAt) != nil {
					continue
				}
				tags := make([]model.UnifiedSearchTag, 0, 2)
				if isEN {
					tags = append(tags, model.UnifiedSearchTag{Name: "Snapshot", Tone: "info"})
					if dir == "upstream" {
						tags = append(tags, model.UnifiedSearchTag{Name: "Upstream", Tone: "info"})
					} else {
						tags = append(tags, model.UnifiedSearchTag{Name: "Downstream", Tone: "info"})
					}
				} else {
					tags = append(tags, model.UnifiedSearchTag{Name: "追溯快照", Tone: "info"})
					if dir == "upstream" {
						tags = append(tags, model.UnifiedSearchTag{Name: "反向溯源", Tone: "info"})
					} else {
						tags = append(tags, model.UnifiedSearchTag{Name: "正向追溯", Tone: "info"})
					}
				}
				asOfShort := asOf
				if len(asOfShort) >= 10 {
					asOfShort = asOfShort[:10]
				}
				var desc string
				if isEN {
					desc = fmt.Sprintf("As of %s · %d lots · %s shipped", asOfShort, nodeCnt, formatSearchQty(shipped, ""))
				} else {
					desc = fmt.Sprintf("截至 %s · %d 个节点 · 已出货 %s", asOfShort, nodeCnt, formatSearchQty(shipped, ""))
				}
				all = append(all, model.UnifiedSearchEntry{
					ID:       "snapshot:" + id,
					Title:    joinNonEmpty(" · ", snapNo, rootLotNo),
					Desc:     desc,
					Activity: formatSearchActivity(createdAt),
					Tags:     tags,
					Open: &model.UnifiedSearchOpen{
						Key: "home",
						Query: map[string]any{
							"tab":          "genealogy",
							"snapshot_id":  id,
							"trace_target": rootLotNo,
							"trace_dir":    dir,
						},
					},
				})
			}
			rows.Close()
		}
	}

	// 6. Serials (序列号 / 包装绑定，精确或子串匹配序列号/包装号/出货单号)
	{
		var serialWhere string
		var args []any
		if maskCustomer {
			serialWhere = `(
				LOWER(sr.serial_no) LIKE ? ESCAPE '\'
				OR LOWER(COALESCE(p.pack_no,'')) LIKE ? ESCAPE '\'
				OR LOWER(COALESCE(sh.shipment_no,'')) LIKE ? ESCAPE '\'
			)`
			args = append(append([]any{}, scopeArgs...), pat, pat, pat)
		} else {
			serialWhere = `(
				LOWER(sr.serial_no) LIKE ? ESCAPE '\'
				OR LOWER(COALESCE(p.pack_no,'')) LIKE ? ESCAPE '\'
				OR LOWER(COALESCE(sh.shipment_no,'')) LIKE ? ESCAPE '\'
				OR LOWER(sr.notes) LIKE ? ESCAPE '\'
			)`
			args = append(append([]any{}, scopeArgs...), pat, pat, pat, pat)
		}
		rows, err := s.db.Query(`
			SELECT sr.id, sr.serial_no, COALESCE(l.lot_no,''), COALESCE(l.item_name,''),
			       COALESCE(p.pack_no,''), COALESCE(sh.shipment_no,''),
			       sr.status, sr.missing_flag, sr.notes, sr.updated_at
			FROM serials sr
			INNER JOIN lots l ON l.id = sr.lot_id
			LEFT JOIN pack_units p ON p.id = sr.pack_unit_id
			LEFT JOIN shipments sh ON sh.id = sr.shipment_id
			WHERE `+scopeSQL+` AND `+serialWhere+`
			ORDER BY CASE WHEN LOWER(sr.serial_no) = LOWER(?) THEN 0 ELSE 1 END, sr.serial_no ASC
			LIMIT 50`, append(args, term)...)
		if err == nil {
			for rows.Next() {
				var id, serialNo, lotNo, itemName, packNo, shipNo, status, notes, updatedAt string
				var miss int
				if rows.Scan(&id, &serialNo, &lotNo, &itemName, &packNo, &shipNo, &status, &miss, &notes, &updatedAt) != nil {
					continue
				}
				tags := make([]model.UnifiedSearchTag, 0, 3)
				if isEN {
					tags = append(tags, model.UnifiedSearchTag{Name: "Serial", Tone: "info"})
				} else {
					tags = append(tags, model.UnifiedSearchTag{Name: "序列号", Tone: "info"})
				}
				switch status {
				case "shipped":
					lbl := "已出货"
					if isEN {
						lbl = "Shipped"
					}
					tags = append(tags, model.UnifiedSearchTag{Name: lbl, Tone: "success"})
				case "missing_review":
					lbl := "缺失待核"
					if isEN {
						lbl = "Missing Review"
					}
					tags = append(tags, model.UnifiedSearchTag{Name: lbl, Tone: "warning"})
				default:
					lbl := "在库"
					if isEN {
						lbl = "In Stock"
					}
					tags = append(tags, model.UnifiedSearchTag{Name: lbl, Tone: "muted"})
				}
				if miss == 1 && status != "missing_review" {
					lbl := "缺失待核"
					if isEN {
						lbl = "Missing"
					}
					tags = append(tags, model.UnifiedSearchTag{Name: lbl, Tone: "warning"})
				}

				noteText := notes
				if maskCustomer {
					noteText = ""
				}
				desc := truncateText(joinNonEmpty(" · ", lotNo, itemName, packNo, shipNo, noteText), 140)
				all = append(all, model.UnifiedSearchEntry{
					ID:       "serial:" + id,
					Title:    serialNo,
					Desc:     desc,
					Activity: formatSearchActivity(updatedAt),
					Tags:     tags,
					Open: &model.UnifiedSearchOpen{
						Key: "home",
						Query: map[string]any{
							"tab":          "genealogy",
							"trace_target": serialNo,
							"trace_dir":    "upstream",
						},
					},
				})
			}
			rows.Close()
		}
	}

	if offset >= len(all) {
		writeJSON(w, http.StatusOK, resp)
		return
	}
	end := offset + limit
	if end < len(all) {
		resp.IsPaginated = true
		resp.Cursor = strconv.Itoa(end)
	} else {
		end = len(all)
	}
	resp.Entries = all[offset:end]
	writeJSON(w, http.StatusOK, resp)
}
