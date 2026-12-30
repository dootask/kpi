# DooTask Application Plugins (`dootask/plugins`)

English | [简体中文](./README_zh.md)

Unified monorepo hosting **96** DooTask business & productivity application plugins.

## Structure & Releases

- **Layout**: Each plugin lives under `<slug>/` (92 flat Type-A plugins + 4 Type-B project plugins: `asset-hub`, `kpi`, `mcp`, `memos`).
- **Single Release**: Push a `<slug>/<version>` tag (e.g. `lunch/0.1.0`) to trigger `.github/workflows/release.yml` (multi-arch Docker image + DooTask AppStore publish).
- **Batch Release**: Run the `Release Plugin` workflow via `workflow_dispatch` with a comma/newline-separated list of `<slug>/<version>` targets.

## Plugin Catalog

### Collaboration (14)

| App | Directory | Description |
|---|---|---|
| **Announcements** | [`announcements`](./announcements/) | Send scheduled notices by department—see who has read them at a glance and nudge the rest in one click. |
| **Bookmarks** | [`bookmarks`](./bookmarks/) | Unified team bookmarks and internal portal with auto metadata preview, department visibility, full-text search |
| **Brand Asset Library DAM** | [`brand`](./brand/) | Brand Digital Asset Management (DAM) workspace: unified management of brand logos, VI guidelines, product phot |
| **Product Catalog PIM** | [`catalog`](./catalog/) | Product Information Management (PIM) workspace: structured SPU/SKU catalog with attribute schemas, variant mat |
| **Content Cal** | [`content-cal`](./content-cal/) | Full-lifecycle content calendar, multi-channel publishing schedule, review workflow, asset management, perform |
| **Events** | [`events`](./events/) | All-in-one event registration, auto-waitlist queue, electronic QR tickets, and on-site check-in desk for team  |
| **Team Feeds** | [`feeds`](./feeds/) | Team industry intelligence & feed radar: RSS/Atom/JSON Feed subscriptions with OPML import/export, strict SSRF |
| **Forms** | [`forms`](./forms/) | Build branching forms fast, share via QR, watch live stats, and turn replies into workspace tasks. |
| **Polls** | [`polls`](./polls/) | Schedule meetings with multi-date availability matrices and run single, multiple, or Borda ranked polls with o |
| **Creative Proofing** | [`proof`](./proof/) | Creative proofing workspace for images, PDFs, and videos: chunked resumable uploads with naming-based version  |
| **Sample Management** | [`samples`](./samples/) | End-to-end sample lifecycle workbench connecting sampling requests, immutable technical spec revisions, build  |
| **Tables** | [`tables`](./tables/) | Turn spreadsheets into live team tables—switch grid or kanban, run formulas, and sync to Excel. |
| **Toolbox** | [`toolbox`](./toolbox/) | 28 offline-first office, image, developer, encoding, design, and network utilities with composable pipelines,  |
| **Whiteboard** | [`whiteboard`](./whiteboard/) | Infinite collaborative canvas for hand-drawn diagrams, sticky notes, architecture sketches, version snapshots, |

### Projects & R&D (12)

| App | Directory | Description |
|---|---|---|
| **API Lab** | [`api-lab`](./api-lab/) | Team API collaboration, controlled browser-direct & admin-whitelisted debugging, zero-persistence personal cre |
| **Cross-Project BI Insights** | [`bi-insights`](./bi-insights/) | Pull live project progress, catch delays and overloaded teammates fast, and post weekly digests to chat. |
| **Customer Success** | [`cs`](./cs/) | Post-sale customer success, adoption milestones, versioned health scoring with coverage/freshness transparency |
| **Error Tracking** | [`errors`](./errors/) | Lightweight self-hosted error tracking workspace with strict pre-storage redaction, stable stack-frame fingerp |
| **Feature Flags** | [`flags`](./flags/) | Multi-environment feature flag management with deterministic SHA-256 percentage rollouts, attribute segments,  |
| **Project Gantt & Resource Scheduling** | [`gantt`](./gantt/) | Drag live project tasks to reschedule, spot critical paths and overload, and share read-only links. |
| **Localization** | [`l10n`](./l10n/) | Lossless multi-format software localization workspace with JSON/YAML/PO/XLIFF round-trip preservation, placeho |
| **Permit to Work** | [`permits`](./permits/) | High-risk work permit management workspace covering hot work, working at height, confined space, temporary ele |
| **Safety Incident** | [`safety`](./safety/) | Field safety incident management workspace covering rapid mobile reporting for near-miss, injury, environmenta |
| **Site Log** | [`site-log`](./site-log/) | Auditable daily construction site log workspace for project managers, site engineers, supervisors, and labor c |
| **Test Hub & QA** | [`test-hub`](./test-hub/) | Freeze test plans before release, track pass rates live, and escalate failures into bug tasks. |
| **Timesheet & Workload** | [`timesheet`](./timesheet/) | Start a timer as you work, approve weekly sheets, and spot overloaded teammates or budget overruns early. |

