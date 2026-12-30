package scheduler

import (
	"context"
	"log"
	"time"

	"github.com/robfig/cron/v3"

	"github.com/dootask/asset-hub/internal/config"
	"github.com/dootask/asset-hub/internal/repo"
	"github.com/dootask/asset-hub/internal/service"
)

type Scheduler struct {
	cron *cron.Cron
}

func Start(cfg *config.Config, store *repo.Store, botSvc *service.NotifyBotService) *Scheduler {
	if cfg.CronDisabled {
		log.Printf("[asset-hub] built-in scheduler disabled via ASSET_HUB_CRON_DISABLE")
		return &Scheduler{}
	}
	c := cron.New()
	_, err := c.AddFunc(cfg.CronSchedule, func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		res, err := service.SendBorrowOverdueNotifications(ctx, store, botSvc, "", "")
		if err != nil {
			log.Printf("[asset-hub] scheduled overdue borrow check failed: %v", err)
			return
		}
		if res.Total > 0 {
			log.Printf("[asset-hub] scheduled overdue borrow check: total=%d sent=%d skipped=%d errors=%d",
				res.Total, res.Sent, len(res.Skipped), len(res.Errors))
		}
	})
	if err != nil {
		log.Printf("[asset-hub] invalid ASSET_HUB_CRON_SCHEDULE %q, falling back to 0 * * * *: %v", cfg.CronSchedule, err)
		_, _ = c.AddFunc("0 * * * *", func() {
			ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
			defer cancel()
			_, _ = service.SendBorrowOverdueNotifications(ctx, store, botSvc, "", "")
		})
	} else {
		log.Printf("[asset-hub] built-in scheduler configured: %s", cfg.CronSchedule)
	}
	c.Start()
	return &Scheduler{cron: c}
}

func (s *Scheduler) Stop() {
	if s != nil && s.cron != nil {
		ctx := s.cron.Stop()
		<-ctx.Done()
	}
}
