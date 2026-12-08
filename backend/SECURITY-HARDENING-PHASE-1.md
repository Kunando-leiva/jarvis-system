# Security hardening: phase 1

This branch removes several unsafe defaults from the backend. It is not a complete security release.

## Required environment variables

Configure these in the backend runtime (never commit their values):

- `INSTAGRAM_ACCESS_TOKEN`: the existing Meta access token configured in the runtime (rotation intentionally deferred).
- `INSTAGRAM_BUSINESS_ID`: the Instagram professional account ID.
- `VAULT_PATH`: absolute path to the Obsidian vault directory.
- `MEDIA_BASE_URL`: public HTTPS base URL used by Meta to fetch local media.
- `MEDIA_SIGNING_SECRET`: long random secret used to sign short-lived media URLs.
- `META_APP_SECRET`: the existing Meta App Secret, used only to validate `X-Hub-Signature-256` on Instagram webhook POST requests. Do not confuse it with the verify token or access token.
- `META_GRAPH_API_VERSION`: optional Graph API version; defaults to `v18.0`.

Existing external service credentials are intentionally left unchanged for this development phase. The old embedded value was removed from the current source, but may remain in earlier Git history. Rotation and history cleanup are deferred until the user schedules that maintenance.

## Changes in this phase

- Removed the hard-coded Instagram access token, account ID, vault path and tunnel URL.
- Added startup-time validation for Instagram credentials before a publish operation.
- Replaced shell-based FFmpeg execution with `execFileSync` and an argument array.
- Fixed optional Reel cover parameters to use the existing URL-encoded parameter object.
- Restricted the manual publish endpoint's Markdown file path to the scheduled-content directory.
- Replaced hard-coded Windows vault paths in post creation with `VAULT_PATH`.
- Made service initialization idempotent across the app module and server entry point.
- Made execution failures propagate instead of being hidden by an AI-generated fallback.
- Changed KILL's placeholder executor to report `not_executed`, not `completed`.

## Phase 2: administrative access control

- Added `JARVIS_ADMIN_PASSWORD` as a separate administrator credential. It does not replace or modify Instagram, Meta, n8n, WhatsApp, or AI-provider credentials.
- Added an in-memory, 12-hour administrator session issued through an `HttpOnly`, `SameSite=Strict` cookie. The password itself is never stored in browser storage.
- Protected internal REST routes, internal HTML pages, and the primary Socket.IO namespace. Media URLs remain reachable by Meta but require a short-lived HMAC signature and are constrained to the configured media folders.
- Kept only the Instagram webhook callbacks outside administrator-session middleware because Meta must reach them. Both POST callbacks now require a valid HMAC SHA-256 `X-Hub-Signature-256` header computed with `META_APP_SECRET`; the original JSON request bytes are preserved before parsing. Missing configuration fails closed with HTTP 503.
- Cognitive-memory ownership now uses the authenticated server identity instead of a client-supplied `userId`.
- Existing memories stored under earlier browser-generated `userId` values are not migrated automatically; they remain in the database and need a reviewed migration to the new `admin` identity before expecting the old cognitive-memory history to appear.
- The command center authenticates before initializing and connects Socket.IO to the same origin instead of hard-coded `localhost`.
- Self-healing now uses a proposal/approval flow: SHA-256 digest, five-minute expiry, one-time token bound to the originating socket, code-size/syntax checks, sensitive-pattern rejection, mandatory atomic backup, atomic replacement, and explicit rollback confirmation.
- The Puente de Mando now uses the authenticated same-origin Socket.IO connection instead of a hard-coded localhost URL.
- The self-healing panel loads the current file into an editor and shows the complete proposed patch (up to the 256 KB server limit) before enabling explicit approval; no truncated preview can be approved.
- Agent requests validate message/context sizes; execution history is capped at 500 entries. Registry socket listeners are registered once per server rather than once per connection.
- Execution plans that name an unknown tool now fail explicitly instead of receiving a generated AI response that could be mistaken for a successful tool execution.

## Important remaining work

- Configure `JARVIS_ADMIN_PASSWORD` in the backend runtime before using the protected dashboard. If it is missing, login fails closed with HTTP 503.
- Sessions are process-local and are invalidated by a server restart. This is suitable for the current single-instance development setup, not a multi-instance production deployment.
- The legacy GET verification token remains unchanged in source for compatibility and must be moved to runtime configuration in a coordinated change. The Instagram webhook POST callbacks now enforce Meta signatures; set `META_APP_SECRET` before expecting them to process events.
- Configure `MEDIA_SIGNING_SECRET` in the backend runtime; without it, local media publishing fails closed.
- A GitHub Actions workflow runs isolated auth, media-signature, Meta-webhook-signature, one-time patch-approval and self-healing validation tests on Node.js 22.
- Test signed media downloads with Meta, FFmpeg escaping, and add broader automated integration tests.
- Review other standalone frontend entry points and all external callbacks before public deployment.

## Validation

No live Instagram publication, n8n workflow, WhatsApp session, server startup, or production deployment is performed by this patch. Run the backend test suite and integration tests in an isolated environment before merging.
