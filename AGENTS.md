# AGENTS.md — Engineering Standards for Automated Coding Agents

This document defines **repo-wide, tool-agnostic** expectations for automated coding agents contributing to `litellm-connector-copilot`.

> This is the single source of truth for agent behavior. Tool-specific instruction files (e.g. `.github/copilot-instructions.md`) should **reference** this file and avoid duplicating it.

## 1) Non‑negotiables

### Code quality bar
- **TDD first**: write or update the test that proves the behavior before implementing the production change. Follow a red → green → refactor loop whenever the task is more than a trivial text edit.
- **Elegant, clean, readable at a glance**: prefer simple, explicit code over cleverness.
- **KISS by default**: choose the simplest design that satisfies the requirement and is easy to verify.
- **DRY by design**: centralize shared logic, constants, and helpers instead of duplicating behavior across modules.
- **No black boxes**: if something “just works”, document *why* (assumptions, invariants, and failure modes).
- **Reusable by default**: extract pure helpers and shared utilities; avoid copy/paste.
- **Small, composable modules**: keep files focused; avoid monolithic logic. Limit any TypeScript file to no more than **1000 lines of code**. Break/split up larger files into smaller modular files or sub-modules before they exceed this threshold.
- **Logical file placement**: place new code in the most specific folder that owns the responsibility; prefer extending an existing module before creating a parallel one with overlapping behavior.
- **Consistent style**: match existing patterns (TypeScript, ESLint/Prettier).
- **Well documented code**: add clear comments where behavior is non-obvious so the next reader understands expectations, invariants, and failure modes without reverse engineering the logic.

### Architecture principles
- Prefer **small, hierarchical modules** with one clear responsibility each.
- Prefer **pure transformations** (input → output) separated from side effects (I/O, VS Code APIs, HTTP).
- Keep orchestration thin and move shaping/parsing/normalization into dedicated adapters or utilities.
- Avoid duplicate branches of logic when a shared helper, adapter, or base-class method can express the behavior once.
- Push protocol/payload shaping/parsing into **adapters**; keep orchestration layers thin.
- Centralize cross-cutting concerns:
  - logging
  - telemetry
  - model capability logic
  - token budgeting/trimming

## 2) Testing & coverage policy

### TDD workflow
- Start with a failing test or update an existing test to capture the desired behavior before changing implementation code.
- Keep tests small, deterministic, and named after the behavior they protect.
- After the test fails for the expected reason, implement the smallest change that makes it pass.
- Refactor only after the test suite is green, preserving behavior while improving readability and reuse.
- If a task truly cannot be driven by an automated test, document why and add the strongest feasible validation instead.

### Coverage targets (tracked)
- **Statements / Branches / Functions:** strive for **90%+**
- **Lines:** strive for **85%+**

### Minimums (do not regress)
- **Lines:** **85%+** minimum
- **No category should drop by more than 1%** (Statements, Branches, Functions, Lines)

### Test standards
- Tests must be **explanatory**: intent is obvious from the name and structure.
- Tests must be **clean and well documented**: prefer clarity in setup/act/assert.
- Prefer **small, focused unit tests** with deterministic inputs.
- When fixing bugs, add a **regression test** that fails before the fix, then implement the fix.
- Tests must not use or target `any` as an item or constraint.  `any` leads to confusion
  and blackbox type code.

## 3) Repo conventions

### Brave Search MCP recovery
- If a Brave Search MCP response returns an error mentioning `invoke`, wait briefly (1–2 seconds) and retry the same request once so the MCP server has time to start.
- If the retry fails, progressively remove optional data fields from the query until the request succeeds, while preserving the essential search terms and required parameters.

### Communication artifacts (commit messages, PRs, issues, changelogs)
- **Be clear and concise**: state *what* changed and *why* in as few words as possible.
- **Use emojis for visual scanning**: include 1–2 relevant emojis at the start of titles (commit/PR/issue) to improve readability.
  - Examples: `🛠️ Fix tool-call id normalization`, `🧼 Sanitize provider error logs`, `🚀 Release v1.3.x`.
- **Prefer outcome-focused wording**: describe user impact (e.g. “prevents hard failure”, “reduces false redactions”).
- **Avoid noise**: no walls of text; prefer short summaries and bullet points for PR descriptions and changelog entries.

### GitHub Label Conventions
Use consistently scoped labels following the `<category>:<status>` pattern. This ensures labels are self-documenting and easy to filter.

**Allowed Label Prefixes:**
- `priority:*` — Urgency level (critical, high, medium, low)
- `status:*` — Lifecycle state (backlog, done, in-progress, ready, new, pending-pr)
- `type:*` — Issue type (bug, chore, documentation, enhancement, feature, spike, task)
- `workflow:*` — Process state (design, duplicate, good-first-issue, invalid, needs-input, wontfix, changes-requested)
- `chore:*` — Maintenance type (dependencies, github-actions)
- `exemption:*` — Policy exemptions (pr-stale)