### HR & Training (10)

| App | Directory | Description |
|---|---|---|
| **Academy & Online Exams** | [`academy`](./academy/) | Assign courses, run tab-monitored exams, review missed questions, and issue QR-verified certificates. |
| **Class Scheduling** | [`classes`](./classes/) | Academic scheduling, multi-campus conflict prevention with travel buffers, minute-precision hour packages, att |
| **KPI** | [`kpi`](./kpi/) | Reuse your org directory for KPI reviews—auto-weighted scores, peer input, appeals, and lasting history. |
| **Kudos & Culture** | [`kudos`](./kudos/) | Give teammates public value badges. Monthly giving caps prevent gaming, and earned points buy real perks. |
| **Leave Balance** | [`leave`](./leave/) | Enterprise leave entitlement, accrual policy engine, work calendar & shift calculator, FEFO expiry bucket ledg |
| **Onboarding & Offboarding** | [`onboarding`](./onboarding/) | Split new-hire tasks across HR, IT, and managers, catch probation dates, and verify every exit return. |
| **One-on-One** | [`one-on-one`](./one-on-one/) | Private manager-member 1-on-1 workspace featuring strict two-party privacy isolation, recurring cadence & agen |
| **Payslip** | [`payslip`](./payslip/) | Import and send monthly payslips via DM with watermarks, password lock, and handwritten sign-off. |
| **Recruiting & Hiring** | [`recruiting`](./recruiting/) | Stop digging through emails for resumes—run openings, interviews, scorecards, and hires on one board. |
| **Roster** | [`roster`](./roster/) | Enterprise employee directory synced with organization structure, extended HR profiles, contract expiry alerts |

### Finance & Legal (10)

| App | Directory | Description |
|---|---|---|
| **Cashbook & Blind Count** | [`cashbook`](./cashbook/) | Physical cash register shifts, blind denomination counting, dual-signer handoff, independent variance review,  |
| **Sales Commission** | [`commission`](./commission/) | Precision sales commission workspace featuring progressive vs retroactive cliff tiers, integer-cent basis-poin |
| **Contracts & Billing** | [`contracts`](./contracts/) | Log sales and vendor contracts: track installments and invoices, and get early renewal or overdue alerts. |
| **Expenses & Budgets** | [`expenses`](./expenses/) | Catch duplicate invoices, split tax, flag over-limit claims, offset advances, and run batch payouts. |
| **Food Cost** | [`foodcost`](./foodcost/) | Restaurant food cost and variance workbench connecting net-yield recipes, bounded subrecipe expansion, period  |
| **Insurance Claims** | [`insurance`](./insurance/) | Enterprise insurance policy and claim management workbench covering policy terms, endorsements, incident repor |
| **Procurement** | [`procurement`](./procurement/) | End-to-end procurement workspace covering purchase requests, multi-supplier quote comparison with historical p |
| **Bank Reconciliation** | [`reconcile`](./reconcile/) | Multi-account bank and payment statement reconciliation with CSV/XLSX import, smart matching, claiming, balanc |
| **Subscriptions** | [`subscriptions`](./subscriptions/) | Track recurring domains, SSL certificates, cloud servers, SaaS seats, AI API credits, and rent with monthly/an |
| **Trade Documents** | [`trade-docs`](./trade-docs/) | Export trade documentation workbench for Commercial Invoice, Packing List, Shipping Instruction, and Packing D |

### Admin & Assets (31)

