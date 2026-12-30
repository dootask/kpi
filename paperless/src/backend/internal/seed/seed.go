package seed

import (
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/dootask/paperless/internal/index"
	"github.com/dootask/paperless/internal/model"
)

// buildMinimalPDF generates a valid, lightweight multi-page PDF containing readable metadata/text
// so browser preview, PDF download, and ZIP bundle export work immediately with real PDF bytes.
func buildMinimalPDF(title string, pages []string) []byte {
	if len(pages) == 0 {
		pages = []string{"Document Vault Archived Copy"}
	}
	var b strings.Builder
	b.WriteString("%PDF-1.4\n")
	offsets := make([]int, 0, 10)

	addObj := func(body string) int {
		offsets = append(offsets, b.Len())
		id := len(offsets)
		fmt.Fprintf(&b, "%d 0 obj\n%s\nendobj\n", id, body)
		return id
	}

	// Reserve IDs: 1=Catalog, 2=Pages, 3=Font
	// Build content & page objects after knowing IDs
	pageCount := len(pages)
	// Obj 1: Catalog
	addObj("<< /Type /Catalog /Pages 2 0 R >>")
	// Obj 2: Pages placeholder -> build kids list: page objs are 4, 6, 8...
	kids := make([]string, 0, pageCount)
	for i := 0; i < pageCount; i++ {
		kids = append(kids, fmt.Sprintf("%d 0 R", 4+i*2))
	}
	addObj(fmt.Sprintf("<< /Type /Pages /Kids [%s] /Count %d >>", strings.Join(kids, " "), pageCount))
	// Obj 3: Helvetica Font
	addObj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")

	esc := func(s string) string {
		// Keep ASCII safe inside basic PDF Type1 stream
		var out strings.Builder
		for _, r := range s {
			if r >= 32 && r <= 126 {
				if r == '(' || r == ')' || r == '\\' {
					out.WriteByte('\\')
				}
				out.WriteRune(r)
			} else if r == '\n' {
				out.WriteByte(' ')
			}
		}
		return out.String()
	}

	for i, content := range pages {
		pageObjID := 4 + i*2
		streamObjID := pageObjID + 1
		addObj(fmt.Sprintf("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents %d 0 R >>", streamObjID))
		line1 := esc(title)
		line2 := fmt.Sprintf("Page %d of %d", i+1, pageCount)
		line3 := esc(content)
		if len(line3) > 90 {
			line3 = line3[:90]
		}
		stream := fmt.Sprintf("BT /F1 16 Tf 56 760 Td (%s) Tj /F1 11 Tf 0 -28 Td (%s) Tj 0 -28 Td (%s) Tj ET\n", line1, line2, line3)
		addObj(fmt.Sprintf("<< /Length %d >>\nstream\n%sendstream", len(stream), stream))
	}

	xrefPos := b.Len()
	fmt.Fprintf(&b, "xref\n0 %d\n0000000000 65535 f \n", len(offsets)+1)
	for _, off := range offsets {
		fmt.Fprintf(&b, "%010d 00000 n \n", off)
	}
	fmt.Fprintf(&b, "trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n", len(offsets)+1, xrefPos)
	return []byte(b.String())
}

