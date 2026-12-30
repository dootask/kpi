## Added

- Initial release of Team Credential & Secret Vault (`vault`) v0.1.0.
- Multi-vault RBAC isolation by DooTask users and departments (`viewer` / `editor` / `admin`).
- 5 credential types (Web/SaaS Login, API Key/Token, Server/Database, SSL Certificate/Key, Secure Note) with built-in strong password generator.
- Shared RFC 6238 TOTP 2FA authenticator with 30-second countdown ring and one-click copy.
- Server-side AES-256-GCM encryption at rest, zero-plaintext list APIs, on-demand audited reveal/TOTP endpoints, and immutable audit logs.
- Scheduled credential expiry/rotation alerts via DooTask bot with `.open-micro-app` jump links, one-click `addTask` rotation task creation, and menu badge count sync.
