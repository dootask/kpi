package store

import (
	"dootask-api-lab/internal/redact"
)

// SeedIfEmpty initializes the fictional order-domain API collection, environments, redacted examples,
// and immediately callable static Mock routes (/mock/order-demo/orders/summary and /mock/order-demo/orders/{id}).
func (s *Store) SeedIfEmpty(skipSeed bool) error {
	var count int
	if err := s.db.QueryRow(`SELECT COUNT(*) FROM env_schemas`).Scan(&count); err != nil {
		return err
	}
	if count > 0 || skipSeed {
		return nil
	}

	// 1. Seed environments (dev, staging, prod) — ZERO secret values persisted!
	_, _, err := s.UpsertEnvironment(EnvSchema{
		ID:                   "env_dev",
		EnvKey:               "dev",
		Name:                 "开发环境 (Mock Demo)",
		BaseURL:              "https://api-dev.orders.example.internal",
		IsProduction:         false,
		ServerForwardEnabled: false,
		ForwardTimeoutMS:     15000,
		Description:          "开发联调环境；可直接切换至内置静态 Mock 或本地联调服务。",
		Variables: []redact.EnvVarDef{
			{Key: "tenant_id", PublicValue: "ord-demo-01", IsSecret: false, Description: "示例租户编码"},
			{Key: "api_version", PublicValue: "v1", IsSecret: false, Description: "接口版本"},
			{Key: "api_token", PublicValue: "", IsSecret: true, Description: "个人访问令牌（仅浏览器内存，不落库）"},
		},
		UpdatedBy:     0,
		UpdatedByName: "System",
	})
	if err != nil {
		return err
	}

	_, _, err = s.UpsertEnvironment(EnvSchema{
		ID:                   "env_staging",
		EnvKey:               "staging",
		Name:                 "预发环境 (Staging)",
		BaseURL:              "https://api-staging.orders.example.internal",
		IsProduction:         false,
		ServerForwardEnabled: false,
		ForwardTimeoutMS:     15000,
		Description:          "预发回归测试环境；默认浏览器直连，管理员可按需开启白名单受控转发。",
		Variables: []redact.EnvVarDef{
			{Key: "tenant_id", PublicValue: "ord-stg-01", IsSecret: false, Description: "预发租户编码"},
			{Key: "api_version", PublicValue: "v1", IsSecret: false, Description: "接口版本"},
			{Key: "api_token", PublicValue: "", IsSecret: true, Description: "预发环境个人令牌（仅内存）"},
		},
		UpdatedBy:     0,
		UpdatedByName: "System",
	})
	if err != nil {
		return err
	}

	_, _, err = s.UpsertEnvironment(EnvSchema{
		ID:                   "env_prod",
		EnvKey:               "prod",
		Name:                 "生产环境 (Production)",
		BaseURL:              "https://api.orders.example.internal",
		IsProduction:         true,
		ServerForwardEnabled: false,
		ForwardTimeoutMS:     15000,
		Description:          "生产只读巡检与受控变更环境；写操作发送前必须二次确认。",
		Variables: []redact.EnvVarDef{
			{Key: "tenant_id", PublicValue: "ord-prod-01", IsSecret: false, Description: "生产租户编码"},
			{Key: "api_version", PublicValue: "v1", IsSecret: false, Description: "接口版本"},
			{Key: "api_token", PublicValue: "", IsSecret: true, Description: "生产临时只读令牌（严禁共享）"},
		},
		UpdatedBy:     0,
		UpdatedByName: "System",
	})
	if err != nil {
		return err
	}

	// 2. Seed fictional Order Business API collection
	col, err := s.CreateCollection(Collection{
		ID:          "col_order_demo",
		Name:        "订单核心业务接口 (Order API)",
		Description: "虚构订单业务示例集合：涵盖订单概览查询、订单详情、创建订单与状态变更，配套静态 Mock 路由供快速联调验证。",
		Status:      "shared",
		OwnerID:     0,
		OwnerName:   "System",
		SortOrder:   1,
	})
	if err != nil {
		return err
	}

	fldQuery, err := s.CreateFolder(col.ID, "", "订单查询 (Queries)", 1)
	if err != nil {
		return err
	}
	fldMut, err := s.CreateFolder(col.ID, "", "订单写入 (Mutations)", 2)
	if err != nil {
		return err
	}

	// Request 1: GET /orders/summary (exact static path)
	reqSummary, _, err := s.CreateRequest(APIRequest{
		ID:           "req_orders_summary",
		CollectionID: col.ID,
		FolderID:     fldQuery.ID,
		Name:         "获取订单概览统计",
		Description:  "返回当日订单总量、待履约数量与履约金额汇总（精确静态路径，优先于 /orders/{id}）。",
		Method:       "GET",
		Path:         "/orders/summary",
		Query: []redact.KeyValue{
			{Key: "tenantId", Value: "{{tenant_id}}", Enabled: true, Description: "租户标识"},
			{Key: "period", Value: "today", Enabled: true, Description: "统计周期"},
		},
		Headers: []redact.KeyValue{
			{Key: "X-API-Version", Value: "{{api_version}}", Enabled: true, Description: "契约版本"},
		},
		BodyType:      "none",
		AuthType:      "bearer",
		AuthConfig:    map[string]string{"headerName": "Authorization", "prefix": "Bearer"},
		TimeoutMS:     10000,
		IsFavorite:    true,
		SortOrder:     1,
		UpdatedBy:     0,
		UpdatedByName: "System",
	}, "Seed initial summary endpoint")
	if err != nil {
		return err
	}

	summaryBody := `{
  "code": 0,
  "data": {
    "tenantId": "ord-demo-01",
    "period": "today",
    "totalOrders": 1284,
    "pendingShipment": 64,
    "completedOrders": 1192,
    "gmvCents": 98452000,
    "currency": "CNY"
  },
  "routeMatch": "exact_static:/orders/summary"
}`
	_, err = s.CreateExample(ResponseExample{
		RequestID:     reqSummary.ID,
		Name:          "200 概览汇总成功",
		StatusCode:    200,
		ContentType:   "application/json",
		Headers:       []redact.KeyValue{{Key: "Content-Type", Value: "application/json", Enabled: true}},
		Body:          summaryBody,
		IsDefault:     true,
		CreatedBy:     0,
		CreatedByName: "System",
	})
	if err != nil {
		return err
	}

	// Request 2: GET /orders/{id} (parameterized template path)
	reqDetail, _, err := s.CreateRequest(APIRequest{
		ID:           "req_orders_detail",
		CollectionID: col.ID,
		FolderID:     fldQuery.ID,
		Name:         "查询单个订单详情",
		Description:  "按订单号查询履约状态与商品明细；路径模板 /orders/{id} 优先级低于静态路径 /orders/summary。",
		Method:       "GET",
		Path:         "/orders/{id}",
		Query: []redact.KeyValue{
			{Key: "includeItems", Value: "true", Enabled: true, Description: "是否返回商品明细"},
		},
		Headers: []redact.KeyValue{
			{Key: "X-API-Version", Value: "{{api_version}}", Enabled: true},
		},
		BodyType:      "none",
		AuthType:      "bearer",
		AuthConfig:    map[string]string{"headerName": "Authorization", "prefix": "Bearer"},
		TimeoutMS:     10000,
		IsFavorite:    true,
		SortOrder:     2,
		UpdatedBy:     0,
		UpdatedByName: "System",
	}, "Seed initial detail endpoint")
	if err != nil {
		return err
	}

	detailBody := `{
  "code": 0,
  "data": {
    "orderId": "ORD-20261229-0081",
    "status": "shipped",
    "amountCents": 29900,
    "currency": "CNY",
    "items": [
      { "sku": "SKU-PRO-100", "title": "企业协作年度订阅", "qty": 1, "unitPriceCents": 29900 }
    ]
  },
  "routeMatch": "parameterized:/orders/{id}"
}`
	_, err = s.CreateExample(ResponseExample{
		RequestID:     reqDetail.ID,
		Name:          "200 订单详情样例",
		StatusCode:    200,
		ContentType:   "application/json",
		Headers:       []redact.KeyValue{{Key: "Content-Type", Value: "application/json", Enabled: true}},
		Body:          detailBody,
		IsDefault:     true,
		CreatedBy:     0,
		CreatedByName: "System",
	})
	if err != nil {
		return err
	}

	// Request 3: POST /orders (write operation)
	reqCreate, _, err := s.CreateRequest(APIRequest{
		ID:           "req_orders_create",
		CollectionID: col.ID,
		FolderID:     fldMut.ID,
		Name:         "创建新订单",
		Description:  "提交标准业务订单（幂等键通过 Idempotency-Key 传递；生产环境发送前强制确认）。",
		Method:       "POST",
		Path:         "/orders",
		Headers: []redact.KeyValue{
			{Key: "Content-Type", Value: "application/json", Enabled: true},
			{Key: "Idempotency-Key", Value: "idem-order-demo-001", Enabled: true, Description: "防重幂等键"},
		},
		BodyType: "json",
		BodyContent: `{
  "tenantId": "{{tenant_id}}",
  "currency": "CNY",
  "items": [
    { "sku": "SKU-PRO-100", "qty": 1 }
  ],
  "remark": "常规订单联调"
}`,
		AuthType:      "bearer",
		AuthConfig:    map[string]string{"headerName": "Authorization", "prefix": "Bearer"},
		TimeoutMS:     15000,
		SortOrder:     3,
		UpdatedBy:     0,
		UpdatedByName: "System",
	}, "Seed create order endpoint")
	if err != nil {
		return err
	}

	_, err = s.CreateExample(ResponseExample{
		RequestID:   reqCreate.ID,
		Name:        "201 创建订单成功",
		StatusCode:  201,
		ContentType: "application/json",
		Headers:     []redact.KeyValue{{Key: "Content-Type", Value: "application/json", Enabled: true}},
		Body: `{
  "code": 0,
  "data": {
    "orderId": "ORD-20261229-0099",
    "status": "pending_payment",
    "createdAt": "2026-12-29T09:00:00Z"
  }
}`,
		IsDefault:     true,
		CreatedBy:     0,
		CreatedByName: "System",
	})
	if err != nil {
		return err
	}

	// Request 4: PATCH /orders/{id}/status (status transition)
	_, _, err = s.CreateRequest(APIRequest{
		ID:           "req_orders_status",
		CollectionID: col.ID,
		FolderID:     fldMut.ID,
		Name:         "更新订单履约状态",
		Description:  "按订单状态机流转订单状态（pending_payment -> paid -> shipped -> completed）。",
		Method:       "PATCH",
		Path:         "/orders/{id}/status",
		Headers: []redact.KeyValue{
			{Key: "Content-Type", Value: "application/json", Enabled: true},
		},
		BodyType: "json",
		BodyContent: `{
  "nextStatus": "shipped",
  "trackingNo": "SF1029384756",
  "reason": "仓库已出库"
}`,
		AuthType:      "bearer",
		AuthConfig:    map[string]string{"headerName": "Authorization", "prefix": "Bearer"},
		TimeoutMS:     15000,
		SortOrder:     4,
		UpdatedBy:     0,
		UpdatedByName: "System",
	}, "Seed status transition endpoint")
	if err != nil {
		return err
	}

	// 3. Seed immediately callable static Mock routes:
	//    /mock/order-demo/orders/summary (exact_static)
	//    /mock/order-demo/orders/{id}    (parameterized, with 'default' + 'not-found' scenarios)
	_, err = s.CreateMockRoute(MockRoute{
		ID:              "mck_orders_summary",
		Namespace:       "order-demo",
		RequestID:       reqSummary.ID,
		Name:            "订单概览静态 Mock",
		Method:          "GET",
		PathTemplate:    "/orders/summary",
		Status:          "active",
		RateLimitPerMin: 120,
		MaxBodyBytes:    65536,
		QuotaDaily:      2000,
		OwnerID:         0,
		OwnerName:       "System",
	}, &MockScenario{
		Name:        "默认正常汇总",
		ScenarioKey: "default",
		StatusCode:  200,
		ContentType: "application/json",
		Headers:     []redact.KeyValue{{Key: "X-Mock-Source", Value: "order-demo-summary", Enabled: true}},
		Body:        summaryBody,
		DelayMS:     40,
		IsDefault:   true,
	}, "")
	if err != nil {
		return err
	}

	detailMock, err := s.CreateMockRoute(MockRoute{
		ID:              "mck_orders_detail",
		Namespace:       "order-demo",
		RequestID:       reqDetail.ID,
		Name:            "订单详情模板 Mock",
		Method:          "GET",
		PathTemplate:    "/orders/{id}",
		Status:          "active",
		RateLimitPerMin: 120,
		MaxBodyBytes:    65536,
		QuotaDaily:      2000,
		OwnerID:         0,
		OwnerName:       "System",
	}, &MockScenario{
		Name:        "正常订单详情",
		ScenarioKey: "default",
		StatusCode:  200,
		ContentType: "application/json",
		Headers:     []redact.KeyValue{{Key: "X-Mock-Source", Value: "order-demo-detail", Enabled: true}},
		Body:        detailBody,
		DelayMS:     60,
		IsDefault:   true,
	}, "")
	if err != nil {
		return err
	}

	// Second named scenario for X-Mock-Scenario testing
	_, err = s.UpsertMockScenario(MockScenario{
		RouteID:     detailMock.ID,
		Name:        "订单不存在 (404)",
		ScenarioKey: "not-found",
		StatusCode:  404,
		ContentType: "application/json",
		Headers:     []redact.KeyValue{{Key: "X-Mock-Source", Value: "order-demo-not-found", Enabled: true}},
		Body: `{
  "code": 40401,
  "error": "order_not_found",
  "message": "Simulated order not found scenario"
}`,
		DelayMS:   20,
		IsDefault: false,
	})
	return err
}
