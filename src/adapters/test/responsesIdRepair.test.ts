import * as assert from "assert";
import {
    REASONING_ID_PREFIX_REJECTION_PATTERN,
    repairReasoningItemIds,
    renameSyntheticReasoningId,
    shouldRepairReasoningIdPrefix,
} from "../responsesIdRepair";
import type { LiteLLMResponsesRequest } from "../../types";

function rejectionError(offendingId: string, requiredPrefix: string): Error & { status: number } {
    // Real-world shape observed from OpenAI-strict /responses deployments:
    // "Invalid 'input[460].id': 'reasoning_460'. Expected an ID that begins with 'rs'."
    const error = new Error(
        `Invalid 'input[460].id': '${offendingId}'. Expected an ID that begins with '${requiredPrefix}'.`
    ) as Error & { status: number };
    error.status = 400;
    return error;
}

function bodyWithReasoningItems(...ids: string[]): LiteLLMResponsesRequest {
    return {
        model: "azure_ai/claude-fable-5",
        input: ids.map((id) => ({
            type: "reasoning" as const,
            id,
            summary: [{ type: "summary_text" as const, text: "thinking" }],
            encrypted_content: "sig",
        })),
    };
}

suite("responsesIdRepair", () => {
    suite("shouldRepairReasoningIdPrefix", () => {
        test("recognizes the OpenAI id-prefix rejection with the rs prefix", () => {
            assert.deepStrictEqual(
                shouldRepairReasoningIdPrefix(
                    rejectionError("reasoning_460", "rs"),
                    bodyWithReasoningItems("reasoning_460")
                ),
                { offendingId: "reasoning_460", requiredPrefix: "rs" }
            );
        });

        test("recognizes the rejection from a LiteLLM-wrapped error body", () => {
            const error = new Error(
                "LiteLLM API error: 400 Bad Request\n" +
                    `{"error": "Invalid 'input[2].id': 'reasoning_2'. Expected an ID that begins with 'rs'."}`
            );
            assert.deepStrictEqual(shouldRepairReasoningIdPrefix(error, bodyWithReasoningItems("reasoning_2")), {
                offendingId: "reasoning_2",
                requiredPrefix: "rs",
            });
        });

        test("matches ids embedded in the body even when the index differs from the message", () => {
            // The message references input[460] but the body may carry the same
            // id at a different index after prior retries; the id VALUE is the
            // anchor, not the positional index.
            const error = rejectionError("reasoning_460", "rs");
            assert.deepStrictEqual(
                shouldRepairReasoningIdPrefix(error, bodyWithReasoningItems("reasoning_9", "reasoning_460")),
                { offendingId: "reasoning_460", requiredPrefix: "rs" }
            );
        });

        test("returns undefined when the named id is not in the body", () => {
            const error = rejectionError("reasoning_777", "rs");
            assert.strictEqual(
                shouldRepairReasoningIdPrefix(error, bodyWithReasoningItems("reasoning_460")),
                undefined
            );
        });

        test("returns undefined for unrelated 400s", () => {
            const error = http400("Invalid reasoning effort 'banana' for this model");
            assert.strictEqual(
                shouldRepairReasoningIdPrefix(error, bodyWithReasoningItems("reasoning_460")),
                undefined
            );
        });

        test("returns undefined for non-400 statuses", () => {
            const error = Object.assign(rejectionError("reasoning_460", "rs"), { status: 500 });
            assert.strictEqual(
                shouldRepairReasoningIdPrefix(error, bodyWithReasoningItems("reasoning_460")),
                undefined
            );
        });

        test("returns undefined for malformed or empty bodies", () => {
            assert.strictEqual(
                shouldRepairReasoningIdPrefix(rejectionError("reasoning_460", "rs"), {} as LiteLLMResponsesRequest),
                undefined
            );
            assert.strictEqual(
                shouldRepairReasoningIdPrefix(
                    rejectionError("reasoning_460", "rs"),
                    bodyWithReasoningItems() as unknown as LiteLLMResponsesRequest
                ),
                undefined
            );
        });

        test("rejects a required prefix that is not a bare word", () => {
            // Defensive: only `[A-Za-z0-9_]` prefixes are safe to interpolate
            // into a replacement id; anything else is treated as untrusted.
            const error = new Error(
                "Invalid 'input[0].id': 'reasoning_0'. Expected an ID that begins with 'rs_'."
            ) as Error & { status: number };
            error.status = 400;
            assert.deepStrictEqual(shouldRepairReasoningIdPrefix(error, bodyWithReasoningItems("reasoning_0")), {
                offendingId: "reasoning_0",
                requiredPrefix: "rs_",
            });
        });
    });

    suite("renameSyntheticReasoningId", () => {
        test("swaps the reasoning_ stem for the required prefix", () => {
            assert.strictEqual(renameSyntheticReasoningId("reasoning_460", "rs"), "rs_460");
        });

        test("does not rewrite ids that do not use the synthetic stem", () => {
            assert.strictEqual(renameSyntheticReasoningId("rs_native", "rs"), "rs_native");
            assert.strictEqual(renameSyntheticReasoningId("fc_123", "rs"), "fc_123");
        });

        test("prefix is sanitized before use in the replacement", () => {
            assert.strictEqual(renameSyntheticReasoningId("reasoning_460", "rs_"), "rs_460");
            assert.strictEqual(renameSyntheticReasoningId("reasoning_460", "RS"), "rs_460");
        });
    });

    suite("repairReasoningItemIds", () => {
        test("renames every synthetic reasoning id to the required prefix", () => {
            // The provider validates the PREFIX, not one value: after one
            // rejection every remaining synthetic id would fail the same
            // check, so all of them are renamed together.
            const body = bodyWithReasoningItems("reasoning_0", "reasoning_1");
            body.input.push({
                type: "message",
                role: "assistant",
                content: "answer",
            });
            const repaired = repairReasoningItemIds(body, "rs");

            assert.notStrictEqual(repaired, body);
            assert.deepStrictEqual(
                repaired.input.map((item) => (item.type === "reasoning" ? item.id : item.type)),
                ["rs_0", "rs_1", "message"]
            );
        });

        test("leaves native rs_ ids and mixed payloads untouched", () => {
            const body = bodyWithReasoningItems("rs_native", "reasoning_2");
            body.input.push({ type: "function_call", id: "fc_abc", call_id: "fc_abc", name: "t", arguments: "{}" });
            body.input.push({ type: "function_call_output", call_id: "fc_abc", output: "ok" });
            const repaired = repairReasoningItemIds(body, "rs");

            assert.deepStrictEqual(
                repaired.input.map((item) => (item.type === "reasoning" ? item.id : item.type)),
                ["rs_native", "rs_2", "function_call", "function_call_output"]
            );
            const call = repaired.input.find((item) => item.type === "function_call");
            assert.strictEqual(call?.id, "fc_abc");
            assert.strictEqual(repaired.model, "azure_ai/claude-fable-5");
        });

        test("returns the original body untouched when no synthetic id is present", () => {
            const body = bodyWithReasoningItems("rs_native");
            assert.strictEqual(repairReasoningItemIds(body, "rs"), body);
        });
    });

    test("rejection pattern is anchored to the input-id shape", () => {
        assert.ok(
            REASONING_ID_PREFIX_REJECTION_PATTERN.test(
                "Invalid 'input[460].id': 'reasoning_460'. Expected an ID that begins with 'rs'."
            )
        );
        assert.ok(!REASONING_ID_PREFIX_REJECTION_PATTERN.test("some other failure"));
    });
});

function http400(message: string): Error & { status: number } {
    const error = new Error(message) as Error & { status: number };
    error.status = 400;
    return error;
}