**Single-Word Labels (limited usage):**
- `help wanted` — When external contribution is desired
- `review-needed` — When PR needs review
- `tool-calls` — When issue relates to tool call handling
- `commit-message` — When issue relates to commit message generation

**Labels to AVOID Creating:**
- Non-prefixed labels that don't clearly indicate category (e.g., "investigation", "performance")
- Duplicate labels that replicate an already-scoped label (e.g., "bug" when "type:bug" exists)
- Underscored prefixes (e.g., "high_priority" instead of "priority:high")

**When creating issues, use the existing scoped labels. Do NOT create new labels without first checking `gh label list` and following the `<category>:<status>` pattern.**

### File structure guidance
Group by responsibility and keep folder placement intuitive to a first-time reader:
- `src/providers/`: Language Model provider implementations
  - `liteLLMProviderBase.ts` — Shared orchestration base class
  - `liteLLMChatProvider.ts` — Chat API provider (extends base)
  - `liteLLMCommitProvider.ts` — Commit message generation provider (extends base; command-backed, not a registered LM text-completion provider)
  - `index.ts` — Provider exports
- `src/adapters/`: HTTP clients, payload shaping, endpoint-specific parsing
- `src/utils/`: shared utilities (logging, telemetry, model helpers)
- `src/config/`: configuration and secrets
- `src/commands/`: command registrations and UI entry points
- `src/**/test/`: unit tests co-located with the module under test
- `src/test/`: integration tests and shared test utilities
  - `integration/` — end-to-end and cross-module tests
  - `utils/` — shared mocks and test helpers

Prefer names that convey intent (`*Client`, `*Adapter`, `*Utils`, `*Provider`).
Prefer adding code beside related behavior instead of creating broad utility dumping grounds.
When introducing a new folder or module, make the ownership boundary obvious from the name.

**Provider Architecture Pattern**:
- **Base class** (`LiteLLMProviderBase`): Handles ALL orchestration logic
  - Wires the BackendRegistry's `onDidChange` event to VS Code's
    `onDidChangeLanguageModelChatInformation`
  - Message ingress pipeline (normalization, validation, filtering, trimming, error detection)
  - HTTP client interaction with endpoint routing
  - Telemetry and error handling
- **Derived classes** extend base and implement VS Code protocols:
  - `LiteLLMChatProvider`: Implements `LanguageModelChatProvider`, handles chat streaming specifics
  - `LiteLLMCommitMessageProvider`: Command-backed commit generation (not a registered LM provider)
  - Both delegate request building to base, eliminating duplication
- **Benefit**: Adding new provider types requires minimal code (protocol wrapper only)
- **BackendRegistry** (`LiteLLMProviderRegistry`): The single source of truth for backends and their associated models. Owns the discovery HTTP fetch, the per-group namespacing, the change detection, and the per-model capability caches. See "BackendRegistry contract" below.

### Secrets
- Store API keys only via `ConfigManager` / `SecretStorage`.
- **Never** store secrets in `globalState`.

### Documentation and comments
- Document the expectation of non-obvious code blocks, especially around request shaping, streaming, retries, trimming, and error handling.
- Comments should explain **why** the code exists, the assumptions it relies on, and what must remain true.
- Avoid redundant comments that simply restate the code; use comments to reduce ambiguity, not add noise.

### Keep architecture notes current
- If a file is renamed or responsibility moves, update architecture notes/docs in the same change.
- Prefer pointing at the exact module that owns the behavior (single source of truth).

## 4) VS Code extension specifics

This repository is a **VS Code extension**. Agents must follow these rules when changing extension code.

- **VS Code API**: Always target the `vscode` namespace.
- **Proposed APIs**: Use `@vscode/dts` and keep `src/vscode.d.ts` current when relying on proposed types.
- **Engine target**: `package.json` `engines.vscode` should be at or newer than `^1.125.0`. All provider code must assume the VS Code 1.120 or newer Language Model API surface.
- **Configuration & Secrets (v1.120+, per-group configuration)**:
  - Language model provider configuration (base URL, API key, and any per-backend settings) is declared via the `languageModelChatProviders` contribution point in `package.json`
  - VS Code 1.120 supports **per-group configuration**: each configured provider group passes its own `options.configuration` into `provideLanguageModelChatInformation` and request methods. The provider must read configuration from `options.configuration` for every call rather than caching globally.
  - Configuration properties marked with `"secret": true` are encrypted by VS Code
  - Use `ConfigManager.convertProviderConfiguration()` to convert VS Code's per-group config object into the internal `LiteLLMConfig` format
  - For non-provider secrets: use `vscode.SecretStorage` via `ConfigManager`. **Never** use `globalState`.
