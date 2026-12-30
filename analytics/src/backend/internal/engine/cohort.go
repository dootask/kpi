package engine

import (
	"time"

	"github.com/dootask/analytics/internal/model"
)

// ComputeCohorts calculates first-visit Day 0..7 retention strictly on consented persistent visitors.
// Hard rules:
// 1. Only events with Consent == true && VisitorID != "" && !LateIsolated participate.
// 2. Historical daily rollups NEVER participate.
// 3. When a site has no persistent consented visitors (e.g., anonymous_pv only), retention is explicitly
//    marked unavailable with coverage disclosure.
// 4. Every matrix cell explicitly distinguishes 4 states:
//    - "empty": cohort has 0 first-visit visitors
//    - "unobserved": target date (cohortDay + offset) > referenceDate (observation window not yet reached)
//    - "suppressed": k-anonymity (< 10) protection hides small cohorts/cells
//    - "value": valid numeric percentage (including explicit 0.0%)
func ComputeCohorts(
	site model.Site,
	allConsentedEvents []model.EventRecord,
	anonPageviews int,
	dateFrom string,
	dateTo string,
	referenceDate string,
	suppressSmallSamples bool,
) model.CohortResult {
	res := model.CohortResult{
		SiteID:              site.ID,
		SiteName:            site.Name,
		ConsentMode:         site.ConsentMode,
		DateFrom:            dateFrom,
		DateTo:              dateTo,
		ReferenceDate:       referenceDate,
		ExcludesHistorical:  true,
		KAnonymityApplied:   suppressSmallSamples,
		SuppressedThreshold: KAnonymityMinSessions,
		AnonPageviews:       anonPageviews,
		Rows:                make([]model.CohortRow, 0),
	}

	firstDayByVisitor := make(map[string]string)
	activeDaysByVisitor := make(map[string]map[string]bool)
	consentedEventCount := 0

	for _, ev := range allConsentedEvents {
		if !ev.Consent || ev.VisitorID == "" || ev.LateIsolated || ev.OccurredDay == "" {
			continue
		}
		consentedEventCount++
		if prev, ok := firstDayByVisitor[ev.VisitorID]; !ok || ev.OccurredDay < prev {
			firstDayByVisitor[ev.VisitorID] = ev.OccurredDay
		}
		days, ok := activeDaysByVisitor[ev.VisitorID]
		if !ok {
			days = make(map[string]bool)
			activeDaysByVisitor[ev.VisitorID] = days
		}
		days[ev.OccurredDay] = true
	}

	res.ConsentedVisitors = len(firstDayByVisitor)
	totalActivity := consentedEventCount + anonPageviews
	if totalActivity > 0 {
		cov := round1(float64(consentedEventCount) * 100.0 / float64(totalActivity))
		res.ConsentCoveragePct = &cov
	}

	if len(firstDayByVisitor) == 0 {
		res.RetentionAvailable = false
		if site.ConsentMode == "anonymous_pv" {
			res.UnavailableReason = "anonymous_pv_no_persistent_id"
		} else {
			res.UnavailableReason = "no_consented_visitors"
		}
		return res
	}
	res.RetentionAvailable = true

	// Group visitors by their true first-visit day
	cohortVisitors := make(map[string][]string)
	for vid, firstDay := range firstDayByVisitor {
		cohortVisitors[firstDay] = append(cohortVisitors[firstDay], vid)
	}

	startT, err1 := time.Parse("2006-01-02", dateFrom)
	endT, err2 := time.Parse("2006-01-02", dateTo)
	if err1 != nil || err2 != nil || endT.Before(startT) {
		return res
	}

	var d1Sum, d7Sum float64
	var d1Count, d7Count int

	for cur := startT; !cur.After(endT); cur = cur.AddDate(0, 0, 1) {
		dayStr := cur.Format("2006-01-02")
		vids := cohortVisitors[dayStr]
		size := len(vids)

		rowSuppressed := suppressSmallSamples && size > 0 && size < KAnonymityMinSessions
		row := model.CohortRow{
			CohortDay:  dayStr,
			Suppressed: rowSuppressed,
			Empty:      size == 0,
			Cells:      make([]model.CohortCell, 0, 8),
		}
		if !rowSuppressed {
			sz := size
			row.CohortSize = &sz
		}

		for offset := 0; offset <= 7; offset++ {
			targetDate := cur.AddDate(0, 0, offset).Format("2006-01-02")
			cell := model.CohortCell{
				DayOffset:  offset,
				TargetDate: targetDate,
			}

			if size == 0 {
				cell.State = "empty"
				row.Cells = append(row.Cells, cell)
				continue
			}
			if referenceDate != "" && targetDate > referenceDate {
				cell.State = "unobserved"
				row.Cells = append(row.Cells, cell)
				continue
			}

			retained := 0
			for _, vid := range vids {
				if activeDaysByVisitor[vid][targetDate] {
					retained++
				}
			}

			if rowSuppressed || (suppressSmallSamples && retained > 0 && retained < KAnonymityMinSessions) {
				cell.State = "suppressed"
				row.Cells = append(row.Cells, cell)
				continue
			}

			rate := round1(float64(retained) * 100.0 / float64(size))
			rVal := retained
			cell.State = "value"
			cell.Retained = &rVal
			cell.Rate = &rate
			row.Cells = append(row.Cells, cell)

			if offset == 1 {
				d1Sum += rate
				d1Count++
			} else if offset == 7 {
				d7Sum += rate
				d7Count++
			}
		}

		res.Rows = append(res.Rows, row)
	}

	res.Day1ObservedCohorts = d1Count
	res.Day7ObservedCohorts = d7Count
	if d1Count > 0 {
		avg := round1(d1Sum / float64(d1Count))
		res.Day1AvgRate = &avg
	}
	if d7Count > 0 {
		avg := round1(d7Sum / float64(d7Count))
		res.Day7AvgRate = &avg
	}

	return res
}
