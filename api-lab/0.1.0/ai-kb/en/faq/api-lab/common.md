---
id: api-lab.common.faq.en
title: Troubleshooting CORS Errors, Import Limits & Mock 410 Responses
type: faq
feature: api-lab
scope: end-user
locale: en
aliases:
  - Why did my request fail with a CORS error
  - Why was my OpenAPI remote $ref rejected
  - Why does a static Mock endpoint return 410 Gone
related_tools: [getDashboard, compareSpec, listMockCoverage]
related_pages: [application]
prerequisites:
  - API Lab is open in the workspace
negative:
  - CORS failures never silently fall back to server proxying
  - Paused or expired Mock routes immediately stop serving examples
last_verified: v1.11.0
---

# Troubleshooting CORS Errors, Import Limits & Mock 410 Responses

## Why does browser-direct mode report a CORS block?
By default, API Lab dispatches requests directly from your browser so credentials stay local and network policies remain respected. If the upstream service does not return matching `Access-Control-Allow-Origin` headers or fails `OPTIONS` preflight, the browser blocks reading the response. API Lab explains the error and stops without silently proxying. Either enable CORS on the target staging/dev service, or ask an administrator to enable **Whitelist Server Forward** for that exact registered base URL in the Environments tab.

## Why was an OpenAPI remote `$ref` rejected?
To prevent SSRF and unintended outbound fetches, only local JSON Pointer references starting with `#/` are resolved. Bundle or dereference external `http://`, `https://`, or file references locally before importing.

## Why were Postman scripts skipped?
API Lab never executes arbitrary JavaScript from imported `prerequest` or `test` blocks. Every skipped script is recorded with item name, hook type, and line count in both preview and import logs.

## Why does a Mock route return `410 Gone`?
Routes in `paused` or `expired` state immediately reject traffic with `410 Gone` to prevent stale contracts from misleading integrations. Check the route status and expiration timestamp in the **Mock** tab to reactivate.
