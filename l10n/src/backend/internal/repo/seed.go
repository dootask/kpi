package repo

import (
	"fmt"

	"github.com/dootask/l10n/internal/format"
	"github.com/dootask/l10n/internal/model"
)

// SeedIfEmpty populates a realistic fictional Order Hub multi-language localization project
// on first startup unless L10N_SKIP_SEED=true.
func (s *Store) SeedIfEmpty() error {
	var count int
	if err := s.db.QueryRow(`SELECT COUNT(*) FROM projects`).Scan(&count); err != nil {
		return err
	}
	if count > 0 {
		return nil
	}

	seedAdmin := &model.User{
		ID:            1,
		Nickname:      "System Admin",
		IsSystemAdmin: true,
		IsAdmin:       true,
	}
	fullAccess := ProjectAccess{Allowed: true, Role: model.RoleAdmin, AllLocales: true}

	proj, err := s.CreateProject(seedAdmin, CreateProjectInput{
		Slug:           "order-hub",
		Name:           "订单中心 / Order Hub",
		Description:    "面向电商履约与结账流程的多端多语言资源库，覆盖 Web 结账页、通知模板、邮件复数与移动端 XLIFF。",
		Branch:         "main",
		SourceLocale:   "zh-CN",
		TargetLocales:  []string{"en-US", "ja-JP", "de-DE"},
		FallbackPolicy: "block",
		DueDate:        "2026-12-31",
	})
	if err != nil {
		return fmt.Errorf("seed project: %w", err)
	}

	// Glossary terms (including do-not-translate & forbidden terms)
	_, _ = s.CreateGlossaryTerm(seedAdmin, proj.ID, GlossaryInput{
		Term:           "OrderHub",
		TargetLocale:   "*",
		Translation:    "OrderHub",
		Description:    "产品内部模块代号，各语言保持原样不翻译。",
		DoNotTranslate: true,
	})
	_, _ = s.CreateGlossaryTerm(seedAdmin, proj.ID, GlossaryInput{
		Term:           "SKU",
		TargetLocale:   "*",
		Translation:    "SKU",
		Description:    "库存最小单位代码，保持大写原样。",
		DoNotTranslate: true,
	})
	_, _ = s.CreateGlossaryTerm(seedAdmin, proj.ID, GlossaryInput{
		Term:         "运费",
		TargetLocale: "en-US",
		Translation:  "Shipping Fee",
		Description:  "统一使用 Shipping Fee，避免混用 Freight 或 Postage。",
	})
	_, _ = s.CreateGlossaryTerm(seedAdmin, proj.ID, GlossaryInput{
		Term:         "免费白送",
		TargetLocale: "*",
		Description:  "营销禁用夸大措辞，统一改为“免运费”或“限时优惠”。",
		Forbidden:    true,
	})

	// 1. JSON component with BOTH literal "order.id" and nested order/status
	compJSON, err := s.CreateComponent(seedAdmin, proj.ID, CreateComponentInput{
		Name:         "Checkout Web (JSON)",
		Slug:         "checkout-json",
		Format:       format.FormatJSON,
		FileTemplate: "locales/{locale}/checkout.json",
	})
	if err != nil {
		return err
	}
	rawJSON := []byte("{\n" +
		"  \"order.id\": \"订单编号 {orderNo}\",\n" +
		"  \"order\": {\n" +
		"    \"id\": \"OrderHub 结算确认\",\n" +
		"    \"greeting\": \"你好 {name}，欢迎回到 OrderHub\",\n" +
		"    \"shipping_fee\": \"标准运费：<b>{amount}</b>\",\n" +
		"    \"submit_btn\": \"提交订单\"\n" +
		"  },\n" +
		"  \"inventory\": {\n" +
		"    \"sku_low\": \"SKU {code} 仅剩 {count} 件\"\n" +
		"  }\n" +
		"}\n")
	if _, err := s.ConfirmSourceImport(seedAdmin, compJSON.ID, ConfirmImportInput{
		Filename: "checkout.json",
		Raw:      rawJSON,
	}); err != nil {
		return err
	}

	// 2. YAML component with comments
	compYAML, err := s.CreateComponent(seedAdmin, proj.ID, CreateComponentInput{
		Name:         "Notifications (YAML)",
		Slug:         "notifications-yaml",
		Format:       format.FormatYAML,
		FileTemplate: "locales/{locale}/notifications.yaml",
	})
	if err != nil {
		return err
	}
	rawYAML := []byte("# Order lifecycle notification templates\n" +
		"notify:\n" +
		"  # Sent immediately after payment succeeds\n" +
		"  paid: \"您的订单 %s 已支付成功，预计 %d 小时内发货。\"\n" +
		"  shipped: \"包裹已发出，运单号：%1$s（承运商：%2$s）\"\n" +
		"  cancelled: \"订单已取消，退款将在 1–3 个工作日内原路退回。\"\n")
	if _, err := s.ConfirmSourceImport(seedAdmin, compYAML.ID, ConfirmImportInput{
		Filename: "notifications.yaml",
		Raw:      rawYAML,
	}); err != nil {
		return err
	}

	// 3. PO component with plural forms
	compPO, err := s.CreateComponent(seedAdmin, proj.ID, CreateComponentInput{
		Name:         "Email Digest (PO)",
		Slug:         "emails-po",
		Format:       format.FormatPO,
		FileTemplate: "locales/{locale}/emails.po",
	})
	if err != nil {
		return err
	}
	rawPO := []byte("# Order Hub email catalog\n" +
		"msgid \"\"\n" +
		"msgstr \"\"\n" +
		"\"Content-Type: text/plain; charset=UTF-8\\n\"\n\n" +
		"#. Plural count of items in cart\n" +
		"msgid \"购物车中有 %d 件商品\"\n" +
		"msgid_plural \"购物车中有 %d 件商品\"\n" +
		"msgstr[0] \"\"\n" +
		"msgstr[1] \"\"\n\n" +
		"msgctxt \"email_footer\"\n" +
		"msgid \"如需协助请联系客服\"\n" +
		"msgstr \"\"\n")
	if _, err := s.ConfirmSourceImport(seedAdmin, compPO.ID, ConfirmImportInput{
		Filename: "emails.po",
		Raw:      rawPO,
	}); err != nil {
		return err
	}

	// 4. XLIFF 1.2 component
	compXLIFF, err := s.CreateComponent(seedAdmin, proj.ID, CreateComponentInput{
		Name:         "Mobile App (XLIFF)",
		Slug:         "mobile-xliff",
		Format:       format.FormatXLIFF,
		FileTemplate: "locales/{locale}/mobile.xlf",
	})
	if err != nil {
		return err
	}
	rawXLIFF := []byte(`<?xml version="1.0" encoding="UTF-8"?>
<xliff version="1.2" xmlns="urn:oasis:names:tc:xliff:document:1.2">
  <file original="mobile.strings" source-language="zh-CN" target-language="en-US" datatype="plaintext">
    <body>
      <trans-unit id="mobile.scan_tracking">
        <source>扫描快递单号</source>
        <note>Camera scanner title on shipment page</note>
      </trans-unit>
      <trans-unit id="mobile.confirm_receipt">
        <source>确认收货</source>
        <note>Primary CTA on delivered order</note>
      </trans-unit>
    </body>
  </file>
</xliff>
`)
	if _, err := s.ConfirmSourceImport(seedAdmin, compXLIFF.ID, ConfirmImportInput{
		Filename: "mobile.xlf",
		Raw:      rawXLIFF,
	}); err != nil {
		return err
	}

	// Populate realistic translations across states (approved, pending_review, draft, QA hard error, needs_update)
	units, _, err := s.ListUnits(ListUnitsFilter{ProjectID: proj.ID, Locale: "en-US", Limit: 100})
	if err != nil {
		return err
	}
	byKey := make(map[string]model.Unit, len(units))
	for _, u := range units {
		byKey[u.KeyPath] = u
	}

	save := func(key, locale, text, action string, plurals map[string]string) {
		u, ok := byKey[key]
		if !ok {
			return
		}
		_, _ = s.SaveTranslation(seedAdmin, fullAccess, u.ID, SaveTranslationInput{
			Locale:      locale,
			Text:        text,
			PluralForms: plurals,
			Action:      action,
		})
	}

	// en-US: mostly approved + 2 pending_review + 1 draft
	save("order.id", "en-US", "Order #{orderNo}", "approve", nil)
	save("order/id", "en-US", "OrderHub Checkout Confirmation", "approve", nil)
	save("order/greeting", "en-US", "Hello {name}, welcome back to OrderHub", "approve", nil)
	save("order/shipping_fee", "en-US", "Standard Shipping Fee: <b>{amount}</b>", "approve", nil)
	save("order/submit_btn", "en-US", "Place Order", "approve", nil)
	save("inventory/sku_low", "en-US", "Only {count} left for SKU {code}", "submit_review", nil)
	save("notify/paid", "en-US", "Your order %s has been paid and ships within %d hours.", "approve", nil)
	save("notify/shipped", "en-US", "Package shipped, tracking %1$s (carrier: %2$s)", "approve", nil)
	save("notify/cancelled", "en-US", "Order cancelled. Refund returns within 1-3 business days.", "submit_review", nil)
	save("购物车中有 %d 件商品", "en-US", "", "approve", map[string]string{
		"one":   "%d item in your cart",
		"other": "%d items in your cart",
	})
	save("email_footer::如需协助请联系客服", "en-US", "Contact support if you need help", "approve", nil)
	save("mobile.scan_tracking", "en-US", "Scan Tracking Number", "approve", nil)
	save("mobile.confirm_receipt", "en-US", "Confirm Receipt", "save_draft", nil)

	// ja-JP: includes an intentional hard QA error (missing {name}) so users see QA blocking immediately!
	save("order.id", "ja-JP", "注文番号 {orderNo}", "approve", nil)
	save("order/id", "ja-JP", "OrderHub 会計確認", "approve", nil)
	save("order/greeting", "ja-JP", "こんにちは、OrderHub へようこそ", "submit_review", nil) // Missing {name}! Hard QA error!
	save("order/shipping_fee", "ja-JP", "標準配送料：<b>{amount}</b>", "approve", nil)
	save("order/submit_btn", "ja-JP", "注文を確定", "approve", nil)
	save("notify/paid", "ja-JP", "ご注文 %s のお支払いが完了しました。%d 時間以内に発送します。", "approve", nil)
	save("mobile.scan_tracking", "ja-JP", "送り状番号をスキャン", "save_draft", nil)

	// de-DE: partial progress + a comment
	save("order.id", "de-DE", "Bestellnummer {orderNo}", "approve", nil)
	save("order/submit_btn", "de-DE", "Bestellung aufgeben", "submit_review", nil)

	// Add a sample comment on the QA-blocked unit
	if u, ok := byKey["order/greeting"]; ok {
		_, _ = s.AddUnitComment(seedAdmin, u.ID, "ja-JP", "注意：日文译文遗漏了 {name} 占位符，请补全“{name}様”后再提交校对。")
	}

	// Simulate an initial frozen baseline release using source fallback so the Release tab has a real frozen snapshot
	// First temporarily fix or create baseline on en-US? Actually ja-JP has a hard error, so let's seed a clean release record
	// on a second compact project OR freeze v0.9.0 before introducing the ja-JP hard error!
	// Even better: let's fix order/greeting first, freeze v1.0.0 with source fallback, and THEN introduce the pending QA error draft on ja-JP!
	if u, ok := byKey["order/greeting"]; ok {
		_, _ = s.SaveTranslation(seedAdmin, fullAccess, u.ID, SaveTranslationInput{
			Locale: "ja-JP",
			Text:   "こんにちは {name} 様、OrderHub へようこそ",
			Action: "approve",
		})
		_, _ = s.CreateAndFreezeRelease(seedAdmin, proj.ID, CreateReleaseInput{
			VersionTag:     "v1.0.0",
			Notes:          "首个基线冻结包（未译条目按源回退，所有已译占位符质检全通过）。",
			FallbackPolicy: "source",
		})
		// Now submit a draft that accidentally dropped {name} to showcase live QA blocking in v1.1.0 cycle
		_, _ = s.SaveTranslation(seedAdmin, fullAccess, u.ID, SaveTranslationInput{
			Locale: "ja-JP",
			Text:   "こんにちは、OrderHub へようこそ",
			Action: "submit_review",
		})
	}

	return nil
}
