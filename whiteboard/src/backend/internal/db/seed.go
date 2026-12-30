package db

import (
	"encoding/json"
	"time"

	"github.com/dootask/whiteboard/internal/model"
)

func makeShape(shapeType, id string, x, y, w, h float64, stroke, bg string, seed int, textID string) map[string]any {
	bound := []map[string]any{}
	if textID != "" {
		bound = append(bound, map[string]any{"id": textID, "type": "text"})
	}
	var roundness any = map[string]any{"type": 3}
	if shapeType == "diamond" || shapeType == "ellipse" {
		roundness = map[string]any{"type": 2}
	}
	return map[string]any{
		"id":              id,
		"type":            shapeType,
		"x":               x,
		"y":               y,
		"width":           w,
		"height":          h,
		"angle":           0,
		"strokeColor":     stroke,
		"backgroundColor": bg,
		"fillStyle":       "solid",
		"strokeWidth":     2,
		"strokeStyle":     "solid",
		"roughness":       1,
		"opacity":         100,
		"groupIds":        []string{},
		"frameId":         nil,
		"roundness":       roundness,
		"seed":            seed,
		"version":         1,
		"versionNonce":    seed + 17,
		"isDeleted":       false,
		"boundElements":   bound,
		"updated":         1735000000000,
		"link":            nil,
		"locked":          false,
	}
}

func makeRect(id string, x, y, w, h float64, stroke, bg string, seed int, textID string) map[string]any {
	return makeShape("rectangle", id, x, y, w, h, stroke, bg, seed, textID)
}

func makeDiamond(id string, x, y, w, h float64, stroke, bg string, seed int, textID string) map[string]any {
	return makeShape("diamond", id, x, y, w, h, stroke, bg, seed, textID)
}

func makeEllipse(id string, x, y, w, h float64, stroke, bg string, seed int, textID string) map[string]any {
	return makeShape("ellipse", id, x, y, w, h, stroke, bg, seed, textID)
}

func makeDashedRect(id string, x, y, w, h float64, stroke, bg string, seed int) map[string]any {
	el := makeRect(id, x, y, w, h, stroke, bg, seed, "")
	el["strokeStyle"] = "dashed"
	el["strokeWidth"] = 1
	return el
}

func makeBoundText(id, containerID, text string, x, y, w, h float64, color string, fontSize int, seed int) map[string]any {
	return map[string]any{
		"id":              id,
		"type":            "text",
		"x":               x,
		"y":               y,
		"width":           w,
		"height":          h,
		"angle":           0,
		"strokeColor":     color,
		"backgroundColor": "transparent",
		"fillStyle":       "solid",
		"strokeWidth":     2,
		"strokeStyle":     "solid",
		"roughness":       1,
		"opacity":         100,
		"groupIds":        []string{},
		"frameId":         nil,
		"roundness":       nil,
		"seed":            seed,
		"version":         1,
		"versionNonce":    seed + 23,
		"isDeleted":       false,
		"boundElements":   nil,
		"updated":         1735000000000,
		"link":            nil,
		"locked":          false,
		"text":            text,
		"fontSize":        fontSize,
		"fontFamily":      5,
		"textAlign":       "center",
		"verticalAlign":   "middle",
		"containerId":     containerID,
		"originalText":    text,
		"autoResize":      true,
		"lineHeight":      1.25,
	}
}

func makeFreeText(id, text string, x, y, w, h float64, color string, fontSize int, seed int) map[string]any {
	el := makeBoundText(id, "", text, x, y, w, h, color, fontSize, seed)
	el["containerId"] = nil
	el["textAlign"] = "left"
	el["verticalAlign"] = "top"
	return el
}

func makeArrow(id string, x, y, dx, dy float64, stroke string, seed int) map[string]any {
	return map[string]any{
		"id":                 id,
		"type":               "arrow",
		"x":                  x,
		"y":                  y,
		"width":              dx,
		"height":             dy,
		"angle":              0,
		"strokeColor":        stroke,
		"backgroundColor":    "transparent",
		"fillStyle":          "solid",
		"strokeWidth":        2,
		"strokeStyle":        "solid",
		"roughness":          1,
		"opacity":            100,
		"groupIds":           []string{},
		"frameId":            nil,
		"roundness":          map[string]any{"type": 2},
		"seed":               seed,
		"version":            1,
		"versionNonce":       seed + 31,
		"isDeleted":          false,
		"boundElements":      nil,
		"updated":            1735000000000,
		"link":               nil,
		"locked":             false,
		"points":             [][]float64{{0, 0}, {dx, dy}},
		"lastCommittedPoint": nil,
		"startBinding":       nil,
		"endBinding":         nil,
		"startArrowhead":     nil,
		"endArrowhead":       "arrow",
		"elbowed":            false,
	}
}

