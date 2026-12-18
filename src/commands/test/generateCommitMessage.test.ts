import * as assert from "assert";
import * as vscode from "vscode";
import * as sinon from "sinon";
import { registerGenerateCommitMessageCommand } from "../generateCommitMessage";
import { LiteLLMCommitMessageProvider } from "../../providers/liteLLMCommitProvider";
import { GitUtils } from "../../utils/gitUtils";
import type { ConfigManager } from "../../config/configManager";
import type { LiteLLMModelInfo, LiteLLMConfig } from "../../types";
import type { TelemetryService } from "../../telemetry/telemetryService";
import { countTokens } from "../../adapters/tokenUtils";
import { computeDiffBudget, computeOutputReserve, countDiffBreadth } from "../../utils/commitDiffBudget";
import { COMMIT_MESSAGE_PROMPT, COMMIT_SYSTEM_PROMPT } from "../../utils/prompts";
import { StructuredLogger } from "../../observability/structuredLogger";

const DIFF_PREAMBLE = "Here is the diff:\n\n";

function buildLargeDiff(files: number, linesPerFile: number): string {
    const parts: string[] = [];
    for (let f = 0; f < files; f++) {
        parts.push(`diff --git a/src/file${f}.ts b/src/file${f}.ts`, "index 0000000..1111111 100644");
        parts.push(`--- a/src/file${f}.ts`, `+++ b/src/file${f}.ts`);
        parts.push(`@@ -1,${linesPerFile} +1,${linesPerFile} @@`);
        for (let i = 0; i < linesPerFile; i++) {
            parts.push(`+    const value${i} = computeSomething(${i}, "payload-${f}-${i}");`);
        }
    }
    return parts.join("\n");
}

function extractSentDiff(sendRequest: sinon.SinonStub): string {
    const messages = sendRequest.firstCall.args[0] as { content: { value: string }[] }[];
    const body = messages[1].content[0].value;
    const index = body.indexOf(DIFF_PREAMBLE);
    assert.ok(index >= 0);
    return body.substring(index + DIFF_PREAMBLE.length);
}

