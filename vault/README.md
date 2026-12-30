# Team Credential & Secret Vault

Stop passing shared passwords through chat threads or spreadsheets. Store team logins, server keys, and security certificates in role-based encrypted vaults with built-in shared 2FA codes, rotation reminders, and an audit log on every access.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Team Credential & Secret Vault Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Key Features

- **Role-Based Vault Isolation**: Split credentials into dedicated vaults by department, project, or environment and assign viewer, editor, or admin rights to individuals or whole departments. Unauthorized teammates cannot even see the vault exists.
- **Built-In Shared 2FA Codes**: Save the two-factor secret once, and authorized teammates can generate live 6-digit codes with a 30-second countdown right inside the vault—no more chasing whoever holds the company phone to log into shared brand or cloud accounts.
- **Encrypted at Rest, Never Exposed in Lists or Alerts**: Passwords, service keys, certificates, and sensitive notes stay encrypted on the server. List views show metadata only, secrets decrypt only when explicitly revealed or copied, and bot reminder cards never include plaintext.
- **Expiry & Rotation Warnings**: Set expiry or rotation dates with lead-time reminders (14 days by default). Vault admins get bot alerts and an updated app badge before secrets expire, with one-click creation of a rotation task.
- **Password Generator & Tamper-Evident Audit Log**: Generate strong random passwords during setup or rotation, and inspect a permanent log of every reveal, copy, 2FA code fetch, edit, and permission change whenever you need a security check or smooth handover.

## Ideal For

- Engineering & Ops: isolate production server logins, cloud keys, and certificates by environment with timely rotation
- Marketing & Social: share brand, ad, and social accounts where authorized teammates grab 2FA codes on their own
- Admin, Finance & Procurement: keep vendor portals, domains, and software subscriptions tidy and easy to hand over

## Quick Start

1. Open **Team Credential & Secret Vault** from the left **Apps** menu, switch to **Vaults & Settings**, create your vaults, and assign member or department access.
2. Add logins, notes, optional 2FA secrets, and expiry dates under **Credentials**.
3. Authorized teammates can search, copy passwords, or fetch live 2FA codes anytime, while admins review every access in **Audit Logs**.

<!-- github-only-start -->
---

## About DooTask

This plugin is built for **[DooTask](https://github.com/kuaifan/dootask)**, an open-source project collaboration and team messaging platform. Install it with one click from the DooTask App Store.

- Main Repository: [https://github.com/kuaifan/dootask](https://github.com/kuaifan/dootask)
- Website: [https://www.dootask.com](https://www.dootask.com)
<!-- github-only-end -->