func makeLine(id string, x, y, dx, dy float64, stroke string, seed int) map[string]any {
	el := makeArrow(id, x, y, dx, dy, stroke, seed)
	el["type"] = "line"
	el["endArrowhead"] = nil
	return el
}

type builtInDef struct {
	Key           string
	Name          string
	NameEn        string
	Description   string
	DescriptionEn string
	Category      string
	Builder       func() []map[string]any
}

var builtInTemplateDefs = []builtInDef{
	{
		Key:           "architecture",
		Name:          "系统架构图",
		NameEn:        "System Architecture",
		Description:   "分层展示客户端、实时网关、协作房间与存储引擎拓扑",
		DescriptionEn: "Layered client, realtime gateway, sync hub, and storage topology",
		Category:      "engineering",
		Builder:       architectureDemoElements,
	},
	{
		Key:           "swimlane",
		Name:          "泳道流程图",
		NameEn:        "Swimlane Flowchart",
		Description:   "按产品、研发、测试三角色泳道梳理跨部门交付流程",
		DescriptionEn: "Cross-functional Product, Engineering, and QA delivery lanes",
		Category:      "process",
		Builder:       swimlaneDemoElements,
	},
	{
		Key:           "journey",
		Name:          "用户旅程图",
		NameEn:        "User Journey Map",
		Description:   "四阶段描绘用户触点、关键动作与体验优化机会",
		DescriptionEn: "Four-stage customer touchpoints, actions, and delight opportunities",
		Category:      "product",
		Builder:       journeyDemoElements,
	},
	{
		Key:           "quadrant",
		Name:          "四象限优先级矩阵",
		NameEn:        "Priority Matrix (2x2)",
		Description:   "按业务价值与实现成本划分速赢、战略、补齐与低优事项",
		DescriptionEn: "Prioritize Quick Wins, Strategic Bets, Fill-ins, and Deferrals",
		Category:      "planning",
		Builder:       quadrantDemoElements,
	},
	{
		Key:           "brainstorm",
		Name:          "头脑风暴便利贴墙",
		NameEn:        "Brainstorm Sticky Wall",
		Description:   "彩色便利贴分区收集痛点、机会与行动收敛结论",
		DescriptionEn: "Color-coded sticky note clusters for workshops and synthesis",
		Category:      "workshop",
		Builder:       brainstormDemoElements,
	},
	{
		Key:           "wireframe",
		Name:          "Web / 移动端线框图",
		NameEn:        "Web & Mobile Wireframe",
		Description:   "桌面工作台与移动端双端低保真原型框架草图",
		DescriptionEn: "Side-by-side desktop web app and mobile screen wireframe shells",
		Category:      "design",
		Builder:       wireframeDemoElements,
	},
}

func BuiltInTemplates() []model.TemplateItem {
	out := make([]model.TemplateItem, 0, len(builtInTemplateDefs)+1)
	out = append(out, model.TemplateItem{
		ID:            "tpl_blank",
		Key:           "blank",
		Name:          "空白画布",
		NameEn:        "Blank Canvas",
		Description:   "从零开始自由绘制框图、流程或笔记",
		DescriptionEn: "Start fresh on an unlimited blank canvas",
		Category:      "basic",
		Scope:         "builtin",
		BuiltIn:       true,
		ElementCount:  0,
	})
	for _, def := range builtInTemplateDefs {
		raw := BuildTemplateElements(def.Key)
		rawMsg := json.RawMessage(raw)
		out = append(out, model.TemplateItem{
			ID:            "tpl_" + def.Key,
			Key:           def.Key,
			Name:          def.Name,
			NameEn:        def.NameEn,
			Description:   def.Description,
			DescriptionEn: def.DescriptionEn,
			Category:      def.Category,
			Scope:         "builtin",
			BuiltIn:       true,
			ElementCount:  CountActiveElements(rawMsg),
			PreviewShapes: ExtractPreviewShapes(rawMsg),
		})
	}
	return out
}

