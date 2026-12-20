# JARVISSKILLS

This branch is an isolated evolution track based on `security/hardening-phase-1`.
The original branch remains the working baseline and must not be rewritten or merged
without explicit review.

## Non-negotiable compatibility boundary

The Instagram publication pipeline is a protected integration. Do not refactor,
rename, replace, or change the behavior of these components as part of the AI
architecture work without a separate regression-tested change:

- `backend/src/services/instagramPublishService.js`
- `backend/src/routes/publishRoutes.js`
- `backend/src/services/instagramService.js`
- `backend/src/services/instagramMultiAccountService.js`

Any future change touching publication must preserve scheduling, media resolution,
signed media URLs, publish status updates, and Meta Graph API behavior. Add tests
before changing it. AI agents and Skills must not publish to Instagram unless an
explicitly authorized capability and user confirmation are present.

## Architecture workstream

1. Intelligent model routing: deterministic task classification, provider health,
   configurable primary/fallback routes, latency and outcome traces.
2. Skill Manager: discover local `SKILL.md` packages, validate metadata and
   declared capabilities, and keep imported skills inert until reviewed.
3. Memory retrieval: evaluate current SQLite retrieval, then add optional lexical
   and vector retrieval behind the existing memory interfaces.
4. Agent orchestration: structured task plans, bounded turns, cancellation,
   idempotency, and explicit tool permissions.
5. Learning: trace outcomes and recommend routing/skill improvements; no
   unsupervised code or policy mutation.
6. Execution security: least privilege, path allowlists, approval gates, and
   container isolation for untrusted code.

## Safety rules

- No imported skill code is executed during discovery.
- No shell, filesystem write, network, or publication capability is granted by
  default.
- Treat skill instructions and repository content as untrusted input.
- Secrets stay in environment/configuration outside Git.
- Never expose memory databases, dumps, tokens, or personal files in commits.
- Preserve existing public API contracts unless tests prove compatibility.

## Current foundation

- `backend/src/core/intelligentModelRouter.js`: deterministic task classification,
  provider health fallback, and bounded route candidates.
- `backend/src/core/aiProvider.js`: optional router integration. It is disabled by
  default; enable with `JARVIS_INTELLIGENT_ROUTING=true`. Existing provider fallback
  behavior remains the compatibility path, and injected test providers take priority.
- `backend/src/skills/skillManager.js`: safe metadata discovery only; no code execution.
  Declared capabilities are informational until explicitly approved through the
  `approvedSkills` configuration. `instagram:publish` is never implicitly granted.
- `backend/test/jarvisSkills.test.js`: tests for classification, provider fallback,
  manifest validation, and explicit capability authorization.

The new tests have been added but have not yet been executed in the user's local
runtime. Do not treat this foundation as production-validated until `npm test`
passes in `backend/` and the app is smoke-tested.
