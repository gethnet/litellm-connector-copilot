import * as assert from "assert";
import { LiteLLMClient } from "../litellmClient";
import * as sinon from "sinon";
import type { LiteLLMModelInfo, LiteLLMModelInfoResponse } from "../../types";

suite("LiteLLM Client Unit Tests", () => {
    const config = { url: "http://localhost:4000", key: "test-key" };
    const userAgent = "test-ua";
    let sandbox: sinon.SinonSandbox;

    setup(() => {
        sandbox = sinon.createSandbox();
    });

    teardown(() => {
        sandbox.restore();
    });

    test("unsupported nested Responses field never causes retry to drop required input", async () => {
        const fetchStub = sandbox.stub(global, "fetch");
        fetchStub.onFirstCall().resolves(new Response("Unknown parameter: input.0.encrypted_content", { status: 400 }));
        fetchStub.onSecondCall().resolves(new Response("data: [DONE]\n\n"));
        await new LiteLLMClient(config, userAgent).chat(
            {
                model: "chatgpt/gpt-6.1-sol",
                messages: [{ role: "user", content: "continue" }],
                extra_body: { cache: { "no-cache": true } },
            },
            "responses"
        );
        const body = JSON.parse(String(fetchStub.secondCall.args[1]?.body)) as { input?: unknown; model?: unknown };
        assert.ok(Array.isArray(body.input), "input must survive the strip-and-retry");
        assert.strictEqual(body.model, "chatgpt/gpt-6.1-sol");
    });

    test("chat repairs synthetic reasoning ids after an id-prefix rejection", async () => {
        // Some OpenAI-strict /responses deployments reject our legacy
        // synthetic `reasoning_<n>` ids: "Expected an ID that begins with 'rs'".
        // The soft-patch must rename the id and retry once rather than fail
        // the turn (or destructively drop thinking_blocks at the base layer).
        // The stubbed 400 names whichever synthetic id the request actually
        // carried — real deployments quote the offending id from the body, and
        // the repair gate refuses to fire when the named id is absent.
        const fetchStub = sandbox.stub(global, "fetch");
        // The stubbed 400 names whichever synthetic id the request actually
        // carried — real deployments quote the offending id from the body, and
        // the repair gate refuses to fire when the named id is absent.
        fetchStub.onFirstCall().callsFake(async (_url, init?: RequestInit) => {
            const sent = JSON.parse(String(init?.body)) as {
                input?: { type: string; id?: string }[];
            };
            const syntheticId = (sent.input ?? []).find(
                (item) => item.type === "reasoning" && typeof item.id === "string" && item.id.startsWith("reasoning_")
            )?.id;
            return new Response(`Invalid 'input[2].id': '${syntheticId}'. Expected an ID that begins with 'rs'.`, {
                status: 400,
            });
        });
        fetchStub.onSecondCall().resolves(new Response("data:\n"));

        await new LiteLLMClient(config, userAgent).chat(
            {
                model: "azure_ai/claude-fable-5",
                messages: [
                    { role: "user", content: "plan the change" },
                    {
                        role: "assistant",
                        content: "I will continue the task.",
                        thinking_blocks: [
                            {
                                type: "thinking",
                                thinking: "prior reasoning",
                                signature: "signed-thinking-state",
                            },
                        ],
                    },
                    { role: "user", content: "continue" },
                ],
            },
            "responses",
            undefined,
            { provider: "openai", key: "claude-fable-5" }
        );

        assert.strictEqual(fetchStub.callCount, 2, "must retry once after the id repair");
        const firstBody = JSON.parse(String(fetchStub.firstCall.args[1]?.body)) as {
            input?: { type: string; id?: string }[];
        };
        const firstReasoningIds = (firstBody.input ?? [])
            .filter((item) => item.type === "reasoning" && typeof item.id === "string")
            .map((item) => item.id as string);
        assert.strictEqual(firstReasoningIds.length, 1, "exactly one synthetic reasoning id is emitted");
        assert.ok(
            firstReasoningIds.every((id) => id.startsWith("reasoning_")),
            "first attempt must carry the synthetic id the adapter emitted"
        );
        const retryBody = JSON.parse(String(fetchStub.secondCall.args[1]?.body)) as {
            input?: { type: string; id?: string }[];
        };
        const reasoningIds = (retryBody.input ?? []).filter((item) => item.type === "reasoning").map((item) => item.id);
        // The numeric stem is the item's push position, which shifts with
        // reasoning-before-message ordering; assert the rename shape, not the
        // incidental number.
        assert.deepStrictEqual(
            reasoningIds,
            firstReasoningIds.map((id) => `rs_${id.slice("reasoning_".length)}`),
            "synthetic id must be renamed to the required prefix"
        );
        assert.ok(!JSON.stringify(retryBody.input).includes("reasoning_"), "no synthetic ids may remain");
    });

    test("chat does not retry id-prefix rejections when the body has no matching id", async () => {
        const fetchStub = sandbox.stub(global, "fetch");
        fetchStub.onFirstCall().resolves(
            new Response("Invalid 'input[9].id': 'reasoning_9'. Expected an ID that begins with 'rs'.", {
                status: 400,
            })
        );

        await assert.rejects(
            new LiteLLMClient(config, userAgent).chat(
                {
                    model: "azure_ai/claude-fable-5",
                    messages: [{ role: "user", content: "continue" }],
                },
                "responses"
            )
        );
        assert.strictEqual(fetchStub.callCount, 1, "no repair possible → single attempt, error propagates");
    });

    test("getHeaders includes Authorization and X-API-Key", () => {
        const client = new LiteLLMClient(config, userAgent);
        // @ts-expect-error - accessing private method for testing
        const headers = client.getHeaders();
        assert.strictEqual(headers["Authorization"], "Bearer test-key");
        assert.strictEqual(headers["X-API-Key"], "test-key");
        assert.strictEqual(headers["User-Agent"], userAgent);
    });

    test("getHeaders includes Cache-Control only for a request carrying cache bypass", () => {
        const client = new LiteLLMClient({ ...config, disableCaching: true }, userAgent);
        // @ts-expect-error - accessing private method for testing
        const headersWithBypass = client.getHeaders("cache-capable-model", undefined, {
            model: "cache-capable-model",
            messages: [],
            extra_body: { cache: { "no-cache": true } },
        });
        // @ts-expect-error - accessing private method for testing
        const headersWithoutBypass = client.getHeaders("azure_ai/gpt-4o-mini", undefined, {
            model: "azure_ai/gpt-4o-mini",
            messages: [],
        });

        assert.strictEqual(headersWithBypass["Cache-Control"], "no-cache");
        assert.strictEqual(headersWithoutBypass["Cache-Control"], undefined);
    });

    test("getHeaders bypasses Cache-Control for Claude models", () => {
        const client = new LiteLLMClient({ ...config, disableCaching: true }, userAgent);
        // @ts-expect-error - accessing private method for testing
        const headers = client.getHeaders("claude-3-sonnet");
        assert.strictEqual(headers["Cache-Control"], undefined);
    });

    test("chat does not inject cache controls after request filtering", async () => {
        const client = new LiteLLMClient({ ...config, disableCaching: true }, userAgent);
        const fetchStub = sandbox.stub(global, "fetch").resolves({
            ok: true,
            body: new ReadableStream(),
        } as Response);

        await client.chat({ model: "azure_ai/gpt-4o-mini", messages: [] });

        const args0 = fetchStub.getCall(0).args;
        const requestInit = args0[1] as RequestInit | undefined;
        const bodyStr = requestInit?.body as string | undefined;
        const body = bodyStr ? (JSON.parse(bodyStr) as Record<string, unknown>) : {};
        assert.strictEqual(body.extra_body, undefined);
        const headers = requestInit?.headers as Record<string, string>;
        assert.strictEqual(headers["Cache-Control"], undefined);
    });

    test("chat sends cache controls only when the filtered request retains them", async () => {
        const client = new LiteLLMClient({ ...config, disableCaching: true }, userAgent);
        const fetchStub = sandbox.stub(global, "fetch").resolves({
            ok: true,
            body: new ReadableStream(),
        } as Response);

        await client.chat({
            model: "cache-capable-model",
            messages: [],
            extra_body: { cache: { "no-cache": true } },
        });

        const args0 = fetchStub.getCall(0).args;
        const requestInit = args0[1] as RequestInit | undefined;
        const bodyStr = requestInit?.body as string | undefined;
        const body = bodyStr ? (JSON.parse(bodyStr) as Record<string, unknown>) : {};
        assert.deepStrictEqual(body.extra_body, { cache: { "no-cache": true } });
        const headers = (requestInit?.headers as Record<string, string>) ?? {};
        assert.strictEqual(headers["Cache-Control"], "no-cache");
        assert.ok(!JSON.stringify(body).includes("cache_control"));
        assert.ok(!JSON.stringify(body).includes("cache-control"));
        assert.ok(!JSON.stringify(body).includes("$mid"));
    });

    test("chat omits Cache-Control for Claude models even when their request carries cache bypass", async () => {
        const client = new LiteLLMClient({ ...config, disableCaching: true }, userAgent);
        const fetchStub = sandbox.stub(global, "fetch").resolves({
            ok: true,
            body: new ReadableStream(),
        } as Response);

        await client.chat({
            model: "claude-3-opus",
            messages: [],
            extra_body: { cache: { "no-cache": true } },
        });

        const requestInit = fetchStub.getCall(0).args[1] as RequestInit;
        const body = JSON.parse(requestInit.body as string) as Record<string, unknown>;
        const headers = requestInit.headers as Record<string, string>;

        assert.deepStrictEqual(body.extra_body, { cache: { "no-cache": true } });
        assert.strictEqual(headers["Cache-Control"], undefined);
    });

    test("getEndpoint resolves correctly", () => {
        const client = new LiteLLMClient(config, userAgent);
        // @ts-expect-error - accessing private method for testing
        assert.strictEqual(client.getEndpoint("chat"), "/chat/completions");
        // @ts-expect-error - accessing private method for testing
        assert.strictEqual(client.getEndpoint("responses"), "/responses");
        // @ts-expect-error - accessing private method for testing
        assert.strictEqual(client.getEndpoint(undefined), "/chat/completions");
    });

    test("chat retries without caching if unsupported parameter error occurs", async () => {
        const client = new LiteLLMClient({ ...config, disableCaching: true }, userAgent);

        const errorResponse = {
            ok: false,
            status: 400,
            statusText: "Bad Request",
            text: async () => "Unsupported parameter: no_cache",
            clone: function () {
                return this;
            },
        };

        const successResponse = {
            ok: true,
            status: 200,
            body: new ReadableStream(),
        };

        const fetchStub = sandbox.stub(global, "fetch");
        fetchStub.onCall(0).resolves(errorResponse as unknown as Response);
        fetchStub.onCall(1).resolves(successResponse as unknown as Response);

        await client.chat({
            model: "gpt-4",
            messages: [],
            extra_body: { cache: { "no-cache": true } },
        });

        assert.strictEqual(fetchStub.callCount, 2, "Should have retried");

        // First call should have no_cache
        const firstCallInit = fetchStub.getCall(0).args[1] as RequestInit | undefined;
        const firstCallBodyStr = firstCallInit?.body as string | undefined;
        const firstCallBody = firstCallBodyStr ? (JSON.parse(firstCallBodyStr) as Record<string, unknown>) : {};
        assert.strictEqual(firstCallBody.no_cache, undefined);
        assert.strictEqual(firstCallBody["no-cache"], undefined);
        const firstExtraBody = firstCallBody.extra_body as Record<string, unknown> | undefined;
        const firstCache = firstExtraBody?.cache as Record<string, unknown> | undefined;
        assert.strictEqual(firstCache?.["no-cache"], true);
        const firstCallHeaders = (firstCallInit?.headers as Record<string, string>) ?? {};
        assert.strictEqual(firstCallHeaders["Cache-Control"], "no-cache");

        // Second call should NOT have no_cache or Cache-Control
        const secondCallInit = fetchStub.getCall(1).args[1] as RequestInit | undefined;
        const secondCallBodyStr = secondCallInit?.body as string | undefined;
        const secondCallBody = secondCallBodyStr ? (JSON.parse(secondCallBodyStr) as Record<string, unknown>) : {};
        assert.strictEqual(secondCallBody.no_cache, undefined);
        assert.strictEqual(secondCallBody["no-cache"], undefined);
        assert.strictEqual(secondCallBody.extra_body, undefined);
        const secondCallHeaders = (secondCallInit?.headers as Record<string, string>) ?? {};
        assert.strictEqual(secondCallHeaders["Cache-Control"], undefined);
    });

    test("chat strips thinking and output_config together on a native-field 400", async () => {
        const client = new LiteLLMClient(config, userAgent);
        const errorResponse = {
            ok: false,
            status: 400,
            statusText: "Bad Request",
            text: async () => "Unsupported parameter: 'thinking'",
            clone: function () {
                return this;
            },
        };
        const successResponse = {
            ok: true,
            status: 200,
            body: new ReadableStream(),
        };
        const fetchStub = sandbox.stub(global, "fetch");
        fetchStub.onCall(0).resolves(errorResponse as unknown as Response);
        fetchStub.onCall(1).resolves(successResponse as unknown as Response);

        await client.chat({
            model: "claude-opus-5",
            messages: [],
            thinking: { type: "adaptive", display: "summarized" },
            output_config: { effort: "medium" },
        });

        const retryBody = JSON.parse((fetchStub.getCall(1).args[1] as RequestInit).body as string) as Record<
            string,
            unknown
        >;
        assert.strictEqual("thinking" in retryBody, false);
        assert.strictEqual("output_config" in retryBody, false);
    });

    test("chat retries by stripping specific parameter mentioned in error", async () => {
        const client = new LiteLLMClient(config, userAgent);

        const errorResponse = {
            ok: false,
            status: 400,
            statusText: "Bad Request",
            text: async () => "LiteLLM Error: unexpected keyword argument 'temperature'",
            clone: function () {
                return this;
            },
        };

        const successResponse = {
            ok: true,
            status: 200,
            body: new ReadableStream(),
        };

        const fetchStub = sandbox.stub(global, "fetch");
        fetchStub.onCall(0).resolves(errorResponse as unknown as Response);
        fetchStub.onCall(1).resolves(successResponse as unknown as Response);

        await client.chat({ model: "o1-mini", messages: [], temperature: 1 });

        assert.strictEqual(fetchStub.callCount, 2);

        const secondCallInit = fetchStub.getCall(0).args[1] as RequestInit | undefined;
        const secondCallBodyStr = secondCallInit?.body as string | undefined;
        const secondCallBody = secondCallBodyStr ? (JSON.parse(secondCallBodyStr) as Record<string, unknown>) : {};
        assert.strictEqual(secondCallBody.temperature, 1);

        const retryCallInit = fetchStub.getCall(1).args[1] as RequestInit | undefined;
        const retryCallBodyStr = retryCallInit?.body as string | undefined;
        const retryCallBody = retryCallBodyStr ? (JSON.parse(retryCallBodyStr) as Record<string, unknown>) : {};
        assert.strictEqual(retryCallBody.temperature, undefined, "Temperature should have been stripped");
    });

    test("chat strips cache and extra_body.cache when backend rejects unknown parameter cache", async () => {
        const client = new LiteLLMClient({ ...config, disableCaching: true }, userAgent);

        const errorResponse = {
            ok: false,
            status: 400,
            statusText: "Bad Request",
            text: async () => "Unknown parameter: cache",
            clone: function () {
                return this;
            },
        };

        const successResponse = {
            ok: true,
            status: 200,
            body: new ReadableStream(),
        };

        const fetchStub = sandbox.stub(global, "fetch");
        fetchStub.onCall(0).resolves(errorResponse as unknown as Response);
        fetchStub.onCall(1).resolves(successResponse as unknown as Response);

        // Include both top-level cache and extra_body.cache to ensure both are stripped.
        await client.chat({
            model: "gpt-4",
            messages: [],
            cache: { "no-cache": true },
            extra_body: { cache: { "no-cache": true, no_cache: true } },
        } as never);

        assert.strictEqual(fetchStub.callCount, 2);

        const firstCallInit = fetchStub.getCall(0).args[1] as RequestInit | undefined;
        const firstCallBodyStr = firstCallInit?.body as string | undefined;
        const firstCallBody = firstCallBodyStr ? (JSON.parse(firstCallBodyStr) as Record<string, unknown>) : {};
        // First call should still contain caching controls due to disableCaching.
        const firstExtraBody = firstCallBody.extra_body as Record<string, unknown> | undefined;
        const firstCache = firstExtraBody?.cache as Record<string, unknown> | undefined;
        assert.strictEqual(firstCache?.["no-cache"], true);

        const retryCallInit = fetchStub.getCall(1).args[1] as RequestInit | undefined;
        const retryCallBodyStr = retryCallInit?.body as string | undefined;
        const retryCallBody = retryCallBodyStr ? (JSON.parse(retryCallBodyStr) as Record<string, unknown>) : {};
        assert.strictEqual(retryCallBody.cache, undefined);
        assert.strictEqual(retryCallBody.extra_body, undefined);

        const retryHeaders = (retryCallInit?.headers as Record<string, string>) ?? {};
        assert.strictEqual(retryHeaders["Cache-Control"], undefined);
    });

    test("chat strips only prompt cache controls after a cache_control rejection", async () => {
        const client = new LiteLLMClient(config, userAgent);
        const errorResponse = {
            ok: false,
            status: 400,
            statusText: "Bad Request",
            text: async () => "Unsupported parameter: 'cache_control'",
            clone: function () {
                return this;
            },
        };
        const successResponse = { ok: true, status: 200, body: new ReadableStream() };
        const fetchStub = sandbox.stub(global, "fetch");
        fetchStub.onCall(0).resolves(errorResponse as unknown as Response);
        fetchStub.onCall(1).resolves(successResponse as unknown as Response);

        await client.chat({
            model: "claude-opus-5",
            cache_control: { type: "ephemeral" },
            extra_body: { cache: { "no-cache": true } },
            messages: [
                {
                    role: "user",
                    content: [{ type: "text", text: "reuse this prefix", cache_control: { type: "ephemeral" } }],
                },
            ],
        });

        const retryBody = JSON.parse((fetchStub.getCall(1).args[1] as RequestInit).body as string) as Record<
            string,
            unknown
        >;
        assert.strictEqual(retryBody.cache_control, undefined);
        assert.deepStrictEqual(retryBody.extra_body, { cache: { "no-cache": true } });
        assert.ok(!JSON.stringify(retryBody.messages).includes("cache_control"));
    });

    test("chat strips cache_control after Azure AI unrecognized-argument phrasing", async () => {
        const client = new LiteLLMClient(config, userAgent);
        const errorResponse = {
            ok: false,
            status: 400,
            statusText: "Bad Request",
            text: async () =>
                "Message: litellm.BadRequestError: Azure_aiException - Unrecognized request argument supplied: cache_control. Received Model Group=azure_ai/us-central/gpt-4o-mini Available Model Group Fallbacks=None",
            clone: function () {
                return this;
            },
        };
        const successResponse = { ok: true, status: 200, body: new ReadableStream() };
        const fetchStub = sandbox.stub(global, "fetch");
        fetchStub.onCall(0).resolves(errorResponse as unknown as Response);
        fetchStub.onCall(1).resolves(successResponse as unknown as Response);

        await client.chat({
            model: "azure_ai/us-central/gpt-4o-mini",
            cache_control: { type: "ephemeral" },
            extra_body: { cache: { "no-cache": true } },
            messages: [
                {
                    role: "user",
                    content: [{ type: "text", text: "reuse this prefix", cache_control: { type: "ephemeral" } }],
                },
            ],
        });

        assert.strictEqual(fetchStub.callCount, 2);
        const retryBody = JSON.parse((fetchStub.getCall(1).args[1] as RequestInit).body as string) as Record<
            string,
            unknown
        >;
        assert.strictEqual(retryBody.cache_control, undefined);
        assert.deepStrictEqual(retryBody.extra_body, { cache: { "no-cache": true } });
        assert.ok(!JSON.stringify(retryBody.messages).includes("cache_control"));
    });

    test("chat strips content-part cache_control from /responses input after a cache_control rejection (#154)", async () => {
        const client = new LiteLLMClient(config, userAgent);
        const errorResponse = {
            ok: false,
            status: 400,
            statusText: "Bad Request",
            text: async () => "Unsupported parameter: 'cache_control'",
            clone: function () {
                return this;
            },
        };
        const successResponse = { ok: true, status: 200, body: new ReadableStream() };
        const fetchStub = sandbox.stub(global, "fetch");
        fetchStub.onCall(0).resolves(errorResponse as unknown as Response);
        fetchStub.onCall(1).resolves(successResponse as unknown as Response);

        await client.chat(
            {
                model: "claude-opus-5",
                cache_control: { type: "ephemeral" },
                messages: [
                    {
                        role: "user",
                        content: [
                            { type: "text", text: "reuse this prefix", cache_control: { type: "ephemeral" } },
                            { type: "image_url", image_url: { url: "data:image/png;base64,aW1hZ2U=" } },
                        ],
                    },
                ],
            },
            "responses"
        );

        assert.strictEqual(fetchStub.callCount, 2);
        assert.ok(String(fetchStub.getCall(0).args[0]).endsWith("/responses"), "must route to /responses");

        const firstBody = JSON.parse((fetchStub.getCall(0).args[1] as RequestInit).body as string) as Record<
            string,
            unknown
        >;
        // The initial request DID carry the stamp inside the Responses-native part…
        assert.ok(JSON.stringify(firstBody.input).includes('"cache_control"'), "first attempt should carry the stamp");
        assert.ok(JSON.stringify(firstBody.input).includes('"input_image"'), "first attempt should carry input_image");

        const retryBody = JSON.parse((fetchStub.getCall(1).args[1] as RequestInit).body as string) as Record<
            string,
            unknown
        >;
        // …and the retry must strip it from BOTH the top level and every content part.
        assert.strictEqual(retryBody.cache_control, undefined);
        assert.ok(!JSON.stringify(retryBody.input).includes("cache_control"), "retry leaked a content-part stamp");
        // The image itself must survive the strip.
        assert.ok(JSON.stringify(retryBody.input).includes('"input_image"'), "retry dropped the image part");
    });

    test("parseRetryAfterDelayMs handles seconds, future date, and invalid values", () => {
        const client = new LiteLLMClient(config, userAgent);

        const mkResp = (value: string | null): Response =>
            ({
                headers: {
                    get: (k: string) => (k.toLowerCase() === "retry-after" ? value : null),
                },
            }) as unknown as Response;

        // @ts-expect-error - accessing private method for testing
        const parse = client.parseRetryAfterDelayMs.bind(client) as (r: Response) => number | undefined;

        assert.strictEqual(parse(mkResp("2")), 2000);

        const future = new Date(Date.now() + 5_000).toUTCString();
        const delta = parse(mkResp(future));
        assert.ok(typeof delta === "number" && delta > 0 && delta <= 5_000);

        assert.strictEqual(parse(mkResp("not-a-date")), undefined);
        assert.strictEqual(parse(mkResp(null)), undefined);
    });

    test("getModelInfo returns JSON when response is ok", async () => {
        const client = new LiteLLMClient(config, userAgent);

        const jsonStub = sandbox.stub().resolves({ data: [] });
        const fetchStub = sandbox.stub(global, "fetch").resolves({
            ok: true,
            status: 200,
            statusText: "OK",
            json: jsonStub,
        } as unknown as Response);

        const res = await client.getModelInfo();
        assert.deepStrictEqual(res, { data: [] });
        assert.strictEqual(fetchStub.calledOnce, true);
        assert.strictEqual(jsonStub.calledOnce, true);
    });

    test("getModelInfo retries with normalized URL when first endpoint returns 404", async () => {
        const client = new LiteLLMClient({ url: "http://localhost:4000/v1", key: "test-key" }, userAgent);

        const jsonStub = sandbox.stub().resolves({ data: [] });
        const fetchStub = sandbox.stub(global, "fetch");
        fetchStub.onCall(0).resolves({
            ok: false,
            status: 404,
            statusText: "Not Found",
        } as unknown as Response);
        fetchStub.onCall(1).resolves({
            ok: true,
            status: 200,
            statusText: "OK",
            json: jsonStub,
        } as unknown as Response);

        const res = await client.getModelInfo();
        assert.deepStrictEqual(res, { data: [] });
        assert.strictEqual(fetchStub.callCount, 2);
        assert.strictEqual(fetchStub.getCall(0).args[0], "http://localhost:4000/v1/model/info");
        assert.strictEqual(fetchStub.getCall(1).args[0], "http://localhost:4000/model/info");
    });

    test("getModelInfo throws with status details when response is not ok", async () => {
        const client = new LiteLLMClient(config, userAgent);

        sandbox.stub(global, "fetch").resolves({
            ok: false,
            status: 500,
            statusText: "Internal Server Error",
        } as unknown as Response);

        await assert.rejects(
            () => client.getModelInfo(),
            (err: unknown) =>
                err instanceof Error &&
                err.message.includes("Failed to fetch model info") &&
                err.message.includes("500") &&
                err.message.includes("Internal Server Error")
        );
    });

    test("getModelInfo aborts fetch when cancellation token fires", async () => {
        const client = new LiteLLMClient(config, userAgent);

        let abortSignal: AbortSignal | undefined;
        sandbox.stub(global, "fetch").callsFake(async (_input: string | URL | Request, init?: RequestInit) => {
            abortSignal = init?.signal as AbortSignal | undefined;
            // Never resolve; we expect the abort signal to flip.
            await new Promise((_resolve) => {
                // Keep promise pending
            });
            return {} as Response;
        });

        let onCancel: (() => void) | undefined;
        const token = {
            onCancellationRequested: (cb: () => void) => {
                onCancel = cb;
                return {
                    dispose() {
                        // No-op for mock
                    },
                };
            },
        } as unknown as { onCancellationRequested: (cb: () => void) => { dispose(): void } };

        void client.getModelInfo(token as never);

        // Wait a tick for fetch to be invoked and signal captured.
        await Promise.resolve();
        assert.ok(abortSignal, "Expected fetch to be called with an AbortSignal");
        assert.strictEqual(abortSignal?.aborted, false);

        onCancel?.();
        assert.strictEqual(abortSignal?.aborted, true);
    });

    test("fetchWithRetry retries on 429 with backoff", async () => {
        const client = new LiteLLMClient(config, userAgent);
        const fetchStub = sandbox.stub(global, "fetch");

        const rateLimitResponse = {
            ok: false,
            status: 429,
            statusText: "Too Many Requests",
            clone: function () {
                return this;
            },
            text: async () => "Rate limit exceeded",
            headers: {
                get: (name: string) => {
                    if (name.toLowerCase() === "retry-after") {
                        return "0.5";
                    }
                    return null;
                },
            },
        } as Response;

        const successResponse = new Response(new ReadableStream(), {
            status: 200,
            statusText: "OK",
        });

        // Keep the stub total: if the implementation accidentally performs a
        // third fetch, it should receive a real response and fail the call-count
        // assertion rather than producing the misleading "No response" error.
        fetchStub.callsFake(async () => (fetchStub.callCount === 1 ? rateLimitResponse : successResponse));

        await client.chat({ model: "m", messages: [] });

        assert.strictEqual(fetchStub.callCount, 2);
    });

    test("fetchWithRetry retries on 5xx", async () => {
        const client = new LiteLLMClient(config, userAgent);
        const fetchStub = sandbox.stub(global, "fetch");

        const serverErrorResponse = new Response("Service Unavailable", {
            status: 503,
            statusText: "Service Unavailable",
        });

        const successResponse = new Response(new ReadableStream(), { status: 200, statusText: "OK" });

        fetchStub.onCall(0).resolves(serverErrorResponse as unknown as Response);
        fetchStub.onCall(1).resolves(successResponse as unknown as Response);

        await client.chat({ model: "m", messages: [] });

        assert.strictEqual(fetchStub.callCount, 2);
    });

    test("fetchWithRetry does not retry on non-429 4xx", async () => {
        const client = new LiteLLMClient(config, userAgent);
        const fetchStub = sandbox.stub(global, "fetch");

        const badRequestResponse = new Response("Unauthorized", { status: 401, statusText: "Unauthorized" });

        fetchStub.resolves(badRequestResponse as unknown as Response);

        await assert.rejects(() => client.chat({ model: "m", messages: [] }));
        assert.strictEqual(fetchStub.callCount, 1);
    });

    test("checkConnection handles empty or invalid data", async () => {
        const client = new LiteLLMClient(config, userAgent);
        sandbox.stub(client, "getModelInfo").resolves({
            data: [] as { model_name?: string; model_info?: LiteLLMModelInfo }[],
        } as unknown as LiteLLMModelInfoResponse);

        const res = await client.checkConnection();
        assert.strictEqual(res.modelCount, 0);
        assert.deepStrictEqual(res.sampleModelIds, []);
    });

    test("checkConnection extracts model IDs correctly", async () => {
        const client = new LiteLLMClient(config, userAgent);
        sandbox.stub(client, "getModelInfo").resolves({
            data: [{ model_name: "m1", model_info: { key: "k1" } }, { model_name: "m2" }, {}],
        } as unknown as LiteLLMModelInfoResponse);

        const res = await client.checkConnection();
        assert.strictEqual(res.modelCount, 3);
        assert.deepStrictEqual(res.sampleModelIds, ["k1", "m2", "unknown"]);
    });

    test("countTokens handles non-OK response", async () => {
        const client = new LiteLLMClient(config, userAgent);
        sandbox.stub(global, "fetch").resolves({
            ok: false,
            status: 400,
            statusText: "Bad Request",
            text: async () => "detailed error",
        } as Response);

        await assert.rejects(() => client.countTokens({ model: "m", prompt: "p" }), /HTTP 400/);
    });

    test("chat handles missing response body", async () => {
        const client = new LiteLLMClient(config, userAgent);
        sandbox.stub(global, "fetch").resolves({
            ok: true,
            status: 200,
            body: null,
        } as Response);

        await assert.rejects(() => client.chat({ model: "m", messages: [] }), /No response body/);
    });
});