func BuildTemplateElements(template string) string {
	var elems []map[string]any
	switch template {
	case "architecture":
		elems = architectureDemoElements()
	case "swimlane", "flowchart":
		elems = swimlaneDemoElements()
	case "journey":
		elems = journeyDemoElements()
	case "quadrant":
		elems = quadrantDemoElements()
	case "brainstorm":
		elems = brainstormDemoElements()
	case "wireframe":
		elems = wireframeDemoElements()
	default:
		return "[]"
	}
	raw, err := json.Marshal(elems)
	if err != nil {
		return "[]"
	}
	return string(raw)
}

func architectureDemoElements() []map[string]any {
	return []map[string]any{
		makeFreeText("arch-title", "System Collaboration Architecture", 100, 36, 440, 36, "#1f2329", 24, 101),
		makeDashedRect("arch-zone-edge", 60, 100, 230, 220, "#2f7ae5", "transparent", 120),
		makeFreeText("arch-zone-edge-t", "Client Layer", 76, 108, 120, 20, "#2f7ae5", 13, 121),
		makeRect("arch-client", 80, 145, 190, 74, "#2f7ae5", "#e8f2ff", 102, "arch-client-t"),
		makeBoundText("arch-client-t", "arch-client", "Web & Mobile\nWorkspace Client", 95, 159, 160, 46, "#1c6bd5", 15, 103),
		makeRect("arch-guest", 80, 235, 190, 68, "#0ea5e9", "#e0f7ff", 122, "arch-guest-t"),
		makeBoundText("arch-guest-t", "arch-guest", "External Guest\nShare & Embed", 95, 248, 160, 42, "#0369a1", 15, 123),

		makeArrow("arch-a1", 278, 182, 92, 22, "#646a73", 104),
		makeArrow("arch-a1b", 278, 268, 92, -32, "#646a73", 124),

		makeRect("arch-gw", 378, 165, 190, 96, "#5e9e48", "#eef8ea", 105, "arch-gw-t"),
		makeBoundText("arch-gw-t", "arch-gw", "Realtime Gateway\nHTTP + WebSocket\nAuth & RBAC", 393, 181, 160, 64, "#347d1a", 15, 106),

		makeArrow("arch-a2", 576, 192, 90, -52, "#646a73", 107),
		makeArrow("arch-a3", 576, 232, 90, 48, "#646a73", 108),

		makeRect("arch-hub", 676, 100, 210, 90, "#8a63d2", "#f3edff", 109, "arch-hub-t"),
		makeBoundText("arch-hub-t", "arch-hub", "Room Sync Hub\nLive Cursors & Delta", 691, 122, 180, 46, "#6b4fa8", 15, 110),

		makeRect("arch-db", 676, 230, 210, 90, "#f5a524", "#fff5e4", 111, "arch-db-t"),
		makeBoundText("arch-db-t", "arch-db", "SQLite WAL Store\nSnapshots & Templates", 691, 252, 180, 46, "#a05e00", 15, 112),
	}
}