- **Model picker visibility**: every `LanguageModelChatInformation` returned from `provideLanguageModelChatInformation` must set `isUserSelectable: true` so the model appears in VS Code's model picker dropdown. Models that omit this flag (or set it to `false`) are hidden from the picker even when discovery succeeds.
- **Backend grouping and picker category**: VS Code groups models by provider vendor and configured group, not by `category`. The optional picker `category` is a tier string (`lightweight`, `versatile`, or `powerful`), not a grouping object. Never emit an object or `null`: the picker expects a string and can crash. Revalidate this contract when updating VS Code APIs.
- **Reasoning effort picker (`group: "navigation"`)**: when a model supports reasoning, its `configurationSchema.properties.reasoningEffort` must include `group: "navigation"`. Only navigation-grouped properties are surfaced as inline picker actions in VS Code 1.120; without it the effort selector is hidden behind the secondary settings UI and users cannot change effort from the chat picker.
- **Reasoning replay capability declaration (VS Code 1.141+)**: `capabilitiesToVSCode()` in `src/utils/modelCapabilities.ts` declares `capabilities.apiType` (`Responses` for `/responses`-mode models, `Messages` for adaptive-thinking chat-mode models, `ChatCompletions` otherwise) and `capabilities.adaptiveThinking`. These drive Copilot's historical-thinking replay gate (upstream #338874). Both fields are guarded by `checkProposedApiEnabled('languageModelCapabilities')` in the ext host, so the registry's `CapabilityHostPolicy.allowReasoningCapabilityFields` (derived from the host-rewritten `enabledApiProposals`, same mechanism as `editTools`) suppresses them fail-closed when the proposal is withheld — emitting them without the grant blanks the entire model list.
- **Token-limit metadata versus request budgets**: discovery/display/cached capabilities preserve LiteLLM input and output maxima without arithmetic. `maxContextWindowTokens` selects `context_window_tokens`, then `max_input_tokens`, then legacy `max_tokens` (display fallback only); independent input/output maxima are never summed. Only raw `context_window_tokens` proves combined capacity: legacy `max_tokens` often means output maximum and must never trigger subtraction. `src/adapters/requestTokenBudget.ts` owns local pre-send budgets enforcing raw and host independent ceilings and the actual requested output cap against explicit raw combined context. Canonical registry reads resolve unique raw-name overrides; remaining metadata misses never promote connector display fallbacks to totals. Post-build usage consumes the prepared cap.
- **Calibration and trimming**: request trimming and overflow recovery use the registry-resolved raw model ID for token calibration while retaining the host ID for telemetry. Media estimates are not text-calibrated; turns containing media do not update text calibration because upstream usage cannot separate media costs. Tool calls and their consecutive results must be retained or removed together.

### Architecture & data flow (extension)

This extension integrates LiteLLM proxies into VS Code's Language Model APIs (chat and text completions).

**Current Provider Architecture Pattern (Shared Base + One Unified Chat Provider + Completions Provider)**:

The extension uses a **shared orchestration + specialized protocol handlers** pattern, with exactly **one** chat provider and one completions provider — no version-suffixed variants.

- **Base Orchestrator**: `src/providers/liteLLMProviderBase.ts`
  - Owns the shared request lifecycle used by provider implementations
  - Wires the BackendRegistry's `onDidChange` event to VS Code's
    `onDidChangeLanguageModelChatInformation` so the picker refreshes when
    a backend's model set actually changes
  - Runs the common ingress pipeline (normalization, validation, parameter filtering, trimming, error detection)
  - Delegates transport concerns to adapter/client layers
  - Centralizes telemetry, logging, and shared error handling

- **Chat Provider** (single, unified): `src/providers/liteLLMChatProvider.ts`
  - There is **one** chat provider class named `LiteLLMChatProvider`. Do **not** introduce or reintroduce version-suffixed siblings (`LiteLLMChatProviderV2`, `LiteLLMChatProviderV3`, etc.). The previous V1/V2/V3 split has been collapsed into this single implementation.
  - Implements `vscode.LanguageModelChatProvider` against the VS Code 1.120 or newer surface
  - Extends `LiteLLMProviderBase` and adds chat-protocol behavior only
  - Handles chat-specific streaming, tool call buffering, response part emission (text / thinking / data / tool calls), and message parsing
  - Reads per-group configuration from `options.configuration` on each call (no global config caching)
  - Returns `LanguageModelChatInformation` entries with `isUserSelectable: true` so models appear in the picker
  - Reuses the base request pipeline for normalization, filtering, trimming, and routing
  - Delegates final usage diagnostic formatting for normal and retry paths to `src/providers/chat/finalUsageLogger.ts`

- **Legacy commit provider**: `src/providers/liteLLMCommitProvider.ts`
  - Retained command-backed compatibility implementation; not a registered text-completion provider
  - Reuses the shared base lifecycle when invoked directly
  - The live SCM command uses `LanguageModelChat.sendRequest`, not this object's discovery registry

