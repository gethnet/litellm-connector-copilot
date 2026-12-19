/**
 * Native Responses-API reasoning item ids.
 *
 * Both native OpenAI routes and LiteLLM's /responses bridges mint ids with
 * the `rs_` stem (`mint_reasoning_item_id()`), and the minting party is also
 * the party that validates the id on replay. An id in this format is therefore
 * always replayed verbatim, regardless of provider classification: renaming a
 * bridged id to our legacy synthetic stem made strict deployments reject the
 * turn and invalidated the bound encrypted_content.
 */
export const NATIVE_REASONING_ID_PATTERN = /^rs_[A-Za-z0-9_-]+$/;

/**
 * Returns true when `id` carries the native `rs_` reasoning-item stem shared
 * by OpenAI Responses routes and LiteLLM bridges.
 */
export function isNativeReasoningId(id: string): boolean {
    return NATIVE_REASONING_ID_PATTERN.test(id);
}
