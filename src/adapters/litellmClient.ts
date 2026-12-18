import type * as vscode from "vscode";
import type {
    LiteLLMClientConfig,
    LiteLLMModelInfoResponse,
    OpenAIChatCompletionRequest,
    LiteLLMResponsesRequest,
    LiteLLMModelInfo,
    LiteLLMTokenCounterRequest,
    LiteLLMTokenCounterResponse,
} from "../types";
import { transformToResponsesFormat } from "./responsesAdapter";
import { repairReasoningItemIds, shouldRepairReasoningIdPrefix } from "./responsesIdRepair";
import { normalizeRequestUnicode } from "./requestUnicode";
import { Logger } from "../utils/logger";
import { StructuredLogger } from "../observability/structuredLogger";
import { isAnthropicModel } from "../utils/modelUtils";
import { stripCacheBreakpoints } from "../utils/promptCacheControl";
import type { TelemetryService } from "../telemetry/telemetryService";

/** Client route selection, shared with request-local transport diagnostics. */
export function resolveChatEndpoint(mode?: string): "/responses" | "/chat/completions" {
    return mode === "responses" ? "/responses" : "/chat/completions";
}

/**
 * Error thrown when a /model/info discovery request times out.
 */
class DiscoveryTimeoutError extends Error {
    public readonly code = "DISCOVERY_TIMEOUT";

    public constructor(timeoutMs: number) {
        super(`discovery timeout after ${timeoutMs}ms`);
        this.name = "DiscoveryTimeoutError";
    }
}

export class LiteLLMClient {
    private _telemetryService?: TelemetryService;

    private static readonly DEFAULT_DISCOVERY_TIMEOUT_MS = 5_000;

    constructor(
        private readonly config: LiteLLMClientConfig,
        private readonly userAgent: string
    ) {}

    public setTelemetryService(service: TelemetryService): void {
        this._telemetryService = service;
    }

    /**
     * Fetches model information from the LiteLLM proxy.
     */
    async getModelInfo(token?: vscode.CancellationToken): Promise<LiteLLMModelInfoResponse> {
        const controller = new AbortController();

        const timeoutMs = this.config.discoveryTimeoutMs ?? LiteLLMClient.DEFAULT_DISCOVERY_TIMEOUT_MS;
        const timer = setTimeout(() => controller.abort(new DiscoveryTimeoutError(timeoutMs)), timeoutMs);

        if (token) {
            token.onCancellationRequested(() => controller.abort());
        }

        const urls = this.getModelInfoUrls();
        Logger.trace(`Fetching model info from ${urls[0]}`);
        try {
            let lastResponse: Response | undefined;
            for (const url of urls) {
                const resp = await fetch(url, {
                    headers: this.getHeaders(),
                    signal: controller.signal,
                });
                if (resp.ok) {
                    return resp.json() as Promise<LiteLLMModelInfoResponse>;
                }

                lastResponse = resp;
                if (resp.status === 404) {
                    Logger.warn(`Model info endpoint returned 404, trying fallback URL: ${url}`);
                    continue;
                }

                Logger.error(`Failed to fetch model info: ${resp.status} ${resp.statusText}`);
                throw new Error(`Failed to fetch model info: ${resp.status} ${resp.statusText}`);
            }

            const status = lastResponse?.status ?? 404;
            const statusText = lastResponse?.statusText ?? "Not Found";
            Logger.error(`Failed to fetch model info after trying fallback URLs: ${status} ${statusText}`);
            throw new Error(`Failed to fetch model info: ${status} ${statusText}`);
        } catch (err) {
            // Check if the error was caused by our timeout
            if (controller.signal.aborted && controller.signal.reason instanceof DiscoveryTimeoutError) {
                Logger.warn(`Discovery timeout after ${timeoutMs}ms`);
                throw controller.signal.reason;
            }

            if (this._telemetryService) {
                const errorType = err instanceof Error ? err.name : "FetchError";
                this._telemetryService.captureConnectionError("getModelInfo", errorType);
            }
            throw err;
        } finally {
            clearTimeout(timer);
        }
    }