- **Entry Point**: `src/extension.ts`
  - Activates extension and instantiates exactly one `LiteLLMChatProvider` and one `LiteLLMCommitMessageProvider`
  - Registers `LiteLLMChatProvider` with `vscode.lm.registerLanguageModelChatProvider("litellm-connector", provider)`
  - The extension does NOT register a `LanguageModelTextCompletionProvider`. Completions are handled by VS Code's native tag-routing (the `inline-completions` tag on chat models) routed through the chat provider.
  - Both providers share same `context.secrets` for `SecretStorage` (if needed for non-provider secrets)
  - Both receive per-group configuration from VS Code via `options.configuration` in `provideLanguageModelChatInformation` and request methods
  - Configuration schema defined in `package.json` `languageModelChatProviders` contribution point (VS Code 1.120 per-group format)
  - The SCM command registration passes the registered chat provider instance, not the legacy commit provider. Preflight (raw metadata, raw model names, remote token counts) reads from that provider's discovery-populated registry; no registry copy, no global provider-group config cache.

- **Adapters**:
  - `src/adapters/litellmClient.ts` — HTTP client and endpoint routing integration
  - `src/adapters/multiBackendClient.ts` — Multi-backend orchestrator and model namespacing
  - `src/adapters/responsesAdapter.ts` — LiteLLM `/responses` endpoint payload translation. Owns the Chat→Responses **content-part translation** (`text`/`image_url`/`file` → `input_text`/`input_image`/`input_file`, one `message` item per turn) and the parameter mapping (`max_tokens` → `max_output_tokens`; chat-only params are never emitted). Reasoning replay preserves any `rs_` item id minted by the provider or bridge (id format decides replay, not provider classification; shared pattern in `src/utils/reasoningIds.ts`) through the existing ThinkingPart → `thinking_blocks` path and places reasoning items before their assistant message; only id-less bridge blocks use legacy synthetic ids (`reasoning_<n>`, stem constant shared with `responsesIdRepair`). Native OpenAI histories without a valid `rs_` id are omitted rather than assigned a fabricated id. `include: ["reasoning.encrypted_content"]` is capability-gated on explicit `supports_reasoning: true` (plus the gpt-4o/4.1 exclusion) rather than provider classification; stale/foreign ciphertext and old malformed histories use the existing one-shot continuity retry. See issue #154.
  - `src/adapters/responsesIdRepair.ts` — pure detection/repair for OpenAI-strict `/responses` deployments that reject the legacy synthetic `reasoning_<n>` item ids ("Expected an ID that begins with 'rs'"). Parses the required prefix from the 400 text, renames every synthetic reasoning id in the transformed body, and hands the client a one-shot in-process retry (`transport.reasoning_id_prefix_repaired`) so thinking continuity survives without the destructive thinking_blocks strip. Non-400s, non-synthetic ids, and bodies without the named id are never repaired.
  - `/responses` stream event handling (`output_item.delta`, `output_item.done`, anonymous tool buffering) lives in `src/adapters/streaming/liteLLMStreamInterpreter.ts`; the real LiteLLM reasoning sequence (`output_item.added`/`output_item.done` with `item.type "reasoning"`, `reasoning_summary_text.delta`, `reasoning_text.delta`) lives in `src/adapters/streaming/responsesReasoningEvents.ts` (issue #149). Every visible `/responses` reasoning delta carries its reasoning item's id (frame `item_id`, else the open item id, else one generated id) so the host renders one thinking block per item; chat-completions `reasoning_content` chunks share `StreamingState.chatReasoningId` for the same reason (issue #182)
  - Stream-failure triage instrumentation (permanent, do not remove): `src/adapters/streaming/streamTerminalFingerprint.ts` condenses each turn into one `stream.terminal_fingerprint` event (classification ok|refusal|truncated|failed|empty_response|no_terminal_event, plus token/cache counts); `src/adapters/streaming/terminalFrameDump.ts` logs the sanitized full terminal frame (`stream.responses_terminal_frame`) whenever a `/responses` terminal has status ≠ completed. Together these attribute "nothing came back" turns to classifier rejects, upstream truncation, bridge-laundered errors, or proxy cache replays
  - `src/adapters/tokenUtils.ts` — token budgeting, trimming, and related helpers

- **Config**: `src/config/configManager.ts`
  - Handles per-group provider configuration from `options.configuration` (Base URL, API Key, and any group-scoped settings supplied by VS Code 1.120)
  - Also manages workspace settings via `vscode.workspace.getConfiguration()` (model overrides, caching, etc.)
  - `convertProviderConfiguration()` converts the per-group VS Code provider config into the internal `LiteLLMConfig` format

- **Legacy Config Migration**: `src/config/legacyConfigMigration.ts`
  - Detects leftover `litellm-connector.baseUrl` / `backends` workspace settings and `SecretStorage` keys from pre-2.1.0 installs
  - Runs once on activation and presents a guided notification to migrate old config into the VS Code provider-group format
  - Migration state is persisted in `globalState` so the prompt only fires once per install

**Key Design Principle**: There is exactly one chat provider and one completions provider. Both reuse the same message ingress pipeline in the base orchestrator. This eliminates code duplication, ensures consistent behavior, and avoids the version-suffixed provider sprawl that previously existed.

**Structural rule of thumb**: shared cross-provider behavior belongs in the base class or adapters; VS Code protocol specifics belong in the single derived provider that owns that protocol. Do not fork chat-protocol logic into version-suffixed siblings.

When architecture changes, update this section in the same change so the document remains a reliable map of the codebase.

### Cost Tracking Pipeline
- **Pricing extraction**: `src/utils/pricingCalculator.ts` provides pure helpers to extract pricing from `LiteLLMModelInfo` (including nested `pricing` fallback), format display strings, derive price categories, and calculate request costs from token snapshots.
- **Model picker pricing surfaces**: `src/providers/liteLLMProviderRegistry.ts` maps per-token LiteLLM pricing to VS Code per-1M fields (`inputCost`, `outputCost`, `cacheCost`, `cacheWriteCost`, `priceCategory`) and sets `pricing` for compact labels.
- **Fallback picker detail/tooltip**: when enabled by `displayPricingInPicker`, `toVSCodeInfo()` appends compact pricing to `detail` and appends a pricing breakdown to `tooltip` for environments where hover pricing tables are unavailable.
- **Price category strategy**: `derivePriceCategory()` categorizes by `maxCost` (highest per-1M input/output cost) using thresholds `<=10` low, `<20` medium, `<=100` high, otherwise very_high.
- **Token snapshot cost fields**: `src/adapters/streaming/streamTokenCapture.ts` stores flat estimated fields (`estimatedInputCost`, `estimatedOutputCost`, `estimatedTotalCost`) on `TokenSnapshot`.
- **Usage payload enrichment**: usage DataParts include `estimated_input_cost`, `estimated_output_cost`, and `estimated_total_cost` in `OpenAIUsagePayload` for downstream consumers and telemetry, while remaining compatible with VS Code's required usage fields.
- **Telemetry propagation**: `src/utils/telemetry.ts` carries flat estimated cost fields in `IMetrics`; `src/telemetry/telemetryService.ts` accepts nested `cost?: CostSummary` and emits estimated cost event properties.
- **Numeric handling**: scientific-notation pricing values are supported as native `number`; `calculateRequestCost()` normalizes floating artifacts with fixed precision while display formatting handles human-readable rounding.

#### BackendRegistry contract (`src/providers/litellmProviderRegistry.ts`)

The `BackendRegistry` (class `LiteLLMProviderRegistry`) is the **single
source of truth for backends and their associated models**. It owns the
discovery HTTP fetch, the per-group namespacing, the change detection, and
the per-model capability caches.

The contract is **public read, internal write**:

- **Public surface (read + ingress)**:
  - `discoverModels(options, token)` — the only way for VS Code (or any
    consumer) to fetch a model list and populate the registry. The
    registry owns the HTTP fetch, the namespacing (`<routing>/<rawModel>`
    ids), and the change detection; consumers see a single ingress that
    returns the model list, updates the registry, and fires the change
    event as a unit.
  - `lookup(id)` — resolve a namespaced id to its routing entry
    (`{baseUrl, apiKey, rawModelName, routingIdentity}`). The response
    path uses this as the fallback when VS Code does not pass the
    per-group BYOK config on the call.
  - `findBackendForRawName(name)` — workspace-override routing lookup.
  - `extractRawName(id)` — strip the routing prefix from a namespaced id.
  - `getModelInfo(id)` / `getDerivedCapabilities(id)` — read the
    per-model capability caches populated during discovery. These are
    NOT a model-list cache — they cache the capability info for known
    models and feed the request hot path.
  - `size()`, `clear()`, `clearCaches()` — registration-state reads
    and reset. `clear()` wipes the routing table (user-initiated
    reload); `clearCaches()` wipes the capability caches and the
    backoff controller.
  - `onDidChange` — fires when a backend's model set has actually
    changed. The base provider subscribes once and forwards to VS
    Code's `onDidChangeLanguageModelChatInformation`.

- **Internal surface (write — NOT part of the public contract)**:
  - `setModelsForBackend(...)`, `getModelsForBackend(baseUrl)`,
    `getModelIdsForBackend(baseUrl)` — internal write/read, used only
    by `discoverModels` itself for change detection. They are
    TypeScript `private` and MUST NOT be called from outside the
    class. Tests that need to seed a known (id → backend) mapping
    cast via `unknown` to a typed test seam.

**Why merge discovery into the registry?** The previous design kept
`ModelDiscovery` as a separate class and the registry as a pure data
structure. The base provider had to call `modelDiscovery.discover(...)`,
then `registry.setModelsForBackend`, then check
`registry.getModelIdsForBackend` for change detection — a three-step
orchestration that was easy to get wrong (write-before-compare silently
broke change detection). With the merge, `discoverModels` is the only
call site that needs to know the write protocol exists, and consumers
see a single ingress.

**Short-lived discovery cache**: the registry keeps a TTL-bound response
cache keyed by normalized `baseUrl` plus an API-key hash suffix (first 8
chars of SHA-256). Cache entries are invalidated by `clear()`,
`clearCaches()`, and manual reloads. Set `discoveryCacheTtlMs=0` to
disable caching entirely.

**Debounced outward change notifications**: the registry coalesces repeated
discovery changes through a trailing-edge debounce and minimum fire
interval before forwarding to VS Code. This reduces re-query amplification
across configured provider groups without suppressing real model changes.
Configure via `discoveryFireDebounceMs` (default 250ms) and
`discoveryFireMinIntervalMs` (default 2000ms), or disable by setting to 0.

### Key logic (extension)

#### Shared Message Ingress Pipeline (Base Orchestrator)
All incoming requests (chat or completions) flow through this pipeline:

1. **Normalize**: Convert to `OpenAIChatCompletionRequest` format
   - Chat: messages already in correct format
   - Completions: wrap prompt string as user message
2. **Validate**: Get model info, check if model exists and is configured
3. **Filter Parameters**: Strip unsupported params via `KNOWN_PARAMETER_LIMITATIONS`
4. **Prepare request budget and trim**: Resolve the actual output cap, constrain local input by explicit combined context when supplied, apply safety margins, and charge tools once. Never change raw model info or cached capability limits; reject oversized protected input before transport.
5. **Detect Errors**: Check for quota failures, apply tool redaction if needed
6. **Route**: Send to appropriate endpoint via `LiteLLMClient.getEndpoint()`
7. **Process Response**: Extract completion text or stream response parts

Keep this pipeline shared unless the change is intentionally protocol-specific and cannot be expressed in the common path.

#### Chat-Specific Logic (Chat Provider)
- **Request part conversion**: handle `LanguageModelTextPart` and `LanguageModelBinaryPart` (vision); images must be encoded for OpenAI-compatible payloads
- **Streaming state management**: buffer partial tool calls when SSE frames arrive fragmented
- **Response emission**: emit `LanguageModelResponsePart`, `LanguageModelToolCallPart`, `LanguageModelToolResultPart` to progress callback
- **Tool call parsing**: extract and validate tool calls from streaming chunks
- **Cost tracking**: pricing from LiteLLM `/model/info` is extracted and propagated through `StreamTokenCapture`; request-level estimated costs are attached to usage payloads and telemetry metrics.

#### Completions-Specific Logic (Completions Provider)
- **Prompt wrapping**: convert simple `string` prompt to `LanguageModelChatRequestMessage` for base pipeline
- **Stream text extraction**: parse SSE chunks and accumulate completion text
- **Model selection**: resolve model using `modelIdOverride` config or first available model with `inline-completions` tag
- **Cost tracking**: completions reuse the same pricing/token snapshot pipeline so estimated request costs are reported consistently with chat.

#### Commit-Message Diff Budgeting (`src/commands/commitRequestPreparation.ts`)
- Activation injects the registered chat provider into the SCM command. Its populated registry is the sole preflight source for raw model metadata, canonical calibration IDs, and remote counter routing; no registry or provider-group config is copied or globally cached.
- The command selects the VS Code model once and uses its independent input maximum. `src/utils/commitDiffBudget.ts` owns breadth/output calculations; only explicit raw combined context allows subtraction of the actual prepared output cap.
- `buildCommitMessages` defines both complete instruction-bearing messages. Preflight counts those full messages via `/utils/token_counter`, verifies up to two remote-directed reductions, and never sends a known-over-budget final recount. Counter timeout/failure falls back to locally validated calibrated estimates.
- Recount gate (Tier 1B): the first preparation's counter POST is skipped when the calibrated local count is below `inputBudget / RC_UNCERTAINTY` (2.0, matching `CALIBRATION_FACTOR_MAX`) — such prompts cannot overflow even at the observed ~1.37× worst-case heuristic undercount, so remote truth adds nothing. Retry attempts and boundary-sized diffs always recount; counter failure still falls back to local counts exactly as before.
- Commit diff compression (Tier 1B): `getStagedDiff` requests minimal context (unified=1) from the internal git API and strips `index` metadata lines (`GitUtils.stripDiffNoise`); every `+`/`-` change line survives. `GitUtils.truncateToTokenLimit` uses per-line token prefix sums (one tokenization pass + O(log n) line search) with a character-level fallback for single-line content. No staged-change content is ever removed by these steps; noise-file exclusion remains Tier 2 scope.
- Phase timing (Tier 1B): the SCM command emits `commit_phase_duration` telemetry (fetch / prepare / generate) via `TelemetryService.captureCommitPhaseDuration` to attribute large-commit latency.
- SCM's connector-local preserve option (`litellm_connector_preserve_messages`) retains both messages through trimming, never bypassing the shared finalized input guard. At most two command overflow recoveries shrink the actual prepared diff with strictly decreasing token count and length, recounting before each generation send; the full operation is bounded to nine counter calls / 27 seconds of counter waiting (three 3-second calls per preparation, three preparations). Failure/cancellation restores the original draft.
- Shared chat/legacy recovery uses a stricter request-local prepared-input budget, preserves latest messages and complete tool exchanges, and skips resend when the finalized body cannot be made strictly smaller. Connector-local budget/preserve keys are never wire parameters or model metadata.
- `src/providers/base/remoteTokenCount.ts` owns bounded, operation-local counting with cancellation and stateless access to existing provider routing. It adds no registry, credential cache, or global configuration.

#### Configuration Flow (v1.120+, per-group)
Configuration from user settings reaches providers via VS Code's language model API on a per-group basis:
1. User configures Base URL, API Key, and any other declared properties for a provider group in the language model provider settings UI
2. VS Code encrypts secrets (fields marked `"secret": true` in `package.json`)
3. VS Code passes the per-group configuration to the provider via `options.configuration` on every `provideLanguageModelChatInformation` and request method invocation
4. `ConfigManager.convertProviderConfiguration()` converts the per-group object to internal `LiteLLMConfig` format
5. Base orchestrator uses that config for model discovery, HTTP client setup, etc., scoped to the originating group
6. Workspace-level settings (model overrides, caching preferences) retrieved via `vscode.workspace.getConfiguration()`

Provider code must not assume a single global configuration — multiple groups may be active simultaneously and each call must use its own `options.configuration`.

#### Endpoint Agnosticism
The ingress pipeline is agnostic to endpoint choice:
- `LiteLLMClient.getEndpoint()` decides routing based on model info and endpoint availability
- Request building happens once in base, regardless of endpoint choice
- Responses parsed uniformly (SSE format compatible across endpoint types)
- Both chat and completions use same routing logic transparently
- **Benefit**: `/responses` endpoint support benefits both chat and completions automatically

### External dependencies
- **LiteLLM**: expects a compatible OpenAI-like proxy with `/chat/completions`, `/completions`, and/or `/responses` endpoints
- **GitHub Copilot Chat**: this extension is a *provider* for the official Copilot Chat extension (chat provider)
- **VS Code 1.125+** (declared in `package.json` `engines.vscode` as `^1.125.0`): required for:
  - `languageModelChatProviders` contribution point with **per-group configuration** schema
  - Stable `LanguageModelChatProvider` API used by the unified `LiteLLMChatProvider`
  - `LanguageModelTextCompletionProvider` proposed API (completions provider)
  - `isUserSelectable` flag on `LanguageModelChatInformation` for model picker visibility
  - Proper secrets encryption for provider configuration

## 5) Change workflow (agent/CI)

### Commands (permitted only)
- `npm run clean` — Clean build artifacts
- `npm run compile` — TypeScript typecheck/build validation
- `npm run lint` — ESLint checks
- `npm run lint:fix` — ESLint checks with autofix
- `npm run format` — Prettier formatting check
- `npm run format:fix` — Prettier formatting with fix
- `npm run test:coverage` — Unit tests with coverage report (use this for testing)
- `npm run bump-version patch|minor|dev` — Version bumps

> ⚠️ **DO NOT use `npm run test`**, `npm run check`, or any other npm scripts — they may cause issues. Only run the commands listed above.

### Dev-only commands (`-devN` builds)
The extension surfaces a small set of developer-only commands when the installed package version ends with a `-devN` suffix (e.g. `2.2.3-dev1`). This is the only reliable dev-build signal because users install pre-compiled incremental updates rather than attaching a debugger.

- Visibility is controlled by a `litellm-connector.isDevBuild` context key set during activation via `setDevBuildContextKey()` in `src/commands/devTools.ts`. The `commandPalette` menu `when` clause in `package.json` hides the commands on production builds.
- The command handler always re-checks the live extension version at invocation time as a defense-in-depth guard against stale context keys after a hot-swap update.
- `registerDevResetReviewPromptCommand()` always registers the handler; palette visibility is the `when` clause's responsibility, not conditional registration.

| Command | Title | Purpose |
| --- | --- | --- |
| `litellm-connector.dev.resetReviewPrompt` | LiteLLM (Dev): Dev Reset Review Prompt | Clears `installDate`, `successfulTurns`, and `doNotAskAgain` `globalState` keys for the review prompt so the eligibility cycle can be re-tested without waiting for 10 successful turns + 5 minutes idle. |

### When to run what
- Before implementing non-trivial logic: add or update the relevant tests first.
- Before/after non-trivial edits: run `npm run compile` and `npm run test:coverage`.
- Before finishing the task: verify the changed files contain the intended code or that new files exist with the expected contents.
- Before finishing the tasks run: run `npm run lint` → `npm run format` → `npm run test:coverage` independently (verify each succeeds)
- For VS Code compatibility changes and engine-floor updates, run `npm run test:coverage -- --minimum-host` in addition to the normal Insiders suite. The isolated minimum-host run derives its version from `engines.vscode` and includes the full suite plus smoke tests for the declared floor, activation, and direct provider discovery/streaming against a local mock; it does not exercise the VS Code-managed model picker or real provider groups.
- Before opening/updating a PR: run `npm run lint` → `npm run format` → `npm run test:coverage` independently (verify each succeeds)

### Validation requirements
- Do not assume an edit succeeded. Confirm the change by inspecting the file contents or verifying the new file exists on disk with the expected content.
- Validate both behavior and implementation presence: passing tests alone are not enough if the requested file edits did not land.
- When reporting completion, ensure the repository state reflects the requested changes and the final file contents match the intended outcome.

### Stale pull request policy
VS Code ships weekly, so PRs that go unanswered can rot quickly. The `Stale PR Cleanup` workflow (`.github/workflows/stale.yml`) runs daily and:
- marks a PR `stale` after **21 days** of inactivity (posts a warning comment), then
- auto-closes it **7 days** later if no further activity occurs.

Any comment, push, or review resets the timer and removes the `stale` label. Exemptions (apply any one label):
- `chore:dependencies` — Dependabot / dependency-bump PRs
- `exemption:pr-stale` — manual maintainer override
- Draft PRs are exempt by default (explicitly WIP).

Closing a stale PR is not a rejection; it can be reopened or resubmitted when updated. Contributors should read `.github/CONTRIBUTING.md` for the full policy.

## 6) Updating existing code

Any code you edit must be brought up to these standards:
- write or update the test first whenever the task changes behavior
- simplify and clarify while touching it
- keep the design KISS and remove duplication while preserving readability
- improve module placement if the touched code is in the wrong logical home and the move is justified
- add comments that explain expectations or invariants where the logic is not obvious
- add/adjust tests to cover new and existing behavior
- ensure coverage does not regress beyond the allowed threshold

## 7) Definition of done (agent checklist)
- [ ] Relevant tests were written or updated before implementation for behavior changes.
- [ ] Code is readable at a glance; no unnecessary complexity.
- [ ] Code follows KISS and DRY; duplication has been removed or consciously justified.
- [ ] New logic is modular and reused where appropriate.
- [ ] Files and folders reflect clear ownership and logical placement.
- [ ] Logging added at major function entry/exit and critical decisions (where applicable).
- [ ] Telemetry updated for request outcomes and performance (where applicable).
- [ ] Comments/documentation explain non-obvious expectations, assumptions, and failure modes.
- [ ] Tests added/updated; intent is clear from test names.
- [ ] Coverage meets targets and does not regress > 1% in any category.
- [ ] Changed files were re-read or otherwise verified to confirm the requested code exists in the repository state.
- [ ] No secrets stored outside `ConfigManager` / `SecretStorage`.

### Provider-specific requirements (if working on `src/providers/`)
- [ ] Base class changes benefit all derived providers automatically (shared orchestration)
- [ ] Protocol-specific code stays in derived classes only (chat protocol, completions protocol, etc.)
- [ ] Shared request pipeline (message normalization, parameter filtering, token trimming) unchanged unless fixing a bug that affects all providers
- [ ] Both chat and completions providers tested for any base class changes
- [ ] New provider types extend base and reuse pipeline (no duplication of request processing or endpoint-specific logic)
- [ ] Configuration handling respects VS Code v1.120+ per-group provider config system
  - Provider secrets handled via `languageModelChatProviders.configuration` in `package.json`
  - Per-group `options.configuration` is read on every provider call (no global config caching)
  - Workspace settings retrieved via `vscode.workspace.getConfiguration()`
  - Use `ConfigManager.convertProviderConfiguration()` to unify config sources
- [ ] All `LanguageModelChatInformation` entries returned from `provideLanguageModelChatInformation` set `isUserSelectable: true` so they appear in the VS Code model picker
- [ ] Telemetry includes `caller` context to distinguish invocation source ("inline-completions", "terminal-chat", etc.)
- [ ] Model discovery tested for correctness and performance via the BackendRegistry (shared across all providers)
