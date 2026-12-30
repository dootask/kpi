package store

import (
	"fmt"
	"time"

	"dootask-flags/internal/eval"
)

// SeedIfEmpty populates fictional order-business feature flags across dev/staging/prod on first empty startup.
// Skipped when skipSeed == true or when flags already exist.
func (s *Store) SeedIfEmpty(skipSeed bool) error {
	if skipSeed {
		return nil
	}
	var count int
	if err := s.db.QueryRow(`SELECT COUNT(*) FROM flags`).Scan(&count); err != nil {
		return err
	}
	if count > 0 {
		return nil
	}

	now := time.Now().UTC()
	nowStr := now.Format(time.RFC3339)
	soonCleanup := now.AddDate(0, 0, 5).Format("2006-01-02")
	laterCleanup := now.AddDate(0, 1, 15).Format("2006-01-02")
	pastCleanup := now.AddDate(0, 0, -3).Format("2006-01-02")

	// 1. Seed reusable segments across dev, staging, prod
	for _, envKey := range []string{"dev", "staging", "prod"} {
		_, _ = s.UpsertSegment(SegmentRecord{
			Key:              "beta_merchants",
			EnvKey:           envKey,
			Name:             "灰度合作商户",
			Description:      "订单量达到门槛的 Pro / Enterprise 合作商户",
			MatchMode:        "all",
			Conditions:       []eval.Condition{{Attribute: "plan", Operator: "in", Values: []string{"pro", "enterprise"}}, {Attribute: "orders_count", Operator: "gte", Values: []string{"10"}}},
			IncludedSubjects: []string{"merchant-pilot-01"},
			ExcludedSubjects: []string{"merchant-legacy-99"},
		}, 1, "System Seed")

		_, _ = s.UpsertSegment(SegmentRecord{
			Key:              "internal_qa",
			EnvKey:           envKey,
			Name:             "内部测试团队",
			Description:      "研发与 QA 回归验证账号分群",
			MatchMode:        "any",
			Conditions:       []eval.Condition{{Attribute: "role", Operator: "in", Values: []string{"qa", "engineer"}}},
			IncludedSubjects: []string{"qa-lead-01", "dev-ops-02"},
		}, 1, "System Seed")
	}

	// 2. Seed Templates
	pct5 := 5.0
	pct20 := 20.0
	pct50 := 50.0
	_, _ = s.CreateTemplate(FlagTemplate{
		ID:             "tpl_gradual_bool",
		Name:           "渐进布尔灰度模板",
		Description:    "内置内部测试白名单 + 5% 稳定分桶初始规则",
		Type:           "boolean",
		Variants:       []eval.Variant{{Key: "true", Value: true, Description: "开启新特性"}, {Key: "false", Value: false, Description: "保持原逻辑"}},
		DefaultVariant: "false",
		OffVariant:     "false",
		Rules: []eval.Rule{
			{ID: "r_qa", Name: "内部 QA 优先体验", Enabled: true, SegmentKeys: []string{"internal_qa"}, ServeVariant: "true"},
			{ID: "r_pct", Name: "初始 5% 稳定放量", Enabled: true, Percentage: &pct5, ServeVariant: "true"},
		},
		Tags: []string{"release", "gradual"},
	}, 1)

	_, _ = s.CreateTemplate(FlagTemplate{
		ID:             "tpl_ab_pricing",
		Name:           "多变体权重实验模板",
		Description:    "三组变体（对照组 50% / 方案 B 30% / 方案 C 20%）",
		Type:           "multivariate",
		Variants: []eval.Variant{
			{Key: "control", Value: "standard", Description: "标准策略"},
			{Key: "variant_b", Value: "bundle_discount", Description: "满减组合"},
			{Key: "variant_c", Value: "tiered_rebate", Description: "阶梯返利"},
		},
		DefaultVariant: "control",
		OffVariant:     "control",
		Rules: []eval.Rule{
			{
				ID:         "r_split",
				Name:       "50% 流量三组权重分配",
				Enabled:    true,
				Percentage: &pct50,
				VariantWeights: []eval.VariantWeight{
					{VariantKey: "control", Weight: 50},
					{VariantKey: "variant_b", Weight: 30},
					{VariantKey: "variant_c", Weight: 20},
				},
			},
		},
		Tags: []string{"experiment", "multivariate"},
	}, 1)

	// 3. Seed Fictional Order-Domain Flags
	// Flag A: base_order_engine_v2 (foundation prerequisite flag)
	_, err := s.CreateFlag(CreateFlagInput{
		Key:            "base_order_engine_v2",
		Name:           "新一代订单核心引擎",
		Description:    "订单履约 v2 基础底座开关，作为结算与拆单能力的前置依赖",
		Type:           "boolean",
		DefaultVariant: "false",
		OffVariant:     "false",
		OwnerUserID:    1,
		OwnerName:      "Release Lead",
		Purpose:        "为下游结算与异步拆单提供统一状态机底座",
		CleanupDate:    laterCleanup,
		Tags:           []string{"order", "core"},
		CreatedBy:      1,
		CreatedByName:  "System Seed",
	})
	if err != nil {
		return err
	}
	for _, envKey := range []string{"dev", "staging", "prod"} {
		_ = s.seedActivateEnv(envKey, "base_order_engine_v2", FlagEnvState{
			FlagKey:        "base_order_engine_v2",
			EnvKey:         envKey,
			Status:         "active",
			Enabled:        true,
			DefaultVariant: "true",
			OffVariant:     "false",
			Rules: []eval.Rule{
				{ID: "r_core_regions", Name: "已上线区域全量启用", Enabled: true, Conditions: []eval.Condition{{Attribute: "region", Operator: "in", Values: []string{"cn", "us", "eu"}}}, ServeVariant: "true"},
			},
		}, "Initial order engine v2 activation")
	}

	// Flag B: checkout_new_ui (depends on base_order_engine_v2, 20% rollout in prod + pending 50% review!)
	_, err = s.CreateFlag(CreateFlagInput{
		Key:            "checkout_new_ui",
		Name:           "新版收银台交互界面",
		Description:    "简化支付步骤与优惠券自动勾选的收银台改版，支持按商户分群与稳定分桶放量",
		Type:           "boolean",
		DefaultVariant: "false",
		OffVariant:     "false",
		OwnerUserID:    1,
		OwnerName:      "Release Lead",
		Purpose:        "提升移动端下单支付转化率并降低放弃率",
		CleanupDate:    soonCleanup,
		Tags:           []string{"order", "checkout", "ui"},
		CreatedBy:      1,
		CreatedByName:  "System Seed",
	})
	if err != nil {
		return err
	}
	for _, envKey := range []string{"dev", "staging", "prod"} {
		pct := pct20
		if envKey == "dev" {
			pct = 100.0
		} else if envKey == "staging" {
			pct = pct50
		}
		_ = s.seedActivateEnv(envKey, "checkout_new_ui", FlagEnvState{
			FlagKey:          "checkout_new_ui",
			EnvKey:           envKey,
			Status:           "active",
			Enabled:          true,
			DefaultVariant:   "false",
			OffVariant:       "false",
			Prerequisites:    []eval.Prerequisite{{FlagKey: "base_order_engine_v2", RequiredVariant: "true"}},
			ExcludedSubjects: []string{"merchant-frozen-01"},
			Rules: []eval.Rule{
				{ID: "r_qa_beta", Name: "内部测试与灰度商户", Enabled: true, SegmentKeys: []string{"internal_qa", "beta_merchants"}, ServeVariant: "true"},
				{ID: "r_gradual", Name: fmt.Sprintf("稳定 %.0f%% 分桶放量", pct), Enabled: true, Percentage: &pct, ServeVariant: "true"},
			},
		}, fmt.Sprintf("Activated checkout_new_ui at %.0f%% in %s", pct, envKey))
	}

	// Create a pending review in prod for checkout_new_ui (created by user 9999 so current logged-in admin can review & approve!)
	_, _, _ = s.SubmitFlagChange(SubmitChangeInput{
		EnvKey:  "prod",
		FlagKey: "checkout_new_ui",
		Proposed: FlagEnvState{
			FlagKey:          "checkout_new_ui",
			EnvKey:           "prod",
			Enabled:          true,
			DefaultVariant:   "false",
			OffVariant:       "false",
			Prerequisites:    []eval.Prerequisite{{FlagKey: "base_order_engine_v2", RequiredVariant: "true"}},
			ExcludedSubjects: []string{"merchant-frozen-01"},
			Rules: []eval.Rule{
				{ID: "r_qa_beta", Name: "内部测试与灰度商户", Enabled: true, SegmentKeys: []string{"internal_qa", "beta_merchants"}, ServeVariant: "true"},
				{ID: "r_gradual", Name: "扩量至 50% 稳定分桶", Enabled: true, Percentage: &pct50, ServeVariant: "true"},
			},
		},
		Summary:   "将新版收银台生产流量从 20% 扩量至 50%（待第二人复核）",
		ActorID:   9901,
		ActorName: "Order Engineer",
	})

	// Flag C: order_async_split (progressive rollout scheduled in staging, active 5% in prod)
	_, err = s.CreateFlag(CreateFlagInput{
		Key:            "order_async_split",
		Name:           "大促订单异步拆单队列",
		Description:    "高并发多仓订单走异步拆单管线，削峰填谷避免主库锁等待",
		Type:           "boolean",
		DefaultVariant: "false",
		OffVariant:     "false",
		OwnerUserID:    1,
		OwnerName:      "Backend Owner",
		Purpose:        "大促峰值保护与多仓履约解耦",
		CleanupDate:    laterCleanup,
		Tags:           []string{"order", "fulfillment", "perf"},
		CreatedBy:      1,
		CreatedByName:  "System Seed",
	})
	if err != nil {
		return err
	}
	for _, envKey := range []string{"dev", "staging", "prod"} {
		p := pct5
		if envKey == "dev" {
			p = pct50
		}
		_ = s.seedActivateEnv(envKey, "order_async_split", FlagEnvState{
			FlagKey:        "order_async_split",
			EnvKey:         envKey,
			Status:         "active",
			Enabled:        true,
			DefaultVariant: "false",
			OffVariant:     "false",
			Prerequisites:  []eval.Prerequisite{{FlagKey: "base_order_engine_v2", RequiredVariant: "true"}},
			Rules: []eval.Rule{
				{ID: "r_split_pct", Name: fmt.Sprintf("异步拆单 %.0f%% 灰度", p), Enabled: true, Percentage: &p, ServeVariant: "true"},
			},
		}, "Initial async split activation")
	}

	// Schedule progressive rollout plan for order_async_split in prod (future steps: 20% -> 50% -> 100%)
	_, _ = s.ScheduleRolloutSteps("prod", "order_async_split", []CreateRolloutStepInput{
		{RuleID: "r_split_pct", TargetPercentage: 20, ScheduledAt: now.Add(24 * time.Hour).Format(time.RFC3339), WindowEndAt: now.Add(25 * time.Hour).Format(time.RFC3339)},
		{RuleID: "r_split_pct", TargetPercentage: 50, ScheduledAt: now.Add(48 * time.Hour).Format(time.RFC3339), WindowEndAt: now.Add(49 * time.Hour).Format(time.RFC3339)},
		{RuleID: "r_split_pct", TargetPercentage: 100, ScheduledAt: now.Add(72 * time.Hour).Format(time.RFC3339), WindowEndAt: now.Add(73 * time.Hour).Format(time.RFC3339)},
	}, 1, "Release Lead")

	// Flag D: pricing_tier_experiment (multivariate weighted experiment)
	_, err = s.CreateFlag(CreateFlagInput{
		Key:         "pricing_tier_experiment",
		Name:        "阶梯运费与满减策略实验",
		Description: "多变体权重分桶对比标准运费、组合满减与阶梯返利对客单价的影响",
		Type:        "multivariate",
		Variants: []eval.Variant{
			{Key: "control", Value: "standard", Description: "标准运费策略"},
			{Key: "tier_b", Value: "bundle_discount", Description: "满 199 组合折扣"},
			{Key: "tier_c", Value: "dynamic_tiered", Description: "动态阶梯免邮"},
		},
		DefaultVariant: "control",
		OffVariant:     "control",
		OwnerUserID:    1,
		OwnerName:      "Growth PM",
		Purpose:        "验证不同阶梯优惠方案对平均订单金额的拉升效果",
		CleanupDate:    laterCleanup,
		Tags:           []string{"order", "pricing", "experiment"},
		CreatedBy:      1,
		CreatedByName:  "System Seed",
	})
	if err != nil {
		return err
	}
	for _, envKey := range []string{"dev", "staging", "prod"} {
		_ = s.seedActivateEnv(envKey, "pricing_tier_experiment", FlagEnvState{
			FlagKey:        "pricing_tier_experiment",
			EnvKey:         envKey,
			Status:         "active",
			Enabled:        true,
			DefaultVariant: "control",
			OffVariant:     "control",
			Rules: []eval.Rule{
				{
					ID:         "r_pricing_split",
					Name:       "50% 流量三变体权重分发",
					Enabled:    true,
					Percentage: &pct50,
					VariantWeights: []eval.VariantWeight{
						{VariantKey: "control", Weight: 50},
						{VariantKey: "tier_b", Weight: 30},
						{VariantKey: "tier_c", Weight: 20},
					},
				},
			},
		}, "Activated multivariate pricing strategy experiment")
	}

	// Flag E: legacy_coupon_fallback (overdue cleanup date + unused/stale alert demonstration)
	_, err = s.CreateFlag(CreateFlagInput{
		Key:            "legacy_coupon_fallback",
		Name:           "旧版优惠券核销兜底开关",
		Description:    "历史迁移期间临时兜底逻辑，已过计划清理日期且近 14 天无命中，建议转任务下线代码",
		Type:           "boolean",
		DefaultVariant: "false",
		OffVariant:     "false",
		OwnerUserID:    1,
		OwnerName:      "Order Engineer",
		Purpose:        "临时兼容旧版券码服务（迁移已完成待清理）",
		CleanupDate:    pastCleanup,
		Tags:           []string{"order", "cleanup", "legacy"},
		CreatedBy:      1,
		CreatedByName:  "System Seed",
	})
	if err != nil {
		return err
	}
	_ = s.seedActivateEnv("prod", "legacy_coupon_fallback", FlagEnvState{
		FlagKey:        "legacy_coupon_fallback",
		EnvKey:         "prod",
		Status:         "paused",
		Enabled:        false,
		DefaultVariant: "false",
		OffVariant:     "false",
	}, "Paused legacy coupon fallback awaiting code cleanup")

	// 4. Seed sample SDK client tokens + pull freshness & anonymous eval hit stats
	for _, envKey := range []string{"dev", "staging", "prod"} {
		tk, err := s.CreateClientToken(envKey, fmt.Sprintf("order-service-%s", envKey), "server_snapshot", nil, 1, "System Seed")
		if err == nil {
			s.RecordPullStat(envKey, tk.ID, tk.Name, `"seed-etag-v1"`, false)
			s.RecordPullStat(envKey, tk.ID, tk.Name, `"seed-etag-v1"`, true)
			s.RecordPullStat(envKey, tk.ID, tk.Name, `"seed-etag-v1"`, true)
		}
		_, _ = s.CreateClientToken(envKey, fmt.Sprintf("checkout-web-%s", envKey), "client_eval", []string{"checkout_new_ui", "pricing_tier_experiment"}, 1, "System Seed")
	}

	// Seed realistic anonymous hit distribution in prod (no raw subject attributes!)
	today := now.Format("2006-01-02")
	seedHits := []struct {
		env, flag, variant string
		count              int64
	}{
		{"prod", "base_order_engine_v2", "true", 18420},
		{"prod", "base_order_engine_v2", "false", 310},
		{"prod", "checkout_new_ui", "true", 3740},
		{"prod", "checkout_new_ui", "false", 14820},
		{"prod", "order_async_split", "true", 912},
		{"prod", "order_async_split", "false", 17328},
		{"prod", "pricing_tier_experiment", "control", 6120},
		{"prod", "pricing_tier_experiment", "tier_b", 2790},
		{"prod", "pricing_tier_experiment", "tier_c", 1845},
		{"staging", "checkout_new_ui", "true", 640},
		{"staging", "checkout_new_ui", "false", 610},
		{"dev", "checkout_new_ui", "true", 280},
	}
	for _, h := range seedHits {
		_, _ = s.db.Exec(`
			INSERT OR REPLACE INTO eval_stats(env_key, flag_key, variant_key, bucket_date, hit_count, last_hit_at)
			VALUES(?, ?, ?, ?, ?, ?)
		`, h.env, h.flag, h.variant, today, h.count, nowStr)
	}

	return nil
}

