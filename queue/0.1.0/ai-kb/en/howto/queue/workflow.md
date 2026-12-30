---
id: queue-workflow.howto
title: Queue Desk How-To — Site Setup, CSV Import, Calling & Display Screens
type: howto
feature: queue
scope: end-user
locale: en
aliases:
  - how to configure queue sites and counters
  - csv import queues and windows
  - set up lobby display screen and kiosk qr
related_tools: [getQueueLoad, getWindowStats, estimateWait, getDaySummary]
related_pages: [application]
prerequisites:
  - Signed in as Site Administrator, Lobby Manager, or Counter Clerk
last_verified: "0.1.0"
---

# Queue Desk Workflow Guide

## 1. Configure Sites & Clone Templates
1. Open the **Sites & Screens** tab and click **New Site** or **Clone Template**.
2. Configure the site name, linked department, IANA timezone (e.g., `Asia/Shanghai`), business hours, lunch break, stop-issue cutoff, and default priority ratio (`3:1` by default).
3. Remote anonymous ticketing is disabled by default and can be toggled per site.

## 2. Bulk CSV Import for Queues & Counters
Open **CSV Import** under **Sites & Screens** (UTF-8 BOM supported; spreadsheet formulas are never executed):
- Queue row: `queue,Q-GEN,General Inquiry,A,17:30,120,true`
- Window row: `window,W01,Counter 1,East Hall,A|B`

Preview shows inserted, updated, duplicate, and invalid rows before commit.

## 3. Counter Workbench Operations
1. Switch to **Window Desk**, choose your site and active counter.
2. Click **Call Next** (or press `N` while the workbench is focused) to atomically claim the next eligible ticket.
3. Click **Start Serving** (`S`) when the customer arrives, **Complete** (`C`) when finished, **Recall** (`R`), or **Mark Missed** (`M`).
4. Use **Escalate Backlog** to open a prefilled task dialog referencing the counter, backlog count, and timestamp.

## 4. Kiosk, Mobile Ticket & Display Screen Sharing
Issue revocable grants from **Sites & Screens**:
- **Kiosk / Wall QR**: `/apps/queue/kiosk/{token}` (supports 58mm/80mm receipt printing).
- **Lobby Display Screen**: `/apps/queue/screen/{token}` (click **Enable Audio** once to unlock local SpeechSynthesis + chime).
- **Customer Mobile Pass**: `/apps/queue/ticket/{ticketToken}` generated automatically upon ticketing.
All external views support `?embed=1&hideHeader=1&theme=light|dark&lang=zh|en`.