func swimlaneDemoElements() []map[string]any {
	return []map[string]any{
		makeFreeText("sw-title", "Cross-Team Release Swimlane", 80, 30, 380, 34, "#1f2329", 24, 301),

		// Lane 1: Product
		makeDashedRect("sw-l1", 80, 86, 780, 116, "#8a63d2", "#faf7ff", 302),
		makeFreeText("sw-l1-t", "Product", 96, 134, 80, 22, "#6b4fa8", 15, 303),
		makeRect("sw-p1", 190, 112, 150, 64, "#8a63d2", "#f3edff", 304, "sw-p1-t"),
		makeBoundText("sw-p1-t", "sw-p1", "1. PRD & Scope", 202, 134, 126, 22, "#6b4fa8", 14, 305),
		makeRect("sw-p2", 670, 112, 160, 64, "#5e9e48", "#eef8ea", 306, "sw-p2-t"),
		makeBoundText("sw-p2-t", "sw-p2", "5. Release Sign-off", 682, 134, 136, 22, "#347d1a", 14, 307),

		// Lane 2: Engineering
		makeDashedRect("sw-l2", 80, 212, 780, 116, "#2f7ae5", "#f5f9ff", 308),
		makeFreeText("sw-l2-t", "Engineering", 96, 260, 96, 22, "#1c6bd5", 15, 309),
		makeRect("sw-e1", 290, 238, 160, 64, "#2f7ae5", "#e8f2ff", 310, "sw-e1-t"),
		makeBoundText("sw-e1-t", "sw-e1", "2. Design & Build", 302, 260, 136, 22, "#1c6bd5", 14, 311),
		makeRect("sw-e2", 500, 238, 140, 64, "#2f7ae5", "#e8f2ff", 312, "sw-e2-t"),
		makeBoundText("sw-e2-t", "sw-e2", "3. Code Review", 512, 260, 116, 22, "#1c6bd5", 14, 313),

		// Lane 3: QA
		makeDashedRect("sw-l3", 80, 338, 780, 116, "#f5a524", "#fffbf2", 314),
		makeFreeText("sw-l3-t", "QA & Ops", 96, 386, 84, 22, "#a05e00", 15, 315),
		makeDiamond("sw-q1", 510, 356, 120, 82, "#f5a524", "#fff5e4", 316, "sw-q1-t"),
		makeBoundText("sw-q1-t", "sw-q1", "4. QA Pass?", 525, 386, 90, 22, "#a05e00", 14, 317),

		// Connectors
		makeArrow("sw-a1", 265, 178, 80, 56, "#646a73", 318),
		makeArrow("sw-a2", 454, 270, 42, 0, "#646a73", 319),
		makeArrow("sw-a3", 570, 306, 0, 48, "#646a73", 320),
		makeArrow("sw-a4", 634, 396, 116, -214, "#5e9e48", 321),
	}
}

func journeyDemoElements() []map[string]any {
	return []map[string]any{
		makeFreeText("jn-title", "User Journey Map", 80, 32, 320, 34, "#1f2329", 24, 401),

		// Stage headers
		makeRect("jn-s1", 80, 90, 180, 56, "#2f7ae5", "#e8f2ff", 402, "jn-s1-t"),
		makeBoundText("jn-s1-t", "jn-s1", "1. Discover", 95, 108, 150, 22, "#1c6bd5", 16, 403),
		makeRect("jn-s2", 285, 90, 180, 56, "#8a63d2", "#f3edff", 404, "jn-s2-t"),
		makeBoundText("jn-s2-t", "jn-s2", "2. Onboard", 300, 108, 150, 22, "#6b4fa8", 16, 405),
		makeRect("jn-s3", 490, 90, 180, 56, "#5e9e48", "#eef8ea", 406, "jn-s3-t"),
		makeBoundText("jn-s3-t", "jn-s3", "3. Collaborate", 505, 108, 150, 22, "#347d1a", 16, 407),
		makeRect("jn-s4", 695, 90, 180, 56, "#f5a524", "#fff5e4", 408, "jn-s4-t"),
		makeBoundText("jn-s4-t", "jn-s4", "4. Share & Scale", 710, 108, 150, 22, "#a05e00", 16, 409),

		// Touchpoints row
		makeRect("jn-c1", 80, 170, 180, 110, "#94a3b8", "#f8fafc", 410, "jn-c1-t"),
		makeBoundText("jn-c1-t", "jn-c1", "Open from workspace\nBrowse templates\nPick starter canvas", 92, 192, 156, 66, "#334155", 13, 411),
		makeRect("jn-c2", 285, 170, 180, 110, "#94a3b8", "#f8fafc", 412, "jn-c2-t"),
		makeBoundText("jn-c2-t", "jn-c2", "Sketch first flow\nInvite teammates\nSet edit roles", 297, 192, 156, 66, "#334155", 13, 413),
		makeRect("jn-c3", 490, 170, 180, 110, "#94a3b8", "#f8fafc", 414, "jn-c3-t"),
		makeBoundText("jn-c3-t", "jn-c3", "Live co-editing\nLeave comments\nSave snapshots", 502, 192, 156, 66, "#334155", 13, 415),
		makeRect("jn-c4", 695, 170, 180, 110, "#94a3b8", "#f8fafc", 416, "jn-c4-t"),
		makeBoundText("jn-c4-t", "jn-c4", "Export HD PDF\nShare with passcode\nEmbed in docs", 707, 192, 156, 66, "#334155", 13, 417),

		// Emotion curve dots
		makeEllipse("jn-e1", 154, 340, 32, 32, "#2f7ae5", "#e8f2ff", 418, ""),
		makeEllipse("jn-e2", 359, 320, 32, 32, "#8a63d2", "#f3edff", 419, ""),
		makeEllipse("jn-e3", 564, 302, 32, 32, "#5e9e48", "#eef8ea", 420, ""),
		makeEllipse("jn-e4", 769, 294, 32, 32, "#f5a524", "#fff5e4", 421, ""),
		makeArrow("jn-ea1", 188, 354, 168, -16, "#94a3b8", 422),
		makeArrow("jn-ea2", 393, 334, 168, -14, "#94a3b8", 423),
		makeArrow("jn-ea3", 598, 316, 168, -6, "#94a3b8", 424),
	}
}