func (s *Store) seedActivateEnv(envKey, flagKey string, st FlagEnvState, summary string) error {
	now := NowUTC()
	st.EnvKey = envKey
	st.FlagKey = flagKey
	st.CurrentRevision = 2
	st.UpdatedBy = 1
	st.UpdatedAt = now
	if st.Prerequisites == nil {
		st.Prerequisites = []eval.Prerequisite{}
	}
	if st.ExcludedSubjects == nil {
		st.ExcludedSubjects = []string{}
	}
	if st.Rules == nil {
		st.Rules = []eval.Rule{}
	}

	_, err := s.db.Exec(`
		UPDATE flag_env_states
		SET status=?, enabled=?, kill_switch=0, default_variant=?, off_variant=?,
		    prerequisites_json=?, excluded_subjects_json=?, rules_json=?, current_revision=2, updated_by=1, updated_at=?
		WHERE flag_key=? AND env_key=?
	`, st.Status, boolToInt(st.Enabled), st.DefaultVariant, st.OffVariant,
		mustJSON(st.Prerequisites), mustJSON(st.ExcludedSubjects), mustJSON(st.Rules), now, flagKey, envKey)
	if err != nil {
		return err
	}
	_, err = s.db.Exec(`
		INSERT INTO revisions(id, env_key, flag_key, revision, status, change_type, summary, snapshot_json, diff_json, impact_preview_json,
		                      created_by, created_by_name, reviewed_by, reviewed_by_name, created_at, reviewed_at, published_at)
		VALUES(?, ?, ?, 2, 'active', 'publish', ?, ?, '[]', '[]', 1, 'Release Lead', 2, 'QA Reviewer', ?, ?, ?)
	`, NewID("rev"), envKey, flagKey, summary, mustJSON(st), now, now, now)
	return err
}