    private getModelInfoUrls(): string[] {
        const trimmed = this.config.url.replace(/\/+$/, "");
        const stripTerminalEndpoint = (url: string): string =>
            url.replace(/\/(?:chat\/completions|completions|responses|model\/info)$/i, "");
        const stripV1 = (url: string): string => url.replace(/\/v1$/i, "");

        const baseCandidates = new Set<string>([
            trimmed,
            stripTerminalEndpoint(trimmed),
            stripV1(trimmed),
            stripV1(stripTerminalEndpoint(trimmed)),
            stripTerminalEndpoint(stripV1(trimmed)),
        ]);

        const urls: string[] = [];
        for (const base of baseCandidates) {
            if (!base) {
                continue;
            }
            urls.push(`${base}/model/info`);
        }
        return urls;
    }

    /**
     * Checks the connection to the LiteLLM proxy.
     */
    async checkConnection(
        token?: vscode.CancellationToken
    ): Promise<{ latencyMs: number; modelCount: number; sampleModelIds: string[] }> {
        const startTime = Date.now();
        const { data } = await this.getModelInfo(token);
        const latencyMs = Date.now() - startTime;

        const modelCount = Array.isArray(data) ? data.length : 0;
        const sampleModelIds = Array.isArray(data)
            ? data
                  .slice(0, 5)
                  .map(
                      (entry: { model_info?: { key?: string }; model_name?: string }) =>
                          entry.model_info?.key ?? entry.model_name ?? "unknown"
                  )
            : [];

        return { latencyMs, modelCount, sampleModelIds };
    }

    /**
     * Counts tokens for a prompt or messages using LiteLLM's token counter.
     */
    async countTokens(
        request: LiteLLMTokenCounterRequest,
        token?: vscode.CancellationToken
    ): Promise<LiteLLMTokenCounterResponse> {
        const controller = new AbortController();
        const listener = token?.onCancellationRequested(() => controller.abort());
        if (token?.isCancellationRequested) {
            controller.abort();
        }
        Logger.trace(`Counting tokens for model ${request.model}`);
        try {
            const resp = await fetch(`${this.config.url}/utils/token_counter`, {
                method: "POST",
                headers: this.getHeaders(),
                body: JSON.stringify(normalizeRequestUnicode(request)),
                signal: controller.signal,
            });
            if (!resp.ok) {
                Logger.warn(`Token counter unavailable (HTTP ${resp.status}); using local estimate`);
                throw new Error(`Token counter unavailable (HTTP ${resp.status})`);
            }
            return (await resp.json()) as LiteLLMTokenCounterResponse;
        } catch (err) {
            if (this._telemetryService) {
                const errorType = err instanceof Error ? err.name : "FetchError";
                this._telemetryService.captureConnectionError("countTokens", errorType);
            }
            throw err;
        } finally {
            listener?.dispose();
        }
    }

