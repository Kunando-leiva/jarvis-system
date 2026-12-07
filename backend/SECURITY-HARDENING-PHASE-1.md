# Security hardening: phase 1

This branch removes several unsafe defaults from the backend. It is not a complete security release.

## Required environment variables

Configure these in the backend runtime (never commit their values):

- `INSTAGRAM_ACCESS_TOKEN`: a newly generated Meta access token.
- `INSTAGRAM_BUSINESS_ID`: the Instagram professional account ID.
- `VAULT_PATH`: absolute path to the Obsidian vault directory.
- `PUBLIC_MEDIA_BASE_URL`: public HTTPS base URL used by Meta to fetch local media.
- `META_GRAPH_API_VERSION`: optional Graph API version; defaults to `v18.0`.

The previously embedded Instagram token must be revoked/rotated in Meta. Removing it from the current source does not erase it from earlier Git history. Do not reuse it.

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

## Important remaining work

- Authentication/authorization for REST routes and Socket.IO is not implemented in this phase.
- Webhook signature verification remains required.
- The public media endpoint still needs a complete path and access policy review.
- Memory ownership must be derived from authenticated identity, not client-supplied `userId`.
- The exposed token must be revoked in Meta and removed from Git history using a coordinated history rewrite if desired.
- Frontend integration for authenticated administrative actions remains to be implemented.

## Validation

No live Instagram publication, n8n workflow, WhatsApp session, server startup, or production deployment is performed by this patch. Run the backend test suite and integration tests in an isolated environment before merging.