suite("GenerateCommitMessage Command Unit Tests", () => {
    let sandbox: sinon.SinonSandbox;
    let mockProvider: sinon.SinonStubbedInstance<LiteLLMCommitMessageProvider>;

    setup(() => {
        sandbox = sinon.createSandbox();
        mockProvider = sandbox.createStubInstance(LiteLLMCommitMessageProvider);
        mockProvider.getRawModelName.callsFake((id: string) => id);
        sandbox.stub(vscode.lm, "selectChatModels").resolves([]);
    });

    teardown(() => {
        sandbox.restore();
    });

    test("registerGenerateCommitMessageCommand registers the command", () => {
        const registerStub = sandbox.stub(vscode.commands, "registerCommand");
        registerGenerateCommitMessageCommand(mockProvider as unknown as LiteLLMCommitMessageProvider);
        assert.strictEqual(registerStub.calledWith("litellm-connector.generateCommitMessage"), true);
    });

    test("handler prompts for model if not configured", async () => {
        const registerStub = sandbox.stub(vscode.commands, "registerCommand");
        registerGenerateCommitMessageCommand(mockProvider as unknown as LiteLLMCommitMessageProvider);
        const handler = registerStub.firstCall.args[1] as () => Promise<void>;

        mockProvider.getConfigManager.returns({
            getConfig: async () => ({ commitModelIdOverride: undefined }),
        } as unknown as ConfigManager);

        const infoMsgStub = sandbox.stub(vscode.window, "showInformationMessage").resolves(undefined);

        await handler();

        assert.strictEqual(infoMsgStub.calledOnce, true);
        assert.strictEqual(infoMsgStub.firstCall.args[0].includes("No model configured"), true);
    });

    test("handler generates commit message and updates input box", async () => {
        const registerStub = sandbox.stub(vscode.commands, "registerCommand");
        registerGenerateCommitMessageCommand(mockProvider as unknown as LiteLLMCommitMessageProvider);
        const handler = registerStub.firstCall.args[1] as () => Promise<void>;

        // Mock configuration
        mockProvider.getConfigManager.returns({
            getConfig: async () => ({ commitModelIdOverride: "test-model" }),
        } as unknown as ConfigManager);

        // Mock GitUtils
        sandbox.stub(GitUtils, "getStagedDiff").resolves("test-diff");
        const mockInputBox = { value: "", placeholder: "", enabled: true };
        const mockRepo = { inputBox: mockInputBox };
        sandbox.stub(GitUtils, "getGitAPI").resolves({ repositories: [mockRepo] } as unknown as never);

        // Mock Provider methods
        mockProvider.getModelInfo.returns({ max_input_tokens: 1000 } as unknown as LiteLLMModelInfo);
        // The handler now goes through `vscode.lm.selectChatModels` exclusively. Provide a
        // mock chat model that streams the expected commit message so the input box is
        // updated via the VS Code route.
        const model = {
            maxInputTokens: 128000,
            sendRequest: sandbox.stub().resolves({
                stream: (async function* () {
                    yield new vscode.LanguageModelTextPart("feat: ");
                    yield new vscode.LanguageModelTextPart("test");
                })(),
            }),
        };
        const selectModelsStub = vscode.lm.selectChatModels as unknown as sinon.SinonStub;
        selectModelsStub.resolves([model as unknown as vscode.LanguageModelChat]);

        // Mock Progress
        sandbox.stub(vscode.window, "withProgress").callsFake(async (_options, task) => {
            return await task(
                { report: sandbox.stub() } as vscode.Progress<{ message?: string; increment?: number }>,
                new vscode.CancellationTokenSource().token
            );
        });

        await handler();

        assert.strictEqual(mockInputBox.value, "feat: test");
        assert.strictEqual(mockInputBox.enabled, true);
    });

    test("handler prefers VS Code model request route when model is available", async () => {
        const registerStub = sandbox.stub(vscode.commands, "registerCommand");
        registerGenerateCommitMessageCommand(mockProvider as unknown as LiteLLMCommitMessageProvider);
        const handler = registerStub.firstCall.args[1] as () => Promise<void>;

        mockProvider.getConfigManager.returns({
            getConfig: async () => ({ commitModelIdOverride: "test-model" }),
        } as unknown as ConfigManager);

        sandbox.stub(GitUtils, "getStagedDiff").resolves("test-diff");
        const mockInputBox = { value: "", placeholder: "", enabled: true };
        const mockRepo = { inputBox: mockInputBox };
        sandbox.stub(GitUtils, "getGitAPI").resolves({ repositories: [mockRepo] } as unknown as never);
        mockProvider.getModelInfo.returns({ max_input_tokens: 1000 } as unknown as LiteLLMModelInfo);

        const model = {
            maxInputTokens: 128000,
            sendRequest: sandbox.stub().resolves({
                stream: (async function* () {
                    yield new vscode.LanguageModelTextPart("feat: ");
                    yield new vscode.LanguageModelTextPart("from vscode route");
                })(),
            }),
        };
        const selectModelsStub = vscode.lm.selectChatModels as unknown as sinon.SinonStub;
        selectModelsStub.resolves([model as unknown as vscode.LanguageModelChat]);

        sandbox.stub(vscode.window, "withProgress").callsFake(async (_options, task) => {
            return await task(
                { report: sandbox.stub() } as vscode.Progress<{ message?: string; increment?: number }>,
                new vscode.CancellationTokenSource().token
            );
        });

        await handler();

        assert.strictEqual(mockInputBox.value, "feat: from vscode route");
        assert.strictEqual(mockProvider.provideCommitMessage.called, false);
        assert.strictEqual((model.sendRequest as sinon.SinonStub).calledOnce, true);
    });

    test("handler uses configured prompt overrides when building the request", async () => {
        const registerStub = sandbox.stub(vscode.commands, "registerCommand");
        registerGenerateCommitMessageCommand(mockProvider as unknown as LiteLLMCommitMessageProvider);
        const handler = registerStub.firstCall.args[1] as () => Promise<void>;

        mockProvider.getConfigManager.returns({
            getConfig: async () => ({
                commitModelIdOverride: "test-model",
                commitSystemPromptOverride: "custom system prompt",
                commitMessagePromptOverride: "custom message prompt",
            }),
        } as unknown as ConfigManager);

        sandbox.stub(GitUtils, "getStagedDiff").resolves("test-diff");
        const mockInputBox = { value: "", placeholder: "", enabled: true };
        const mockRepo = { inputBox: mockInputBox };
        sandbox.stub(GitUtils, "getGitAPI").resolves({ repositories: [mockRepo] } as unknown as never);
        mockProvider.getModelInfo.returns({ max_input_tokens: 1000 } as unknown as LiteLLMModelInfo);

        const model = {
            maxInputTokens: 128000,
            sendRequest: sandbox.stub().resolves({
                stream: (async function* () {
                    yield new vscode.LanguageModelTextPart("feat: override test");
                })(),
            }),
        };
        const selectModelsStub = vscode.lm.selectChatModels as unknown as sinon.SinonStub;
        selectModelsStub.resolves([model as unknown as vscode.LanguageModelChat]);

        sandbox.stub(vscode.window, "withProgress").callsFake(async (_options, task) => {
            return await task(
                { report: sandbox.stub() } as vscode.Progress<{ message?: string; increment?: number }>,
                new vscode.CancellationTokenSource().token
            );
        });

        await handler();

        const sentMessages = (model.sendRequest as sinon.SinonStub).firstCall.args[0] as {
            content: { value: string }[];
        }[];
        assert.strictEqual(sentMessages[0].content[0].value, "custom system prompt");
        assert.ok(sentMessages[1].content[0].value.startsWith("custom message prompt"));
    });

    test("shows error and does not fall back to provider when VS Code route fails", async () => {
        const registerStub = sandbox.stub(vscode.commands, "registerCommand");
        registerGenerateCommitMessageCommand(mockProvider as unknown as LiteLLMCommitMessageProvider);
        const handler = registerStub.firstCall.args[1] as () => Promise<void>;

        mockProvider.getConfigManager.returns({
            getConfig: async () => ({ commitModelIdOverride: "test-model" }),
        } as unknown as ConfigManager);

        sandbox.stub(GitUtils, "getStagedDiff").resolves("test-diff");
        const mockInputBox = { value: "", placeholder: "", enabled: true };
        const mockRepo = { inputBox: mockInputBox };
        sandbox.stub(GitUtils, "getGitAPI").resolves({ repositories: [mockRepo] } as unknown as never);
        mockProvider.getModelInfo.returns({ max_input_tokens: 1000 } as unknown as LiteLLMModelInfo);

        const selectModelsStub = vscode.lm.selectChatModels as unknown as sinon.SinonStub;
        selectModelsStub.rejects(new Error("vscode route failed"));

        const errorStub = sandbox.stub(vscode.window, "showErrorMessage");
        sandbox.stub(vscode.window, "withProgress").callsFake(async (_options, task) => {
            return await task(
                { report: sandbox.stub() } as vscode.Progress<{ message?: string; increment?: number }>,
                new vscode.CancellationTokenSource().token
            );
        });

        await handler();

        assert.ok(errorStub.called);
        assert.ok(mockProvider.provideCommitMessage.notCalled);
    });

    test("handler reports error if diff retrieval fails", async () => {
        const registerStub = sandbox.stub(vscode.commands, "registerCommand");
        registerGenerateCommitMessageCommand(mockProvider as unknown as LiteLLMCommitMessageProvider);
        const handler = registerStub.firstCall.args[1] as () => Promise<void>;

        mockProvider.getConfigManager.returns({
            getConfig: async () => ({ commitModelIdOverride: "test-model" }),
        } as unknown as ConfigManager);

        sandbox.stub(GitUtils, "getStagedDiff").resolves(undefined);
        const errorMsgStub = sandbox.stub(vscode.window, "showErrorMessage");

        await handler();

        assert.strictEqual(errorMsgStub.calledOnce, true);
        assert.strictEqual(errorMsgStub.firstCall.args[0].includes("No staged changes found"), true);
    });

    test("handler sizes a large diff from the VS Code model context window", async () => {
        const registerStub = sandbox.stub(vscode.commands, "registerCommand");
        const telemetry = {
            captureCommandExecuted: sandbox.stub(),
            captureFeatureUsed: sandbox.stub(),
            captureTrimExecuted: sandbox.stub(),
            captureCommitPhaseDuration: sandbox.stub(),
            captureCommitMessageGenerated: sandbox.stub(),
        };
        registerGenerateCommitMessageCommand(
            mockProvider as unknown as LiteLLMCommitMessageProvider,
            telemetry as unknown as TelemetryService
        );
        const handler = registerStub.firstCall.args[1] as () => Promise<void>;

        mockProvider.getConfigManager.returns({
            getConfig: async () => ({ commitModelIdOverride: "test-model", commitOutputTokenReserve: 0 }),
        } as unknown as ConfigManager);

        mockProvider.getModelInfo.returns(undefined);
        const largeDiff = buildLargeDiff(3, 350);
        assert.ok(largeDiff.length >= 60000);
        sandbox.stub(GitUtils, "getStagedDiff").resolves(largeDiff);
        const sendRequest = sandbox.stub().resolves({
            stream: (async function* () {
                yield new vscode.LanguageModelTextPart("feat: large change");
            })(),
        });
        const model = { maxInputTokens: 8000, sendRequest };
        const selectModelsStub = vscode.lm.selectChatModels as unknown as sinon.SinonStub;
        selectModelsStub.resolves([model as unknown as vscode.LanguageModelChat]);

        const warnStub = sandbox.stub(vscode.window, "showWarningMessage");
        sandbox
            .stub(vscode.window, "withProgress")
            .callsFake(async (_options, task) =>
                task(
                    { report: sandbox.stub() } as vscode.Progress<{ message?: string; increment?: number }>,
                    new vscode.CancellationTokenSource().token
                )
            );
        sandbox.stub(GitUtils, "getGitAPI").resolves({
            repositories: [{ inputBox: { value: "", placeholder: "", enabled: true } }],
        } as unknown as never);

        await handler();

        const breadth = countDiffBreadth(largeDiff);
        const sentOptions = sendRequest.firstCall.args[1] as { modelOptions: { max_tokens?: number } };
        assert.strictEqual(sentOptions.modelOptions.max_tokens, computeOutputReserve(breadth));
        const budget = computeDiffBudget({
            maxInputTokens: 8000,
            outputReserve: computeOutputReserve(breadth),
            staticPrompts: [COMMIT_SYSTEM_PROMPT, COMMIT_MESSAGE_PROMPT, DIFF_PREAMBLE],
            modelId: "test-model",
        });
        const sentDiff = extractSentDiff(sendRequest);
        const sentTokens = countTokens(sentDiff, "test-model");
        assert.strictEqual(selectModelsStub.calledOnce, true);
        assert.ok(sentTokens <= budget);
        assert.ok(sentDiff.length < largeDiff.length);
        assert.ok(warnStub.calledWith(sinon.match("truncated")));
        assert.strictEqual(telemetry.captureTrimExecuted.calledOnce, true);
        assert.strictEqual(telemetry.captureTrimExecuted.firstCall.args[1], "commit-message");
    });

    suite("context overflow retry", () => {
        const OVERFLOW_MESSAGE = "Context window exceeded. The conversation is too long for this model.";

        function sentDiffAt(sendRequest: sinon.SinonStub, call: number): string {
            const messages = sendRequest.getCall(call).args[0] as { content: { value: string }[] }[];
            const body = messages[1].content[0].value;
            return body.substring(body.indexOf(DIFF_PREAMBLE) + DIFF_PREAMBLE.length);
        }

        /** Runs the command against a large diff with the given sendRequest stub. */
        async function runWithSendRequest(
            sendRequest: sinon.SinonStub,
            belowBudget = false
        ): Promise<{ inputBox: { value: string }; errorStub: sinon.SinonStub }> {
            const registerStub = sandbox.stub(vscode.commands, "registerCommand");
            registerGenerateCommitMessageCommand(mockProvider as unknown as LiteLLMCommitMessageProvider);
            const handler = registerStub.firstCall.args[1] as () => Promise<void>;
            mockProvider.getConfigManager.returns({
                getConfig: async () => ({ commitModelIdOverride: "test-model" }),
            } as unknown as ConfigManager);
            mockProvider.getModelInfo.returns(undefined);
            sandbox
                .stub(GitUtils, "getStagedDiff")
                .resolves(belowBudget ? buildLargeDiff(1, 30) : buildLargeDiff(3, 350));
            const inputBox = { value: "", placeholder: "", enabled: true };
            sandbox.stub(GitUtils, "getGitAPI").resolves({ repositories: [{ inputBox }] } as unknown as never);
            (vscode.lm.selectChatModels as unknown as sinon.SinonStub).resolves([
                { maxInputTokens: 8000, sendRequest },
            ]);
            sandbox.stub(vscode.window, "showWarningMessage");
            const errorStub = sandbox.stub(vscode.window, "showErrorMessage");
            sandbox
                .stub(vscode.window, "withProgress")
                .callsFake(async (_options, task) =>
                    task({ report: () => {} }, new vscode.CancellationTokenSource().token)
                );
            await handler();
            return { inputBox, errorStub };
        }

        function streamOf(text: string): { stream: AsyncIterable<vscode.LanguageModelTextPart> } {
            return {
                stream: (async function* () {
                    yield new vscode.LanguageModelTextPart(text);
                })(),
            };
        }

        test("resends a smaller diff after a context overflow", async () => {
            const sendRequest = sandbox.stub();
            sendRequest.onFirstCall().rejects(new Error(OVERFLOW_MESSAGE));
            sendRequest.onSecondCall().resolves(streamOf("fix: shrink diff"));

            const { inputBox, errorStub } = await runWithSendRequest(sendRequest);

            assert.strictEqual(sendRequest.callCount, 2);
            assert.ok(sentDiffAt(sendRequest, 1).length < sentDiffAt(sendRequest, 0).length);
            assert.strictEqual(inputBox.value, "fix: shrink diff");
            assert.ok(errorStub.notCalled);
        });

        test("gives up after two retries and reports the overflow", async () => {
            const sendRequest = sandbox.stub().rejects(new Error(OVERFLOW_MESSAGE));

            const { errorStub } = await runWithSendRequest(sendRequest);

            assert.strictEqual(sendRequest.callCount, 3);
            assert.ok(sentDiffAt(sendRequest, 2).length < sentDiffAt(sendRequest, 1).length);
            assert.strictEqual(errorStub.callCount, 1);
            assert.ok(errorStub.calledWith(sinon.match("Context window exceeded")));
        });

        test("retries on the raw LiteLLM ContextWindowExceededError name used by non-vLLM backends", async () => {
            const sendRequest = sandbox.stub();
            sendRequest
                .onFirstCall()
                .rejects(
                    new Error(
                        'LiteLLM API error: 400 Bad Request {"error":{"message":"litellm.ContextWindowExceededError"}}'
                    )
                );
            sendRequest.onSecondCall().resolves(streamOf("fix: shrink diff"));

            const { inputBox } = await runWithSendRequest(sendRequest);

            assert.strictEqual(sendRequest.callCount, 2);
            assert.strictEqual(inputBox.value, "fix: shrink diff");
        });

        test("retries below-budget diffs with all prompts preserved across overflow signatures", async () => {
            const sendRequest = sandbox.stub();
            sendRequest.onFirstCall().rejects(new Error("prompt is too long: 1115674 tokens > 1000000 maximum"));
            sendRequest.onSecondCall().resolves(streamOf("fix: recovered"));
            const { inputBox, errorStub } = await runWithSendRequest(sendRequest, true);
            assert.strictEqual(sendRequest.callCount, 2);
            assert.ok(sentDiffAt(sendRequest, 1).length < sentDiffAt(sendRequest, 0).length);
            for (const call of sendRequest.getCalls()) {
                const messages = call.args[0] as vscode.LanguageModelChatMessage[];
                assert.strictEqual(
                    (messages[0].content[0] as vscode.LanguageModelTextPart).value,
                    COMMIT_SYSTEM_PROMPT
                );
                assert.ok(
                    (messages[1].content[0] as vscode.LanguageModelTextPart).value.startsWith(COMMIT_MESSAGE_PROMPT)
                );
            }
            assert.strictEqual(inputBox.value, "fix: recovered");
            assert.ok(errorStub.notCalled);
        });

        for (const failure of [
            "max_tokens invalid: too many tokens for output",
            "too many tokens requested for output",
        ]) {
            test(`does not retry output parameter validation: ${failure}`, async () => {
                const sendRequest = sandbox.stub().rejects(new Error(failure));
                const { errorStub } = await runWithSendRequest(sendRequest);
                assert.strictEqual(sendRequest.callCount, 1);
                assert.ok(errorStub.calledOnce);
            });
        }

        test("does not retry errors that are not context overflows", async () => {
            const sendRequest = sandbox.stub().rejects(new Error("provider fail"));

            const { errorStub } = await runWithSendRequest(sendRequest);

            assert.strictEqual(sendRequest.callCount, 1);
            assert.ok(errorStub.calledWith(sinon.match("provider fail")));
        });

        test("reports a thrown non-Error value without retrying", async () => {
            const sendRequest = sandbox.stub().callsFake(() => Promise.reject("plain string failure"));

            const { errorStub } = await runWithSendRequest(sendRequest);

            assert.strictEqual(sendRequest.callCount, 1);
            assert.ok(errorStub.calledWith(sinon.match("plain string failure")));
        });
    });

    suite("remote diff recount", () => {
        function streamOf(text: string): { stream: AsyncIterable<vscode.LanguageModelTextPart> } {
            return {
                stream: (async function* () {
                    yield new vscode.LanguageModelTextPart(text);
                })(),
            };
        }

        /** Runs the command against a large diff with the given remoteCountTokens behavior. */
        async function runWithRemoteCount(
            remoteBehavior: (
                modelId: string,
                text: string | readonly vscode.LanguageModelChatRequestMessage[]
            ) => Promise<number | undefined>,
            sendRequest: sinon.SinonStub = sandbox.stub().resolves(streamOf("fix: recount diff")),
            originalDraft = ""
        ): Promise<{
            inputBox: { value: string };
            sendRequest: sinon.SinonStub;
            compactDiff: sinon.SinonStub;
        }> {
            // callThrough keeps the real compaction behavior while tracking invocations.
            const compactDiff = sandbox.stub(GitUtils, "compactDiff").callThrough();
            const registerStub = sandbox.stub(vscode.commands, "registerCommand");
            registerGenerateCommitMessageCommand(mockProvider as unknown as LiteLLMCommitMessageProvider);
            const handler = registerStub.firstCall.args[1] as () => Promise<void>;
            mockProvider.getConfigManager.returns({
                getConfig: async () => ({ commitModelIdOverride: "test-model" }),
            } as unknown as ConfigManager);
            mockProvider.getModelInfo.returns(undefined);
            mockProvider.remoteCountTokens.callsFake(remoteBehavior);
            sandbox.stub(GitUtils, "getStagedDiff").resolves(buildLargeDiff(3, 350));
            const inputBox = { value: originalDraft, placeholder: "", enabled: true };
            sandbox.stub(GitUtils, "getGitAPI").resolves({ repositories: [{ inputBox }] } as unknown as never);
            (vscode.lm.selectChatModels as unknown as sinon.SinonStub).resolves([
                { maxInputTokens: 8000, sendRequest },
            ]);
            sandbox.stub(vscode.window, "showWarningMessage");
            sandbox
                .stub(vscode.window, "withProgress")
                .callsFake(async (_options, task) =>
                    task({ report: () => {} }, new vscode.CancellationTokenSource().token)
                );
            await handler();
            return { inputBox, sendRequest, compactDiff };
        }

        test("remote recount is skipped when remoteCountTokens returns undefined", async () => {
            const { inputBox, sendRequest, compactDiff } = await runWithRemoteCount(async () => undefined);

            // Blocked route / timeout → heuristic path: exactly the one initial
            // compaction, a single send, and successful generation.
            assert.strictEqual(compactDiff.callCount, 1);
            assert.strictEqual(sendRequest.callCount, 1);
            assert.strictEqual(inputBox.value, "fix: recount diff");
        });

        test("remote recount shrinks the budget and recompacts when server count exceeds budget", async () => {
            const recountWarns: unknown[][] = [];
            const logWarn = sandbox.stub(StructuredLogger, "warn").callsFake((event: string, data: unknown) => {
                recountWarns.push([event, data]);
            });
            try {
                // Server says the compacted diff is 1.5× the local estimate —
                // far over the budget the local count thought it fit.
                const { inputBox, sendRequest, compactDiff } = await runWithRemoteCount(
                    async (_modelId: string, text: string | readonly vscode.LanguageModelChatRequestMessage[]) =>
                        Math.ceil(countTokens(text, "test-model") * 1.5)
                );

                // compactDiff runs twice: initial compaction + one remote-triggered recompact.
                assert.strictEqual(compactDiff.callCount, 2);
                // The recompact passes a smaller budget than the initial compaction.
                assert.ok(compactDiff.secondCall.args[1] < compactDiff.firstCall.args[1]);
                assert.strictEqual(sendRequest.callCount, 1);
                assert.strictEqual(inputBox.value, "fix: recount diff");
                // The #166 recount warn is emitted exactly once.
                const matched = recountWarns.filter(([event]) => event === "commit.diff_remote_recount");
                assert.strictEqual(matched.length, 1);
            } finally {
                logWarn.restore();
            }
        });

        test("bounds an operation to nine full-message counts and three generation sends", async () => {
            const events: string[] = [];
            const sendRequest = sandbox.stub().callsFake(async () => {
                events.push("send");
                throw new Error("prompt is too long");
            });
            const errorStub = sandbox.stub(vscode.window, "showErrorMessage");
            const originalDraft = "existing commit draft";
            let countCalls = 0;
            const { inputBox, sendRequest: sent } = await runWithRemoteCount(
                async (_modelId, messages) => {
                    countCalls++;
                    events.push("count");
                    // The 7,200-token input budget forces two corrections; the third count verifies the real input.
                    return countCalls % 3 === 0 ? countTokens(messages, "test-model") : 7201;
                },
                sendRequest,
                originalDraft
            );

            // Tier 1B recount gate: preparations whose local count is far below
            // inputBudget / 2 skip the counter (provably safe at CALIBRATION_FACTOR_MAX).
            // Preparation 1 keeps the full count-verify cycle (3 counts, 1 send);
            // preparations 2 and 3 work on shrunken diffs far below the band, so their
            // initial counts skip and the remote-driven correction loop never engages.
            assert.strictEqual(mockProvider.remoteCountTokens.callCount, 3);
            assert.strictEqual(sent.callCount, 3);
            assert.strictEqual(inputBox.value, originalDraft);
            assert.ok(errorStub.calledOnce);
            const counted = mockProvider.remoteCountTokens.getCalls();
            const sends = sent.getCalls();
            let previousDiff: string | undefined;
            for (let preparation = 0; preparation < 3; preparation++) {
                const sentMessages = sends[preparation].args[0] as vscode.LanguageModelChatMessage[];
                assert.strictEqual(sentMessages.length, 2);
                assert.strictEqual(
                    (sentMessages[0].content[0] as vscode.LanguageModelTextPart).value,
                    COMMIT_SYSTEM_PROMPT
                );
                const body = (sentMessages[1].content[0] as vscode.LanguageModelTextPart).value;
                const prefix = `${COMMIT_MESSAGE_PROMPT}\n\n${DIFF_PREAMBLE}`;
                assert.ok(body.startsWith(prefix));
                const diff = body.substring(prefix.length);
                assert.ok(diff.length > 0);
                if (previousDiff !== undefined) {
                    assert.ok(diff.length < previousDiff.length);
                    assert.ok(countTokens(diff, "test-model") < countTokens(previousDiff, "test-model"));
                }
                previousDiff = diff;
                for (let attempt = 0; attempt < counted.length - preparation * 3 && attempt < 3; attempt++) {
                    const call = counted[preparation * 3 + attempt];
                    if (!call) {
                        continue;
                    }
                    const messages = call.args[1] as readonly vscode.LanguageModelChatRequestMessage[];
                    assert.strictEqual(call.args[0], "test-model");
                    assert.strictEqual(call.args[2], 3000);
                    assert.strictEqual(messages.length, 2);
                    assert.strictEqual(
                        (messages[0].content[0] as vscode.LanguageModelTextPart).value,
                        COMMIT_SYSTEM_PROMPT
                    );
                    assert.ok((messages[1].content[0] as vscode.LanguageModelTextPart).value.startsWith(prefix));
                    if (attempt === 2) {
                        assert.deepStrictEqual(messages, sentMessages);
                    }
                }
            }
        });
    });

    test("commit request clamps its prepared output target to known raw output metadata", async () => {
        const register = sandbox.stub(vscode.commands, "registerCommand");
        registerGenerateCommitMessageCommand(mockProvider);
        const handler = register.firstCall.args[1] as () => Promise<void>;
        mockProvider.getConfigManager.returns({
            getConfig: async () => ({ commitModelIdOverride: "m", commitOutputTokenReserve: 8000 }),
        } as unknown as ConfigManager);
        const info = Object.freeze({ max_input_tokens: 8000, max_output_tokens: 500, context_window_tokens: 8500 });
        mockProvider.getModelInfo.returns(info);
        sandbox.stub(GitUtils, "getStagedDiff").resolves("diff --git a/a b/a\n@@ -1 +1 @@\n+x");
        sandbox.stub(GitUtils, "getGitAPI").resolves({
            repositories: [{ inputBox: { value: "", placeholder: "", enabled: true } }],
        } as unknown as never);
        const sendRequest = sandbox.stub().resolves({
            stream: (async function* () {
                yield new vscode.LanguageModelTextPart("fix: a");
            })(),
        });
        (vscode.lm.selectChatModels as unknown as sinon.SinonStub).resolves([{ maxInputTokens: 8000, sendRequest }]);
        sandbox
            .stub(vscode.window, "withProgress")
            .callsFake(async (_options, task) =>
                task({ report: () => {} }, new vscode.CancellationTokenSource().token)
            );
        await handler();
        const sent = sendRequest.firstCall.args[1] as { modelOptions: { max_tokens: number } };
        assert.strictEqual(sent.modelOptions.max_tokens, 500);
        assert.strictEqual(info.max_output_tokens, 500);
    });

    test("handler handles empty diff correctly", async () => {
        const registerStub = sandbox.stub(vscode.commands, "registerCommand");
        registerGenerateCommitMessageCommand(mockProvider as unknown as LiteLLMCommitMessageProvider);
        const handler = registerStub.firstCall.args[1] as () => Promise<void>;

        mockProvider.getConfigManager.returns({
            getConfig: async () => ({ commitModelIdOverride: "m" }),
        } as unknown as ConfigManager);

        sandbox.stub(GitUtils, "getStagedDiff").resolves("");
        const infoStub = sandbox.stub(vscode.window, "showInformationMessage");

        await handler();

        assert.ok(infoStub.calledWith("No staged changes found."));
    });

    test("handler reports error on provider failure", async () => {
        const registerStub = sandbox.stub(vscode.commands, "registerCommand");
        registerGenerateCommitMessageCommand(mockProvider as unknown as LiteLLMCommitMessageProvider);
        const handler = registerStub.firstCall.args[1] as () => Promise<void>;

        mockProvider.getConfigManager.returns({
            getConfig: async () => ({ commitModelIdOverride: "m" }),
        } as unknown as ConfigManager);

        sandbox.stub(GitUtils, "getStagedDiff").resolves("diff");
        mockProvider.getModelInfo.returns({ max_input_tokens: 1000 } as unknown as LiteLLMModelInfo);
        // The handler now exclusively uses the VS Code `selectChatModels` route. Reject
        // `sendRequest` to simulate an upstream provider failure and assert the user sees
        // an error message.
        const model = {
            maxInputTokens: 128000,
            sendRequest: sandbox.stub().rejects(new Error("provider fail")),
        };
        const selectModelsStub = vscode.lm.selectChatModels as unknown as sinon.SinonStub;
        selectModelsStub.resolves([model as unknown as vscode.LanguageModelChat]);

        const errorStub = sandbox.stub(vscode.window, "showErrorMessage");
        sandbox.stub(vscode.window, "withProgress").callsFake(async (_o, task) => {
            return await task(
                { report: sandbox.stub() } as vscode.Progress<{ message?: string; increment?: number }>,
                new vscode.CancellationTokenSource().token
            );
        });
        sandbox
            .stub(GitUtils, "getGitAPI")
            .resolves({ repositories: [{ inputBox: { value: "" } }] } as unknown as never);

        await handler();

        assert.ok(errorStub.calledWith(sinon.match("provider fail")));
    });

    test("handler handles missing git API or repositories", async () => {
        const registerStub = sandbox.stub(vscode.commands, "registerCommand");
        registerGenerateCommitMessageCommand(mockProvider as unknown as LiteLLMCommitMessageProvider);
        const handler = registerStub.firstCall.args[1] as () => Promise<void>;

        mockProvider.getConfigManager.returns({
            getConfig: async () => ({ commitModelIdOverride: "m" }) as unknown as LiteLLMConfig,
        } as unknown as ConfigManager);

        sandbox.stub(GitUtils, "getStagedDiff").resolves("diff");
        sandbox.stub(GitUtils, "getGitAPI").resolves(undefined);

        await handler();
        // Should return early
    });

    test("handler handles missing SCM input box", async () => {
        const registerStub = sandbox.stub(vscode.commands, "registerCommand");
        registerGenerateCommitMessageCommand(mockProvider as unknown as LiteLLMCommitMessageProvider);
        const handler = registerStub.firstCall.args[1] as () => Promise<void>;

        mockProvider.getConfigManager.returns({
            getConfig: async () => ({ commitModelIdOverride: "m" }) as unknown as LiteLLMConfig,
        } as unknown as ConfigManager);

        sandbox.stub(GitUtils, "getStagedDiff").resolves("diff");
        sandbox.stub(GitUtils, "getGitAPI").resolves({ repositories: [{}] } as unknown as never);

        await handler();
        // Should return early
    });

    test("handler uses diff from correct repository when multiple repos are open", async () => {
        const registerStub = sandbox.stub(vscode.commands, "registerCommand");
        registerGenerateCommitMessageCommand(mockProvider as unknown as LiteLLMCommitMessageProvider);
        const handler = registerStub.firstCall.args[1] as (scm: unknown) => Promise<void>;

        mockProvider.getConfigManager.returns({
            getConfig: async () => ({ commitModelIdOverride: "test-model" }),
        } as unknown as ConfigManager);

        const repoAInput = { value: "", placeholder: "", enabled: true };
        const repoBInput = { value: "", placeholder: "", enabled: true };
        const repoA = {
            rootUri: vscode.Uri.file("/workspace/repo-a"),
            inputBox: repoAInput,
            state: { indexChanges: [] },
            diffIndexWithHEAD: async () => [],
            diff: async () => "diff-a",
        };
        const repoB = {
            rootUri: vscode.Uri.file("/workspace/repo-b"),
            inputBox: repoBInput,
            state: { indexChanges: [{ uri: vscode.Uri.file("/workspace/repo-b/file.ts"), status: 1 }] },
            diffIndexWithHEAD: async () => [{ uri: vscode.Uri.file("/workspace/repo-b/file.ts"), status: 1 }],
            diff: async () => "diff-b-content",
        };

        const mockApi = { repositories: [repoA, repoB] } as unknown as never;
        sandbox.stub(GitUtils, "getGitAPI").resolves(mockApi);
        // getStagedDiff is called with rootUri now — stub to verify it receives the right URI
        const getDiffStub = sandbox.stub(GitUtils, "getStagedDiff").resolves("diff-b-content");

        mockProvider.getModelInfo.returns({ max_input_tokens: 1000 } as unknown as LiteLLMModelInfo);
        // The handler now uses VS Code's `selectChatModels` route. Stream the commit message
        // through the mock model so the input box is updated.
        const model = {
            maxInputTokens: 128000,
            sendRequest: sandbox.stub().resolves({
                stream: (async function* () {
                    yield new vscode.LanguageModelTextPart("fix: update file");
                })(),
            }),
        };
        const selectModelsStub = vscode.lm.selectChatModels as unknown as sinon.SinonStub;
        selectModelsStub.resolves([model as unknown as vscode.LanguageModelChat]);

        sandbox.stub(vscode.window, "withProgress").callsFake(async (_options, task) => {
            return await task(
                { report: sandbox.stub() } as vscode.Progress<{ message?: string; increment?: number }>,
                new vscode.CancellationTokenSource().token
            );
        });

        // Simulate invoking from repo-b's SCM context
        const scmContext = { rootUri: vscode.Uri.file("/workspace/repo-b") };
        await handler(scmContext);

        // Verify getStagedDiff was called with repo-b's rootUri
        // Using getCall(0).args[0] for more robust verification
        assert.strictEqual(getDiffStub.getCall(0).args[0]?.fsPath, vscode.Uri.file("/workspace/repo-b").fsPath);
        // Verify the commit message was written to repo-b's input box, not repo-a's
        assert.strictEqual(repoBInput.value, "fix: update file");
        assert.strictEqual(repoAInput.value, "");
    });

    test("handler falls back to first repo when scm has no rootUri", async () => {
        const registerStub = sandbox.stub(vscode.commands, "registerCommand");
        registerGenerateCommitMessageCommand(mockProvider as unknown as LiteLLMCommitMessageProvider);
        const handler = registerStub.firstCall.args[1] as (scm: unknown) => Promise<void>;

        mockProvider.getConfigManager.returns({
            getConfig: async () => ({ commitModelIdOverride: "test-model" }),
        } as unknown as ConfigManager);

        const repoAInput = { value: "", placeholder: "", enabled: true };
        const repoA = {
            rootUri: vscode.Uri.file("/workspace/repo-a"),
            inputBox: repoAInput,
            state: { indexChanges: [] },
            diffIndexWithHEAD: async () => [],
            diff: async () => "diff-a",
        };

        const mockApi = { repositories: [repoA] } as unknown as never;
        sandbox.stub(GitUtils, "getGitAPI").resolves(mockApi);
        const getDiffStub = sandbox.stub(GitUtils, "getStagedDiff").resolves("diff-a");

        mockProvider.getModelInfo.returns({ max_input_tokens: 1000 } as unknown as LiteLLMModelInfo);
        // The handler uses VS Code's `selectChatModels` route. Stream the commit message
        // through the mock model so the input box is updated.
        const model = {
            sendRequest: sandbox.stub().resolves({
                stream: (async function* () {
                    yield new vscode.LanguageModelTextPart("chore: update");
                })(),
            }),
        };
        const selectModelsStub = vscode.lm.selectChatModels as unknown as sinon.SinonStub;
        selectModelsStub.resolves([model as unknown as vscode.LanguageModelChat]);

        sandbox.stub(vscode.window, "withProgress").callsFake(async (_options, task) => {
            return await task(
                { report: sandbox.stub() } as vscode.Progress<{ message?: string; increment?: number }>,
                new vscode.CancellationTokenSource().token
            );
        });

        // Simulate invoking with no scm context (undefined)
        await handler(undefined);

        // getStagedDiff called without rootUri (backward compat)
        assert.ok(getDiffStub.calledWith(undefined));
        assert.strictEqual(repoAInput.value, "chore: update");
    });
});
