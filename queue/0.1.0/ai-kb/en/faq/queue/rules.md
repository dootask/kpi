---
id: queue-rules.faq
title: FAQ — Fair Priority Rules, No-Show Recovery, Wait Estimation & Reconnect
type: faq
feature: queue
scope: end-user
locale: en
aliases:
  - how does 3 to 1 priority fairness work
  - how to recover a missed ticket
  - why is wait time paused or unknown
  - does screen reconnect replay old announcements
related_tools: [getQueueLoad, estimateWait, getWindowStats, getDaySummary]
related_pages: [application]
negative:
  - Customer-cancelled tickets cannot be recalled by counters or screens
  - Public links never allow enumerating other tickets or viewing internal remarks
last_verified: "0.1.0"
---

# Core Queue Rules & Recovery FAQ

## Q1: How does 3:1 priority interleaving prevent normal queue starvation?
- **Roles**: Site Admins configure the ratio; Lobby Managers can adjust individual ticket priority with a mandatory audit reason.
- **Rule**: At most **1 priority/VIP ticket** is served per **3 normal tickets** (`priority_ratio_normal = 3`). Whenever normal tickets are waiting, the scheduler enforces the streak budget so normal visitors are never starved. Normal tickets exceeding the long-wait threshold (default 30 min) are automatically promoted.
- **Example**: If a priority ticket was just served within the last 3 calls and normal ticket `A012` is waiting, the next call strictly picks `A012`.

## Q2: How are missed tickets recovered? Can a cancelled ticket be recalled?
- **Missed tickets**: Within the site's no-show grace window (default 15 minutes), clerks can **Recall** (when their counter is idle) or **Requeue** (returning the ticket to `waiting`). After the grace window, the ticket expires.
- **Cancelled tickets**: Once a customer cancels from their mobile pass (or desk cancels), status becomes terminal `cancelled`. Any recall or requeue attempt is rejected with `409 Conflict`.

## Q3: How is wait time estimated? When does it show Paused or Unknown?
- **Normal estimate**: Median service duration of the last **20 completed tickets** in the same queue multiplied by `(ahead_count + 1) / open_windows`, formatted as a min-max minute interval.
- **All windows paused**: When 0 counters bound to the queue are open (all paused or closed), estimation halts immediately (`estimate_status: paused`) and displays a clear paused notice.
- **Insufficient samples**: Fewer than 3 completed samples returns `estimate_status: unknown` rather than fabricating a number.

## Q4: Will a lobby screen replay old announcements after a network drop?
- **No**. Every call event carries a strictly monotonic sequence number `seq`. On SSE reconnect via `Last-Event-ID` (or polling fallback via `since_seq`), the server streams only events with `seq > lastSeen` and sends a silent state snapshot. The client also tracks `lastAnnouncedSeq` so previously announced tickets are never replayed.