func quadrantDemoElements() []map[string]any {
	return []map[string]any{
		makeFreeText("qd-title", "Impact vs Effort Priority Matrix", 120, 28, 420, 34, "#1f2329", 24, 501),

		// 4 Quadrant backgrounds
		makeRect("qd-q1", 120, 90, 320, 210, "#5e9e48", "#eef8ea", 502, ""),
		makeFreeText("qd-q1-h", "Quick Wins (High Impact / Low Effort)", 136, 102, 290, 22, "#347d1a", 14, 503),
		makeRect("qd-q1-c", 150, 145, 240, 110, "#5e9e48", "#ffffff", 504, "qd-q1-ct"),
		makeBoundText("qd-q1-ct", "qd-q1-c", "- One-click templates\n- HD PNG / PDF export\n- Trash restore safety", 162, 166, 216, 68, "#1f2329", 14, 505),

		makeRect("qd-q2", 452, 90, 320, 210, "#2f7ae5", "#e8f2ff", 506, ""),
		makeFreeText("qd-q2-h", "Strategic Bets (High Impact / High Effort)", 468, 102, 290, 22, "#1c6bd5", 14, 507),
		makeRect("qd-q2-c", 482, 145, 240, 110, "#2f7ae5", "#ffffff", 508, "qd-q2-ct"),
		makeBoundText("qd-q2-ct", "qd-q2-c", "- Realtime room sync\n- External guest co-edit\n- Granular RBAC roles", 494, 166, 216, 68, "#1f2329", 14, 509),

		makeRect("qd-q3", 120, 312, 320, 190, "#f5a524", "#fff7e6", 510, ""),
		makeFreeText("qd-q3-h", "Fill-ins (Low Impact / Low Effort)", 136, 324, 280, 22, "#a05e00", 14, 511),
		makeRect("qd-q3-c", 150, 366, 240, 96, "#f5a524", "#ffffff", 512, "qd-q3-ct"),
		makeBoundText("qd-q3-ct", "qd-q3-c", "- Custom space colors\n- Keyboard hints", 162, 392, 216, 44, "#1f2329", 14, 513),

		makeRect("qd-q4", 452, 312, 320, 190, "#94a3b8", "#f4f5f7", 514, ""),
		makeFreeText("qd-q4-h", "Defer / Reconsider", 468, 324, 260, 22, "#646a73", 14, 515),
		makeRect("qd-q4-c", 482, 366, 240, 96, "#94a3b8", "#ffffff", 516, "qd-q4-ct"),
		makeBoundText("qd-q4-ct", "qd-q4-c", "- Heavy 3D plugins\n- Legacy print drivers", 494, 392, 216, 44, "#646a73", 14, 517),

		// Axis lines
		makeLine("qd-ax-v", 446, 80, 0, 434, "#646a73", 518),
		makeLine("qd-ax-h", 110, 306, 676, 0, "#646a73", 519),
	}
}

