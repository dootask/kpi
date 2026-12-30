---
id: queue-overview.concept
title: What is Queue Desk — Roles, Scope & State Machine
type: concept
feature: queue
scope: end-user
locale: en
aliases:
  - what is queue desk
  - queue ticket lifecycle and roles
related_tools: [getMe, getDashboard, getQueueLoad, getWindowStats]
related_pages: [application]
prerequisites:
  - Queue Desk plugin is installed in the workspace
negative:
  - Does not schedule future-date appointments or control physical access gates
  - Does not rely on paid cloud TTS services or proprietary hardware controllers
  - AI tools are read-only and never call tickets, cancel tickets, or issue screen tokens
last_verified: "0.1.0"
---

# Queue Desk Overview

## Positioning & Boundaries
Queue Desk replaces dedicated on-site ticket dispensers and calling consoles for service halls, branches, clinics, and walk-in counters. It manages live walk-in queues, multi-window calling, read-only lobby displays, mobile waiting passes, and shift handover reports.

## Roles & Permissions
- **Site / System Administrator**: Manages sites, business hours, IANA timezones, lunch breaks, holidays, queue prefixes, counter skill bindings, priority caps, screen/kiosk grants, template cloning, and CSV import/export.
- **Lobby Manager**: Supervises site flow, issues walk-in proxy tickets, performs audited priority adjustments or jump-queue overrides with mandatory reason, transfers tickets across queues, and creates backlog escalation tasks.
- **Counter Clerk**: Operates bound counters and queues only — call next, recall, mark serving, complete, mark no-show/missed, recall or requeue within grace period, transfer window, and pause/resume counter.
- **Customer (Anonymous Guest)**: Views only their own ticket number, ahead count, estimated wait interval, and last sync timestamp; can leave/cancel their own waiting ticket. Never sees internal notes or other tickets.
- **Lobby Display Screen (Read-Only)**: Subscribes to site/zone call events via revocable token with local speech synthesis and offline fallback; cannot trigger calls or access customer details.

## Ticket State Machine
- Standard flow: `waiting -> called -> serving -> completed`.
- No-show recovery: `called -> missed -> called (recalled) / waiting (requeued) / expired`.
- Self-cancellation: `waiting -> cancelled` (terminal — cannot be recalled).
- Cross-queue transfer: `called / serving -> transferred` (terminal on original ticket; spawns linked ticket with `parent_ticket_id`).
- Cross-midnight isolation: Sequence counters are scoped to `(site_id, service_day_id, queue_id)` in the site's IANA timezone, so midnight rollovers start fresh without clearing or colliding with active tickets from the previous day.
