# Integration & Automation Hub

Code updates, build failures, and cloud alerts should not flood your team chats into silence. Bring notifications from across your tools into one clean intake, collapse repeating alert storms, hold non-urgent pings during quiet hours, and send only what matters to team chats or tasks.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Integration & Automation Hub Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Key Features

- **10 Ready-Made Platform Connectors**: Prebuilt templates for GitHub, GitLab, Gitea, Jenkins, Yunxiao, Sentry, Prometheus, Alibaba Cloud, Tencent Cloud, and generic sources—complete with signature secret verification so forged requests are rejected at the door.
- **Alert Storm Deduplication**: Repeated triggers of the same alert within your chosen window collapse automatically instead of firing dozens of identical chat messages. When the window resets, the next delivery carries a clean summary of how many duplicates were suppressed.
- **Quiet Hours with Critical Override**: Schedule overnight windows (such as 23:00–08:00) or daytime maintenance windows to hold low-priority chatter, while letting critical and error alerts break through immediately so real outages are never missed.
- **Route to Chats, Tasks, or External Targets**: Match by event type or field conditions to post formatted bot cards (the bot joins target chats automatically when you save a rule), open follow-up tasks, or forward to external receivers with automatic retries on hiccups.
- **Live Card Preview, Test Simulator & One-Click Replay**: Preview exactly how chat cards will look as you edit a rule, fire a test event before going live, inspect every received/merged/silenced delivery in the log, replay any past event past quiet hours for troubleshooting, or convert a log entry into a follow-up task.

## Ideal For

- Engineering Teams: route commits, merge requests, and build statuses cleanly into each project's chat
- Ops & On-Call: aggregate server, cloud, and error-tracking alerts without alert fatigue or 3 a.m. noise
- Operations & Growth: pull external form, store, or business system events into team channels and create follow-up tasks automatically

## Quick Start

1. Open **Integration & Automation Hub** from the left **Apps** menu, click **New Connector**, and pick a platform template.
2. Copy the generated inbound address and signing secret into your external service's notification settings.
3. Add a routing rule to choose your target group chat, dedup window, and quiet hours, then click **Test Simulator** to verify the live chat card.

<!-- github-only-start -->
---

## About DooTask

This plugin is built for **[DooTask](https://github.com/kuaifan/dootask)**, an open-source project collaboration and team messaging platform. Install it with one click from the DooTask App Store.

- Main Repository: [https://github.com/kuaifan/dootask](https://github.com/kuaifan/dootask)
- Website: [https://www.dootask.com](https://www.dootask.com)
<!-- github-only-end -->
