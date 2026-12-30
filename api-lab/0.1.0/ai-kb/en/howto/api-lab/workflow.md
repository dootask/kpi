---
id: api-lab.workflow.howto.en
title: Importing OpenAPI/Postman, Saving Redacted Examples & Static Mocks
type: howto
feature: api-lab
scope: end-user
locale: en
aliases:
  - How to import an OpenAPI or Postman collection
  - How to publish a static Mock route from an example
  - How to save a redacted response example
related_tools: [listCollections, compareSpec, listMockCoverage]
related_pages: [application]
prerequisites:
  - API Lab is open in the workspace
negative:
  - Remote $ref links in OpenAPI files are strictly rejected to prevent SSRF
  - Postman pre-request and test scripts are never executed
  - Static Mock routes only serve fixed safe payloads and never replay live traffic
last_verified: v1.11.0
---

# Importing OpenAPI/Postman, Saving Redacted Examples & Static Mocks

## 1. Import OpenAPI 3.0/3.1 or Postman v2.1
1. Open the **Collections** tab and click **Import Spec**.
2. Choose `OpenAPI 3.0/3.1 (JSON/YAML)` or `Postman Collection v2.1`, then paste or upload the document.
3. Click **Preview Diff** to inspect creations, `method + path` updates, skipped Postman scripts, and unsupported OpenAPI 3.1 constructs preserved as raw metadata.
4. Confirm to apply the import into the selected collection with automatic secret scrubbing.

## 2. Run Requests & Save Redacted Examples
1. Verify the active environment indicator in the top bar (production displays a clear warning and requires confirmation before write methods).
2. Enter personal credentials into the in-memory secret input for that environment if required.
3. Click **Send**, or **Cancel** via `AbortController` (cancelled writes are never auto-retried).
4. Click **Save as Example** to open the redaction preview drawer, confirm stripped sensitive fields, and save to the shared collection.

## 3. Publish Isolated Static Mock Routes
1. From a saved example or the **Mock** tab, click **Create Mock** under a namespace such as `/mock/order-demo/orders/summary`.
2. Review conflict pre-check results: exact static paths strictly take priority over parameterized templates (`/orders/summary` beats `/orders/{id}`).
3. Configure named scenarios (`X-Mock-Scenario`), bounded latency (`<= 3000ms`), optional hashed access key, rate limit, and expiration, then activate the route.