    /**
     * Sends a chat request to the LiteLLM proxy.
     */
    async chat(
        request: OpenAIChatCompletionRequest,
        mode?: string,
        token?: vscode.CancellationToken,
        modelInfo?: LiteLLMModelInfo
    ): Promise<ReadableStream<Uint8Array>> {
        const endpoint = this.getEndpoint(mode);
        const normalizedRequest = normalizeRequestUnicode(request);
        let body: OpenAIChatCompletionRequest | LiteLLMResponsesRequest = normalizedRequest;

        if (endpoint === "/responses") {
            body = transformToResponsesFormat(normalizedRequest, modelInfo);
        }

        Logger.trace(`Sending chat request to ${endpoint}`, { model: request.model });
        let response: Response;
        try {
            response = await this.fetchWithRateLimit(
                `${this.config.url}${endpoint}`,
                {
                    method: "POST",
                    headers: this.getHeaders(request.model, modelInfo, body),
                    body: JSON.stringify(body),
                },
                { token }
            );
        } catch (err) {
            if (this._telemetryService) {
                const errorType = err instanceof Error ? err.name : "FetchError";
                this._telemetryService.captureConnectionError("chat", errorType);
            }
            throw err;
        }

        // Handle unsupported parameters by stripping them and retrying once
        if (response.status === 400) {
            const errorText = await response.clone().text();
            const errorLower = errorText.toLowerCase();

            // Soft-patch: some OpenAI-strict /responses deployments reject our
            // legacy synthetic reasoning ids ("Expected an ID that begins with
            // 'rs'"). The message names the required prefix, so rename every
            // synthetic reasoning id in the body and retry once — preserving
            // thinking continuity instead of failing the turn. Checked BEFORE
            // the generic parameter matcher, which would otherwise try (and
            // fail) to strip a top-level parameter named from the same text.
            const idRejection =
                endpoint === "/responses"
                    ? shouldRepairReasoningIdPrefix(
                          { status: 400, message: errorText },
                          body as LiteLLMResponsesRequest
                      )
                    : undefined;
            if (idRejection) {
                const repairedBody = repairReasoningItemIds(
                    body as LiteLLMResponsesRequest,
                    idRejection.requiredPrefix
                );
                if (repairedBody !== body) {
                    StructuredLogger.warn(
                        "transport.reasoning_id_prefix_repaired",
                        { offendingId: idRejection.offendingId, requiredPrefix: idRejection.requiredPrefix },
                        { model: request.model, endpoint }
                    );
                    // Assign back to `response` so the repaired attempt flows
                    // through the same downstream handling (error propagation,
                    // stream extraction) as the strip-and-retry below.
                    response = await this.fetchWithRateLimit(
                        `${this.config.url}${endpoint}`,
                        {
                            method: "POST",
                            headers: this.getHeaders(request.model, modelInfo, repairedBody),
                            body: JSON.stringify(repairedBody),
                        },
                        { token }
                    );
                }
            }

            if (
                errorLower.includes("unsupported parameter") ||
                errorLower.includes("unknown parameter") ||
                errorLower.includes("extra_headers") ||
                errorLower.includes("no-cache") ||
                errorLower.includes("unexpected keyword argument") ||
                errorLower.includes("cache_control")
            ) {
                Logger.warn(`Detected unsupported parameters for ${request.model}, attempting to strip and retry.`);

                const strippedBody: OpenAIChatCompletionRequest | LiteLLMResponsesRequest = JSON.parse(
                    JSON.stringify(body)
                ) as OpenAIChatCompletionRequest | LiteLLMResponsesRequest;
                const headers = this.getHeaders(request.model, modelInfo, strippedBody);

                // Cast to unknown first for index signature access
                const stripedAsAny = strippedBody as unknown as Record<string, unknown>;

                // 1. Handle explicit mentions of parameters in the error message
                // Common patterns: "unsupported parameter: 'temperature'", "unexpected keyword argument 'top_p'"
                const paramMatch = errorText.match(/(?:parameter|argument|key)\s*[: ]\s*['"]?([a-zA-Z0-9_.-]+)['"]?/i);
                if (paramMatch && paramMatch[1]) {
                    const paramName = paramMatch[1];
                    Logger.info(`Stripping specific parameter: ${paramName}`);
                    const rootParam = paramName.split(".")[0];
                    if (["input", "messages", "model"].includes(rootParam)) {
                        StructuredLogger.warn(
                            "transport.unsupported_param_root_protected",
                            { paramName, rootParam },
                            { model: request.model, endpoint }
                        );
                    } else {
                        delete stripedAsAny[rootParam];
                    }
                    if (rootParam === "cache_control") {
                        this.stripPromptCacheControls(strippedBody);
                    }
                    // Native adaptive fields are a pair. Dropping only one leaves
                    // a mixed request that LiteLLM can still reject or remap.
                    if (rootParam === "thinking" || rootParam === "output_config") {
                        delete stripedAsAny.thinking;
                        delete stripedAsAny.output_config;
                    }
                }

                if (errorLower.includes("thinking") || errorLower.includes("output_config")) {
                    delete stripedAsAny.thinking;
                    delete stripedAsAny.output_config;
                }

                // Azure AI says "Unrecognized request argument supplied:
                // cache_control". The generic regex captures "supplied", so
                // always strip Path 1 / block stamps when the name appears.
                if (errorLower.includes("cache_control")) {
                    this.stripPromptCacheControls(strippedBody);
                }

                // Special-case: some providers reject a top-level `cache` object.
                // LiteLLM proxy caching controls should live under extra_body.cache, but we defensively strip both.
                if (errorLower.includes("unknown parameter") && errorLower.includes("cache")) {
                    delete stripedAsAny.cache;
                    if (strippedBody.extra_body && typeof strippedBody.extra_body === "object") {
                        const eb = strippedBody.extra_body as unknown as Record<string, unknown>;
                        if (eb.cache && typeof eb.cache === "object") {
                            const cache = eb.cache as Record<string, unknown>;
                            delete cache["no-cache"];
                            delete cache.no_cache;
                            delete cache["no-store"];
                            if (Object.keys(cache).length === 0) {
                                delete eb.cache;
                            }
                        }
                        if (Object.keys(eb).length === 0) {
                            delete strippedBody.extra_body;
                        }
                    }
                    delete headers["Cache-Control"];
                }

                // 2. Always strip caching if mentioned or if it was a likely culprit
                if (errorLower.includes("no-cache") || errorLower.includes("no_cache")) {
                    // Cast to unknown first for index signature access
                    const bodyAny = strippedBody as unknown as Record<string, unknown>;
                    // Legacy (older implementation)
                    delete bodyAny.no_cache;
                    delete bodyAny["no-cache"];

                    // Some backends interpret top-level `cache` as an OpenAI param and reject it
                    delete bodyAny.cache;

                    // Current LiteLLM format: extra_body.cache["no-cache"] / ["no-store"]
                    if (strippedBody.extra_body && typeof strippedBody.extra_body === "object") {
                        const eb = strippedBody.extra_body as Record<string, unknown>;
                        const cache = eb.cache;
                        if (cache && typeof cache === "object") {
                            delete (cache as Record<string, unknown>)["no-cache"];
                            delete (cache as Record<string, unknown>)["no-store"];
                        }
                        // If cache object is now empty, remove it
                        if (
                            cache &&
                            typeof cache === "object" &&
                            Object.keys(cache as Record<string, unknown>).length === 0
                        ) {
                            delete eb.cache;
                        }
                        // If extra_body is now empty, remove it
                        if (Object.keys(eb).length === 0) {
                            delete strippedBody.extra_body;
                        }
                    }
                    delete headers["Cache-Control"];
                }

                // 3. Fallback: if we couldn't identify a specific param but it's a 400,
                // we might want to strip common problematic ones if they exist,
                // but for now we rely on the regex match above.

                response = await this.fetchWithRateLimit(
                    `${this.config.url}${endpoint}`,
                    {
                        method: "POST",
                        headers: headers,
                        body: JSON.stringify(strippedBody),
                    },
                    { token }
                );
            }
        }

        if (!response.ok) {
            const errorText = await response.text();
            Logger.error(`LiteLLM API error: ${response.status} ${response.statusText}`, errorText);
            if (this._telemetryService && response.status === 429) {
                this._telemetryService.captureQuotaError(request.model, "chat");
            }
            throw new Error(`LiteLLM API error: ${response.status} ${response.statusText}\n${errorText}`);
        }

        if (!response.body) {
            Logger.error("No response body from LiteLLM API");
            throw new Error("No response body from LiteLLM API");
        }

        return response.body as ReadableStream<Uint8Array>;
    }

    private getHeaders(
        modelId?: string,
        modelInfo?: LiteLLMModelInfo,
        body?: OpenAIChatCompletionRequest | LiteLLMResponsesRequest
    ): Record<string, string> {
        const headers: Record<string, string> = {
            "Content-Type": "application/json",
            "User-Agent": this.userAgent,
        };
        if (this.config.key) {
            headers.Authorization = `Bearer ${this.config.key}`;
            headers["X-API-Key"] = this.config.key;
        }
        if (this.hasCacheBypassControl(body) && !isAnthropicModel(modelId ?? "", modelInfo)) {
            headers["Cache-Control"] = "no-cache";
        }
        return headers;
    }

    private hasCacheBypassControl(body: OpenAIChatCompletionRequest | LiteLLMResponsesRequest | undefined): boolean {
        return body?.extra_body?.cache?.["no-cache"] === true;
    }

    /**
     * Removes only Anthropic prompt-cache controls after the provider rejected
     * `cache_control`. LiteLLM response caching under `extra_body.cache` is a
     * separate feature and must survive this retry unchanged.
     *
     * On `/responses` bodies the stamps live on the Responses-native parts
     * inside each `message` item's `content[]` (issue #154), so the strip
     * walks into array content rather than the input item itself.
     */
    private stripPromptCacheControls(body: OpenAIChatCompletionRequest | LiteLLMResponsesRequest): void {
        delete body.cache_control;
        if ("messages" in body) {
            stripCacheBreakpoints(body.messages);
            return;
        }
        for (const input of body.input) {
            if (input.type !== "message" || !Array.isArray(input.content)) {
                continue;
            }
            for (const part of input.content) {
                delete part.cache_control;
            }
        }
    }

    private getEndpoint(mode?: string): string {
        return resolveChatEndpoint(mode);
    }

    private async fetchWithRetry(
        url: string,
        init: RequestInit,
        options?: { retries?: number; delayMs?: number; token?: vscode.CancellationToken }
    ): Promise<Response> {
        const maxRetries = options?.retries ?? 2;
        const delayMs = options?.delayMs ?? 1000;
        let attempt = 0;
        while (true) {
            if (options?.token?.isCancellationRequested) {
                throw new Error("Operation cancelled by user");
            }

            const controller = new AbortController();
            const disposable = options?.token?.onCancellationRequested(() => controller.abort());

            try {
                const response = await fetch(url, { ...init, signal: controller.signal });
                if (!response) {
                    if (attempt >= maxRetries) {
                        throw new Error("No response returned from fetch");
                    }
                    attempt++;
                    await this.sleep(delayMs, options?.token);
                    continue;
                }
                if (response.ok || attempt >= maxRetries || response.status < 500 || response.status >= 600) {
                    return response;
                }
                attempt++;
                await this.sleep(delayMs, options?.token);
            } catch (err: unknown) {
                if (err instanceof Error && err.name === "AbortError") {
                    throw new Error("Operation cancelled by user", { cause: err });
                }
                // Cancellation raised by the inter-attempt sleep (or any nested
                // cancellable helper) should propagate as cancellation, not be
                // caught and re-fed into the retry loop.
                if (err instanceof Error && err.message === "Operation cancelled by user") {
                    throw err;
                }
                if (attempt >= maxRetries) {
                    throw err;
                }
                attempt++;
                await this.sleep(delayMs, options?.token);
            } finally {
                disposable?.dispose();
            }
        }
    }

    /**
     * Fetch with exponential back-off for rate limiting (429).
     * Retries with exponential delay up to a maximum cumulative delay of 2 minutes.
     * For other transient errors, it delegates to {@link fetchWithRetry}.
     */
    async fetchWithRateLimit(
        url: string,
        init: RequestInit,
        options?: { maxTotalDelayMs?: number; initialDelayMs?: number; token?: vscode.CancellationToken }
    ): Promise<Response> {
        const maxTotalDelayMs = options?.maxTotalDelayMs ?? 120_000;
        const initialDelayMs = options?.initialDelayMs ?? 500;
        let cumulativeDelayMs = 0;
        let attempt = 0;

        while (true) {
            if (options?.token?.isCancellationRequested) {
                throw new Error("Operation cancelled by user");
            }

            const response = await this.fetchWithRetry(url, init, { token: options?.token });
            if (response.status !== 429) {
                return response;
            }

            const remaining = maxTotalDelayMs - cumulativeDelayMs;
            if (remaining <= 0) {
                return response;
            }

            const headerDelayMs = this.parseRetryAfterDelayMs(response);
            const exponentialDelayMs = initialDelayMs * Math.pow(2, attempt);
            const chosenDelay = headerDelayMs !== undefined ? headerDelayMs : exponentialDelayMs;
            const nextDelayMs = Math.min(Math.max(1, chosenDelay), remaining);

            attempt++;
            cumulativeDelayMs += nextDelayMs;
            await this.sleep(nextDelayMs, options?.token);
        }
    }

    private sleep(ms: number, token?: vscode.CancellationToken): Promise<void> {
        if (token?.isCancellationRequested) {
            return Promise.reject(new Error("Operation cancelled by user"));
        }
        return new Promise((resolve, reject) => {
            const registration = token?.onCancellationRequested(() => {
                clearTimeout(timer);
                registration?.dispose();
                reject(new Error("Operation cancelled by user"));
            });
            const timer = setTimeout(() => {
                registration?.dispose();
                resolve();
            }, ms);
        });
    }

    private parseRetryAfterDelayMs(response: Response): number | undefined {
        const retryAfter = response.headers.get("retry-after");
        if (retryAfter) {
            const secs = Number(retryAfter);
            if (!Number.isNaN(secs) && secs >= 0) {
                return secs * 1000;
            }
            const asDate = Date.parse(retryAfter);
            if (!Number.isNaN(asDate)) {
                const delta = asDate - Date.now();
                if (delta > 0) {
                    return delta;
                }
            }
        }
        return undefined;
    }
}
