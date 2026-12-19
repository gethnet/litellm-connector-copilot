# Changelog

All notable changes to this project will be documented in this file.

## [Unreleased]

### 🧹 Chores

* **📦 Promote release version** — internal version bump.

## [2.5.23-dev1] - 2026-12-19

### 🐛 Fixes

* **🧠 `/responses`: keep provider- and bridge-minted `rs_` reasoning ids intact (#196, #198)**: Reasoning item ids streamed back from LiteLLM (native OpenAI or a bridged deployment) are replayed verbatim on the next turn instead of being rewritten to synthetic `reasoning_<n>` ids — strict deployments no longer reject the turn (`Expected an ID that begins with 'rs'`), and the bound `encrypted_content` survives so thinking continuity is kept. Reasoning items are now emitted before the assistant message item, so LiteLLM's bridge attaches each reasoning item to the assistant turn it belongs to, and `include: ["reasoning.encrypted_content"]` is requested for every model card declaring `supports_reasoning` rather than only recognized OpenAI families. Replay of id-less blocks is unchanged.

## [2.5.22] - 2026-12-18

### ⚡ Performance

* **⚡ Commit message generation is substantially faster on large staged commits**: git output is compressed at the source (minimal context via unified=1, `index` metadata lines stripped — every `+`/`-` change line survives), diff truncation is now linear-time (one tokenization pass + O(log n) line search instead of ~20 full re-tokenizations of megabyte strings), and the remote `/utils/token_counter` recount is skipped when the calibrated local count is provably safe (`inputBudget / 2`, matching the calibration factor cap — such prompts cannot overflow even at the observed ~1.37× worst-case heuristic undercount). Boundary-sized diffs, retry attempts, and the counter-failure fallback are unchanged. No staged-change content is ever removed. Phase durations (`fetch` / `prepare` / `generate`) are now emitted as `commit_phase_duration` telemetry to make large-commit latency attributable.

### 🐛 Fixes

* **🧠 Soft-patch reasoning-id prefix rejections on `/responses` (#196)**: Some OpenAI-strict deployments now validate reasoning item ids and reject the legacy synthetic `reasoning_<n>` ids our adapter emitted for bridged models (`Invalid 'input[N].id': 'reasoning_N'. Expected an ID that begins with 'rs'.`). When the provider's 400 names that prefix, the connector renames the synthetic reasoning ids in-flight and retries once, preserving prior-turn thinking continuity instead of failing the turn. Rejections that don't name one of our synthetic ids still fail hard.

## [2.5.21] - 2026-11-27

### 🧹 Chores

* **📦 Bump `posthog-node` 5.x → 6.x and `@stylistic/eslint-plugin` 5.x → 6.x**: Migrate the Node telemetry adapter to the 6.x `captureException(error, options)` API — the 5.x positional form still works but logs a deprecation error and will be removed in the next major. Exception severity (`level`) now flows through the native parameter (emitted as `$exception_level`), and groups are forwarded as plain event properties, preserving the prior wire shape. The web adapter (`posthog-js`) is unchanged.

### 🐛 Fixes

* **🖼️ Deliver tool-result images to BYOK vision models (#194)**: Images inside agent-mode tool results (e.g. a `view` tool screenshot) are no longer dropped by the connector. Tool results carrying image or PDF data parts are now sent as OpenAI content-parts arrays (`image_url` / `file`), on both the chat-completions and `/responses` routes; text-only tool results keep their exact previous string shape. Note: with Copilot's default `chat.imageUpload.enabled: true`, agent-mode tool screenshots are uploaded to GitHub and dropped inside Copilot's own extension host before the connector sees them — set `"chat.imageUpload.enabled": false` so tool images arrive as base64 parts this fix can deliver.
* **🔢 Stop reporting “0 models” after a manual reload**: `LiteLLM: Reload Models` now triggers the cache invalidation and VS Code's host-driven re-query of every configured provider group instead of racing a vendor-level discovery call that could never return models. The completion message no longer claims a model count the command cannot know; the picker refreshes automatically as each group re-resolves.
* **🎯 Fix the commit-model picker's false “No models available” warning**: The `Select Model` flow for commit message generation now lists models from the connector's last-known model list (the same source as `LiteLLM: Show Available Models`) instead of a vendor-level discovery call that always returned empty on modern per-group configurations. Selecting a model stores it and copies its fully qualified id (e.g. `litellm-connector/<group>/<model>`) to the clipboard, ready to paste into settings, prompts, or issue reports.

## [2.5.20] - 2026-11-12

### ✨ Features

* **🔎 Trace a request end to end in the logs**: Stream log lines now carry the request id from SSE decoding through stream interpretation, reasoning events, retries, and the parts reported to VS Code, so one turn can be followed across both log channels. At trace level, each part handed to VS Code is logged as `vscode.part_reported`. Untrusted stream values such as reasoning ids appear only as keyed fingerprints, which adds the `js-sha256` dependency.

### 🐛 Fixes

* **🧠 Fix fragmented thinking blocks**: Keep consecutive thinking chunks in one block instead of many short blocks. Reported with W&B DeepSeek-V4.1-Flash-1017 and GLM-5.3. Reported and fixed by [@bn45hkurr0y4](https://github.com/bn45hkurr0y4) in [#182](https://github.com/gethnet/litellm-connector-copilot/issues/182) and [#183](https://github.com/gethnet/litellm-connector-copilot/pull/183).
* **🧠 Keep `/responses` thinking in one block**: Reasoning chunks from `/responses` models now carry their reasoning item's id, matching the chat-completions fix.
* **📏 Fit commit-message prompts to the model before sending (#180)**: Commit generation now runs through the registered chat provider, so it budgets against the selected model's real limits. The full prompt is counted with LiteLLM's `/utils/token_counter` and the diff is reduced before sending; counter timeouts or failures fall back to local estimates. On a context-overflow error the command retries up to twice with a smaller diff, and restores the existing draft if generation still fails.
* **🔁 Recover from context-overflow errors more reliably**: Recognize more overflow errors, including provider-wrapped, Azure, and Anthropic messages and structured error codes, without mistaking output-limit, quota, or cancellation failures for overflow. The retry trims the request while keeping the latest messages and complete tool call/result pairs, counts retained images, and is skipped when the request cannot be made smaller.
* **🧼 Tighten what logs and telemetry record**: Trace logs no longer include previews of streamed content, and debug logs and telemetry record a fixed failure category instead of upstream error text.

## [2.5.19] - 2026-11-01

### ✨ Features

* **🏷️ Brand the model picker**: Show the LiteLLM Connector logo in the provider tab on VS Code 1.144 and newer.
* **⏹️ Stop commit-message generation**: The Source Control generate button becomes an animated stop button while generating. Cancel a request without losing the existing commit-message draft; failed or empty responses also restore it.

### 🐛 Fixes

* **📏 Prevent false token-limit errors after calibration (#176)**: Align history trimming with the raw model's calibrated estimates, preserve tool exchanges, and avoid learning text calibration from multimodal usage. Bug report and original fix by [@bn45hkurr0y4](https://github.com/bn45hkurr0y4) in [#173](https://github.com/gethnet/litellm-connector-copilot/issues/173) and [#174](https://github.com/gethnet/litellm-connector-copilot/pull/174); the follow-up implementation landed in [#176](https://github.com/gethnet/litellm-connector-copilot/pull/176).
* **🔤 Prevent Unicode encoding failures in requests (#175, #177)**: Repair unpaired UTF-16 surrogates in supported text fields before chat, Responses, and token-count requests; reject malformed protocol metadata, opaque reasoning state, and tool arguments rather than silently changing them.

### 🧪 Validation

* **VS Code minimum-host compatibility**: Run `npm run test:coverage -- --minimum-host` to test against the version declared in `engines.vscode`. CI runs the full suite and minimum-host activation, discovery, and streaming smoke tests, and reports minimum-host and Insiders results separately to Codecov. The smoke tests do not exercise VS Code-managed model groups or picker routing.

## [2.5.18] - 2026-10-28

### 🐛 Fixes

* **🧠 Preserve native OpenAI reasoning IDs on `/responses`**: replay prior-turn reasoning with its original `rs_…` ID instead of a fabricated `reasoning_N`, preventing ChatGPT/OpenAI multi-turn chats from getting stuck. Encrypted reasoning is requested only for known reasoning-capable native models; stale ciphertext and pre-fix histories use the existing one-shot continuity retry. The unsupported-parameter retry also preserves required `input`, `messages`, and `model` roots when a nested field is rejected. Bug report, root-cause analysis, and original fix by [@bn45hkurr0y4](https://github.com/bn45hkurr0y4) in #170 and PR #169; this implementation is the focused follow-up in PR #171. (`src/adapters/responsesAdapter.ts`, `src/adapters/streaming/responsesReasoningEvents.ts`, `src/utils.ts`, `src/providers/base/thinkingBlockRetry.ts`, `src/adapters/litellmClient.ts`)

## [2.5.17] - 2026-10-16

### ✨ Features

* **🎯 Calibrated token counting + remote exact counts (#166)**: token estimates now self-correct per model from upstream `usage.prompt_tokens` (multiplicative factor, clamped ×1.0–×2.0 — budgets only shrink), applied in the single `countTokens` entry point so chat trimming, commit diff budgeting, `provideTokenCount`, and telemetry all benefit. The commit command additionally verifies the compacted diff against LiteLLM's `/utils/token_counter` before sending and recompacts once on undercount (best-effort; heuristic fallback when the route is blocked). No bundled tokenizer — web build stays lean. (`src/adapters/tokenizers/tokenCalibration.ts`, `src/adapters/tokenUtils.ts`, `src/adapters/streaming/streamTokenCapture.ts`, `src/providers/liteLLMProviderBase.ts`, `src/commands/generateCommitMessage.ts`)

### 🐛 Fixes

* **🛠️ Retry commit generation with a smaller diff on context overflow (#164)**: Generating a commit message from a large, dense staged diff could fail with a context-window 400 — the heuristic token estimate undercounts dense diffs (observed ~1.37× on vLLM), and the server's capped overflow error can't be used to calibrate it, so the provider-level "aggressive trim" resend was identical and failed the same way. The commit command now retries up to 2 times on overflow, shrinking the diff budget ×0.75 each attempt and recompacting from the original diff, so the prompt fits instead of hard-failing. This is a last-line-of-defense mitigation; estimator accuracy across all token-counting surfaces is tracked in #166. Bug report and fix by [@kud-csi](https://github.com/kud-csi). (`src/commands/generateCommitMessage.ts`, `src/commands/test/generateCommitMessage.test.ts`)

### 🧹 Chores

* **🚀 Promote release version**: `2.5.16` → `2.5.17`. (`package.json`)

## [2.5.16] - 2026-10-14

### 🛠️ Fixes

* **🏪 Restore Marketplace publishing — shrink the extension icon under the gallery's 1 MB cap**: The `rel/v2.5.15` Marketplace publish failed 3× (with 60 s backoff) on `The provided icon image exceeds the maximum allowed file size of 1024 KB` — the first release rejected by a server-side enforcement change (the identical 1.5 MB `assets/logo.png`, unchanged since the initial commit, had published successfully through 2.5.14 the week before). Open VSX accepted 2.5.15, so the registries were skewed: 2.5.15 remains permanently unavailable on the Marketplace while 2.5.16 ships there with a re-encoded icon. The logo is quantized to a 256-color palette at the same 1024×1024 resolution — 1.5 MB → 104 KB with no visible change. Releasing as a new version rather than re-tagging 2.5.15, whose VSIX is already immutable on Open VSX and whose tag pipeline has already run. (`assets/logo.png`)

### 🧹 Chores

* **🚀 Promote release version**: `2.5.15` → `2.5.16`. (`package.json`)

## [2.5.15] - 2026-10-14

### 🐛 Fixes

* **🔀 Fix shared streaming state corrupting concurrent chat requests (#162)**: `LiteLLMChatProvider` is a singleton registered once with VS Code, but it kept per-stream parsing state (`_streamingState`) and token accounting (`_tokenCapture`) as **instance fields**, reset at the top of each call. Concurrent chats on the same provider instance could interleave and clobber each other's buffered tool-call state, intermittently dropping a valid tool call and surfacing it as `empty_response (reason: tool_calls)`. Both are now request-local: `processStreamingResponse` creates its own streaming state per invocation, `provideLanguageModelChatResponse` builds a local `StreamTokenCapture`, and the now-redundant `resetStreamingState()`/`clearAllStreamingState()` reset hooks are removed — there is nothing left to reset once state cannot leak between calls. A deterministic regression test reproduces the collision (two concurrent requests streaming tool calls that share the same id but carry different function names) and fails on the unfixed code. Bug report and fix by [@kud-csi](https://github.com/kud-csi). (`src/providers/liteLLMChatProvider.ts`, `src/providers/test/chatProvider.test.ts`)

### 🧹 Chores

* **🛠️ Externalize `@opentelemetry/api` in the esbuild bundle config**: `posthog-node` lazily `import()`s `@opentelemetry/api` for an optional error-tracking feature the extension does not use, and the package is not installed — so local packaging (`vsce package`) failed trying to resolve it. The bundler now externalizes it alongside `vscode`; the dynamic import stays unresolved at runtime, which is safe because that code path is never invoked without the package present. (`esbuild.js`)
* **🚀 Promote release version**: `2.5.14` → `2.5.15`. (`package.json`)

## [2.5.14] - 2026-10-07

### 🐛 Fixes

* **📏 Preserve LiteLLM input/output limits in model metadata (#159)**: Discovery and the picker no longer subtract the output maximum from an independent input maximum. Explicit combined context metadata takes precedence without summing independent maxima; local request preparation applies safety margins and the actual output cap before sending. Commit diff shaping now requests its prepared output cap and avoids a duplicate reserve.

### 🧹 Chores

* **🚀 Promote release version**: `2.5.13` → `2.5.14`. (`package.json`)

## [2.5.13] - 2026-10-05

### 🩹 Backfilled release notes

* **📦 2.5.13 release prep** — `2.5.12` was tagged from a release prep commit that merged #157 without updating `CHANGELOG.md`, `README.md`, or `README.marketplace.md`. The 2.5.12 draft was never promoted to Marketplace/Open VSX; the tag and draft release on `rel/v2.5.12` were left intact for forensic record. Per the release-prep convention a new release under the same code tree is now prepared as `2.5.13` with the corrected release notes so the published Marketplace listing, GitHub Release page, and in-repo `CHANGELOG.md` all agree on what shipped in `67df261` (Copilot harness group-qualified model IDs, reasoning replay capabilities for VS Code 1.141+, and true context window reporting). No code changed between 2.5.12 and 2.5.13. (`package.json`, `CHANGELOG.md`, `README.md`, `README.marketplace.md`)

### 🧹 Chores

* **🚀 Promote release version**: `2.5.12` → `2.5.13`. (`package.json`)

## [2.5.12] - 2026-10-05

### 🐛 Fixes

* **🧭 Resolve Copilot harness group-qualified model IDs (#157)**: The Agents window can pass model IDs in `vendor/group/modelId` form, while the connector routes models by its registered backend/model ID. The registry now resolves the wrapper only when it uniquely matches a complete registered ID, preserving group labels with spaces, slashes, Unicode, and special characters without guessing on ambiguous or unknown IDs. Request bodies continue to send the raw LiteLLM model name. (`src/providers/base/registeredModelId.ts`, `src/providers/liteLLMProviderRegistry.ts`)

### ✨ Features

* **🧠🔁 Declare reasoning-replay capabilities so VS Code 1.141+ preserves thinking across turns**: VS Code #338874 makes Copilot's historical-thinking replay gate provider-capability-driven. Models now declare `capabilities.apiType` (`Responses` for `/responses`-mode models, `Messages` for adaptive-thinking models such as Claude Fable/Opus/Sonnet 5+, `ChatCompletions` otherwise) and `capabilities.adaptiveThinking`, which lets the host replay earlier-turn reasoning to LiteLLM-backed models — directly addressing the Anthropic thinking-continuity 400 → empty-completed → stuck-session failure chain. The fields are gated on the `languageModelCapabilities` proposal grant (fail-closed suppression, same picker-survival mechanism as `editTools`), so Stable hosts that withhold the proposal are unaffected. The adaptive-family detection is now shared between capability derivation and the reasoning transport (`isConfirmedAdaptiveClaudeFamily`), and `includeEncryptedThinking` on incoming requests is logged for 1.141 replay validation. (`src/utils/modelCapabilities.ts`, `src/providers/liteLLMProviderRegistry.ts`, `src/providers/base/reasoningTransport.ts`, `src/providers/liteLLMChatProvider.ts`)

* **📏 Report the true context window via `maxContextWindowTokens`**: the picker previously displayed `maxInputTokens` — which already has the output reserve subtracted — as if it were the whole context window, under-reporting every model by its output budget. Model info now carries the raw LiteLLM context window in `maxContextWindowTokens` (VS Code 1.139+ displays it independently; older hosts ignore the optional field). (`src/providers/liteLLMProviderRegistry.ts`)

## [2.5.11] - 2026-09-28

### ✨ Features

* **🚨 Surface abnormal stream terminations as chat errors instead of silent empty turns**: The VS Code language-model API has no finish-reason channel, so a `/responses` stream that ended `incomplete`/`failed` — or produced zero output — previously looked like a *successful empty response*, and Copilot silently retried the identical request (observed replaying a poisoned proxy cache 3×). Since server-side recovery (LiteLLM fallback-model chains) is the intended handler for these failures, anything abnormal reaching the client means that recovery did not engage — so the turn now ends with a typed `StreamAbnormalTerminationError` carrying the classification, finish reason, and guidance not to blindly retry. Decision rules: `ok`/`refusal` never throw; any turn that produced a tool call never throws (the tool call is the output); `no_terminal_event` throws only when no text arrived. Partial text emitted before a truncation stays rendered — the error replaces the silent amputation, and no synthetic marker text is injected into history. The message embeds a stable `[litellm-connector:abnormal-termination]` sentinel as a future redaction anchor. New escape hatch `litellm-connector.disableAbnormalTerminationErrors` restores the legacy log-only behavior. (`src/adapters/streaming/streamAbnormalTermination.ts`, `src/providers/liteLLMChatProvider.ts`, `src/config/configManager.ts`, `package.json`)

* **🚧 New `litellm-connector.disableLiteLLMResponseCaching` setting — proxy-level cache bypass**: LiteLLM's response cache was observed storing a truncated `/responses` result (stream broke upstream, bridge stamped `status: "incomplete"`) and replaying it byte-for-byte to every one of Copilot's silent retries, deterministically wedging the session. The existing `disableCaching` toggle could not help: it is model-gated, so the shared parameter strip removes the bypass whenever the model card's `supported_openai_params` lacks `cache` (the common case). The new toggle targets the **proxy** instead of the model — it stamps `extra_body.cache: { "no-cache": true, "no-store": true }` *after* the parameter strip, so no model card can defeat it: `no-cache` skips poisoned cache reads, `no-store` stops truncated turns from being cached at all. Anthropic prompt caching (`cache_control` breakpoints) is a separate mechanism and remains untouched, and the client's 400 strip-and-retry now also removes `no-store` for backends that reject cache controls. (`package.json`, `src/config/configManager.ts`, `src/providers/base/requestBuilder.ts`, `src/adapters/litellmClient.ts`, `src/types.ts`)

### 🐛 Fixes

* **✂️ Stop treating non-completed `/responses` terminals as silent successes**: The stream interpreter only recognized `response.completed` and `status: "refusal"`, so `response.incomplete`, `response.failed`, and completed frames carrying `status: "incomplete"` ended the turn as if nothing were wrong — a response cut off by `max_output_tokens` or a content filter rendered as a randomly short answer with no explanation. All three terminal shapes are now handled: buffered tool calls are flushed, usage is still captured for billing/telemetry, the finish reason carries `incomplete_details.reason` (or `failed`), and an untruncated `stream.responses_terminal_not_completed` warn records the cause. A new per-turn `stream.terminal_fingerprint` event classifies every turn as `ok`, `refusal`, `truncated`, `failed`, `empty_response`, or `no_terminal_event`, so "nothing came back" reports can be attributed from a single log line. (`src/adapters/streaming/liteLLMStreamInterpreter.ts`, `src/adapters/streaming/streamTerminalFingerprint.ts`)
* **🔎 Dump the sanitized terminal frame on abnormal `/responses` terminals**: When a bridge ends a stream with `status: "incomplete"`/`"failed"`, the real stop cause is often carried under nonstandard keys (observed live: Fable 5 cut after 8 reasoning tokens with `response.completed` + `status: "incomplete"` and no `incomplete_details.reason`) — invisible because payload logging truncates at ~200 chars and the warn event only extracted known fields. The interpreter now logs a `stream.responses_terminal_frame` warn containing the whole terminal `response` object with content-bearing fields stripped: `output[]` items are reduced to `{type, status}` summaries and the `instructions` system-prompt echo is dropped, while all unknown keys are preserved verbatim. (`src/adapters/streaming/terminalFrameDump.ts`, `src/adapters/streaming/liteLLMStreamInterpreter.ts`)
* **📊 Carry `cachedTokens` in the stream terminal fingerprint**: `stream.terminal_fingerprint` now includes the prompt cache-hit size from the usage payload, so anomalies like a ~290k-token prompt answered in ~1.5s can be sanity-checked (large cache hit vs. fabricated usage) directly from the single triage event. (`src/adapters/streaming/streamTerminalFingerprint.ts`)

### 🔙 Reverted

* **🪟 Withdraw the Agents window manifest opt-in** (unreleased, dev builds only): declaring `capabilities.agentsWindow.supported: true` + the `agentsWindowActivation` proposal made things worse in practice — the Agents window now reported the model as *not registered*, whereas before the opt-in the models worked there (just without fine-grained control). Both manifest entries are removed; the per-user override `"extensions.supportAgentsWindow": { "GethNet.litellm-connector-copilot": true }` remains the recommended path. (`package.json`)

### 🧹 Chores

* **🚀 Promote release version**: `2.5.11-dev4` → `2.5.11`. (`package.json`)

## [2.5.10] - 2026-09-18

### 🐛 Fixes
* **📏 Size commit-message diffs against the model's real context window**: The commit-message generator now resolves the selected VS Code model once and uses its reported `maxInputTokens` instead of relying on the commit provider's potentially empty registry. It applies a single adaptive 1,000–8,000-token output reserve, configurable through `litellm-connector.commitOutputTokenReserve`, and measures diff compaction with the same heuristic tokenizer used for prompts. Token-measured binary-search truncation guarantees the staged diff stays within budget for small-context models, while structured logs and the existing trim telemetry record any reduction.

* **📦 Restore cache-hit and reasoning token counts on the `/responses` endpoint**: Every model routed via `/responses` (Claude Fable/Mythos 5.1, GPT-5 family, ...) reported `cached_tokens: 0` and `reasoning_tokens: 0` on every turn — in the usage DataPart, estimated cost, and telemetry — even when LiteLLM was serving a healthy prompt-cache hit, giving the false impression that caching was not operational. The OpenAI Responses API (and LiteLLM's `ResponseAPIUsage`) name the breakdowns `input_tokens_details` / `output_tokens_details` (plural "tokens"), but the stream interpreter only read the singular `input_token_details` / `output_token_details`, so the lookup missed and the zero fallback was stamped in. The `response.completed` handler now accepts the spec plural form (preferred), the singular bridge variant, and Anthropic's root-level `cache_read_input_tokens` / `cache_creation_input_tokens` (previously only handled on `/chat/completions`), routing all three through the shared `normalizeUsagePayload()`. The `stream.responses_usage` trace now includes the cache and reasoning counts for direct triage. The `/chat/completions` path was unaffected. (`src/adapters/streaming/liteLLMStreamInterpreter.ts`)
* **🛡️ Prevent edit-tool capability overrides from blanking the model list on VS Code Stable ≥ 1.138**: VS Code 1.138.0 removed the Stable-only experiment that had been granting proposed-API access to marketplace extensions since 1.133 (microsoft/vscode#335038). The extension host guards `capabilities.editTools` with `checkProposedApiEnabled('chatProvider')` inside `$provideLanguageModelChatInfo`; without the grant that check throws and VS Code discards the provider's **entire** model list for the group. Any user with `find-replace` / `multi-find-replace` / `apply-patch` / `code-rewrite` values in `litellm-connector.modelCapabilitiesOverrides` would therefore see an empty picker after updating. The registry now reads the host-rewritten `enabledApiProposals` from the live extension description (the authoritative post-gating value — Insiders, OSS, extension-development hosts and `--enable-proposed-api` keep it; Stable marketplace installs empty it), and drops `editTools` when `chatProvider` is not granted while preserving `toolCalling` / `imageInput`. A single `warn` (`discovery.edit_tools_suppressed`) names the setting and the remedy. Fails closed when the extension cannot be looked up: losing an optional hint is always safer than losing every model. (`src/utils/modelCapabilities.ts`, `src/providers/liteLLMProviderRegistry.ts`, `package.json`)

### 📚 Documentation

* **📖 Correct BYOK-without-Copilot guidance**: Both READMEs told users to *keep* `chat.byokUtilityModelDefault` at `"GitHub Copilot"` or their models would vanish from the picker — that setting never affected picker visibility, and since VS Code 1.134 its default is `"copilot"`, which routes background utility calls (chat titles, commit messages, summaries) to Copilot models and surfaces a **"Sign in to use GitHub Copilot"** dialog when no Copilot token exists (microsoft/vscode#335347). Guidance now recommends `"mainAgent"` for signed-out use, documents the valid enum values, adds a **"What still requires Copilot"** table (Next Edit Suggestions, execution/search subagents, Agents-window subagents — microsoft/vscode#333802), and adds troubleshooting entries for the sign-in dialog and for the edit-tool / proposed-API constraint above. (`README.md`, `README.marketplace.md`)

### 🧹 Chores

* **🔧 Start next dev cycle**: `2.5.9` → `2.5.10-dev1`. (`package.json`)
* **🔧 Start next dev cycle**: `2.5.10-dev1` → `2.5.10-dev2`. (`package.json`)
* **📦 Upgrade `@vscode/vsce` to `^4.0.0`**: The dev-only packaging devDependency moves from `^3.7.0` to `^4.0.0`, tracking the current scoped VSCE tooling used for local packaging and the pinned publish workflow. (`package.json`)
* **🚀 Promote release version**: `2.5.10-dev2` → `2.5.10`. (`package.json`)

## [2.5.9] - 2026-09-13

### 🐛 Fixes

* **🖼️ Fix image/PDF attachments dropped on `/responses` (#154)**: The `/responses` adapter forwarded Chat-Completions content parts (`image_url`, `file`) verbatim, but the Responses API — and LiteLLM's bridge for Anthropic/Bedrock/Vertex/Gemini — only understands `input_text` / `input_image` / `input_file`, so vision prompts silently lost their screenshots on bridged providers and were malformed for native OpenAI. Each user/assistant turn now becomes exactly ONE `message` item whose content is translated part-by-part into Responses-native types (all-text turns keep LiteLLM's plain-string shortcut; `cache_control` stamps survive on the translated part). The body also now sends `max_output_tokens` — the Responses-API name for the output cap — instead of the chat-only `max_tokens`, which LiteLLM filtered as unknown (so the cap was never enforced on this route), and stops emitting `frequency_penalty` / `presence_penalty` / `stop` / `stream_options` for the same reason. The `cache_control`-rejection retry now strips stamps from inside `/responses` content parts. (`src/adapters/responsesAdapter.ts`, `src/adapters/litellmClient.ts`, `src/utils/promptCacheControl.ts`, `src/types.ts`)
* **🧪 Fix EADDRINUSE CI flake with ephemeral mock ports**: The `MockLiteLLMBackend` suite bound a fixed port (45000) that sits inside the kernel's ephemeral port range (32768–60999 on Linux), racing against outbound client sockets the kernel assigns from the same pool — an `EADDRINUSE` collision that intermittently failed CI and, because the failed teardown hook aborted the suite, suppressed the remaining 44 tests (985 vs 1030 passing). The mock backend now supports `port: 0` (kernel-assigned) and reports the actual bound port via `getBaseUrl()`; tests assert URL shape instead of hard-coded ports. Collisions are now impossible by construction. (`src/test/integration/mockLiteLLMBackend.ts`, `src/test/integration/mockLiteLLMBackend.test.ts`)

### 🧹 Chores

* **🔀 Decouple Marketplace and Open VSX publish jobs**: The two registry publishes ran as sequential steps in one `publish-marketplace` job, so a late Open VSX failure failed the whole job *after* Marketplace had already published — forcing a full re-run (re-building the VSIX, re-billing Actions minutes) just to retry one registry. They are now independent parallel jobs (`publish-marketplace`, `publish-openvsx`), each with its own download/validate step and 3-attempt retry loop; either can be re-run alone from the Actions UI, and `--skip-duplicate` keeps retries idempotent. (`.github/workflows/release.yml`)
* **👥 Credit all contributors in package metadata**: `package.json` `contributors` listed only `amwdrizz` while `main` history and `.all-contributorsrc` credit three authors; `FPA-DavidTai` and `kud-csi` are now included. `maintainers` remains `amwdrizz` alone. (`package.json`)
* **🚀 Promote release version**: `2.5.9-dev1` → `2.5.9`. (`package.json`)

## [2.5.8] - 2026-09-11

### 📊 Improvements

- **📉 Reduce PostHog event volume**: Aggregate model attempts and successful inline completions in bounded 15-minute windows, remove duplicate failure events, and consolidate startup metadata. Chat outcomes and failures remain immediate; no sampling or user configuration is required.

### 🐛 Fixes

* **⏱️ Stop the inactivity watchdog from aborting live streams during extended reasoning (#151)**: The streaming inactivity timeout (`litellm-connector.inactivityTimeout`, default 60s) was anchored to *yielded SSE payloads* — it only reset when the decoder emitted a complete, parseable `data:` event. During extended reasoning, a model can stream keep-alive/comment frames (`: ping`), partially-buffered events, or nothing displayable for longer than the window while the connection is perfectly healthy; the watchdog starved, fired, and `controller.abort()` killed the stream mid-reasoning (observed on Fable 5.1: a 265k-token request emitted only 25 output tokens before the abort). Liveness is now anchored to **raw chunk arrival** — every resolved `reader.read()` that returns bytes resets the watchdog via a new optional `onActivity` callback on `decodeSSE` — so only a genuinely silent connection (zero bytes for the full window) is aborted. Raising the timeout remains a valid knob for true server-side silence, but keep-alive-only reasoning phases can no longer be misread as a dead connection. (`src/adapters/sse/sseDecoder.ts`, `src/providers/liteLLMChatProvider.ts`)

### 🧹 Chores

* **🧪 Roll in the mocha 12 test adapter upgrade (Dependabot #148)**: Bumped the dev-only `mocha` dependency from `^11.8.0` to `^12.0.0` on the watchdog-fix branch, absorbing the pending Dependabot PR. mocha 12 (released 2026-08-31) turns its `Base` reporter into an ES class — the exact break that motivated the in-repo version-agnostic `JunitSpecReporter` (v2.5.6), which `extends` mocha's built-in `Spec` reporter and therefore constructs correctly on both mocha 11 (function-style Base) and mocha 12 (class-style Base). Full suite verified under mocha 12: 1,011 passing / 0 failing with unchanged coverage (91.79% lines), and the JUnit XML artifact CI uploads (`tests="1011" failures="0"`) renders correctly. (`package.json`)

* **🛠️ Harden marketplace publish pipeline**: The `publish-marketplace` release job invoked unpinned `npx vsce`, which silently resolved the deprecated unscoped `vsce@2.15.0` from the registry (the job never installs dependencies) — a 2022-era tool with a hard 3-minute socket timeout and no retry. A transient Marketplace handshake stall on `/_apis/gallery` then hard-failed both publish attempts for `rel/v2.5.6` (`Request timeout: /_apis/gallery`). Publish steps now use the scoped, pinned `@vscode/vsce@3.9.2` (matching the local devDependency) and `ovsx@1.1.1`, wrap the publish in a 3-attempt retry loop with 60s backoff, and pass `--skip-duplicate` so retries are idempotent (the gallery 409s duplicate versions). Also un-gated the Codecov uploads from failing Dependabot PR CI: Dependabot runs never receive secrets, so the upload always fails with "Token required because branch is protected" — build and test steps still gate those PRs. (`.github/workflows/release.yml`, `.github/workflows/ci.yml`)

## [2.5.7] - 2026-09-11

### 🐛 Fixes

* **🧠 Reasoning/thinking blocks surfaced on the `/responses` endpoint (#149)**: The stream interpreter listened for `/responses` reasoning event names LiteLLM never emits (`response.output_reasoning.delta`, raw Anthropic `content_block_*`), so thinking from every non-OpenAI reasoning model routed via `/responses` (Claude Fable 5.1, Z.ai GLM, DeepSeek, ...) was silently dropped — the model reasoned (usage reported `reasoning_tokens`) but no thinking block ever rendered, and Anthropic signature continuity data was lost. A new `responsesReasoningEvents.ts` module maps the real LiteLLM bridge sequence (`output_item.added`/`output_item.done` with `item.type "reasoning"`, `reasoning_summary_text.delta`, and the native OpenAI `reasoning_text.delta` alias) to thinking parts, capturing `encrypted_content`/`signature` continuity metadata compatible with the existing multi-turn replay path. Reasoning items can no longer fall into the tool-call "legacy flush-all" branch (which would drain pending tool buffers early). The request side now sends `reasoning: { effort, summary: "auto" }` when effort is set and adaptive `thinking` is absent, so native OpenAI o-series/gpt-5 models return summary text instead of only `reasoning_tokens`. Tests previously asserting the fictional events were rewritten against the real sequence. The `/chat/completions` reasoning path is unchanged. (`src/adapters/streaming/responsesReasoningEvents.ts`, `src/adapters/streaming/liteLLMStreamInterpreter.ts`, `src/adapters/responsesAdapter.ts`, `src/types.ts`)

## [2.5.6] - 2026-09-08

### 🐛 Fixes

* **🤖 Claude Fable 5.1 / Mythos 5.1 compatibility (#146)**: Four breaking changes on `claude-fable-5-1` and `claude-mythos-5-1` no longer cause hard failures or silent regressions. **Forced `tool_choice`** (`ToolMode.Required`) is now downgraded to `"auto"` before the request is sent — both endpoints were affected because LiteLLM translates OpenAI's `{type:"function", function:{name}}` into Anthropic's `{type:"tool"}`, which these models reject with a 400. **Front-trimming now strips retained `thinking_blocks`** ("keep-tail compaction"): Fable 5.1 thinking blocks are bound to the conversation prefix that produced them, so replaying them after the trimmer removed earlier messages would fail with "The block is bound to a different conversation" on enforced accounts. **The one-shot continuity retry** now also recognizes the Fable 5.1-specific rejection strings (`bound to a different conversation`, `prefix_binding_mismatch`, `model_binding_mismatch`) instead of relying on generic `"invalid" + "thinking block"` overlap. **`stop_reason: "refusal"`** — which arrives with HTTP 200 — is now detected on both endpoints and logged instead of being treated as an ordinary completion. (`src/providers/base/requestBuilder.ts`, `src/providers/base/thinkingBlockRetry.ts`, `src/providers/base/parameterFiltering.ts`, `src/adapters/streaming/liteLLMStreamInterpreter.ts`, `src/adapters/tokenUtils.ts`)
* **🎚️ Strip sampling params for Fable 5.1 via static denylist**: `claude-fable-5-1` and `claude-mythos-5-1` were added to `KNOWN_PARAMETER_LIMITATIONS` (`temperature`, `top_p`, `top_k` — these models 400 on non-default values), covering proxies whose model cards omit or misreport `supported_openai_params`. Explicit model-card lists still win over the static fallback. (`src/providers/base/parameterFiltering.ts`)
* **🧭 Unify Fable 5.1 model-ID matching across all guards**: The forced-`tool_choice` downgrade and the sampling-param denylist previously matched model IDs differently — the boundary regex missed snapshot and Bedrock aliases (`claude-fable-5-1@20260801`, `anthropic.claude-fable-5-1-v1:0`, `us.anthropic.…`), while the substring denylist over-matched a hypothetical `claude-fable-5-10`. Both guards now share a single boundary-aware `isFable51Family()` helper in `src/utils/modelUtils.ts`, so an aliased Fable 5.1 can never get its sampling params stripped while a forced `tool_choice` (a hard 400 on these models) still goes out. A parity test enforces the two guards agree, the enforcing mock rejects the aliased shapes on the wire, and conservative over-matching (`claude-fable-51`) is retained since a false positive only costs the soft downgrade while a missed alias hard-fails. (`src/utils/modelUtils.ts`, `src/providers/base/requestBuilder.ts`, `src/providers/base/parameterFiltering.ts`, `src/test/integration/mockLiteLLMBackend.ts`)
* **🧪 Replace third-party JUnit reporters with an in-repo, version-agnostic reporter**: CI crashed with `TypeError: Class constructor Base cannot be invoked without 'new'` because `mocha-junit-reporter@2.2.1` and `mocha-multi-reporters@1.5.1` construct mocha's Base reporter as a plain function invocation — legal on mocha 11 (function-style Base) but a hard error on mocha 12 (released 2026-08-31), where Base is an ES class. Since `package-lock.json` is deliberately volatile (rebuilt on demand), CI's fresh resolution could pull the new major at any time. The new `JunitSpecReporter` (`src/test/junitSpecReporter.ts`) extends mocha's built-in `Spec` — a class `extends` clause constructs correctly whether the parent is mocha 11's function-style or mocha 12's class-style reporter — and writes the JUnit XML itself, re-rendering the full document on every suite completion so a crashed run still leaves a parseable artifact for the Codecov upload. Verified end-to-end against a real mocha 12.0.0 installation (construction, totals, failure escaping, skipped handling) and against mocha 11 in the full suite. (`src/test/junitSpecReporter.ts`, `src/test/junitSpecReporter.test.ts`, `.vscode-test.mjs`, `package.json`)

### 🧹 Chores

* **🗑️ Remove dead V2 message pipeline**: The unified request path (`buildOpenAIChatRequest` + endpoint-level `/responses` transform) has been the only live pipeline since the V1/V2 split was collapsed; the orphaned V2 message conversion stack was never called by any provider. Removed `buildV2ChatRequest`, `normalizeMessagesForV2Pipeline`, `convertV2MessagesToProviderMessages`, `convertV2MessagesToOpenAI`, `convertV2MessagesToTransportMessages`, `validateV2Messages`, `trimV2MessagesForBudget`, `countTokensForV2Messages`, and the `v2OpenAIMessageConverter.ts` / `messageConverter.ts` modules (~2,700 lines including their tests). `v2Types.ts` now exports only the live `V2EmittedPart` stream contract. (`src/providers/base/requestBuilder.ts`, `src/providers/liteLLMProviderBase.ts`, `src/utils.ts`, `src/adapters/tokenUtils.ts`, `src/providers/v2Types.ts`)
* **🚀 Promote release version**: Promoted the package version from `2.5.6-dev1` to `2.5.6`. (`package.json`)

### 🧪 Tests

* Added regression coverage for the Fable 5.1 fixes: forced-`tool_choice` downgrade for fable/mythos model IDs with preservation on other models, the three new continuity-rejection error strings, static sampling-param stripping (including provider-prefixed IDs and model-card precedence), refusal detection in both chat-completions and `/responses` stream shapes, and thinking-block stripping during front-trim (preserved when no trim occurs). (`src/providers/test/liteLLMProviderBase.requestBuilder.test.ts`, `src/providers/base/test/thinkingBlockRetry.test.ts`, `src/providers/test/parameterValidation.test.ts`, `src/adapters/streaming/test/liteLLMStreamInterpreter.test.ts`, `src/adapters/test/tokenUtils.test.ts`)
* Added a Fable 5.1 ID-matching matrix (bare, provider-prefixed, snapshot, Bedrock dot-namespaced, regional; plus adjacent-family and lookalike negatives) for the shared `isFable51Family()` helper, a guard-parity test asserting the `tool_choice` downgrade and sampling denylist agree on every probed ID, aliased-ID downgrade tests through the real `RequestBuilder`, and a wire test piping a Bedrock-alias request through the enforcing mock. (`src/utils/test/modelUtils.test.ts`, `src/providers/test/parameterValidation.test.ts`, `src/providers/test/liteLLMProviderBase.requestBuilder.test.ts`, `src/test/integration/mockLiteLLMBackend.test.ts`)
* The mock LiteLLM backend now enforces real Fable 5.1 server-side rejections (forced `tool_choice` in both Anthropic and OpenAI shapes, non-default sampling params → 400) and captures request bodies on both endpoints. A new `Fable 5.1 Wire Compatibility` integration suite pipes real `RequestBuilder` output through the enforcing mock, proving the extension produces wire shapes the actual Anthropic backend accepts — without spending API credits. (`src/test/integration/mockLiteLLMBackend.ts`, `src/test/integration/mockLiteLLMBackend.test.ts`)
* Removed the test files and suites that exclusively covered the deleted dead V2 pipeline; equivalent behaviors remain covered through the live `convertMessages` / stream-interpreter paths. Suite count dropped from 1,057 to 985 while all four coverage categories improved (91.65% lines from 91.50%).

## [2.5.5] - 2026-08-29

### 🚀 Features

* **📄 Send PDFs as `file.file_data` instead of dropping them (#89) (#140)**: Binary PDF content parts are now encoded as `{ type: "file", file: { filename, file_data } }` data URIs and forwarded on both chat and `/responses` requests, instead of being silently dropped. Azure rejects `application/pdf` inside `image_url` ("Expected … an image MIME type"), so PDFs use the `file.file_data` shape while images keep `image_url` — this is the only shape accepted across Azure, Vertex Gemini, and Bedrock/Vertex Claude. Ephemeral prompt-cache stamping now also recognizes trailing `file` content items. Thanks to [@FPA-DavidTai](https://github.com/FPA-DavidTai) for the contribution. (`src/adapters/dataUriContentItem.ts`, `src/adapters/messageConverter.ts`, `src/adapters/v2OpenAIMessageConverter.ts`, `src/adapters/responsesAdapter.ts`, `src/types.ts`, `src/utils.ts`, `src/utils/promptCacheControl.ts`)
* **⚙️ Configurable commit message prompts (#142) (#143)**: Added `litellm-connector.commitSystemPromptOverride` and `litellm-connector.commitMessagePromptOverride` settings so the git commit message system/style prompts can be customized per workspace. A new `resolvePrompt()` helper trims overrides and falls back to the built-in defaults when unset or whitespace-only; the resolved prompts are also used for token-budget calculations so context trimming stays accurate. Existing users with no overrides configured see no behavior change. Thanks to [@kud-csi](https://github.com/kud-csi) and [@amwdrizz](https://github.com/amwdrizz) for the contribution. (`src/utils/prompts.ts`, `src/config/configManager.ts`, `src/types.ts`, `src/commands/generateCommitMessage.ts`, `src/providers/liteLLMCommitProvider.ts`, `package.json`)

### 🐛 Fixes

* **🖼️ Fix broken `@amwdrizz` contributor avatar (#139) (#141)**: The contributor avatar URL used a GitHub login instead of a numeric user id, causing the `/u/<login>` endpoint to 302-redirect to the GitHub homepage (`text/html`) instead of serving an image. Swapped to the numeric id (`1386055`) across `.all-contributorsrc`, `README.md`, and `CONTRIBUTORS.md`. Docs-only change. Thanks to [@amwdrizz](https://github.com/amwdrizz) for the contribution.

### 🧹 Chores

* **✅ Add PR review tooling and LiteLLM API schema reference**: Added the `PR Reviewer` custom agent (`.github/agents/pr-reviewer.agent.md`), a matching `/pr` prompt, `code-review.instructions.md` (condensed review-gate checklist for `src/**`), and a post-edit auto-format hook (`scripts/hooks/format-after-edit.mjs`). Renamed `LiteLLM_API.json` to `LiteLLM_API-v1.82.3.json` and added `LiteLLM_API-v1.97.json` as an up-to-date API schema reference for reviewers/agents. (`.github/agents/pr-reviewer.agent.md`, `.github/prompts/pr.prompt.md`, `.github/instructions/code-review.instructions.md`, `.github/hooks/format-on-edit.json`, `scripts/hooks/format-after-edit.mjs`)
* **🧾 Normalize line endings to LF**: Added `.gitattributes` (`* text=auto eol=lf`) after `package.json` and `scripts/test-coverage.mjs` were committed with CRLF line endings (both files are Prettier-ignored, so CRLF was never normalized). Prevents future cross-platform diff noise.
* **🪟 Fix Windows test-runner spawn**: `scripts/test-coverage.mjs` now passes `shell: true` to `spawn` on `win32`, since Windows resolves `node_modules/.bin` shims via `.cmd` files that otherwise fail with `ENOENT`. (`scripts/test-coverage.mjs`)

### 🧪 Tests

* Added regression coverage for PDF encoding/decoding across both message converters and the `/responses` adapter, ephemeral cache-control stamping on `file` content items, prompt override resolution edge cases (undefined/empty/whitespace/multiline), config defaults and reads for the two new commit-prompt settings, and command/provider wiring that verifies overrides reach the actual request messages. Also hardened the mock-backend connection-refused assertion to check `err.code === "ECONNREFUSED"` in addition to message text, for cross-platform reliability. (`src/adapters/test/dataUriContentItem.test.ts`, `src/adapters/test/messageConverter.test.ts`, `src/adapters/test/responsesAdapter.test.ts`, `src/utils/test/promptCacheControl.test.ts`, `src/utils/test/utils.test.ts`, `src/utils/test/prompts.test.ts`, `src/config/test/config.test.ts`, `src/commands/test/generateCommitMessage.test.ts`, `src/providers/test/liteLLMCommitProvider.test.ts`, `src/test/integration/mockLiteLLMBackend.test.ts`)

## [2.5.4] - 2026-08-24

### 🚀 Features

* **⚡ Enable Anthropic prompt caching for eligible models (#138)**: Requests now add a root `cache_control: { type: "ephemeral" }` breakpoint when an Anthropic/Claude model advertises `cache_control` in `supported_openai_params`. This keeps prompt caching opt-in by model card, avoids stamping incompatible providers, and preserves the behavior across chat and `/responses` request shapes. Thanks to [@FPA-DavidTai](https://github.com/FPA-DavidTai) for the contribution.
### 🐛 Fixes

* **♻️ Make prompt-cache retries safe**: Requests that reject `cache_control` now remove prompt-cache controls before retrying, without removing unrelated LiteLLM gateway-cache settings. (`src/adapters/litellmClient.ts`)
* **📊 Capture Anthropic cache usage**: Root-level `cache_creation_input_tokens` and `cache_read_input_tokens` are now mapped into usage data and token accounting, making prompt-cache activity visible to telemetry and cost reporting. (`src/adapters/streaming/liteLLMStreamInterpreter.ts`)

### 🧪 Tests

* Added regression coverage for model-card eligibility, chat and `/responses` payloads, V1/V2 message conversion, rejection recovery, cache usage mapping, and sanitized transport logging. The merged PR reports 1,029 passing tests with 91.20% statements/lines coverage.

### 🧹 Chores

* **🖥️ Improve test isolation**: `test-coverage.mjs` now selects an unused X display when invoking `xvfb-run`, avoiding collisions with stale or parallel sessions. (`scripts/test-coverage.mjs`)
* **🚀 Promote release version**: Promoted the package version to `2.5.4`. (`package.json`)

## [2.5.3] - 2026-08-21

### 🐛 Fixes

* **🧠 Preserve adaptive Claude thinking through retries (#137)**: Adaptive Claude requests now retain their native `thinking` representation, summarized display mode, and selected effort across the initial request, cached and live effort fallbacks, continuity retries, and context-overflow rebuilds. Flat `reasoning_effort` remains the compatibility path for other model families. Unsupported native reasoning fields are removed together, and continuity errors no longer trigger the effort fallback ladder. Thanks to [@FPA-DavidTai](https://github.com/FPA-DavidTai) for the contribution. (`src/providers/base/reasoningRetryState.ts`, `src/providers/base/reasoningTransport.ts`, `src/providers/liteLLMProviderBase.ts`, `src/adapters/litellmClient.ts`)

### 🧪 Tests

* Added regression coverage for native adaptive retry state, effort fallback, overflow rebuilds, continuity handling, unsupported-parameter recovery, and sanitized reasoning telemetry. (`src/providers/base/test/reasoningRetryState.test.ts`, `src/providers/test/liteLLMProviderBase.test.ts`, `src/providers/base/test/transport.fallback.test.ts`)

### 🧹 Chores

* **🚀 Promote release version**: Promoted the package version to `2.5.3`. (`package.json`)

## [2.5.2] - 2026-08-20

### 🐛 Fixes

* **🧼 Keep native model rows price-free**: Removed inline pricing from the VS Code model dropdown while retaining pricing in picker details, hovers, cost metadata, and extension-owned model pickers. (`src/providers/liteLLMProviderRegistry.ts`)
* **🧠 Fix thinking-block replay across model switches**: Switching models mid-session no longer hard-fails when the previous model's reasoning continuity is replayed. Serialized thinking blocks were missing Anthropic's required `type` discriminant and, for the real streaming shape, could emit a signature with no `thinking` text — either defect made the next model reject the whole turn. Blocks are now always complete wire objects. (`src/types.ts`, `src/utils.ts`)
* **🔗 Recombine split streaming reasoning**: LiteLLM's chat endpoint streams visible reasoning text and its signature as separate parts. Message normalization now pairs adjacent thinking text with the signature that follows it, producing one complete `{ type, thinking, signature }` block. Pairing is strictly adjacent — any text, data, tool-call, or tool-result part clears unpaired text so a later signature cannot bind to the wrong block. Orphaned signatures are omitted instead of serialized invalidly. (`src/utils.ts`)
* **♻️ Recover once from continuity rejection**: A recognized HTTP 400 that specifically rejects prior-turn continuity now triggers exactly one retry with message-level `thinking_blocks` removed. Valid continuity is always attempted first — nothing is stripped based on model names or capability guesses. Authentication, authorization, quota, cancellation, context overflow, 5xx, and network failures are excluded so the retry cannot mask unrelated errors. (`src/providers/base/thinkingBlockRetry.ts`, `src/providers/liteLLMProviderBase.ts`)
* **🔒 Keep redaction durable across overflow rebuilds**: Context-overflow retries rebuild the request from the original VS Code history, which previously restored continuity that had just been rejected. The rebuilt request now re-strips continuity when a redaction is already in effect. (`src/providers/liteLLMProviderBase.ts`)
* **🎚️ Keep adaptive reasoning fields coherent**: During reasoning-effort fallback, `reasoning_effort` and `output_config.effort` now stay synchronized, and adaptive `thinking`/`output_config` are dropped together when effort becomes absent or `none`. Adaptive fields are never created on a non-adaptive request. (`src/providers/liteLLMProviderBase.ts`)

### 🛡️ Preserved behavior

* Continuity redaction removes only message-level `thinking_blocks`; top-level `reasoning_effort`, adaptive `thinking`, `output_config`, tools, `stream_options`, and `extra_body` are retained. Responses-routed requests keep endpoint-native `reasoning: { effort }`, and the existing `/responses` → `/chat/completions` fallback routing and retry count are unchanged. (`src/adapters/responsesAdapter.ts`, `src/providers/base/transport.ts`)

### 🧪 Tests

* Added regression coverage for complete block serialization, streamed text/signature recombination, adjacency boundaries, and orphan omission. (`src/utils/test/messageNormalization.test.ts`)
* Added unit coverage for continuity detection, redaction immutability, and narrow HTTP 400 error classification. (`src/providers/base/test/thinkingBlockRetry.test.ts`)
* Added live-path coverage for the one-shot continuity retry, unrelated-failure exclusion, composed include-usage + continuity retries, overflow persistence, adaptive effort synchronization, and an end-to-end stream-to-model-switch round trip using the real stream interpreter. (`src/providers/test/liteLLMProviderBase.test.ts`)
* Added coverage proving the configured endpoint fallback preserves native reasoning and continuity across both attempts. (`src/providers/base/test/transport.fallback.test.ts`)

### 🧹 Chores

* **🧯 Tighten thinking-block typing**: `OpenAIThinkingBlock` is now a discriminated union, making a type-less or signature-only normal block unrepresentable. The Responses adapter narrows by `type` instead of optional-field casts, with identical emitted wire behavior. (`src/types.ts`, `src/adapters/responsesAdapter.ts`)

* **🚀 Promote release version**: Promoted the package version to `2.5.2`. (`package.json`)

## [2.5.1] - 2026-08-19

### 🚀 Features

* **🧩 Configure model-aware inline completion endpoints**: LiteLLM provider groups can now expose an optional OpenAI-compatible FIM endpoint, preserving configured paths such as `/v1`; discovered models publish the resolved endpoint for downstream VS Code inline-completion support. (`package.json`, `src/providers/liteLLMProviderRegistry.ts`)
* **🎯 Support model-specific completion routing**: Model overrides can provide `completionsUrl`, taking precedence over the group endpoint before falling back to the configured LiteLLM group URL plus `/completions`. (`src/config/modelOverrides.ts`, `src/providers/base/completionsUrl.ts`)

### 🧪 Tests

* Added coverage for endpoint derivation, `/v1` path preservation, URL precedence, and invalid URL fallback. (`src/providers/base/completionsUrl.test.ts`)

### 🧹 Chores

* **🚀 Promote release version**: Promoted the package version to `2.5.1`. (`package.json`)

## [2.5.0] - 2026-08-19

### 🚀 Features

* **🔍 Distinguishable third-party consumer display**: The `family` field on `LanguageModelChatInformation` now carries `<backendName>/<modelName>` instead of the upstream `litellm_provider`. This enables third-party extensions like Cline that call `vscode.lm.selectChatModels()` to render distinct labels for both backends and individual models — instead of duplicate provider rows that hide the backend and model. The native VS Code picker grouping via `(vendor, groupName)` is unchanged. (`src/providers/liteLLMProviderRegistry.ts`)

### 🐛 Fixes

* **🔧 Group name propagation**: Fixed a bug where user-supplied group names (from VS Code 1.120's group picker) were not propagated to `session.backendName` during model discovery. This caused the `family` field to always use the derived hostname instead of the user-entered label. (`src/providers/liteLLMProviderRegistry.ts`)

### 🧪 Tests

* Added regression coverage for the new `family` field semantics across three scenarios: hostname-derived backends (e.g., `example/gpt-4o`), port-bearing URLs (e.g., `localhost:4000/gpt-4o`), and user-supplied group names (e.g., `Staging Proxy/gpt-4o`). (`src/providers/test/liteLLMProviderBase.modelDisplay.test.ts`)

### 🧠 Reasoning continuity

* **🔐 Preserve encrypted thinking state**: Assistant thinking summaries, signatures, and redacted reasoning state are preserved across turns and translated to LiteLLM Responses reasoning input without exposing opaque data as ordinary assistant text. (`src/utils.ts`, `src/adapters/responsesAdapter.ts`)

### 🧭 Model metadata

* **🧾 Improve picker context**: Model discovery now exposes neutral provider route information, conditional override or blocked-model warnings, blocked status icons when supported, and numeric pricing multipliers while preserving existing pricing labels. (`src/providers/liteLLMProviderRegistry.ts`, `src/utils/pricingCalculator.ts`)
* **🛠️ Add explicit edit-tool hints**: Model capability overrides now accept `find-replace`, `multi-find-replace`, `apply-patch`, and `code-rewrite`; unknown values are ignored and edit-tool support is never inferred from model names. (`src/config/configManager.ts`, `src/types.ts`)

### 🧹 Chores

* **🚀 Promote release version**: Promoted the package and lockfile metadata to `2.5.0` for the stable release. (`package.json`, `package-lock.json`)

## [2.4.1] - 2026-08-04

### 🐛 Fixes

* **✍️ Normalize commit model IDs**: `commitModelIdOverride` now strips the `litellm-connector/` vendor prefix when reading the setting, so IDs copied directly from the model picker work with SCM commit-message generation. Commit model resolution now enumerates discovered backend models and supports namespaced LiteLLM model names. Fixes #127. (`src/config/configManager.ts`, `src/providers/liteLLMCommitProvider.ts`)

### 🧪 Tests

* Added regression coverage for prefixed and unprefixed model ID settings and commit model resolution across namespaced registry entries.

### 🧹 Chores

* **🔧 Version bump**: `package.json` version updated to `2.4.1`.

## [2.4.0] - 2026-08-03

### 🚀 Features

* **🧩 Expand `modelOverrides` for mode, tokens, and params (#124)**: Opt-in `modelOverrides` now let self-hosted LiteLLM gateways with incomplete `/model/info` cards patch additional metadata fields at discovery time — `mode`, `max_input_tokens`, `max_output_tokens`, `max_tokens`, and `context_window_tokens`. The previously parsed `supportedOpenaiParams` is now actually applied as a full-list replacement onto `supported_openai_params`, and an explicit `supported_openai_params` value wins over static family denylists in parameter filtering. Requires `enableModelOverrides: true`; `forceResponsesEndpoint` still forces `chat` → `responses` after overrides. Settings schema and README examples updated; `modelOverrides.json` remains empty (no bundled cards). Closes #123. Thanks to @FPA-DavidTai for the contribution! (`src/config/modelOverrides.ts`, `src/providers/base/parameterFiltering.ts`, `src/types.ts`, `README.md`, `package.json`)

### 👥 Community

* **✨ Add All Contributors recognition (#125)**: Adopted the [All Contributors](https://allcontributors.org/) specification to acknowledge contributions across code, docs, ideas, and reviews. Added `.all-contributorsrc`, expanded `CONTRIBUTORS.md`, and added a contributors section to the README with automation scripts wired into `package.json`.
* **🙌 Welcome new contributor**: Added [@FPA-DavidTai](https://github.com/FPA-DavidTai) to the contributor roster for the `modelOverrides` expansion work.

### 🧪 Tests

* Added coverage for expanded `modelOverrides` behavior — mode/token overrides, `supported_openai_params` full-list replacement, and explicit-params precedence over family denylists. (`src/config/test/modelOverrides.test.ts`, `src/providers/test/parameterValidation.test.ts`)

### 🧹 Chores

* **🔧 Version bump**: `package.json` version updated to `2.4.0`.

## [2.3.0] - 2026-08-01

### 🚀 Features

* **📋 Restore fully qualified model-ID picker copying**: The available-model picker now exposes discovered LiteLLM models for copying into VS Code BYOK settings, including the required `litellm-connector/` selector prefix.
* **🧭 Improve model picker readability**: Models are presented as `<group> :: <display name>` with the complete selectable ID on the secondary line, while provider pricing and token limits remain in the model details.

### 🧹 Chores

* **🛡️ Add stale pull request cleanup**: Repository automation now marks inactive pull requests stale after 21 days and closes them after an additional 7 days, with documented exemptions.
* **📚 Clarify BYOK release guidance**: Release and contributor documentation now covers provider-group configuration, model selection, development-version workflows, and the release process.

### 🧪 Tests

* Added regression coverage for successful per-group discovery snapshots, fully qualified model-ID copying, selector-prefix normalization, and readable picker fields.

## [2.2.3] - 2026-07-31

### 🚀 Features

* **💬 Idle-time review prompt for engaged users**: After 10 successful chat turns and 5 minutes of idle time, the extension now offers a non-modal notification to leave a Marketplace review. Users can defer, permanently opt out, or accept to open the extension page. All state is stored in `globalState` (no remote flags or user-identifying telemetry). Telemetry events `review_prompt_eligible` and `review_prompt_choice` are emitted through the existing consent-aware adapter. (`src/engagement/reviewPromptService.ts`)
* **🛠️ Dev-only review prompt reset command**: A new `litellm-connector.dev.resetReviewPrompt` command (visible in the Command Palette as **LiteLLM (Dev): Dev Reset Review Prompt**) clears all durable review-prompt state (`installDate`, `successfulTurns`, `doNotAskAgain`) for local testing. The command is gated on a `litellm-connector.isDevBuild` context key that is `true` only when the installed extension reports a `-devN` version suffix; production builds never surface the command and the handler re-checks the live version at invocation time as a defense-in-depth guard. (`src/commands/devTools.ts`, `package.json`)
* **🔕 Session-scoped "Maybe Later" suppression**: Clicking "Maybe Later" or dismissing the review notification now suppresses further prompts for the remainder of the active VS Code session only. The deferral is tracked in memory via `vscode.env.sessionId` and is never persisted to durable `globalState`, so a restart treats the user as if they had never deferred and the eligibility cycle restarts. (`src/engagement/reviewPromptService.ts`)

### 🐛 Fixes

* **🛡️ Stop re-prompting after "Maybe Later" when a chat starts while the notification is displayed**: `showPromptIfEligible()` now re-checks session deferral at the display boundary as defense-in-depth. Previously, a 5-minute idle timer armed while the notification was already on screen (e.g. a chat started during the `await showInformationMessage()` window) could fire after the user deferred and re-prompt despite the "Maybe Later" choice. (`src/engagement/reviewPromptService.ts`)

### 🔧 Tweaks

* **🔗 Marketplace review deep-link**: The "Leave a Review" action now opens `https://marketplace.visualstudio.com/items?itemName=GethNet.litellm-connector-copilot&ssr=false#review-details` so users land directly on the rating and review form instead of the generic extension page. (`src/engagement/reviewPromptService.ts`)

### 🧪 Tests

* Added comprehensive TDD suite for review prompt service covering eligibility thresholds, idle timer cancellation, prompt choices (Leave a Review / Don't Ask Again / Maybe Later), persistent state, and disposal. (`src/engagement/test/reviewPromptService.test.ts`)
* Added regression coverage for session-scoped suppression, dismissal behavior, re-prompting after a session change, and the "Maybe Later" race when a chat starts while the notification is displayed. (`src/engagement/test/reviewPromptService.test.ts`)
* Added tests for review prompt telemetry event shapes and automatic enrichment in `TelemetryService`. (`src/telemetry/test/telemetryService.test.ts`)
* Added PostHog adapter test verifying review prompt telemetry is suppressed when telemetry is disabled. (`src/telemetry/test/posthogAdapter.test.ts`)
* Added chat provider test proving start and success hooks are called exactly once for a successful chat response. (`src/providers/test/chatProvider.test.ts`)
* Added activation test verifying the review prompt service is initialized and injected without requiring global state. (`src/test/integration/extension.test.ts`)
* Added `devTools` test suite covering `isDevVersion` version-suffix matching, `setDevBuildContextKey` context-key setting (dev, production, and lookup-throws paths), always-register behavior, state reset on dev builds, and the handler's defense-in-depth no-op when a production build replaces a dev registration. (`src/commands/test/devTools.test.ts`)

### 🧠 Provider & Telemetry

* **Typed telemetry capture methods**: Added `captureReviewPromptEligible` and `captureReviewPromptChoice` to `TelemetryService` with snake_case event properties (`install_date`, `successful_turn_count`, `choice`). Properties route through the existing consent-aware PostHog adapter. (`src/telemetry/telemetryService.ts`)
* **Base provider injection point**: `LiteLLMProviderBase` now exposes `setReviewPromptService()` for optional dependency injection. (`src/providers/liteLLMProviderBase.ts`)
* **Chat provider lifecycle hooks**: `LiteLLMChatProvider` calls `recordChatRequestStarted()` on request start and `recordSuccessfulChatTurn()` after success metric reporting. Failed, cancelled, and commit-generation paths are excluded. (`src/providers/liteLLMChatProvider.ts`)
* **Extension activation wiring**: `ReviewPromptService` is instantiated, pushed to subscriptions, and injected into the chat provider during activation. (`src/extension.ts`)

### 🧹 Chores

* **📦 New module: `src/engagement/`**: Dedicated directory for product engagement services, keeping review prompt logic outside providers and telemetry layers.
* **📦 New module: `src/commands/devTools.ts`**: Houses dev-only command registration and the `litellm-connector.isDevBuild` context-key helper, separated from user-facing commands so the dev surface stays isolated.
* **📦 Split provider base into focused helper modules**: Extracted call-time config resolution (`src/providers/base/callConfig.ts`), parameter filtering (`src/providers/base/parameterFiltering.ts`), and quota redaction (`src/providers/base/quotaRedaction.ts`) out of the monolithic `LiteLLMProviderBase` to keep the orchestrator thinner and easier to test.
* **🧪 CI test isolation**: Memory profiler test is excluded from CI execution to prevent flaky test interactions with concurrent Mocha runs. (`.vscode-test.mjs`)
* **🔧 Version bump**: `package.json` version updated to `2.2.3`.

## [2.2.2] - 2026-07-17

### 🧠 Reasoning Fixes

* **✅ Correct per-effort reasoning metadata**: Reasoning picker values now follow LiteLLM's individual effort fields correctly. For the baseline efforts (`none`, `low`, `medium`, `high`), `null` or absent metadata retains the internal default, `false` removes only that effort, and `true` retains it. Extended efforts (`minimal`, `xhigh`, and `max`) are added only when LiteLLM explicitly reports them as supported.
* **🧩 Preserve partial model metadata**: A model reporting partial reasoning metadata no longer loses the default baseline efforts. For example, `supports_xhigh_reasoning_effort: true` adds `xhigh` while retaining the applicable baseline options.
* **🎛️ Keep overrides field-specific**: Enabled model-card overrides continue to modify only the explicitly named LiteLLM fields. Unspecified or related reasoning fields are not inferred or changed.

### 🧪 Tests

* Added regression coverage for baseline effort subtraction, null/absent defaults, additive extended efforts, partial LiteLLM metadata, and existing force-mandatory override behavior.

## [2.2.1] - 2026-07-16

### 🧠 Reasoning Fixes

* **🎛️ Explicit reasoning model-card overrides**: Enabled overrides now patch matching LiteLLM model metadata before capability detection. Existing fields are replaced, missing fields are added, and unspecified or related capability fields remain unchanged.
* **🔒 Reasoning overrides are opt-in**: `litellm-connector.enableModelOverrides` now defaults to `false`. Enable it explicitly when LiteLLM reports incomplete or incorrect reasoning metadata.

* **🛡️ Restore reasoning capability gates**: Reasoning effort options are no longer exposed when LiteLLM explicitly disables reasoning or all individual effort levels. This prevents unsupported reasoning controls from appearing in the model picker.
* **🧩 Preserve explicit effort metadata**: Models now expose only the explicitly reported LiteLLM effort levels, including `minimal`, `xhigh`, and `max`, without inferring related effort fields. Explicit `none` support is also preserved.

### 🧪 Tests

* Added regression coverage for explicit reasoning disablement, gated field-level overrides, reasoning capability gates, and model-reported effort levels. (`src/config/test/modelOverrides.test.ts`, `src/utils/test/modelCapabilities.test.ts`, `src/utils/test/modelCapabilities.reasoning-overhaul.test.ts`)

## [2.2.0] - 2026-07-15

### 🐛 Fixes

* **🧼 Strip unsupported `cache` parameters from Azure model requests (bug [#117](https://github.com/gethnet/litellm-connector-copilot/issues/117))**: Cache bypass settings are now applied only when the selected model advertises `cache` in LiteLLM's `supported_openai_params`. Azure deployments that reject the `cache` parameter no longer receive an unsupported request field, while models that support it can still bypass LiteLLM caching when `disableCaching` is enabled. (`src/providers/base/requestBuilder.ts`, `src/adapters/litellmClient.ts`, `src/config/configManager.ts`)

* **⚙️ Cache bypass is now opt-in**: The `disableCaching` setting now defaults to `false` instead of `true`. Enable it deliberately when LiteLLM caching should be bypassed for compatible models; existing users who relied on the previous default should review their settings after upgrading. (`package.json`, `src/config/configManager.ts`)

* **📦 Preserve cache and request metadata for `/responses`**: Request `extra_body` data is now forwarded when chat requests are translated to the `/responses` format, keeping model-aware cache handling consistent across supported endpoints. (`src/adapters/responsesAdapter.ts`)

### 🧠 Model Capability Improvements

* **🎯 More accurate reasoning-effort detection**: Explicit LiteLLM reasoning-effort fields are now authoritative, including an explicit all-disabled set. Support for `none`, `minimal`, `xhigh`, and `max` effort values is recognized consistently across bundled and user model overrides. (`src/config/modelOverrides.ts`, `src/utils/modelCapabilities.ts`, `src/utils/reasoningEffortFallback.ts`)

### 🧪 Tests

* Added regression coverage for Azure-compatible cache parameter filtering, cache bypass request construction, `/responses` request translation, explicit reasoning-effort metadata, and expanded reasoning-effort fallback behavior. (`src/adapters/test/client.test.ts`, `src/adapters/test/responsesAdapter.test.ts`, `src/providers/test/liteLLMProviderBase.requestBuilder.test.ts`, `src/providers/test/liteLLMProviderBase.test.ts`, `src/providers/test/parameterValidation.test.ts`, `src/config/test/modelOverrides.test.ts`, `src/utils/test/modelCapabilities.test.ts`, `src/utils/test/reasoningEffortFallback.test.ts`)

## [2.1.9] - 2026-07-09

### 🐛 Fixes

* **🛠️ Capability-aware `tool_choice` filtering (bug [#114](https://github.com/gethnet/litellm-connector-copilot/issues/114))**: Tool-enabled requests now omit the `tool_choice` parameter when LiteLLM's `supported_openai_params` metadata explicitly does not list it. Models with explicit support continue to receive `tool_choice: "auto"` for automatic tool selection, while models without capability metadata retain the previous compatibility behavior. This prevents Azure GPT-5.6 and similar deployments from rejecting requests because of an unsupported parameter. (`src/utils.ts`, `src/providers/base/requestBuilder.ts`, `src/providers/liteLLMProviderBase.ts`)

### 🧪 Tests

* Added regression coverage for `tool_choice` capability detection, request construction, unsupported-parameter filtering, and automatic-mode behavior. (`src/providers/test/parameterValidation.test.ts`, `src/providers/test/liteLLMProviderBase.requestBuilder.test.ts`, `src/providers/test/liteLLMProviderBase.test.ts`, `src/utils/test/utils.test.ts`)

## [2.1.8] - 2026-07-04

### 🚀 Features

* **💰 Model pricing display in picker**: Added support for displaying LiteLLM model pricing in the VS Code model picker using the official VS Code proposed API (`inputCost`, `outputCost`, `cacheCost`, `cacheWriteCost`, `priceCategory`). Pricing is extracted from LiteLLM's `/model/info` endpoint and surfaced as "credits per million tokens" with category badges ("Low cost", "Medium cost", "High cost", "Very high cost").
* **📊 Per-request cost tracking**: Added cost calculation to the streaming token capture pipeline. Estimated costs (input, output, total) are computed from token counts × per-token pricing and attached to usage DataParts for telemetry. Cost fields are also reported through the telemetry service's lifecycle events.
* **🔧 Display pricing toggle**: Added `displayPricingInPicker` workspace setting to control whether pricing is shown in the model picker (default: `true`).
* **🩹 Stabilize model discovery**: Added discovery response caching (`discoveryCacheTtlMs`), explicit request timeouts (`discoveryTimeoutMs`), and debounced change notifications (`discoveryFireDebounceMs`, `discoveryFireMinIntervalMs`) to prevent VS Code from re-querying `/model/info` too frequently and causing avoidable proxy traffic and extension-host churn. Hash-based cache keys isolate requests by backend URL + API key suffix.

### 🛠️ Fixed
- `allowChatCompletionsFallback` now actually falls back from `/responses` to `/chat/completions` on 5xx (previously documented but unimplemented — triggered by a user 500 error on `azure_ai/gpt-5.4-mini`)
- `disableCaching` now reaches the HTTP client on the request hot path and the `countTokens` path (previously read but never threaded into `LiteLLMClient`; default `true` is now effective)
- Removed `litellm-connector.sendDefaultParameters` setting and its consumer (honors the v1.5.0 deprecation; the setting was broken-from-birth — never read by `getConfig()` — and was explicitly marked "temporary, will be removed in a future version. Defaults will be omitted by default." Defaults are now omitted by default as documented)
- `LiteLLM: Set Log Level` command now declared in `package.json` and registered in `extension.ts` (previously orphaned handler)
- Removed dead config fields from `LiteLLMConfig`: `inlineCompletionsEnabled`, `inlineCompletionsModelId`, `inlineCompletionsMaxContextTokens`, `v2ApiEnabled`, `enableResponses`, and dead plumbing for `modelOverrides`/`enableModelOverrides` (the underlying workspace SETTINGS stay live; only the unused config-object fields are removed)
- Removed dead `litellm-connector.enableResponsesApi` setting from `package.json` (zero consumers — `/responses` routing is controlled by `forceResponsesEndpoint` and per-model proxy `mode` advertisement, not this setting)
- Fixed `enableModelOverrides` `package.json` default (`false` → `true`) to match the runtime default
- Telemetry no longer reports `inline-completions`/`responses-api` config toggles (the underlying fields gated no behavior)

### 📚 Docs
- Corrected `AGENTS.md` completions-provider-registration claim to match reality (no `LanguageModelTextCompletionProvider` is registered; inline completions served via VS Code native model-tag routing)
- Corrected `README.marketplace.md` "Image and PDF analysis" claim to "Image analysis support"
- Removed stale `enableResponsesApi` rows from `README.md` and `README.marketplace.md` setting tables
- Updated `AGENTS.md` to document the cost tracking pipeline architecture

### 🧪 Tests

* **Pricing calculator**: Added comprehensive test suite covering extraction from model info (including scientific notation and IEEE 754 artifact handling), formatting for detail and tooltip, and cost calculation with cache read/creation token accounting.
* **Provider registry pricing**: Added integration tests verifying pricing fields are correctly propagated to `LanguageModelChatInformation` via the official proposed API.
* **Stream token capture cost**: Added tests for cost calculation in the token snapshot, verifying estimated costs are correctly attached to usage DataParts.

### 🧹 Chores

* **🆕 New utils: pricingCalculator**: Extracted pricing logic into a reusable utility module with pure functions for extraction, formatting, and calculation.
* **📦 Created proposed API types**: Added `src/vscode.proposed.languageModelPricing.d.ts` to define the VS Code proposed API for pricing fields.

## [2.1.7] - 2026-06-24

### 🐛 Fixes

* **🛡️ Stop redacting `insert_edit_into_file` on the first turn of every session (bug [#106](https://github.com/gethnet/litellm-connector-copilot/issues/106))**: Quota detection now only redacts on **high-confidence** matches — a real `LanguageModelToolResultPart` whose `callId` resolves to a redactable tool name. The previous regex-pair detector matched Copilot's own `<reminderInstructions>` scaffolding (which describes quota handling as guidance to the model) and stripped file-edit tools on every turn, even when no actual quota error had occurred. A low-confidence branch still logs a DEBUG trace and **does not** mutate the request or emit a fake `quota_exceeded:<tool>` failure event into telemetry, eliminating the noisy PostHog signal. (`src/providers/liteLLMProviderBase.ts`, `src/providers/base/requestBuilder.ts`, `src/providers/base/types.ts`)

### 🧪 Tests

* **High-confidence redaction coverage**: Updated the redaction tests to cover high-confidence `LanguageModelToolResultPart` matches, wrapper-only false positives (`<reminderInstructions>`-style echoed text), and non-redactable tool results. The detector is now verified to leave the tool list alone when only prompt scaffolding references the tool name. (`src/providers/test/liteLLMProviderBase.test.ts`)
* **Request builder fixtures**: Adjusted request builder test fixtures for the new confidence field on the redaction result so the pipeline stays deterministic. (`src/providers/test/liteLLMProviderBase.requestBuilder.test.ts`)

### 🧹 Chores

* **📦 Version bump to `2.1.7`**: Promoted the package from `2.1.6` to `2.1.7` to ship the redaction fix. (`package.json`)

## [2.1.6] - 2026-06-21

### 🐛 Fixes

* **🔧 String `category` on registered models (bug [#104](https://github.com/gethnet/litellm-connector-copilot/issues/104))**: `LanguageModelChatInformation.category` is now always a string (`'lightweight' | 'versatile' | 'powerful' | undefined`) emitted by the LiteLLM provider registry. Previously the registry set only the grouping object, which crashes VS Code's chat model picker (`getCategoryLabel`) with `TypeError: a.charAt is not a function` when its `default:` switch branch tries to call `.charAt` on the non-string value. With Copilot quota exhausted and BYOK models as the only viable option, this crash aborted `buildModelPickerItems()` and prevented the dropdown from ever opening. Per-backend picker section grouping is now driven by the existing vendor / id lookup rather than the `category` slot, so the picker continues to bucket models by backend. This is a workaround; the proper fix remains upstream in `microsoft/vscode` (add a `typeof === 'string'` guard in `getCategoryLabel`'s `default:` branch). (`src/providers/liteLLMProviderRegistry.ts`)
* **🧠 Picker category derivation from capabilities**: Added `derivePickerCategory()` to map a model's derived capabilities to one of VS Code's three supported tags. `powerful` when reasoning is supported or the context window is ≥ 200k tokens, `versatile` when tools or vision are supported, `lightweight` for small-context models without tools/vision/reasoning, and `undefined` (never `null`, never an object) when no signal is conclusive. Decision order is `powerful` > `versatile` > `lightweight` > `undefined`. The helper is pure, deterministic, and has no I/O. (`src/utils/modelCapabilities.ts`)

### 🧪 Tests

* **`derivePickerCategory` branch coverage**: Added 6 unit tests covering each tier (lightweight / versatile / powerful / undefined), the large-context-window short-circuit, and a regression guard that the helper never returns `null` or a non-string value. (`src/utils/test/modelCapabilities.test.ts`)
* **Registry `category` integration tests**: Added 4 integration tests asserting the registry emits `'versatile'` for balanced tools+vision models, `'powerful'` for reasoning-capable models, `'lightweight'` for small non-tooling models, and filters out the `'unknown model_name'` fallback so it never reaches VS Code. The existing per-backend grouping test continues to pass — we did not touch the grouping object. (`src/providers/test/liteLLMProviderBase.modelDisplay.test.ts`)

### 🧹 Chores

* **📦 `npm run check` script + version bump to `2.1.6`**: Added a top-level `check` script that chains lint, format, and coverage tests, giving a single command to validate the full pre-release gate. Bumped `package.json` to `2.1.6`. (`package.json`)
* **🧼 Workspace metadata cleanup**: Removed the unused DeepWiki MCP server entry from `.vscode/mcp.json` and refreshed the investigative agent's tool list to match the current dev container. This keeps workspace metadata aligned with the actual setup. (`.vscode/mcp.json`, `.github/agents/investigative agent.agent.md`)

## [2.1.5] - 2026-06-17

### 🐛 Fixes

* **🔧 forceResponsesEndpoint default corrected to opt-in (bug [#102](https://github.com/gethnet/litellm-connector-copilot/issues/102))**: The hidden configuration flag `litellm-connector.forceResponsesEndpoint` now defaults to `false`, requiring explicit user opt-in. Previously, this flag was introduced in v2.1.0 with an unintended `true` default, causing all models to route through the `/responses` endpoint when `enableResponsesApi` was enabled — even without the user explicitly setting the flag. Hidden config flags should follow the principle of least surprise; they must not change default routing behavior unless explicitly enabled. (`src/config/configManager.ts`)

### 📚 Documentation

* **🧾 Updated JSDoc for forceResponsesEndpoint**: Clarified that the flag is opt-in, JSON-only, and not exposed in the Settings UI. (`src/types.ts`)

## [2.1.4] - 2026-06-17

### 🐛 Fixes

* **🔧 Bedrock tool result formatting validation (bug [#100](https://github.com/gethnet/litellm-connector-copilot/issues/100))**: Added strict validation and diagnostic logging for tool result message format to ensure compatibility with Bedrock's Converse API. Tool result IDs are now validated to contain only alphanumeric characters, dashes, and underscores, and content is verified to be non-empty. When a tool result message fails format validation, diagnostic warnings are logged to aid troubleshooting without blocking the request. This prevents `BedrockException: Expected toolResult blocks` errors when using Bedrock backends with multi-turn conversations involving tool calls. (`src/adapters/messageConverter.ts`)

### 🧪 Tests

* **Tool result ID preservation and Bedrock compatibility**: Added comprehensive test suite validating tool result message format compliance, including ID normalization, message ordering, format validation for Bedrock-compatible character patterns, sequential tool call/result pairs, and content defaulting to "Success" for empty results. (`src/adapters/test/messageConverter.test.ts`)

## [2.1.3] - 2026-06-16

### 🐛 Fixes

* **🖼️ Image content serialization in `/responses` requests (bug [#98](https://github.com/gethnet/litellm-connector-copilot/issues/98))**: `image_url` content items in user and assistant messages are now correctly wrapped in an array before being sent to the `/responses` endpoint. Previously they were passed as a bare object, causing Azure (and other strict backends) to reject requests with `Invalid type for 'input[N].content': expected one of an array of objects or string, but got an object instead`. This failure was most visible in `inline-edit` sessions that include editor screenshots alongside a large conversation context. (`src/adapters/responsesAdapter.ts`)
* **⚡ Incomplete stream recovery**: The provider now attempts a best-effort recovery when a stream ends without a `[DONE]` marker. Buffered `/responses`-format tool calls, anonymous tool calls, and OpenAI tool calls are flushed and emitted rather than silently dropped. A partial response is returned to VS Code instead of hard-failing. (`src/providers/liteLLMChatProvider.ts`, `src/adapters/streaming/liteLLMStreamInterpreter.ts`)
* **🔇 Clean SSE closure handling**: SSE streams that close cleanly without buffered data are no longer treated as errors. Only genuinely truncated streams (data remains in the buffer) raise an error, producing clearer diagnostics for long-running proxy responses. (`src/adapters/sse/sseDecoder.ts`)

### 🧪 Tests

* **Regression coverage for bug #98**: Added an end-to-end inline-edit scenario test that builds a multi-turn conversation containing image content, tool invocations, and `reasoning_effort`, and asserts that no `message`-type input item produced by the adapter carries bare-object `content`. (`src/adapters/test/responsesAdapter.test.ts`)
* **Buffered tool call recovery**: Added unit tests for `flushPendingBuffers()` covering `/responses`-format, anonymous, and OpenAI tool call flushing on incomplete streams, malformed arg recovery, and empty buffer handling. (`src/adapters/streaming/test/liteLLMStreamInterpreter.test.ts`)
* **SSE clean closure / truncation detection**: Added regression tests for clean no-`[DONE]` termination (no error) and truncated buffer detection (explicit error). (`src/adapters/sse/test/sseDecoder.test.ts`)
* **Provider-level incomplete stream recovery**: Added chat provider tests verifying best-effort recovery is attempted on stream-end errors and that previously buffered tool calls are emitted to VS Code. (`src/providers/test/chatProvider.test.ts`)

## [2.1.2] - 2026-06-16

### ✨ Features

* **🖼️ Multimodal Content Preservation**: The `/responses` adapter now preserves `image_url` items when converting user and assistant chat messages, allowing multimodal prompts to pass through instead of dropping image content. System messages with content arrays are now supported by joining text items into request instructions. (`src/adapters/responsesAdapter.ts`, `src/types.ts`)

### 🚀 Performance & Memory

* **🧼 LRU Token Cache**: Replaced unbounded token count cache with LRU (Least Recently Used) cache capped at 100 entries. Reduces collection growth by **96%** (2,500 → 100 entries per 500 turns). (`src/utils/lruCache.ts`)
* **🧼 Bounded Audit Trail**: Added FIFO eviction to audit trail events, capping at 50 entries maximum. Reduces audit event accumulation by **97.5%** (2,000 → 50 entries per 500 turns). (`src/observability/auditTrail.ts`)
* **🧼 Orphan Request Timeout**: Added 5-second orphan timeout guard in token counting promises to clean up stuck pending requests. Reduces pending request count by **33%** (~1,500 → ~1,017 entries per 500 turns). (`src/providers/liteLLMProviderBase.ts`)
* **🧼 Lifecycle Cleanup**: Extension now calls `clearSessionCaches()` on deactivation to reset caches on reload, ensuring clean session starts. (`src/extension.ts`)
* **📊 Collective Impact**: All 4 memory fixes reduce total collection accumulation by **80.5%** (6,000 → ~1,167 entries per 500 turns) and cap long-session memory growth to **~14-15 MB** even at 1000+ turns (vs **21+ MB** unbounded). Stabilizes agentic sessions 500+ turns without GC pauses or hangs.

### 🐛 Fixes

* **SSE stream incomplete-response handling**: SSE streams that close without a `[DONE]` marker now throw an explicit error instead of silently completing with zero response parts. This prevents the retry loop and surfaces incomplete responses clearly to VS Code. Affects `/chat/completions` and `/responses` endpoints. (`src/adapters/sse/sseDecoder.ts`, `src/providers/liteLLMChatProvider.ts`)
* **Text array content parsing in responses adapter**: Now correctly reads `content[].text` only from `{ type: "text" }` items when building response instructions, preventing non-text payloads from being misparsed. (`src/adapters/responsesAdapter.ts`)
* **Chat request failure diagnostics**: Improved error logging to include full chat request error details (name, message, stack, root cause, caller, and stage), making failures easier to diagnose. Unified telemetry event from `request.fetch_failed` to `request.failed` for more complete context. (`src/providers/liteLLMChatProvider.ts`)

### 🧪 Tests

* Added `LRUCache` utility with 8 comprehensive unit tests covering eviction, access ordering, and edge cases. (`src/utils/test/lruCache.test.ts`)
* Added new audit trail test for bounded entries enforcement and FIFO eviction correctness. (`src/observability/test/auditTrail.test.ts`)
* Enhanced memory profile integration test to simulate all 5 bounded collection phases with realistic 500-turn load. (`src/test/integration/memoryProfile.test.ts`)
* Added unit coverage for user and assistant image content preservation in responses adapter. (`src/adapters/test/responsesAdapter.test.ts`)
* Added comprehensive integration coverage for the mock backend across lifecycle, endpoints, streaming, tool calls, latency, errors, and concurrent requests. Hardened cancellation coverage to verify immediate aborts before `fetch` is called. (`src/test/integration/mockLiteLLMBackend.test.ts`, `src/test/integration/cancellation.test.ts`)

### 🧹 Chores

* Downgraded heuristic tokenizer logs from debug to trace verbosity so token counting stays available without cluttering normal debug output. (`src/adapters/tokenizers/heuristicTokenizer.ts`)

## [2.1.1] - 2026-06-12

### 🐛 Fixes

* **Reasoning effort parameter gating**: Models that advertise `supports_reasoning: true` but don't include `reasoning_effort` in their `supported_openai_params` no longer show the effort picker (previously caused rejected requests and retry loops). The `reasoning_effort` parameter is now properly gated behind `isParameterSupported` checks in request builders.
* **"none" effort handling fixed**: When reasoning effort falls through to `"none"` as a fallback value, the field is now omitted from the request entirely rather than setting it to `"none"` (which was also rejected by some backends).
* **Reasoning content support**: Stream interpreter now correctly handles `delta.reasoning_content` from chat-completions responses (used by Qwen3, llama.cpp, and other models that emit reasoning via this field).
* **Merge reasoning content flag**: Added `merge_reasoning_content_in_choices` flag to control whether `reasoning_content` is emitted as separate thinking parts or merged into content for compatibility.

## [2.1.0] - 2026-06-10

### 💥 Breaking / Behavior Changes — READ BEFORE UPGRADING

> ⚠️ **Configuration has fundamentally changed in this release.** If you were using the old workspace-settings approach (`litellm-connector.baseUrl`, `litellm-connector.backends`, `litellm-connector.apiKey`), those settings are **gone**. The extension now uses VS Code's built-in **Language Models provider-group** UI (VS Code 1.120+) as the sole configuration path.
>
> **What to do if things go sideways after upgrading:**
> 1. Run **`LiteLLM: Reset All Configuration`** from the Command Palette to clear any stale state.
> 2. Open VS Code's **Language Models** settings panel (Settings → Language Models, or via `LiteLLM: Manage Configuration`).
> 3. Add a new LiteLLM provider group with your base URL and API key.
> 4. If you had multiple backends, add one provider group per backend.
> 5. After saving, wait a moment for model discovery to complete, or run **`LiteLLM: Reload Models`**.
>
> **The automatic migration** runs on first activation and attempts to move your old secrets/settings into the new provider-group format via a guided notification. If that prompt is dismissed or fails, follow the manual steps above.

* **Removed Legacy Workspace-Settings Configuration**: The `litellm-connector.baseUrl`, `litellm-connector.backends`, and `litellm-connector.apiKeySecretRef` workspace settings have been removed. Configuration now comes exclusively from VS Code 1.120+ per-group provider configuration via the `languageModelChatProviders` contribution point.
* **Removed `litellm-connector.checkConnection` command** and its menu entries. Use `LiteLLM: Reload Models` to verify discovery is working.
* **Removed Legacy ConfigManager Methods**: `setConfig()`, `addBackend()`, `removeBackend()`, `updateBackend()`, `listBackends()`, `isConfigured()`, `cleanupAllConfiguration()`, and `resolveBackends()` have been removed from `ConfigManager`.
* **Removed Legacy Type Fields**: `LiteLLMConfig.url`, `.key`, and `.backends` fields have been removed. The `LiteLLMBackend` and `ResolvedBackend` interfaces have been deleted.
* **Git commit generation and inline completions now require `commitModelIdOverride`** to be set explicitly in settings. They no longer auto-detect a model. The previous 2.0.0 temporary limitation is now codified as the permanent behavior.

### ✨ Features

* **Automatic Legacy Config Migration**: On first activation after upgrading, the extension detects old workspace-settings / `SecretStorage` configurations and shows a guided notification to help you migrate to the new provider-group format. Migration state is tracked so the prompt only appears once. (`src/config/legacyConfigMigration.ts`)
* **Per-Group Isolation**: Each configured provider group gets its own model discovery state. Multiple LiteLLM backends no longer share or bleed state between groups.
* **Model Override Master Toggle** (`litellm-connector.enableModelOverrides`): A new boolean setting lets you disable all override rules and rely purely on `/model/info` from the LiteLLM proxy. Useful when proxy-reported capabilities are accurate.
* **Tool Name Sanitization for Bedrock**: Tool names are automatically sanitized for Bedrock-compatible providers that reject non-alphanumeric characters.
* **Tool Call ID Normalization**: Tool call IDs are normalized to ≤40 characters for strict providers (e.g., GPT-5 / o-series).
* **Image & PDF Token Estimation**: Token budget calculation now estimates tokens consumed by image and PDF data parts (closes #76).
* **Discovery Backoff**: Repeated model discovery failures now trigger an exponential backoff to prevent hammering a proxy that is down.
* **Structured Logging Guidance**: `StructuredLogger` now has a documented per-level decision table so log noise is consistent and predictable.
* **Audit Trail / Prompt Audit Tooling**: Added hook system for observability, including a PostHog hook and an audit trail for prompt and response inspection.

### 🛠️ Refactors

* **BackendRegistry Owns Discovery**: `ModelDiscovery` has been merged into `LiteLLMProviderRegistry`. The registry is now the single source of truth for backends and their associated models, with a **public read, internal write** contract. `discoverModels(options, token)` is the only public ingress for populating the registry; internal write methods are now `private`. The base provider subscribes to the registry's `onDidChange` event and forwards to VS Code's `onDidChangeLanguageModelChatInformation`.
* **Provider Base Split**: The provider base was split into dedicated discovery, request, and transport service layers under `src/providers/base/` for clearer single-responsibility boundaries.
* **Streaming Interpreter Unified**: `/responses` stream event handling has been migrated into the shared `LiteLLMStreamInterpreter` so both the chat provider and responses adapter share one stream-parsing path.
* **TypeScript Strict Typing**: Broad `any` elimination pass across adapters, config, providers, and tests. All new code conforms to the `typescript-no-any` rule.

### 🐛 Fixes

* **Streaming abort on cancellation**: Streaming requests are now correctly aborted when the user cancels or the inactivity timeout fires.
* **Reasoning effort preserved across refreshes**: Selected reasoning effort is no longer reset when model discovery refreshes the picker.
* **Sparse tool capability detection fixed**: Models with partial tool-capability indicators are now detected correctly.
* **Provider group names derived from base URLs**: When no explicit name is provided, provider group labels are derived from the base URL for clearer picker display.

### 📊 Telemetry & Observability

* **Centralized streaming token capture**: Token usage is captured in one place across the streaming path and reported consistently.
* **Enriched token usage reporting**: Input, output, and reserved output budgets are all reported in telemetry events.
* **Commit generation routing telemetry**: Token usage and routing decisions during commit message generation are now captured.
* **Tokenizer observability**: Tokenizer selection and fallback events are logged for diagnosability.

### 🧪 Tests

* Broadened coverage across streaming, observability, and activation flows.
* Expanded `messageConverter` coverage.
* Refactored transport tests for clarity and improved configuration handling coverage.

### 🧭 Migration Guide (Legacy → 2.1.0)

If you were using any of the following **old workspace settings**, they no longer exist:

| Old Setting | Action |
|---|---|
| `litellm-connector.baseUrl` | Add a provider group in the Language Models UI |
| `litellm-connector.backends` | Add one provider group per backend |
| `litellm-connector.apiKey` / `apiKeySecretRef` | Enter API key when adding a provider group |

**Step-by-step:**
1. After upgrading, watch for the **migration notification** on startup — it will guide you through re-entering your backends.
2. If you dismiss it or need to redo it: open **Command Palette** → **`LiteLLM: Manage Configuration`** → follow prompts.
3. If you get stuck: **`LiteLLM: Reset All Configuration`** clears everything so you can start fresh.
4. Verify with **`LiteLLM: Reload Models`** — your models should appear in the picker grouped by backend name.

## [2.0.1] - 2026-05-14

### 🧭 Improvements

* **Modern Provider-Group Config**: The extension now detects VS Code per-group provider configuration during model discovery and treats it as the preferred configuration path.
* **Legacy Prompt Suppression**: Once modern provider configuration is validated, the extension suppresses legacy configuration prompts for the rest of the session.
* **Model Picker Grouping**: Discovered models now carry backend category metadata so multi-backend groups stay visually separated in the picker.

### 📊 Telemetry & Validation

* **Configuration-Flow Telemetry Refresh**: Added telemetry hooks around modern configuration detection so activation and discovery flows can be tracked more accurately.
* **Regression Coverage**: Added and updated tests for provider discovery, telemetry behavior, and extension activation/integration paths.

## [2.0.0] - 2026-05-13

### 💥 Breaking / Behavior Changes

* **VS Code 1.120+ Baseline**: The extension now targets the VS Code 1.120 Language Model provider surface as the primary path for model discovery and response-part handling.
* **Modern Provider Config First**: Discovery now prioritizes per-group provider configuration (`options.configuration`) and only falls back to extension-managed backends when provider configuration is missing/incomplete. This modern provider-group path is the preferred configuration path for full VS Code feature alignment.
* **Provider Config Validation Tightened**: Provider-group conversion now requires a non-empty provider/group name, `baseUrl` starting with `http://` or `https://`, and a non-empty `apiKey`.
* **Manage Command Behavior Changed**: `litellm-connector.manage` now routes directly to multi-backend management instead of prompting a legacy single-backend setup flow.

### ✨ Features

* **Unified Chat Provider Path**: Consolidated chat behavior around the VS Code 1.120 rich response-part flow (text/thinking/data/tool-call emission path hardening and shared orchestration improvements).
* **Modern Grouped Discovery**: Added and expanded session-based discovery primitives (`BackendSession`) so model identities and picker grouping remain isolated by configured provider/group.
* **Auto-Refresh After Config Changes**: Added a debounced `workspace.onDidChangeConfiguration` refresh hook that clears the model cache so Language Models UI updates after configuration changes.
* **Reasoning Overrides + Fallbacks**: Added regex-based reasoning capability overrides and retry/fallback behavior for reasoning-effort handling.
* **Model Override Registry**: Added `src/config/modelOverrides.ts` + `modelOverrides.json` with test coverage for structured override loading.

### 🛠️ Fixes & Refactors

* **Runtime Guard Hardening**: Tightened runtime checks across clients/providers/telemetry and removed unsafe cast-heavy paths.
* **Discovery Flow Cleanup**: Refactored provider-base discovery into clearer modern-session and backend-fallback branches.
* **Command/UI Reliability**: Improved backend-management UX details (focus behavior, trimmed inputs, command copy) and aligned activation prompts to configuration management flow.
* **Type Safety Improvements**: Broader strict typing cleanup across adapters, config, providers, utility helpers, and tests.

### 🧪 Tests & Validation

* Expanded regression and unit coverage across:
  * provider discovery/grouping/model-display behavior
  * extension activation/configuration refresh behavior
  * config conversion/validation and model override resolution
  * responses/message conversion and token/capability handling

### 📚 Documentation

* Updated both README variants to align setup guidance with modern provider-group behavior, backend identity grouping, and updated command semantics.

### ⚠️ Known Risks / Follow-ups

* **Broad Refresh Trigger Scope**: The config-change refresh hook currently reacts to all workspace configuration changes; it may refresh more often than necessary and could be narrowed to relevant keys later.
* **Temporary Feature Limitation (2.0.0)**: Unless manually configured, **git commit message generation** and **inline completions** may be inoperative in this release while modern-config parity work is completed.
* **Modern-Only Parity Audit Pending**: Commit-message and inline-completion paths still have legacy/fallback touchpoints; validate strict modern-only configuration parity before declaring migration complete.
* **No-Auth Proxy UX**: Modern provider validation now requires `apiKey`; environments that intentionally run without auth may need an explicit UX strategy if this should remain supported.

## [1.6.3] - 2026-04-30

### 🐛 Fixes

* **Cache Control Handling**: Suppressed `cache_control` data parts at the VS Code streaming boundary and nested tool-result conversion paths, preventing `application/vnd.cache-control+json` carrier objects from being re-emitted into future LLM input while preserving legitimate text mentions for debugging and code generation.

### 🧪 Tests

* Replaced the streaming regression test that previously codified cache-control carrier pass-through with suppression coverage, plus guards for non-cache-control data parts and tool-result metadata stripping.

## [1.6.2] - 2026-04-28

### ✨ Features

* **V2 Responses Pipeline**: Overhauled the V2 responses conversion and validation to handle `LanguageModelDataPart`, `LanguageModelThinkingPart`, and other VS Code internal carrier objects properly.

### 🐛 Fixes

* **Streaming Error Logging**: Improved streaming error logging and telemetry to capture more granular details on connection drops and parse failures.
* **Cache Control Handling**: Dropped `cache_control` metadata from transport and token counting to prevent `{"$mid":24,"mimeType":"cache_control","data":"ZXBoZW1lcmFs"}` carrier objects from corrupting prompts or inflating the token budget.

## [1.6.1] - 2026-04-23

### ✨ Features

* **Model Display Labels**: Added `ExtendedModelInformation` type and `formatModelDisplayLabel` helper to centralize model UI labeling and vendor display.
* **Provider Metadata**: Updated `LiteLLMProviderBase` to expose `rawModelName`, `vendor`, `backendName`, `tooltip` and `detail` so consumers render consistent model info.
* **Token Normalization**: Normalized provider handling and token fields by using `providerLower` for family derivation and `derived.maxInputTokens` for maxInputTokens.

### 🐛 Fixes

* **Post-Session Scripts**: Updated post-session validation message to recommend running `npm run format` and `npm run lint` (removed `:check` variants) so commands match current scripts.

### 🧹 Chores & Tests

* Bumped package.json version to 1.6.1-dev5.
* Adjusted unit tests to validate new display label formatting and backendName/description values.

## [1.6.0] - 2026-04-12

### 🎊 New Features

* 🌍 **Multi-Backend Aggregation**: Connect to multiple LiteLLM instances simultaneously (e.g., Local Llama + Cloud GPT-4 + Internal Proxy). Models from different backends are automatically namespaced (e.g., `cloud/gpt-4o`, `local/llama-3`) and appear in the model picker with clear backend labels.
  - New `MultiBackendClient` adapter handles routing, discovery, and request dispatch across backends.
  - New `litellm-connector.backends` configuration setting with full add/edit/remove/toggle UI via **Manage Multiple Backends** command.
  - Legacy single-backend configuration (`baseUrl`/`apiKey`) auto-migrates to `backends[0]` transparently.

* 📊 **PostHog Telemetry & Observability**: Non-identifiable data collection with opt-in/opt-out via `vscode.env.isTelemetryEnabled`.
  - `TelemetryService` with typed capture methods for request lifecycle, feature usage, errors, and model usage.
  - `PostHogAdapter` (Node) and `PostHogAdapter` (Web) implementing `IPostHogAdapter` interface.
  - `PostHogHook` bridges the v2 observability `HookSystem` to PostHog telemetry events.
  - Automatic enrichment of every event with `distinctId`, `extension_version`, `vscode_version`, `ui_kind`, `os`.
  - Aggregated feature usage reporting on 15-minute intervals to reduce noise.
  - Sourcemap upload script for PostHog error symbolication.

* 🔧 **Model Capability Overrides**: Manually override VS Code's capability detection (`toolCalling`, `imageInput`) when LiteLLM's auto-detection is incorrect. Configure via `litellm-connector.modelCapabilitiesOverrides` setting with comma-separated values (e.g., `"toolCalling, imageInput"` or `"tools, vision"`).

* 🧠 **V2 Chat Provider (Experimental)**: Supports VS Code's newer Language Model APIs including `LanguageModelThinkingPart` for reasoning/thinking models. Emits structured text, thinking, data, and tool-call parts to the progress callback.

* ✍️ **Multi-Repo Commit Message Generation**: `generateCommitMessage` command now correctly identifies the active repository via SCM `rootUri`. Works reliably in multi-repo workspaces.
  - Added `rootUri` to `Repository` interface in `GitUtils`.
  - Added `findRepositoryByRootUri` to `GitUtils` for precise repository matching.
  - Updated `generateCommitMessage` command to use the correct repository for both diff retrieval and input box updates.

### 🛠️ Bug Fixes

* 🛠️ Keep commit-message generation failures visible in both local logs and telemetry.
* 🧭 Propagate request IDs through PostHog request telemetry for better event correlation.
* ⚙️ Fixed undefined silent flag which blocked the ability to configure litellm as a new instance.
* 🛠️ Fixed issues with the nuke command leaving stale models behind when resetting user configuration.
* 🛠️ Stabilized telemetry ID and re-scoped unhandled exception detection and handling to be properly aligned with best practices.

### 📊 Telemetry & Observability

* 🛠️ Add telemetry feature-usage reporting for chat, completions, inline completions, commit generation, and model picker usage.
* 🔔 Capture feature toggle snapshots and toggle-change events from config changes so opt-in behavior is visible in telemetry.
* 🧭 Extend telemetry exception capture with caller context and add tests for the new feature-usage events.

### 🧩 Configuration & Commands

* ⚙️ `ConfigManager` now reports feature-toggle state after config changes.
* 🚦 Telemetry wired into model-management and reset/check commands for consistent tracking.
* 📝 Feature-usage snapshot emitted during extension activation after configuration loads.
* New `litellm-connector.backends` setting for multi-backend configuration (array of `{name, url, apiKeySecretRef, enabled}`).
* New `litellm-connector.modelCapabilitiesOverrides` setting for per-model capability overrides.

### 🧪 Testing & Validation

* ✅ Multi-repo regression tests for `GitUtils` and `generateCommitMessage` command.
* ✅ `MultiBackendClient`, `ResponsesAdapter`, `TokenUtils`, `ConfigManager`, and telemetry service test coverage.
* ✅ PostHog adapter tests for both Node and Web, including disabled/pre-initialize paths.
* ✅ Model capability override tests for `capabilitiesToVSCode` and `getModelTags`.
* ✅ Shared test mocks (`createMockSecrets`, `createMockModel`, `createMockOutputChannel`) stabilized across test suites.
* ✅ Regression coverage for commit-provider exception reporting and request ID propagation in telemetry events.
* ✅ Coverage for `ConfigManager` feature-toggle reporting and `TelemetryService` feature event helpers.

### 🔧 Build & Tooling

* `package-marketplace.mjs` script for stripping proposals and swapping READMEs during VSIX packaging.
* `scripts/upload-posthog-sourcemaps.mjs` for PostHog error symbolication.
* `scripts/versionUtils.mjs` with shared semver parsing and bump logic.
* Post-session validation hook (`.github/hooks/post-session-validation.json`).
* Agent planning infrastructure (`plan-generation.instructions.md`, `Project Planner.agent.md`).
* CI workflow streamlined: combined lint/format/test into single step, upgraded Codecov to v6.

## [1.5.0] - 2026-03-20

### 🚀 Features
* Improve model discovery and refresh behavior (c18947f)
* Enhance diff handling and token counting (92120a8)
* Add token counting functionality and update agent tools (2ae2ad7)

### 🛠️ Bug Fixes
* GPT-5.3-codex Tool Calling Failure Fixes #54 (dc32107)
* Fix 400 Bad Request with gemini-3.1-flash-lite-preview (Invalid Role) #64
* Fix 400 UnsupportedParamsError for gpt-5* and o1-* models #65

### 🏠 Internal
* Refactor: improve logging architecture and cleanup (e8c75d2)
* Finalize project structure and improve streaming/observability (f931652)
* Investigate context window usage (#58) (7840e2b)
* Update agent and skills (f00a7a2)
* **StructuredLogger output channel renamed**: Renamed the output channel from "LiteLLM V2" to "LiteLLM Structured" to distinguish it from the legacy Logger channel and avoid confusion in the VS Code Output panel.
  - Updated corresponding test in `src/observability/test/structuredLogger.test.ts` to verify the correct channel name.

---

## [1.4.6] - 2026-03-11

### 🛠️ Bug Fixes
- **Model Discovery Throttling**: Fixed an issue where the extension could perform excessive `/model/info` lookups, particularly after upgrading to VS Code 1.111.
  - Implemented **in-flight deduplication** to prevent concurrent discovery requests from stacking.
  - Added a **30-second TTL cache** for background discovery requests.
  - Preserved immediate refresh behavior for manual "Reload Models" and configuration changes.
- **Stability**: Rewrote discovery tests to be deterministic and robust across local and CI environments.

### 🏠 Internal
- Added regression test suite `src/providers/test/discoveryThrottling.test.ts`.
- Improved type safety in provider orchestration logic.

---

## [1.4.4] - 2026-03-08

### ✨ Features
- Add LiteLLM-backed token counting with local estimation, background refinement, and short-lived caching for faster, more accurate budgeting.
- Improve diff handling with `compactDiff` to reduce prompt size before truncation.
- Enhance model discovery and refresh behavior so model changes are reflected more reliably in the UI.
- Add experimental V2 chat provider support for newer VS Code chat APIs, including V2 messages and thinking parts.
- Improve message conversion for `application/json`, `text/*`, and `cache_control` content handling.
- Expand model metadata and provider coverage for newer Anthropic, OpenAI, Vertex AI, and related configurations.

### 🐛 Fixes
- Fix GPT-5.3-codex tool-calling failures.
- Reduce truncation issues by compacting diffs before applying hard limits.
- Strip unsupported parameters more consistently for models such as `gpt-5-mini`.
- Preserve original error causes when rethrowing API and retry failures for clearer diagnostics.
- Sanitize commit-message and streamed text output by stripping markdown code fences.

### 🧹 Chores
- Refresh agent and skill definitions and expand investigative tooling.
- Tighten `.gitignore` patterns for VS Code type declaration files.
- Update CI workflows, artifact handling, and development dependencies.
- Raise the VS Code engine requirement and improve package metadata for discoverability.

---

## [1.4.2] - 2026-02-27

### ✨ Fixed
- **SCM-generation context overflow prevention**: Resolved a context overflow bug in SCM generation by implementing a flat 5% input-token safety buffer for all models. This prevents large diffs from inadvertently filling the entire context window. Inline completions were unaffected by this issue.

---

## [1.4.0] - 2026-02-26

### ✨ Features
- **Reset Configuration Command**: Added `litellm-connector.resetConfiguration` to allow users to quickly wipe provider settings and secrets, simplifying troubleshooting and environment switching.
- **Smart Diff Truncation**: The extension now uses model-specific token limits (`model.maxInputTokens`) to intelligently truncate git diffs. This prevents "context window exceeded" errors when generating commit messages or analyzing large changes.

### 🐛 Fixes & Improvements
- **Robust Parameter Filtering**: Improved handling for `o1` and `Claude` models by sanitizing payloads and stripping unsupported parameters that previously caused backend rejections.
- **Enhanced Documentation**: Added comprehensive troubleshooting sections to the marketplace and repository READMEs to help users resolve common connection and configuration issues.

### 🧹 Chores & Infrastructure
- **CI Stability**: Updated CI workflows to target the correct development branches and implemented skips for flaky network-dependent tests to ensure reliable build signals.
- **Clean Code**: Removed unused imports and refined test suites for better maintainability.

---

## [1.3.12] - 2026-02-23

### ✨ Added
- **📝 Conventional Commit Generation**: Generate elegant, Conventional Commits-compliant messages directly from the SCM view. Use the new `LiteLLM: Generate Commit Message` command to turn your diffs into clear documentation instantly.
- **🎯 Dedicated Model Selection**: Gain finer control with the new model picker for specific tasks. You can now override and select distinct models for commit generation and inline completions via the status bar or settings.
- **📊 Advanced Token Tracking & Telemetry**: Hardened token counting with a new `HeuristicTokenizer`. Monitor `tokensIn` and `tokensOut` with real-time telemetry, ensuring you stay within budget while enjoying human-readable model capability tooltips (e.g., "1M", "256K").
- **⚡ Stabilized Streaming Pipeline**: The streaming engine has been rebuilt with a dedicated `LiteLLMStreamInterpreter`. This resolves issues with fragmented server-sent events (SSE) and ensures a smoother, more reliable chat and completion experience.
- **🛠️ Connection Diagnostics**: Run the new `LiteLLM: Check Connection` command to instantly verify your setup and troubleshoot configuration issues.

### 🐛 Fixed
- **Reliable JSON Parsing**: Resolved a logic error in stream parsing that could cause chat failures.
- **Context Window Accuracy**: Models now correctly report and respect their `rawContextWindow` for better input trimming.
- **Error Handling**: Improved retry logic now provides descriptive messages for unsupported model parameters.
- **Type Safety**: A major refactor of the codebase and test suite has eliminated redundant type casts, leading to a more robust and maintainable extension.

### 🧪 Tests
- **85%+ Test Coverage**: Reorganized the test suite into modular subdirectories and implemented component-based tracking via Codecov.
- **Dev Container Hardening**: Now supports automatic SSH key mounting for seamless Git operations within development environments.

---

## [1.3.10] - 2026-02-11

### 🛠️ Bug Fixes
- **🧱 Tool-Call Hardening**: Improved compatibility with strict providers (like GPT-5.2) by ensuring all tool call IDs are normalized to ≤ 40 characters.
- **🧼 Smart Log Sanitization**: Provider error messages are now sanitized to strip echoed Copilot prompt context, keeping logs clean and readable.
- **🛡️ Stricter Quota Detection**: Tightened heuristics for tool redaction to prevent spurious "Quota Exceeded" errors from bricking active chat turns.
- **🌐 Web Compatibility**: Refactored internal hashing to remove Node.js built-in dependencies, ensuring full support for VS Code Web.
- **🤖 Agent Standards**: Updated AGENTS.md with new engineering standards for automated contributors.

---

## [1.3.9] - 2026-02-10

### ✨ Highlights
- **Completion support**: Adds a dedicated **text completions provider** for a smoother "type-ahead" experience.
- **Inline completions**: Introduces an **inline completion provider + registration flow**, bringing faster, more natural suggestions directly into the editor.
- **Cleaner provider architecture**: Refactors shared logic into a **common base orchestrator**, reducing duplication and keeping chat + completions behavior consistent.

### ⚙️ Configuration & UX Improvements
- **Model management commands** added to make configuration easier to inspect and adjust.
- **Model override support** (e.g., `modelIdOverride`) to better match different proxy/model setups.

### 🧪 Quality & Reliability
- **Expanded unit test coverage** across providers, commands, config, telemetry, and utilities.
- **Lint and stability fixes** to keep the codebase clean and CI-friendly.

---

## [1.3.3] - 2026-02-09

### ✨ Features
- feat/bugfix, add open-vsx support and caching

---

## [1.3.1] - 2026-02-08

### 🐛 Fixed
- **Cache Bypass Fix for LiteLLM**: Requests now send `extra_body.cache["no-cache"] = true` (LiteLLM-compatible).
- Tests updated to validate the new behavior.
- CI coverage expanded on push.

---

## [1.3.0] - 2026-02-08

### ✨ Features
- **⚙️ VS Code 1.109+ Configuration Modernization**: Updated to align with the Language Model provider settings UI introduced in VS Code 1.109+. Keeps the legacy management command for compatibility while moving toward the modern provider configuration flow.
- **🛡️ More Resilient Model Compatibility**: Added **automatic unsupported-parameter stripping + retry** when providers/models reject certain flags, improving out-of-the-box compatibility across a wider range of LiteLLM-backed models.
- **🧰 Better Tooling/Quota Error Handling**: Fixes issues around Copilot tools failing with "Free Tier Quota Exceeded" behavior.

### ⚙️ Improvements
- **🧠 Smarter Caching Controls**: Refinements to cache-bypass behavior (`no-cache` headers), including **provider-aware handling** (notably for Claude models). Fixes wording/behavior issues around cache-control/no-cache.
- **📦 Smaller, Faster Packaging**: Production builds are bundled/minified via **esbuild** for a **leaner VSIX**. Includes **web-target output support** for VS Code Web hosts.

### 🧪 Quality
- Expanded unit test coverage (especially around previously sparse areas).
- Lint/format cleanup to keep the codebase consistent.

### 🔧 Developer Notes
- CI now uploads **coverage + test results** (Codecov integration).
- Packaging scripts were updated to match the esbuild-based build pipeline.

---

## [1.2.0] - 2026-01-31

### ✨ Features
- **⚡ Disable Caching Support**: Added a new setting `litellm-connector.disableCaching` (enabled by default). This ensures that requests to the LiteLLM proxy include `no-cache` headers, forcing real-time model responses and bypassing potentially stale provider caches.

### 🏗 Build & CI/CD
- **README Synchronization**: The extension now bundles a marketplace-optimized README while preserving the technical documentation on GitHub.
- **Optimized Releases**: Refactored the release process to follow a "Build Once, Deploy Anywhere" pattern. The VSIX binary is now built during the tag event and reused for the marketplace publish, ensuring the exact same code is distributed across all platforms.

---

## [1.1.2] - 2026-01-30

### 🐛 Fixed
- bugfix: add GitHub Copilot extensions to test config
- Bugfix/iss 8 activation error

---

## [1.1.1] - 2026-01-28

### 🐛 Fixed
- github links in packages.json file so vscode emits correct links

---

## [1.1.0] - 2026-01-28

### 📢 Important Repo Update Notice
With this release, we have also updated the repository URL and cleared git commit history to clear up any potential confusion. The previous repository will be archived for the foreseeable future for transparency and to serve as a data point for references if needed.

There have been a tremendous amount of backend work done with this update to make it easier for issue reporting, building, etc.

### 🐛 Fixes
- Fixed a bug with issues switching between `chat/completion` and `/response` endpoints. Previously if you were using an endpoint that used one or other other; switching would often result in failure. This should be resolve with this update now.
- Fixed a bug with switching models during a chat interaction with tool calls. Occasionally it was observed that tool calls would not transfer / update appropriately when switching models.
- Added loop prevention logic during AI Actions in agentic mode. It was observed, that under some conditions the model would begin looping requesting the same data points over and over again not moving off of that process. We've implemented logic to detect this scenario and attempt to break out of it after the 3rd iteration.

---

[2.5.22]: https://github.com/gethnet/litellm-connector-copilot/compare/rel/v2.5.21...rel/v2.5.22
[2.5.21]: https://github.com/gethnet/litellm-connector-copilot/compare/rel/v2.5.20...rel/v2.5.21
[2.5.20]: https://github.com/gethnet/litellm-connector-copilot/compare/rel/v2.5.19...rel/v2.5.20
[2.5.19]: https://github.com/gethnet/litellm-connector-copilot/compare/rel/v2.5.18...rel/v2.5.19
[2.5.18]: https://github.com/gethnet/litellm-connector-copilot/compare/rel/v2.5.17...rel/v2.5.18
[2.5.17]: https://github.com/gethnet/litellm-connector-copilot/compare/rel/v2.5.16...rel/v2.5.17
[2.5.16]: https://github.com/gethnet/litellm-connector-copilot/compare/rel/v2.5.15...rel/v2.5.16
[2.5.15]: https://github.com/gethnet/litellm-connector-copilot/compare/rel/v2.5.14...rel/v2.5.15
[2.5.10]: https://github.com/gethnet/litellm-connector-copilot/compare/rel/v2.5.9...rel/v2.5.10
[2.5.9]: https://github.com/gethnet/litellm-connector-copilot/compare/rel/v2.5.8...rel/v2.5.9
[2.5.8]: https://github.com/gethnet/litellm-connector-copilot/compare/rel/v2.5.7...rel/v2.5.8
[2.5.7]: https://github.com/gethnet/litellm-connector-copilot/compare/rel/v2.5.6...rel/v2.5.7
[2.5.6]: https://github.com/gethnet/litellm-connector-copilot/releases/tag/rel/v2.5.6
[2.5.5]: https://github.com/gethnet/litellm-connector-copilot/compare/rel/v2.5.4...rel/v2.5.5
[2.5.4]: https://github.com/gethnet/litellm-connector-copilot/compare/rel/v2.5.3...rel/v2.5.4
[2.5.3]: https://github.com/gethnet/litellm-connector-copilot/compare/rel/v2.5.2...rel/v2.5.3
[2.5.2]: https://github.com/gethnet/litellm-connector-copilot/releases/tag/rel/v2.5.2
[2.5.0]: https://github.com/gethnet/litellm-connector-copilot/releases/tag/rel/v2.5.0
[2.3.0]: https://github.com/gethnet/litellm-connector-copilot/releases/tag/rel/v2.3.0
[1.6.0]: https://github.com/gethnet/litellm-connector-copilot/releases/tag/rel/v1.6.0
[1.5.0]: https://github.com/gethnet/litellm-connector-copilot/releases/tag/rel/v1.5.0
[1.4.6]: https://github.com/gethnet/litellm-connector-copilot/releases/tag/rel/v1.4.6
[1.4.4]: https://github.com/gethnet/litellm-connector-copilot/releases/tag/rel/v1.4.4
[1.4.2]: https://github.com/gethnet/litellm-connector-copilot/releases/tag/rel/v1.4.2
[1.4.0]: https://github.com/gethnet/litellm-connector-copilot/releases/tag/rel/v1.4.0
[1.3.12]: https://github.com/gethnet/litellm-connector-copilot/releases/tag/rel/v1.3.12
[1.3.10]: https://github.com/gethnet/litellm-connector-copilot/releases/tag/rel/v1.3.10
[1.3.9]: https://github.com/gethnet/litellm-connector-copilot/releases/tag/rel/v1.3.9
[1.3.3]: https://github.com/gethnet/litellm-connector-copilot/releases/tag/rel/v1.3.3
[1.3.1]: https://github.com/gethnet/litellm-connector-copilot/releases/tag/rel/v1.3.1
[1.3.0]: https://github.com/gethnet/litellm-connector-copilot/releases/tag/rel/v1.3.0
[1.2.0]: https://github.com/gethnet/litellm-connector-copilot/releases/tag/rel/v1.2.0
[1.1.2]: https://github.com/gethnet/litellm-connector-copilot/releases/tag/rel/v1.1.2
[1.1.1]: https://github.com/gethnet/litellm-connector-copilot/releases/tag/rel/v1.1.1
[1.1.0]: https://github.com/gethnet/litellm-connector-copilot/releases/tag/rel/v1.1.0