func SeedIfEmpty(db *sql.DB, filesDir string) error {
	var count int
	if err := db.QueryRow(`SELECT count(*) FROM fonds`).Scan(&count); err != nil {
		return err
	}
	if count > 0 {
		return nil
	}
	if err := os.MkdirAll(filesDir, 0o755); err != nil {
		return err
	}

	now := time.Now().UTC()
	nowStr := now.Format(time.RFC3339)
	day := func(offsetDays int) string {
		return now.AddDate(0, 0, offsetDays).Format("2006-01-02")
	}
	ts := func(offsetDays int) string {
		return now.AddDate(0, 0, offsetDays).Format(time.RFC3339)
	}

	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()

	// 1. Fonds (Legal Entity Archives)
	fonds := []struct {
		id, code, name, entity, deptName, desc string
		deptID, years                          int
	}{
		{"fond-hq", "FND-HQ", "华东智造总部卷宗", "华东智造科技有限公司", "综合管理部", "集团母公司营业执照、体系认证与核心经营资质原件卷宗", 1, 30},
		{"fond-rd", "FND-RD", "研发中心知识产权卷宗", "华东科技研发中心有限公司", "研发中心", "高新技术认定、专利证书、软件著作权与核心技术保密文件", 2, 20},
		{"fond-sc", "FND-SC", "供应链与合规许可卷宗", "华东供应链服务有限公司", "运营合规部", "特种行业经营备案、环保排污许可与安全生产标准化档案", 3, 10},
	}
	for _, f := range fonds {
		if _, err := tx.Exec(
			`INSERT INTO fonds(id, code, name, legal_entity, department_id, department_name, default_retention_years, description, is_active, version, created_at, updated_at)
			 VALUES(?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?)`,
			f.id, f.code, f.name, f.entity, f.deptID, f.deptName, f.years, f.desc, nowStr, nowStr,
		); err != nil {
			return err
		}
	}

	// 2. Category Templates
	templates := []struct {
		id, code, name, category, sec, reminders, reqFields string
		years                                               int
	}{
		{"tpl-biz", "TPL-BIZ", "营业执照与商事登记", "business_license", "internal", "[60,30,7,1]", `["cert_no","issuer","legal_entity","cabinet_code"]`, 30},
		{"tpl-iso", "TPL-ISO", "质量与管理体系认证", "iso_cert", "public", "[60,30,7,1]", `["cert_no","issuer","expiry_date"]`, 10},
		{"tpl-lic", "TPL-LIC", "行业经营许可与资质", "industry_license", "confidential", "[60,30,7,1]", `["cert_no","issuer","expiry_date","cabinet_code"]`, 15},
		{"tpl-ip", "TPL-IP", "知识产权与涉密批件", "ip_secret", "secret", "[60,30,7,1]", `["cert_no","issuer","owner_id","cabinet_code"]`, 20},
	}
	for _, t := range templates {
		if _, err := tx.Exec(
			`INSERT INTO templates(id, code, name, category, default_security_level, default_retention_years, reminder_days_json, required_fields_json, is_active, version, created_at, updated_at)
			 VALUES(?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?)`,
			t.id, t.code, t.name, t.category, t.sec, t.years, t.reminders, t.reqFields, nowStr, nowStr,
		); err != nil {
			return err
		}
	}

	// 3. Tags
	tags := []struct {
		id, name, color string
	}{
		{"tag-bid", "招投标必备", "#2563EB"},
		{"tag-annual", "年检核心", "#0F766E"},
		{"tag-tax", "高新税务", "#7C3AED"},
		{"tag-audit", "审计留存", "#D97706"},
		{"tag-safety", "安环合规", "#DC2626"},
	}
	for _, tg := range tags {
		if _, err := tx.Exec(`INSERT INTO tags(id, name, color, created_at) VALUES(?, ?, ?, ?)`, tg.id, tg.name, tg.color, nowStr); err != nil {
			return err
		}
	}

	// 4. Documents, Revisions, Files, Pages, Postings, Custody
	type seedPage struct {
		source string
		text   string
	}
	type seedDoc struct {
		id, docNo, fondID, tplID, title, category, certNo, issuer, entity string
		ownerID                                                           int64
		ownerName, sec, status, issueDate, expiryDate                     string
		isPerm                                                            int
		cabinet, folder, notes                                            string
		tagIDs                                                            []string
		tagNames                                                          string
		pages                                                             []seedPage
		custodyStatus                                                     string
		revID                                                             string
		fileID                                                            string
		fileName                                                          string
	}

	docs := []seedDoc{
		{
			id: "doc-biz-001", docNo: "ARC-2026-0001", fondID: "fond-hq", tplID: "tpl-biz",
			title: "营业执照（统一社会信用代码正副本）", category: "business_license",
			certNo: "91310115MA1K48X29G", issuer: "上海市浦东新区市场监督管理局", entity: "华东智造科技有限公司",
			ownerID: 1, ownerName: "林致远", sec: model.SecurityInternal, status: model.DocStatusActive,
			issueDate: day(-540), expiryDate: "", isPerm: 1, cabinet: "A-01", folder: "F-001",
			notes: "含正本与副本彩色扫描件，招投标及银行开户常规核验底本。",
			tagIDs: []string{"tag-bid", "tag-annual"}, tagNames: `["招投标必备","年检核心"]`,
			pages: []seedPage{
				{model.PageSourcePDFText, "营业执照（正本） 统一社会信用代码 91310115MA1K48X29G 名称：华东智造科技有限公司 类型：有限责任公司 法定代表人：陈明哲 注册资本：人民币伍仟万元整 营业期限：长期"},
				{model.PageSourcePDFText, "经营范围：智能制造装备研发、工业自动化控制系统集成、精密仪器销售及技术服务。住所：中国（上海）自由贸易试验区临港新片区科创大道88号。"},
				{model.PageSourcePDFText, "登记机关：上海市浦东新区市场监督管理局 副本编号 1-1 核准日期与年报公示说明。"},
			},
			custodyStatus: model.CustodyInCabinet, revID: "rev-biz-001-v1", fileID: "file-biz-001", fileName: "business-license-91310115.pdf",
		},
		{
			id: "doc-iso-002", docNo: "ARC-2026-0002", fondID: "fond-hq", tplID: "tpl-iso",
			title: "ISO 9001:2015 质量管理体系认证证书", category: "iso_cert",
			certNo: "CN-ISO9001-2023-88412", issuer: "中国质量认证中心（CQC）", entity: "华东智造科技有限公司",
			ownerID: 1, ownerName: "林致远", sec: model.SecurityPublic, status: model.DocStatusActive,
			issueDate: day(-1077), expiryDate: day(18), isPerm: 0, cabinet: "A-01", folder: "F-004",
			notes: "距离到期不足 30 天，第 2 页为英文附页纯扫描件，待 OCR 识别或人工补录正文。",
			tagIDs: []string{"tag-bid", "tag-audit"}, tagNames: `["招投标必备","审计留存"]`,
			pages: []seedPage{
				{model.PageSourcePDFText, "质量管理体系认证证书 证书编号 CN-ISO9001-2023-88412 兹证明华东智造科技有限公司的质量管理体系符合 GB/T 19001-2016 / ISO 9001:2015 标准。认证范围：工业精密模组的设计开发与生产服务。"},
				{model.PageSourceNone, ""}, // Intentionally empty page 2 of 3 -> displays 2/3 OCR coverage!
				{model.PageSourceOCRLocal, "监督审核记录附页：第一次年度监督审核通过，第二次监督审核通过。证书有效性需结合年度监督审核合格通知书使用。"},
			},
			custodyStatus: model.CustodyInCabinet, revID: "rev-iso-002-v1", fileID: "file-iso-002", fileName: "iso9001-cqc-88412.pdf",
		},
		{
			id: "doc-ht-003", docNo: "ARC-2026-0003", fondID: "fond-rd", tplID: "tpl-lic",
			title: "高新技术企业证书（复审换证中）", category: "industry_license",
			certNo: "GR202331004519", issuer: "上海市科学技术委员会", entity: "华东科技研发中心有限公司",
			ownerID: 2, ownerName: "苏婉清", sec: model.SecurityInternal, status: model.DocStatusActive,
			issueDate: day(-1090), expiryDate: day(5), isPerm: 0, cabinet: "B-02", folder: "F-011",
			notes: "原件已借出用于税务减免现场核验；新证下发后可直接登记新版而不清除当前原件借阅。",
			tagIDs: []string{"tag-tax", "tag-bid"}, tagNames: `["高新税务","招投标必备"]`,
			pages: []seedPage{
				{model.PageSourcePDFText, "高新技术企业证书 证书编号 GR202331004519 企业名称：华东科技研发中心有限公司 有效期：三年 发证机关：上海市科学技术委员会、上海市财政局、国家税务总局上海市税务局。"},
				{model.PageSourcePDFText, "税收优惠备案说明：依据企业所得税法享受 15% 高新技术企业优惠税率，复审申报材料需提前 60 天准备。"},
			},
			custodyStatus: model.CustodyCheckedOut, revID: "rev-ht-003-v1", fileID: "file-ht-003", fileName: "hightech-GR202331004519.pdf",
		},
		{
			id: "doc-icp-004", docNo: "ARC-2026-0004", fondID: "fond-hq", tplID: "tpl-lic",
			title: "增值电信业务经营许可证（ICP / EDI）", category: "industry_license",
			certNo: "沪B2-20240892", issuer: "上海市通信管理局", entity: "华东智造科技有限公司",
			ownerID: 1, ownerName: "林致远", sec: model.SecurityConfidential, status: model.DocStatusActive,
			issueDate: day(-320), expiryDate: day(52), isPerm: 0, cabinet: "A-02", folder: "F-008",
			notes: "机密级经营许可，处于年度合规审计保留冻结期内，禁止外部分享与销毁。",
			tagIDs: []string{"tag-annual", "tag-audit"}, tagNames: `["年检核心","审计留存"]`,
			pages: []seedPage{
				{model.PageSourcePDFText, "中华人民共和国增值电信业务经营许可证 编号：沪B2-20240892 业务种类：在线数据处理与交易处理业务（仅限经营类电子商务）、信息服务业务（仅限互联网信息服务）。"},
				{model.PageSourcePDFText, "特别规定事项：持证公司须按规定完成年度电信业务经营信息年报，变更股东或法定代表人需于 30 日内办理变更手续。"},
			},
			custodyStatus: model.CustodyInCabinet, revID: "rev-icp-004-v1", fileID: "file-icp-004", fileName: "icp-edi-20240892.pdf",
		},
		{
			id: "doc-med-005", docNo: "ARC-2026-0005", fondID: "fond-sc", tplID: "tpl-lic",
			title: "第二类医疗器械经营备案凭证", category: "industry_license",
			certNo: "沪浦食药监械经营备20220418号", issuer: "浦东新区市场监督管理局", entity: "华东供应链服务有限公司",
			ownerID: 3, ownerName: "周明辉", sec: model.SecurityInternal, status: model.DocStatusExpired,
			issueDate: day(-742), expiryDate: day(-12), isPerm: 0, cabinet: "C-01", folder: "F-020",
			notes: "已过期 12 天，需尽快登记换发新证并替代当前版本。",
			tagIDs: []string{"tag-safety"}, tagNames: `["安环合规"]`,
			pages: []seedPage{
				{model.PageSourcePDFText, "第二类医疗器械经营备案凭证 备案编号：沪浦食药监械经营备20220418号 经营场所与库房地址备案记录。"},
			},
			custodyStatus: model.CustodyInCabinet, revID: "rev-med-005-v1", fileID: "file-med-005", fileName: "medical-filing-20220418.pdf",
		},
		{
			id: "doc-sec-006", docNo: "ARC-2026-0006", fondID: "fond-rd", tplID: "tpl-ip",
			title: "核心算法发明专利证书与保密审查批件", category: "ip_secret",
			certNo: "ZL202410982311.6", issuer: "国家知识产权局", entity: "华东科技研发中心有限公司",
			ownerID: 1, ownerName: "林致远", sec: model.SecuritySecret, status: model.DocStatusActive,
			issueDate: day(-180), expiryDate: "", isPerm: 1, cabinet: "S-01", folder: "F-001",
			notes: "绝密级核心知识产权原件，仅首席档案员与特批人员可见，严禁外部分享。",
			tagIDs: []string{"tag-tax", "tag-audit"}, tagNames: `["高新税务","审计留存"]`,
			pages: []seedPage{
				{model.PageSourcePDFText, "发明专利证书 专利号 ZL202410982311.6 发明名称：高精度光学缺陷实时检测系统及控制方法 专利权人：华东科技研发中心有限公司 保密审查编号：SEC-2024-9901。"},
			},
			custodyStatus: model.CustodyInCabinet, revID: "rev-sec-006-v1", fileID: "file-sec-006", fileName: "patent-ZL202410982311.pdf",
		},
		{
			id: "doc-inb-007", docNo: "ARC-2026-0007", fondID: "fond-sc", tplID: "tpl-lic",
			title: "2026年度安全生产标准化三级企业证书（待编目）", category: "industry_license",
			certNo: "AQB-SH-2026-0319", issuer: "上海市应急管理局", entity: "华东供应链服务有限公司",
			ownerID: 3, ownerName: "周明辉", sec: model.SecurityInternal, status: model.DocStatusInbox,
			issueDate: day(-15), expiryDate: day(1080), isPerm: 0, cabinet: "", folder: "",
			notes: "收件箱纯扫描件，尚待补充柜位卷号并执行本地 OCR 或人工录入正文。",
			tagIDs: []string{"tag-safety"}, tagNames: `["安环合规"]`,
			pages: []seedPage{
				{model.PageSourceNone, ""},
				{model.PageSourceNone, ""},
			},
			custodyStatus: model.CustodyInCabinet, revID: "rev-inb-007-v1", fileID: "file-inb-007", fileName: "safety-std-2026-scan.pdf",
		},
		{
			id: "doc-rev-008", docNo: "ARC-2026-0008", fondID: "fond-sc", tplID: "tpl-lic",
			title: "排污许可证与环评验收批复（待复核）", category: "industry_license",
			certNo: "91310115MA1K48X29G001P", issuer: "上海市生态环境局", entity: "华东供应链服务有限公司",
			ownerID: 3, ownerName: "周明辉", sec: model.SecurityInternal, status: model.DocStatusPendingReview,
			issueDate: day(-45), expiryDate: day(320), isPerm: 0, cabinet: "C-02", folder: "F-005",
			notes: "已录入首页摘要，第 2 页监测附表待补充文本后复核入库。",
			tagIDs: []string{"tag-safety", "tag-annual"}, tagNames: `["安环合规","年检核心"]`,
			pages: []seedPage{
				{model.PageSourcePDFText, "排污许可证 证书编号 91310115MA1K48X29G001P 行业类别：通用设备制造 发证机关：上海市生态环境局。"},
				{model.PageSourceNone, ""},
			},
			custodyStatus: model.CustodyInCabinet, revID: "rev-rev-008-v1", fileID: "file-rev-008", fileName: "env-permit-2026.pdf",
		},
	}

	for _, d := range docs {
		if _, err := tx.Exec(
			`INSERT INTO documents(id, doc_no, fond_id, template_id, title, category, cert_no, issuer, legal_entity, owner_id, owner_name, owner_avatar, security_level, status, issue_date, expiry_date, is_permanent, cabinet_code, folder_no, current_revision_id, tags_json, notes, version, created_by, created_at, updated_at)
			 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
			d.id, d.docNo, d.fondID, d.tplID, d.title, d.category, d.certNo, d.issuer, d.entity,
			d.ownerID, d.ownerName, d.sec, d.status, d.issueDate, d.expiryDate, d.isPerm,
			d.cabinet, d.folder, d.revID, d.tagNames, d.notes, d.ownerID, nowStr, nowStr,
		); err != nil {
			return err
		}

		for _, tid := range d.tagIDs {
			if _, err := tx.Exec(`INSERT OR IGNORE INTO document_tags(document_id, tag_id) VALUES(?, ?)`, d.id, tid); err != nil {
				return err
			}
		}

		if _, err := tx.Exec(
			`INSERT INTO revisions(id, document_id, rev_no, status, cert_no, issue_date, expiry_date, is_permanent, issuer, summary, total_pages, indexed_pages, ocr_status, supersedes_revision_id, renewal_task_id, created_by, created_by_name, created_at)
			 VALUES(?, ?, 1, 'active', ?, ?, ?, ?, ?, '初始归档版本', ?, 0, 'none', '', 0, ?, ?, ?)`,
			d.revID, d.id, d.certNo, d.issueDate, d.expiryDate, d.isPerm, d.issuer, len(d.pages), d.ownerID, d.ownerName, nowStr,
		); err != nil {
			return err
		}

		// Write real PDF artifact to filesDir
		pageTexts := make([]string, len(d.pages))
		for i, p := range d.pages {
			if p.text != "" {
				pageTexts[i] = fmt.Sprintf("Cert %s - Page %d Indexed Text", d.certNo, i+1)
			} else {
				pageTexts[i] = fmt.Sprintf("Cert %s - Page %d Scanned Image (Pending OCR)", d.certNo, i+1)
			}
		}
		pdfBytes := buildMinimalPDF(fmt.Sprintf("%s (%s)", d.docNo, d.certNo), pageTexts)
		sum := sha256.Sum256(pdfBytes)
		shaHex := hex.EncodeToString(sum[:])
		storageKey := fmt.Sprintf("seed_%s.pdf", d.id)
		if err := os.WriteFile(filepath.Join(filesDir, storageKey), pdfBytes, 0o644); err != nil {
			return err
		}

		if _, err := tx.Exec(
			`INSERT INTO files(id, revision_id, document_id, security_level, storage_key, orig_name, mime_type, size_bytes, sha256, page_count, is_original_readonly, is_merged_archive, page_order_json, uploaded_by, created_at)
			 VALUES(?, ?, ?, ?, ?, ?, 'application/pdf', ?, ?, ?, 1, 0, '[]', ?, ?)`,
			d.fileID, d.revID, d.id, d.sec, storageKey, d.fileName, len(pdfBytes), shaHex, len(d.pages), d.ownerID, nowStr,
		); err != nil {
			return err
		}

		for idx, p := range d.pages {
			conf := 0.0
			if p.source == model.PageSourcePDFText {
				conf = 1.0
			} else if p.source == model.PageSourceOCRLocal {
				conf = 0.94
			}
			if _, err := tx.Exec(
				`INSERT INTO page_text(id, revision_id, document_id, page_no, source, text_content, confidence, updated_by, updated_by_name, updated_at)
				 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				fmt.Sprintf("pg-%s-%d", d.id, idx+1), d.revID, d.id, idx+1, p.source, p.text, conf, d.ownerID, d.ownerName, nowStr,
			); err != nil {
				return err
			}
		}

		if _, _, _, err := index.RebuildRevisionPostingsTx(tx, d.id, d.revID); err != nil {
			return err
		}

		custID := "cust-" + d.id
		barcode := "CAB-" + strings.TrimPrefix(d.docNo, "ARC-")
		loanID := ""
		if d.id == "doc-ht-003" {
			loanID = "loan-seed-001"
		}
		if _, err := tx.Exec(
			`INSERT INTO custody(id, document_id, revision_id, cabinet_code, folder_no, physical_barcode, status, current_loan_id, notes, version, updated_at)
			 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
			custID, d.id, d.revID, d.cabinet, d.folder, barcode, d.custodyStatus, loanID, "纸质原件保管登记", nowStr,
		); err != nil {
			return err
		}
	}

	// 5. Active Physical Loan on High-Tech Certificate (doc-ht-003)
	if _, err := tx.Exec(
		`INSERT INTO loans(id, loan_no, custody_id, document_id, revision_id, borrower_id, borrower_name, approver_id, approver_name, purpose, checkout_at, due_at, status, renew_count, version, created_at, updated_at)
		 VALUES('loan-seed-001', 'LN-2026-0001', 'cust-doc-ht-003', 'doc-ht-003', 'rev-ht-003-v1', 2, '苏婉清', 1, '林致远', '税务局高新技术企业所得税优惠现场核验原件', ?, ?, 'active', 0, 1, ?, ?)`,
		ts(-3), ts(4), ts(-3), ts(-3),
	); err != nil {
		return err
	}

	// 6. Electronic Access Grant (for High-Tech Cert electronic viewing/download)
	if _, err := tx.Exec(
		`INSERT INTO access_grants(id, document_id, revision_id, grantee_id, grantee_name, purpose, allow_download, watermark_text, expires_at, granted_by, granted_by_name, created_at)
		 VALUES('grant-seed-001', 'doc-ht-003', 'rev-ht-003-v1', 3, '周明辉', '华东大区招投标资质文件核对', 1, '周明辉 · 招投标核对 · 仅供内部使用', ?, 1, '林致远', ?)`,
		ts(14), nowStr,
	); err != nil {
		return err
	}

	// 7. Legal Retention Hold on ICP License (doc-icp-004)
	if _, err := tx.Exec(
		`INSERT INTO retention_holds(id, document_id, reason, hold_until, status, created_by, created_by_name, created_at)
		 VALUES('hold-seed-001', 'doc-icp-004', '2026 年度通管局合规年审及外部财务审计取证冻结期，期间禁止销毁原件与归档副本', ?, 'active', 1, '林致远', ?)`,
		day(180), nowStr,
	); err != nil {
		return err
	}

	// 8. Public Watermarked Share Link for ISO 9001 (public doc, embed allowed)
	seedShareToken := "pl_demo_iso9001_public_2026"
	shareSum := sha256.Sum256([]byte(seedShareToken))
	if _, err := tx.Exec(
		`INSERT INTO share_grants(id, document_id, revision_id, token_hash, short_code, label, allow_embed, watermark_text, passcode_hash, max_uses, used_count, expires_at, created_by, created_by_name, created_at)
		 VALUES('share-seed-001', 'doc-iso-002', 'rev-iso-002-v1', ?, 'ISO9001', '客户准入 ISO 资质查验副本', 1, '客户准入查验专用 · 禁止转作他用', '', 50, 3, ?, 1, '林致远', ?)`,
		hex.EncodeToString(shareSum[:]), ts(30), nowStr,
	); err != nil {
		return err
	}

	// 9. Sample Qualification Bundle
	bundleItemsJSON := `[
		{"requirement":"营业执照","document_id":"doc-biz-001","revision_id":"rev-biz-001-v1","doc_no":"ARC-2026-0001","title":"营业执照（统一社会信用代码正副本）","cert_no":"91310115MA1K48X29G","category":"business_license","is_permanent":true,"status":"ok","file_id":"file-biz-001","file_name":"business-license-91310115.pdf"},
		{"requirement":"ISO 9001 体系认证","document_id":"doc-iso-002","revision_id":"rev-iso-002-v1","doc_no":"ARC-2026-0002","title":"ISO 9001:2015 质量管理体系认证证书","cert_no":"CN-ISO9001-2023-88412","category":"iso_cert","expiry_date":"` + day(18) + `","status":"ok","file_id":"file-iso-002","file_name":"iso9001-cqc-88412.pdf"},
		{"requirement":"高新技术企业证书","document_id":"doc-ht-003","revision_id":"rev-ht-003-v1","doc_no":"ARC-2026-0003","title":"高新技术企业证书（复审换证中）","cert_no":"GR202331004519","category":"industry_license","expiry_date":"` + day(5) + `","status":"ok","file_id":"file-ht-003","file_name":"hightech-GR202331004519.pdf"}
	]`
	if _, err := tx.Exec(
		`INSERT INTO bundles(id, bundle_no, name, fond_id, checklist_json, items_json, file_count, missing_count, expired_count, status, created_by, created_by_name, created_at)
		 VALUES('bnd-seed-001', 'BND-2026-0001', '2026 Q4 政府采购标准资质包', 'fond-hq', '["business_license","iso_cert","industry_license"]', ?, 3, 0, 0, 'ready', 1, '林致远', ?)`,
		bundleItemsJSON, nowStr,
	); err != nil {
		return err
	}

	// 10. Initial Audit Events
	audits := []struct {
		id, action, objType, objID, label, reason string
	}{
		{"aud-seed-001", "document.catalog", "document", "doc-biz-001", "ARC-2026-0001 营业执照", "初始化法人底本归档"},
		{"aud-seed-002", "custody.checkout", "loan", "loan-seed-001", "LN-2026-0001 高新技术企业证书", "税务局现场核验借出原件"},
		{"aud-seed-003", "retention_hold.create", "document", "doc-icp-004", "ARC-2026-0004 增值电信业务经营许可证", "年度合规审查冻结期生效"},
		{"aud-seed-004", "bundle.create", "bundle", "bnd-seed-001", "BND-2026-0001 2026 Q4 政府采购标准资质包", "按招投标资质清单生成有效版打包"},
	}
	for _, a := range audits {
		if _, err := tx.Exec(
			`INSERT INTO audit_events(id, actor_id, actor_name, action, object_type, object_id, object_label, after_state, reason, source, request_id, created_at)
			 VALUES(?, 1, '林致远', ?, ?, ?, ?, 'ok', ?, 'seed', 'seed-init', ?)`,
			a.id, a.action, a.objType, a.objID, a.label, a.reason, nowStr,
		); err != nil {
			return err
		}
	}

	return tx.Commit()
}