func brainstormDemoElements() []map[string]any {
	return []map[string]any{
		makeFreeText("bs-title", "Product Sprint Brainstorm Wall", 100, 36, 380, 36, "#1f2329", 24, 201),

		makeRect("bs-n1", 100, 116, 210, 142, "#e6a23c", "#fff7d6", 202, "bs-n1-t"),
		makeBoundText("bs-n1-t", "bs-n1", "User Pain Points\n- Cross-team alignment\n- Visual specs drift", 115, 146, 180, 80, "#7c4a03", 15, 203),

		makeRect("bs-n2", 345, 116, 210, 142, "#5e9e48", "#e8f8e5", 204, "bs-n2-t"),
		makeBoundText("bs-n2-t", "bs-n2", "Core Opportunities\n- Real-time cursors\n- One-click snapshots", 360, 146, 180, 80, "#276214", 15, 205),

		makeRect("bs-n3", 590, 116, 210, 142, "#2f7ae5", "#e7f1ff", 206, "bs-n3-t"),
		makeBoundText("bs-n3-t", "bs-n3", "Quick Wins\n- Public share link\n- Iframe embed code", 605, 146, 180, 80, "#1752a6", 15, 207),

		makeRect("bs-n4", 220, 302, 230, 110, "#8a63d2", "#f3edff", 208, "bs-n4-t"),
		makeBoundText("bs-n4-t", "bs-n4", "Next Milestone\nHD PDF & Task Link", 235, 332, 200, 50, "#5b3b96", 15, 209),

		makeRect("bs-n5", 495, 302, 230, 110, "#0ea5e9", "#e0f7ff", 212, "bs-n5-t"),
		makeBoundText("bs-n5-t", "bs-n5", "Action Owners\nAssign via Workspace", 510, 332, 200, 50, "#0369a1", 15, 213),

		makeArrow("bs-a1", 450, 264, -70, 32, "#8f959e", 210),
		makeArrow("bs-a2", 680, 264, -75, 32, "#8f959e", 211),
	}
}

func wireframeDemoElements() []map[string]any {
	return []map[string]any{
		makeFreeText("wf-title", "Web & Mobile UI Wireframe", 80, 28, 360, 34, "#1f2329", 24, 601),

		// Desktop browser shell
		makeRect("wf-desk", 80, 84, 520, 350, "#646a73", "#ffffff", 602, ""),
		makeRect("wf-desk-hd", 80, 84, 520, 44, "#646a73", "#f2f3f5", 603, ""),
		makeFreeText("wf-desk-url", "Desktop Workspace Shell", 104, 98, 220, 20, "#646a73", 14, 604),
		makeRect("wf-desk-nav", 96, 144, 110, 274, "#94a3b8", "#f8fafc", 605, "wf-desk-nav-t"),
		makeBoundText("wf-desk-nav-t", "wf-desk-nav", "Sidebar\nSpaces\nFilters", 104, 240, 94, 72, "#646a73", 13, 606),
		makeRect("wf-desk-c1", 224, 144, 172, 126, "#5e9e48", "#eef8ea", 607, "wf-desk-c1-t"),
		makeBoundText("wf-desk-c1-t", "wf-desk-c1", "Hero KPI / Card", 238, 196, 144, 22, "#347d1a", 14, 608),
		makeRect("wf-desk-c2", 412, 144, 172, 126, "#2f7ae5", "#e8f2ff", 609, "wf-desk-c2-t"),
		makeBoundText("wf-desk-c2-t", "wf-desk-c2", "Activity Panel", 426, 196, 144, 22, "#1c6bd5", 14, 610),
		makeRect("wf-desk-tb", 224, 286, 360, 132, "#94a3b8", "#f8fafc", 611, "wf-desk-tb-t"),
		makeBoundText("wf-desk-tb-t", "wf-desk-tb", "Main Content List / Grid", 244, 340, 320, 24, "#646a73", 14, 612),

		// Mobile phone frame
		makeRect("wf-mob", 648, 84, 210, 350, "#646a73", "#ffffff", 613, ""),
		makeRect("wf-mob-hd", 648, 84, 210, 44, "#646a73", "#f2f3f5", 614, "wf-mob-hd-t"),
		makeBoundText("wf-mob-hd-t", "wf-mob-hd", "Mobile Header", 664, 96, 178, 20, "#646a73", 13, 615),
		makeRect("wf-mob-c1", 666, 144, 174, 92, "#5e9e48", "#eef8ea", 616, "wf-mob-c1-t"),
		makeBoundText("wf-mob-c1-t", "wf-mob-c1", "Card Item 1", 680, 180, 146, 20, "#347d1a", 13, 617),
		makeRect("wf-mob-c2", 666, 250, 174, 92, "#8a63d2", "#f3edff", 618, "wf-mob-c2-t"),
		makeBoundText("wf-mob-c2-t", "wf-mob-c2", "Card Item 2", 680, 286, 146, 20, "#6b4fa8", 13, 619),
		makeRect("wf-mob-cta", 666, 362, 174, 48, "#5e9e48", "#84c56a", 620, "wf-mob-cta-t"),
		makeBoundText("wf-mob-cta-t", "wf-mob-cta", "Primary Action", 680, 376, 146, 20, "#ffffff", 14, 621),
	}
}

