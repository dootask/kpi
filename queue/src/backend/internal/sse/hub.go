package sse

import (
	"sync"

	"github.com/dootask/queue/internal/model"
)

type Subscriber struct {
	SiteID string
	Zone   string
	Ch     chan model.CallEvent
}

type Hub struct {
	mu   sync.RWMutex
	subs map[*Subscriber]struct{}
}

func NewHub() *Hub {
	return &Hub{
		subs: make(map[*Subscriber]struct{}),
	}
}

func (h *Hub) Subscribe(siteID, zone string) (*Subscriber, func()) {
	sub := &Subscriber{
		SiteID: siteID,
		Zone:   zone,
		Ch:     make(chan model.CallEvent, 64),
	}
	h.mu.Lock()
	h.subs[sub] = struct{}{}
	h.mu.Unlock()

	cancel := func() {
		h.mu.Lock()
		if _, ok := h.subs[sub]; ok {
			delete(h.subs, sub)
			close(sub.Ch)
		}
		h.mu.Unlock()
	}
	return sub, cancel
}

func (h *Hub) Publish(ev model.CallEvent) {
	h.mu.RLock()
	defer h.mu.RUnlock()
	for sub := range h.subs {
		if sub.SiteID != ev.SiteID {
			continue
		}
		if sub.Zone != "" && ev.Zone != "" && sub.Zone != ev.Zone {
			continue
		}
		select {
		case sub.Ch <- ev:
		default:
			// Slow consumer: drop oldest buffered or skip (client will catch up via snapshot/Last-Event-ID).
		}
	}
}
