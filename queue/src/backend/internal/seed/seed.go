package seed

import (
	"database/sql"
	"fmt"
	"time"

	"github.com/dootask/queue/internal/model"
	"github.com/dootask/queue/internal/service"
)

func EnsureSeed(sqlDB *sql.DB, svc *service.Service, skip bool) error {
	if skip {
		return nil
	}
	var count int
	if err := sqlDB.QueryRow(`SELECT COUNT(1) FROM sites`).Scan(&count); err != nil {
		return err
	}
	if count > 0 {
		return nil
	}

	sysAdmin := &model.User{
		ID:            1,
		Nickname:      "运营主管",
		IsAdmin:       true,
		IsSystemAdmin: true,
	}

	// 1. Flagship Service Hall
	allowTrue := true
	hq, err := svc.CreateSite(sysAdmin, service.SiteInput{
		Code:                "HALL-HQ",
		Name:                "市中心综合服务大厅",
		Timezone:            "Asia/Shanghai",
		OpenTime:            "09:00",
		CloseTime:           "18:00",
		LunchStart:          "12:00",
		LunchEnd:            "13:30",
		Holidays:            []string{"2027-01-01"},
		AllowRemoteTake:     &allowTrue,
		MaxWaitingTotal:     200,
		PriorityRatioNormal: 3,
		PriorityRatioVIP:    1,
		MaxPriorityPerDay:   50,
		LongWaitBoostMin:    30,
		MissedGraceMin:      15,
		TakeRateLimitPerMin: 30,
		TakeDailyLimit:      1200,
		Status:              "active",
	})
	if err != nil {
		return fmt.Errorf("seed hq site: %w", err)
	}

	prioTrue := true
	activeTrue := true
	qA, err := svc.CreateQueue(sysAdmin, hq.ID, service.QueueInput{
		Code:                 "Q-GEN",
		Name:                 "综合业务受理",
		Prefix:               "A",
		Description:          "常规咨询、资料核验与证照办理",
		StopIssueTime:        "17:30",
		MaxWaiting:           120,
		PriorityEnabled:      &prioTrue,
		PriorityRatioNormal:  3,
		PriorityRatioVIP:     1,
		MaxPriorityDaily:     30,
		AvgServiceSecDefault: 300,
		IsActive:             &activeTrue,
		SortOrder:            1,
	})
	if err != nil {
		return err
	}
	qB, err := svc.CreateQueue(sysAdmin, hq.ID, service.QueueInput{
		Code:                 "Q-CORP",
		Name:                 "企业与账务专窗",
		Prefix:               "B",
		Description:          "对公结算、发票核销与批量业务",
		StopIssueTime:        "17:00",
		MaxWaiting:           80,
		PriorityEnabled:      &prioTrue,
		PriorityRatioNormal:  3,
		PriorityRatioVIP:     1,
		MaxPriorityDaily:     20,
		AvgServiceSecDefault: 420,
		IsActive:             &activeTrue,
		SortOrder:            2,
	})
	if err != nil {
		return err
	}
	qV, err := svc.CreateQueue(sysAdmin, hq.ID, service.QueueInput{
		Code:                 "Q-VIP",
		Name:                 "绿色通道与加急",
		Prefix:               "V",
		Description:          "长者/残障优待及加急件绿色办理",
		StopIssueTime:        "17:30",
		MaxWaiting:           40,
		PriorityEnabled:      &prioTrue,
		PriorityRatioNormal:  2,
		PriorityRatioVIP:     1,
		MaxPriorityDaily:     30,
		AvgServiceSecDefault: 240,
		IsActive:             &activeTrue,
		SortOrder:            3,
	})
	if err != nil {
		return err
	}

	w1, err := svc.CreateWindow(sysAdmin, hq.ID, service.WindowInput{
		Code:          "W01",
		Name:          "1号综合窗",
		Zone:          "大厅东区",
		SkillQueueIDs: []string{qA.ID, qV.ID},
		ClerkUserID:   1,
		ClerkName:     "林晓晨",
		Status:        "open",
	})
	if err != nil {
		return err
	}
	w2, err := svc.CreateWindow(sysAdmin, hq.ID, service.WindowInput{
		Code:          "W02",
		Name:          "2号综合窗",
		Zone:          "大厅东区",
		SkillQueueIDs: []string{qA.ID, qB.ID},
		ClerkName:     "周文博",
		Status:        "open",
	})
	if err != nil {
		return err
	}
	w3, err := svc.CreateWindow(sysAdmin, hq.ID, service.WindowInput{
		Code:          "W03",
		Name:          "3号企服窗",
		Zone:          "大厅西区",
		SkillQueueIDs: []string{qB.ID, qV.ID},
		ClerkName:     "陈思琪",
		Status:        "open",
	})
	if err != nil {
		return err
	}
	w4, err := svc.CreateWindow(sysAdmin, hq.ID, service.WindowInput{
		Code:          "W04",
		Name:          "4号机动窗",
		Zone:          "大厅西区",
		SkillQueueIDs: []string{qA.ID, qB.ID},
		ClerkName:     "吴明远",
		Status:        "paused",
	})
	if err != nil {
		return err
	}
	_, _ = svc.SetWindowStatus(sysAdmin, w4.ID, "paused", "午间交接轮休")

	// Seed realistic completed tickets earlier today (preserving local date of site)
	realNow := time.Now().UTC()
	loc, err := time.LoadLocation(hq.Timezone)
	if err != nil {
		loc = time.UTC
	}
	localNow := realNow.In(loc)
	dayStart := time.Date(localNow.Year(), localNow.Month(), localNow.Day(), 0, 5, 0, 0, loc).UTC()
	baseAgo := realNow.Add(-90 * time.Minute)
	if baseAgo.Before(dayStart) {
		baseAgo = dayStart
	}

	// Helper to simulate realistic ticket lifecycle at past timestamps
	simulateCompleted := func(qID, winID string, offsetMin, waitMin, servMin int, prio, tag string) {
		issuedAt := baseAgo.Add(time.Duration(offsetMin) * time.Minute)
		calledAt := issuedAt.Add(time.Duration(waitMin) * time.Minute)
		servAt := calledAt.Add(30 * time.Second)
		compAt := servAt.Add(time.Duration(servMin) * time.Minute)
		if compAt.After(realNow.Add(-2 * time.Minute)) {
			compAt = realNow.Add(-2 * time.Minute)
			servAt = compAt.Add(-time.Duration(servMin) * time.Minute)
			calledAt = servAt.Add(-30 * time.Second)
			issuedAt = calledAt.Add(-time.Duration(waitMin) * time.Minute)
			if issuedAt.Before(dayStart) {
				issuedAt = dayStart
			}
		}
		svc.SetNowFunc(func() time.Time { return issuedAt })
		res, err := svc.IssueTicket(sysAdmin, service.IssueTicketInput{
			SiteID:      hq.ID,
			QueueID:     qID,
			Source:      "kiosk",
			Priority:    prio,
			CustomerTag: tag,
		})
		if err != nil || res == nil {
			return
		}
		svc.SetNowFunc(func() time.Time { return calledAt })
		t, _, err := svc.CallNext(sysAdmin, winID, qID)
		if err != nil || t == nil {
			return
		}
		svc.SetNowFunc(func() time.Time { return servAt })
		_, _ = svc.StartServing(sysAdmin, winID, t.ID)
		svc.SetNowFunc(func() time.Time { return compAt })
		_, _ = svc.CompleteTicket(sysAdmin, winID, t.ID)
	}

	// 5 completed on Queue A, 4 completed on Queue B, 3 completed on Queue V
	simulateCompleted(qA.ID, w1.ID, 0, 4, 5, "normal", "张女士")
	simulateCompleted(qA.ID, w2.ID, 6, 6, 4, "normal", "李先生")
	simulateCompleted(qA.ID, w1.ID, 14, 5, 6, "normal", "王女士")
	simulateCompleted(qA.ID, w2.ID, 22, 8, 5, "priority", "赵先生")
	simulateCompleted(qA.ID, w1.ID, 31, 4, 4, "normal", "孙女士")

	simulateCompleted(qB.ID, w3.ID, 5, 7, 7, "normal", "星辰贸易")
	simulateCompleted(qB.ID, w3.ID, 18, 9, 6, "normal", "海岳科技")
	simulateCompleted(qB.ID, w2.ID, 29, 6, 8, "normal", "远景物流")
	simulateCompleted(qB.ID, w3.ID, 40, 5, 6, "normal", "明德咨询")

	simulateCompleted(qV.ID, w1.ID, 12, 2, 4, "vip", "长者优待")
	simulateCompleted(qV.ID, w3.ID, 26, 3, 3, "vip", "绿色通道")
	simulateCompleted(qV.ID, w1.ID, 38, 2, 4, "vip", "加急证照")

	// 1 customer-cancelled ticket on A
	svc.SetNowFunc(func() time.Time { return realNow.Add(-25 * time.Minute) })
	if res, err := svc.IssueTicket(sysAdmin, service.IssueTicketInput{
		SiteID: hq.ID, QueueID: qA.ID, Source: "qr", CustomerTag: "临时离队",
	}); err == nil && res != nil {
		svc.SetNowFunc(func() time.Time { return realNow.Add(-21 * time.Minute) })
		_, _ = svc.CancelTicket(nil, res.Ticket.ID, "客户手机端主动取消", "guest")
	}

	// 1 missed ticket on B within grace period (5 min ago)
	svc.SetNowFunc(func() time.Time { return realNow.Add(-15 * time.Minute) })
	if res, err := svc.IssueTicket(sysAdmin, service.IssueTicketInput{
		SiteID: hq.ID, QueueID: qB.ID, Source: "kiosk", CustomerTag: "华盛建材",
	}); err == nil && res != nil {
		svc.SetNowFunc(func() time.Time { return realNow.Add(-7 * time.Minute) })
		if t, _, err := svc.CallNext(sysAdmin, w3.ID, qB.ID); err == nil && t != nil {
			svc.SetNowFunc(func() time.Time { return realNow.Add(-4 * time.Minute) })
			_, _ = svc.MarkMissed(sysAdmin, w3.ID, t.ID, "连呼三次未到窗")
		}
	}

	// Active serving ticket on W01 (A)
	svc.SetNowFunc(func() time.Time { return realNow.Add(-12 * time.Minute) })
	if _, err := svc.IssueTicket(sysAdmin, service.IssueTicketInput{
		SiteID: hq.ID, QueueID: qA.ID, Source: "kiosk", CustomerTag: "周女士",
	}); err == nil {
		svc.SetNowFunc(func() time.Time { return realNow.Add(-5 * time.Minute) })
		if t, _, err := svc.CallNext(sysAdmin, w1.ID, qA.ID); err == nil && t != nil {
			svc.SetNowFunc(func() time.Time { return realNow.Add(-4 * time.Minute) })
			_, _ = svc.StartServing(sysAdmin, w1.ID, t.ID)
		}
	}

	// Active called ticket on W02 (A)
	svc.SetNowFunc(func() time.Time { return realNow.Add(-9 * time.Minute) })
	if _, err := svc.IssueTicket(sysAdmin, service.IssueTicketInput{
		SiteID: hq.ID, QueueID: qA.ID, Source: "qr", CustomerTag: "刘先生",
	}); err == nil {
		svc.SetNowFunc(func() time.Time { return realNow.Add(-1 * time.Minute) })
		_, _, _ = svc.CallNext(sysAdmin, w2.ID, qA.ID)
	}

	// Waiting tickets across A, B, V (W03 is idle and ready to Call Next!)
	waitingSeeds := []struct {
		qID    string
		agoMin int
		source string
		prio   string
		reason string
		tag    string
	}{
		{qA.ID, 8, "kiosk", "normal", "", "郑女士"},
		{qA.ID, 6, "desk", "priority", "携婴优待", "何女士"},
		{qA.ID, 4, "qr", "normal", "", "高先生"},
		{qB.ID, 7, "kiosk", "normal", "", "锦程供应链"},
		{qB.ID, 3, "desk", "normal", "", "润通物业"},
		{qV.ID, 2, "desk", "vip", "高龄长者优先", "陈老先生"},
	}
	for _, ws := range waitingSeeds {
		ts := realNow.Add(-time.Duration(ws.agoMin) * time.Minute)
		svc.SetNowFunc(func() time.Time { return ts })
		_, _ = svc.IssueTicket(sysAdmin, service.IssueTicketInput{
			SiteID:      hq.ID,
			QueueID:     ws.qID,
			Source:      ws.source,
			Priority:    ws.prio,
			Reason:      ws.reason,
			CustomerTag: ws.tag,
		})
	}

	// Restore real clock
	svc.SetNowFunc(nil)

	// Pre-issue live Display Screen & Kiosk grants for immediate preview
	_, _ = svc.CreateScreenGrant(sysAdmin, hq.ID, service.CreateGrantInput{
		GrantType: "screen",
		Name:      "大厅主投屏（全区）",
		Zone:      "",
	})
	_, _ = svc.CreateScreenGrant(sysAdmin, hq.ID, service.CreateGrantInput{
		GrantType: "kiosk",
		Name:      "大厅入口取号终端",
	})

	// 2. Standard Branch Template (allow_remote_take = false by default)
	allowFalse := false
	tpl, err := svc.CreateSite(sysAdmin, service.SiteInput{
		Code:                "TPL-BRANCH",
		Name:                "标准门店排号模板",
		Timezone:            "Asia/Shanghai",
		OpenTime:            "09:00",
		CloseTime:           "17:30",
		LunchStart:          "12:00",
		LunchEnd:            "13:00",
		AllowRemoteTake:     &allowFalse,
		MaxWaitingTotal:     120,
		PriorityRatioNormal: 3,
		PriorityRatioVIP:    1,
		MaxPriorityPerDay:   25,
		LongWaitBoostMin:    25,
		MissedGraceMin:      15,
		TakeRateLimitPerMin: 15,
		TakeDailyLimit:      600,
		IsTemplate:          true,
		Status:              "active",
	})
	if err == nil && tpl != nil {
		tq1, _ := svc.CreateQueue(sysAdmin, tpl.ID, service.QueueInput{
			Code: "Q-STD", Name: "普通业务", Prefix: "A", StopIssueTime: "17:00", MaxWaiting: 80, SortOrder: 1,
		})
		tq2, _ := svc.CreateQueue(sysAdmin, tpl.ID, service.QueueInput{
			Code: "Q-FAST", Name: "快捷专窗", Prefix: "F", StopIssueTime: "17:15", MaxWaiting: 40, SortOrder: 2,
		})
		if tq1 != nil && tq2 != nil {
			_, _ = svc.CreateWindow(sysAdmin, tpl.ID, service.WindowInput{
				Code: "W01", Name: "1号窗", Zone: "主大厅", SkillQueueIDs: []string{tq1.ID, tq2.ID}, Status: "open",
			})
			_, _ = svc.CreateWindow(sysAdmin, tpl.ID, service.WindowInput{
				Code: "W02", Name: "2号窗", Zone: "主大厅", SkillQueueIDs: []string{tq1.ID}, Status: "open",
			})
		}
	}

	return nil
}