func (s *Store) seedDemoData() error {
	var count int
	if err := s.db.QueryRow(`SELECT COUNT(*) FROM boards`).Scan(&count); err != nil {
		return err
	}
	if count > 0 {
		return nil
	}

	now := time.Now().UTC()
	t1 := now.Add(-2 * time.Hour).Format(time.RFC3339)
	t2 := now.Add(-20 * time.Minute).Format(time.RFC3339)

	sp1 := "sp_design_arch"
	sp2 := "sp_product_ideas"

	if _, err := s.db.Exec(`
		INSERT OR IGNORE INTO spaces (id, name, description, color, created_by, created_by_name, created_at, updated_at)
		VALUES
			(?, '架构与技术设计', '系统蓝图、服务拓扑与数据流设计白板', '#5B6EF5', 0, 'System', ?, ?),
			(?, '产品与头脑风暴', '需求研讨、便利贴灵感墙与迭代规划', '#10B981', 0, 'System', ?, ?)
	`, sp1, t1, t1, sp2, t1, t1); err != nil {
		return err
	}

	archElems := BuildTemplateElements("architecture")
	bsElems := BuildTemplateElements("brainstorm")

	b1 := "wb_demo_arch"
	b2 := "wb_demo_brainstorm"

	if _, err := s.db.Exec(`
		INSERT OR IGNORE INTO boards (
			id, space_id, title, description, elements_json, app_state_json, files_json,
			element_count, version, starred, access_mode, editor_ids_json,
			share_enabled, share_token, share_mode, share_password_hash,
			created_by, created_by_name, updated_by, updated_by_name, created_at, updated_at,
			deleted_at, deleted_by, deleted_by_name
		) VALUES
			(?, ?, '实时协同架构蓝图', '展示客户端、实时网关、房间广播中心与持久化快照层的核心拓扑。', ?, '{}', '{}', ?, 1, 1, 'all_edit', '[]', 1, ?, 'view', '', 0, 'System', 0, 'System', ?, ?, '', 0, ''),
			(?, ?, 'Q2 产品需求头脑风暴', '围绕团队可视化协作场景整理痛点、核心机会与近期速赢项。', ?, '{}', '{}', ?, 1, 0, 'all_edit', '[]', 0, ?, 'view', '', 0, 'System', 0, 'System', ?, ?, '', 0, '')
	`,
		b1, sp1, archElems, CountActiveElements(json.RawMessage(archElems)), NewToken(16), t1, t2,
		b2, sp2, bsElems, CountActiveElements(json.RawMessage(bsElems)), NewToken(16), t1, t1,
	); err != nil {
		return err
	}

	_, _ = s.db.Exec(`
		INSERT OR IGNORE INTO snapshots (
			id, board_id, label, is_auto, elements_json, app_state_json, files_json,
			element_count, created_by, created_by_name, created_at
		) VALUES
			('sn_demo_arch_1', ?, '初始示范架构', 0, ?, '{}', '{}', ?, 0, 'System', ?),
			('sn_demo_bs_1', ?, '初版灵感便利贴', 0, ?, '{}', '{}', ?, 0, 'System', ?)
	`,
		b1, archElems, CountActiveElements(json.RawMessage(archElems)), t1,
		b2, bsElems, CountActiveElements(json.RawMessage(bsElems)), t1,
	)

	_, _ = s.db.Exec(`
		INSERT OR IGNORE INTO comments (id, board_id, user_id, user_name, user_avatar, content, created_at)
		VALUES ('cm_demo_1', ?, 0, 'System', '', '欢迎使用无限白板！你可以直接拖动画布元素，体验模板库、权限分级、高清 PDF 导出、历史快照与外部协作链接。', ?)
	`, b1, t2)

	return nil
}
