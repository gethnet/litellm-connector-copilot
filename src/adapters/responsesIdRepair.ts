import type { LiteLLMResponsesRequest } from "../types";
import { Logger } from "../utils/logger";

/**
 * Soft-patch repair for /responses reasoning-item id rejections.
 *
 * Background: bridged (non-native-OpenAI) thinking blocks are replayed under
 * legacy synthetic ids (`reasoning_<n>`, see responsesAdapter.ts). Some
 * OpenAI-strict /responses deployments now validate the item-id prefix and
 * reject the whole turn with an HTTP 400 like:
 *
 *   Invalid 'input[460].id': 'reasoning_460'. Expected an ID that begins with 'rs'.
 *
 * The error message names the offending value and the required prefix, so —
 * like the existing unsupported-parameter strip-and-retry in litellmClient —
 * the failure is repairable in-process without dropping prior-turn thinking
 * continuity. These pure helpers own detection and the id rename; the client
 * owns the one-shot retry.
 */

/**
 * Matches the id-prefix rejection shape and captures, in order:
 *   1. the offending id value quoted anywhere in the message
 *   2. the required bare-word prefix
 * Tolerates smart/straight quotes and `begin(s) with` phrasing.
 */
export const REASONING_ID_PREFIX_REJECTION_PATTERN =
    /Invalid\s+'input\[\d+\]\.id':\s*'([^']+)'\.\s*Expected an ID that begins with '([A-Za-z0-9_]+)'/i;

/** Our legacy synthetic reasoning stem, emitted by responsesAdapter.ts. */
export const SYNTHETIC_REASONING_PREFIX = "reasoning_";

/** Result of a successful rejection parse. */
export interface ReasoningIdPrefixRejection {
    /** The id value the provider rejected (e.g. `reasoning_460`). */
    offendingId: string;
    /** The bare prefix the provider requires (e.g. `rs`). */
    requiredPrefix: string;
}

function errorText(error: unknown): string {
    if (typeof error === "string") {
        return error;
    }
    if (error instanceof Error) {
        return error.message;
    }
    if (error && typeof error === "object" && "message" in error) {
        const message = (error as { message?: unknown }).message;
        return typeof message === "string" ? message : "";
    }
    return "";
}

function errorStatus(error: unknown): number | undefined {
    if (error && typeof error === "object") {
        const status = (error as { status?: unknown }).status;
        const statusCode = (error as { statusCode?: unknown }).statusCode;
        if (typeof status === "number") {
            return status;
        }
        if (typeof statusCode === "number") {
            return statusCode;
        }
    }
    // LiteLLM surfaces the status inside the message body, e.g.
    // "LiteLLM API error: 400 Bad Request\n<details>".
    const match = /LiteLLM API error:\s*(\d{3})/i.exec(errorText(error));
    return match ? Number(match[1]) : undefined;
}

/**
 * Detects a repairable reasoning-id prefix rejection and confirms the named id
 * actually exists in the request body before repairing. The id VALUE is the
 * anchor (not the positional index in the message), because prior retries may
 * have shifted item positions.
 *
 * Returns `undefined` for any non-400 status, non-matching text, or when the
 * named id is absent from the body — the caller must then treat the error as
 * a hard failure.
 */
export function shouldRepairReasoningIdPrefix(
    error: unknown,
    body: LiteLLMResponsesRequest | undefined
): ReasoningIdPrefixRejection | undefined {
    const status = errorStatus(error);
    if (status !== 400) {
        return undefined;
    }

    const match = REASONING_ID_PREFIX_REJECTION_PATTERN.exec(errorText(error));
    if (!match) {
        return undefined;
    }

    const offendingId = match[1];
    const requiredPrefix = match[2];
    // Only repair when the provider is rejecting one of OUR synthetic ids.
    // A rejection naming a foreign id (native `rs_…` or a tool-call id) is not
    // something this patch can fix by renaming.
    if (!offendingId.startsWith(SYNTHETIC_REASONING_PREFIX)) {
        return undefined;
    }
    const bodyHasOffendingId = body?.input?.some((item) => item.type === "reasoning" && item.id === offendingId);
    if (!bodyHasOffendingId) {
        return undefined;
    }

    return { offendingId, requiredPrefix };
}

/**
 * Builds the repaired id for a synthetic reasoning id under the required
 * prefix. The provider prefix is sanitized to a bare `[a-z0-9_]` word and a
 * single trailing underscore so `rs` and `rs_` both produce `rs_<n>`.
 * Non-synthetic ids are returned untouched.
 */
export function renameSyntheticReasoningId(id: string, requiredPrefix: string): string {
    if (!id.startsWith(SYNTHETIC_REASONING_PREFIX)) {
        return id;
    }
    const safePrefix = requiredPrefix
        .toLowerCase()
        .replace(/[^a-z0-9_]/g, "")
        .replace(/_+$/, "");
    if (!safePrefix) {
        return id;
    }
    return `${safePrefix}_${id.slice(SYNTHETIC_REASONING_PREFIX.length)}`;
}

/**
 * Returns a NEW body where EVERY synthetic (`reasoning_*`) reasoning item id
 * is renamed to the required prefix. The provider validates the prefix, not
 * the individual value — after one rejection every remaining synthetic id
 * would fail the same check, so they are renamed together to avoid repeated
 * round-trip failures. Native ids, messages, function calls, and their
 * outputs pass through untouched, and item order is preserved. When no
 * synthetic id is present, the ORIGINAL body is returned so the caller can
 * skip the retry entirely.
 */
export function repairReasoningItemIds(body: LiteLLMResponsesRequest, requiredPrefix: string): LiteLLMResponsesRequest {
    let renamed = 0;
    const input = body.input.map((item) => {
        if (item.type === "reasoning" && item.id.startsWith(SYNTHETIC_REASONING_PREFIX)) {
            const renamedId = renameSyntheticReasoningId(item.id, requiredPrefix);
            if (renamedId !== item.id) {
                renamed += 1;
                return { ...item, id: renamedId };
            }
        }
        return item;
    });

    if (renamed === 0) {
        return body;
    }

    Logger.warn(
        `[responsesIdRepair] Renamed ${renamed} synthetic reasoning item id(s) to the '${requiredPrefix}' prefix after provider rejection`
    );
    return { ...body, input };
}