| App | Directory | Description |
|---|---|---|
| **Access Review** | [`access-review`](./access-review/) | Periodic access certification and revocation verification workspace covering permission snapshot ingestion (em |
| **Asset Hub** | [`asset-hub`](./asset-hub/) | Know where every device and supply sits: online loans, overdue pings, low-stock alerts, and audits. |
| **Internal Audit** | [`audit`](./audit/) | End-to-end internal audit workspace covering annual audit planning, conflict-of-interest declarations, frozen  |
| **Bill of Materials** | [`bom`](./bom/) | Engineering and manufacturing Bill of Materials (EBOM/MBOM) workspace covering multi-level product structures, |
| **Calibration Control** | [`calibrate`](./calibrate/) | Metrology and calibration control workspace for gauges, calipers, and measuring instruments covering asset led |
| **Clinic Operations** | [`clinic`](./clinic/) | Outpatient clinic operations workbench: department & provider schedules, concurrent-safe slot booking, anonymo |
| **Proof of Delivery** | [`delivery`](./delivery/) | End-to-end proof of delivery workspace covering route dispatch, CSV order import, driver large-touch single-st |
| **Field Service** | [`fieldservice`](./fieldservice/) | End-to-end field service workbench for installation, inspection, repair, and follow-up work orders: skill-base |
| **Fleet & Vehicle Management** | [`fleet`](./fleet/) | Keep company cars clash-free: log odometer photos on return, track fuel costs, and catch renewals. |
| **Inspect** | [`inspect`](./inspect/) | Tag equipment with QR labels. Staff scan on site for stamped photo checks and instant repair tickets. |
| **Inventory & Warehouse** | [`inventory`](./inventory/) | Keep multi-warehouse stock accurate: block overselling, catch low stock early, and print shelf barcodes. |
| **Legal Case** | [`legalcase`](./legalcase/) | Enterprise legal and litigation case workspace covering intake and conflict-of-interest screening, matter open |
| **Customer Loyalty** | [`loyalty`](./loyalty/) | Enterprise loyalty ledger and benefits workspace covering version-frozen tier and point rules, immutable appen |
| **Team Lunch** | [`lunch`](./lunch/) | Enterprise meal ordering, weekly menu scheduling, atomic portion stock control, integer-cent subsidy ledger, Q |
| **Mailroom** | [`mailroom`](./mailroom/) | Enterprise mailroom and parcel delivery management with batch barcode intake, multi-unit parcel splitting, she |
| **Document Vault** | [`paperless`](./paperless/) | Corporate certificate & archival vault: multi-file/ZIP inbox ingestion, page-level text indexing & local OCR c |
| **Planogram & Store Audit** | [`planogram`](./planogram/) | Retail planogram and store display audit workspace: millimeter-accurate store fixture, shelf, and slot modelin |
| **Quality Management (QMS)** | [`qms`](./qms/) | End-to-end quality nonconformance, containment, 5-Why root cause analysis, CAPA dependency tracking, effective |
| **Queue Desk** | [`queue`](./queue/) | On-site queue & counter calling desk: multi-site business hours and timezone cutoffs, anonymous QR/kiosk/desk  |
| **Item Rental** | [`rental`](./rental/) | Equipment, test-device, prototype, and kit rental workspace featuring half-open interval scheduling with turna |
| **Returns & RMA** | [`returns`](./returns/) | End-to-end reverse fulfillment & RMA workspace with strict server-side quota conservation, multi-parcel wareho |
| **Risk Control** | [`risk`](./risk/) | Continuous enterprise risk management workspace covering risk registry and alias-preserving merge, versioned 5 |
| **Seals & Stamping Ledger** | [`seals`](./seals/) | Track every seal: lock checkouts, flag overdue returns, and require stamped proof before archiving. |
| **Staff Shift** | [`shift`](./shift/) | Frontline staff scheduling workspace for retail stores, contact centers, warehouses, and clinics. Supports sto |
| **Shop Floor** | [`shopfloor`](./shopfloor/) | Production shop floor reporting workspace covering versioned serial process routing, work order release and lo |
| **Standard Operating Procedures** | [`sop`](./sop/) | Executable standard operating procedures workspace covering DAG step authoring and validation, immutable versi |
| **Subcontract Collaboration** | [`subcontract`](./subcontract/) | Subcontract manufacturing collaboration workspace covering RFQ confirmation, versioned watermarked technical d |
| **Technical Submittal** | [`submittal`](./submittal/) | Construction technical submittal workbench for materials, equipment, samples, construction plans, shop drawing |
| **Batch Traceability** | [`trace`](./trace/) | End-to-end lot and serial genealogy workbench covering incoming materials, subcontract conversions, multi-inpu |
| **Visitors** | [`visitors`](./visitors/) | Visitor invitations with QR passes, public self-registration, front-desk check-in, handwritten NDA signing, ar |
| **Warranty Service** | [`warranty`](./warranty/) | End-to-end product warranty service workspace covering version-frozen warranty policies, serial and batch elig |

### Customer Service (8)

| App | Directory | Description |
|---|---|---|
| **Bookings** | [`bookings`](./bookings/) | Share a public link so clients or candidates pick open slots, with conflict checks and fair team routing. |
| **Client Hub** | [`client-hub`](./client-hub/) | Dedicated login-free encrypted client portals for project delivery, milestone sign-off, shared deliverable pac |
| **CRM** | [`crm`](./crm/) | Log client follow-ups, get daily due reminders, and link workspace tasks straight from deal pages. |
| **Helpdesk** | [`helpdesk`](./helpdesk/) | Take self-service tickets, flag SLA risks early, hide internal notes from clients, and escalate to tasks. |
| **Newsletter** | [`newsletter`](./newsletter/) | Compliant newsletter & email subscription workspace: double opt-in with consent generations, quarantined CSV i |
| **Quotes & Statements** | [`quotes`](./quotes/) | Quote or bill from your catalog, compare revision deltas, and let clients e-sign by link. |
| **Roadmap** | [`roadmap`](./roadmap/) | Collect product feedback with voting, review workflows, public roadmap kanban, and versioned changelogs. |
| **Shortlinks** | [`shortlinks`](./shortlinks/) | Create custom short links and dynamic live QR codes with passcode protection, traffic limits, UTM builder, and |

### Knowledge & Docs (4)

| App | Directory | Description |
|---|---|---|
| **E-Sign** | [`esign`](./esign/) | End-to-end electronic signature workbench for PDF contracts, offers, and authorization letters: visual drag-an |
| **Memos** | [`memos`](./memos/) | Open-and-jot timeline notes with auto sign-in, #tag grouping, and per-note visibility controls. |
| **PDF Tools** | [`pdf-tools`](./pdf-tools/) | Privacy-first PDF workbench: local zero-upload page organizing, merge/split, watermarks, handwritten/stamp e-s |
| **Wiki & Help Center** | [`wiki`](./wiki/) | Keep team docs in page trees, roll back edits, and publish public help centers while drafts stay private. |

### AI (1)

| App | Directory | Description |
|---|---|---|
| **MCP Server** | [`mcp`](./mcp/) | Let Claude, Cursor, and other AI tools query your workspace via MCP with a personal token—no local setup. |

### Ops & Security (5)

| App | Directory | Description |
|---|---|---|
| **On-Call & Shift Center** | [`oncall`](./oncall/) | Auto-rotate shift rosters, approve swaps online, and turn handover follow-ups into tasks so nothing slips. |
| **Service Uptime & Status Page** | [`uptime`](./uptime/) | Know the moment a site or service goes down—get chat alerts fast and share a live 90-day status page. |
| **Team Credential & Secret Vault** | [`vault`](./vault/) | Stop sharing passwords in chat: store logins by vault, share 2FA codes, catch expiries, and log every view. |
| **Vulnerability Management** | [`vuln`](./vuln/) | Defensive vulnerability lifecycle workbench: multi-source CSV/JSON/SARIF 2.1.0 scan import & redaction, dedupl |
| **Webhook & DevOps Hub** | [`webhook-hub`](./webhook-hub/) | Funnel GitLab, build, and monitoring alerts into team chats—merge repeat floods and silence overnight noise. |

### Data & Analytics (1)

| App | Directory | Description |
|---|---|---|
| **Product Analytics** | [`analytics`](./analytics/) | Privacy-first product & website conversion analytics workspace with consent-gated anonymous tracking, 30-minut |
