import * as assert from "assert";
import * as vscode from "vscode";
import * as sinon from "sinon";
import { TelemetryService } from "../telemetryService";
import { PostHogAdapter } from "../posthogAdapter";

suite("TelemetryService", () => {
    let sandbox: sinon.SinonSandbox;
    let telemetryService: TelemetryService;
    let adapterMock: sinon.SinonStubbedInstance<PostHogAdapter>;

    setup(() => {
        sandbox = sinon.createSandbox();
        adapterMock = sandbox.createStubInstance(PostHogAdapter);

        // Mock vscode.env.isTelemetryEnabled
        sandbox.stub(vscode.env, "isTelemetryEnabled").get(() => true);
        sandbox.stub(vscode.env, "machineId").get(() => "test-machine-id");
        sandbox.stub(vscode.env, "sessionId").get(() => "test-crash-reporter-id");

        telemetryService = new TelemetryService();
        (telemetryService as unknown as { adapter: PostHogAdapter }).adapter = adapterMock;
    });

    teardown(() => {
        telemetryService.dispose();
        sandbox.restore();
    });

    test("should initialize with correct settings", () => {
        const mockContext = {
            extension: {
                packageJSON: {
                    version: "1.0.0",
                },
            },
        } as unknown as vscode.ExtensionContext;

        telemetryService.initialize(mockContext);

        assert.strictEqual(adapterMock.initialize.calledOnce, true);
        const config = adapterMock.initialize.firstCall.args[0];
        assert.strictEqual(config.apiKey, TelemetryService.POSTHOG_API_KEY);
        assert.strictEqual(config.host, TelemetryService.POSTHOG_HOST);
        assert.strictEqual(config.enabled, true);
    });

    test("should capture events with correct properties", () => {
        const mockContext = {
            extension: {
                packageJSON: {
                    version: "1.0.0",
                },
            },
        } as unknown as vscode.ExtensionContext;

        telemetryService.initialize(mockContext);
        telemetryService.captureChatRequest({
            request_id: "test-request-id",
            caller: "test-caller",
            model: "test-model",
            endpoint: "test-endpoint",
            durationMs: 100,
            tokensIn: 10,
            tokensOut: 20,
            status: "success",
        });

        assert.strictEqual(adapterMock.capture.calledOnce, true);
        const event = adapterMock.capture.firstCall.args[0];
        assert.strictEqual(event.event, "chat_request");
        assert.strictEqual(event.properties.request_id, "test-request-id");
        assert.strictEqual(event.properties.caller, "test-caller");
        assert.strictEqual(event.properties.model, "test-model");
        assert.strictEqual(event.properties.duration_ms, 100);
        assert.strictEqual(event.properties.tokens_in, 10);
        assert.strictEqual(event.properties.tokens_out, 20);
        assert.strictEqual(event.properties.distinctId, "test-machine-id");
        assert.strictEqual(event.properties.extension_version, "1.0.0");
    });

    test("should capture commit phase duration with phase, duration, and caller", () => {
        const mockContext = {
            extension: {
                packageJSON: {
                    version: "1.0.0",
                },
            },
        } as unknown as vscode.ExtensionContext;

        telemetryService.initialize(mockContext);
        telemetryService.captureCommitPhaseDuration({
            phase: "prepare",
            durationMs: 1234,
            caller: "commit-message",
        });

        assert.strictEqual(adapterMock.capture.calledOnce, true);
        const event = adapterMock.capture.firstCall.args[0];
        assert.strictEqual(event.event, "commit_phase_duration");
        assert.strictEqual(event.properties.phase, "prepare");
        assert.strictEqual(event.properties.duration_ms, 1234);
        assert.strictEqual(event.properties.caller, "commit-message");
        // Enrichment is automatic — verify it is present.
        assert.strictEqual(event.properties.distinctId, "test-machine-id");
        assert.strictEqual(event.properties.extension_version, "1.0.0");
    });

    test("should not capture commit phase duration before initialization", () => {
        telemetryService.captureCommitPhaseDuration({
            phase: "fetch",
            durationMs: 5,
            caller: "commit-message",
        });

        assert.strictEqual(adapterMock.capture.notCalled, true);
    });

    test("captureChatRequest includes request_id when provided", () => {
        const mockContext = {
            extension: {
                packageJSON: {
                    version: "1.0.0",
                },
            },
        } as unknown as vscode.ExtensionContext;

        telemetryService.initialize(mockContext);
        telemetryService.captureChatRequest({
            request_id: "req-chat-123",
            caller: "test-caller",
            model: "test-model",
            endpoint: "test-endpoint",
            durationMs: 100,
            tokensIn: 10,
            tokensOut: 20,
            status: "success",
        });

        assert.strictEqual(adapterMock.capture.calledOnce, true);
        const event = adapterMock.capture.firstCall.args[0];
        assert.strictEqual(event.event, "chat_request");
        assert.strictEqual(event.properties.request_id, "req-chat-123");
        assert.strictEqual(event.properties.distinctId, "test-machine-id");
    });

    test("captureRequestCompleted includes request_id when provided", () => {
        const mockContext = {
            extension: {
                packageJSON: {
                    version: "1.0.0",
                },
            },
        } as unknown as vscode.ExtensionContext;

        telemetryService.initialize(mockContext);
        telemetryService.captureRequestCompleted({
            request_id: "req-complete-123",
            caller: "chat",
            model: "test-model",
            endpoint: "/chat/completions",
            durationMs: 42,
            tokensIn: 7,
            tokensOut: 11,
            cost: {
                estimated_input_cost: 0.01,
                estimated_output_cost: 0.02,
                estimated_total_cost: 0.03,
            },
        });

        assert.strictEqual(adapterMock.capture.calledOnce, true);
        const event = adapterMock.capture.firstCall.args[0];
        assert.strictEqual(event.event, "request_completed");
        assert.strictEqual(event.properties.request_id, "req-complete-123");
        assert.strictEqual(event.properties.caller, "chat");
        assert.strictEqual(event.properties.estimated_input_cost, 0.01);
        assert.strictEqual(event.properties.estimated_output_cost, 0.02);
        assert.strictEqual(event.properties.estimated_total_cost, 0.03);
    });

    test("request telemetry rejects malformed token counts and costs at the adapter boundary", () => {
        telemetryService.initialize({
            extension: { packageJSON: { version: "test" } },
        } as unknown as vscode.ExtensionContext);
        telemetryService.captureRequestCompletedWithCache({
            request_id: "req",
            caller: "chat",
            model: "model",
            endpoint: "chat",
            durationMs: 5,
            tokensIn: "private-token" as unknown as number,
            tokensOut: Infinity,
            cacheReadRatio: NaN,
            cost: {
                estimated_input_cost: "private-cost" as unknown as number,
                estimated_output_cost: -1,
                estimated_total_cost: Infinity,
            },
        });
        const props = adapterMock.capture.firstCall.args[0].properties;
        for (const key of [
            "tokens_in",
            "tokens_out",
            "cache_read_ratio",
            "estimated_input_cost",
            "estimated_output_cost",
            "estimated_total_cost",
        ]) {
            assert.strictEqual(props[key], undefined, key);
        }
    });

    test("failure telemetry rejects malformed costs while retaining valid zero values", () => {
        telemetryService.initialize({
            extension: { packageJSON: { version: "test" } },
        } as unknown as vscode.ExtensionContext);
        telemetryService.captureRequestFailed({
            request_id: "req",
            caller: "chat",
            model: "model",
            endpoint: "chat",
            durationMs: 0,
            errorType: "request_failed",
            cost: { estimated_input_cost: NaN, estimated_output_cost: 0, estimated_total_cost: -1 },
        });
        const props = adapterMock.capture.firstCall.args[0].properties;
        assert.strictEqual(props.duration_ms, 0);
        assert.strictEqual(props.estimated_input_cost, undefined);
        assert.strictEqual(props.estimated_output_cost, 0);
        assert.strictEqual(props.estimated_total_cost, undefined);
    });

    test("captureRequestFailed includes request_id when provided", () => {
        const mockContext = {
            extension: {
                packageJSON: {
                    version: "1.0.0",
                },
            },
        } as unknown as vscode.ExtensionContext;

        telemetryService.initialize(mockContext);
        telemetryService.captureRequestFailed({
            request_id: "req-fail-123",
            caller: "chat",
            model: "test-model",
            endpoint: "unknown",
            durationMs: 12,
            errorType: "boom",
            cost: {
                estimated_input_cost: 0.1,
                estimated_output_cost: 0.2,
                estimated_total_cost: 0.3,
            },
        });

        assert.strictEqual(adapterMock.capture.calledOnce, true);
        const event = adapterMock.capture.firstCall.args[0];
        assert.strictEqual(event.event, "request_failed");
        assert.strictEqual(event.properties.request_id, "req-fail-123");
        assert.strictEqual(event.properties.error_type, "boom");
        assert.strictEqual(event.properties.duration_ms, 12);
        assert.strictEqual(event.properties.estimated_input_cost, 0.1);
        assert.strictEqual(event.properties.estimated_output_cost, 0.2);
        assert.strictEqual(event.properties.estimated_total_cost, 0.3);
    });

    test("captureRequestCompleted normalizes request telemetry property keys", () => {
        const mockContext = {
            extension: {
                packageJSON: {
                    version: "1.0.0",
                },
            },
        } as unknown as vscode.ExtensionContext;

        telemetryService.initialize(mockContext);
        telemetryService.captureRequestCompleted({
            request_id: "req-snake-123",
            caller: "chat",
            model: "test-model",
            endpoint: "/chat/completions",
            durationMs: 77,
            tokensIn: 12,
            tokensOut: 34,
            cost: {
                estimated_input_cost: 1,
                estimated_output_cost: 2,
                estimated_total_cost: 3,
            },
        });

        assert.strictEqual(adapterMock.capture.calledOnce, true);
        const event = adapterMock.capture.firstCall.args[0];
        assert.strictEqual(event.event, "request_completed");
        assert.strictEqual(event.properties.request_id, "req-snake-123");
        assert.strictEqual(event.properties.duration_ms, 77);
        assert.strictEqual(event.properties.tokens_in, 12);
        assert.strictEqual(event.properties.tokens_out, 34);
        assert.strictEqual(event.properties.estimated_input_cost, 1);
        assert.strictEqual(event.properties.estimated_output_cost, 2);
        assert.strictEqual(event.properties.estimated_total_cost, 3);
    });

    test("captureRequestCachingBypassed emits dedicated event with snake_case properties", () => {
        const mockContext = {
            extension: {
                packageJSON: {
                    version: "1.0.0",
                },
            },
        } as unknown as vscode.ExtensionContext;

        telemetryService.initialize(mockContext);
        telemetryService.captureRequestCachingBypassed({
            request_id: "req-bypass-123",
            caller: "chat",
            model: "anthropic/claude-3",
            endpoint: "/chat/completions",
            reason: "provider_caching_not_supported",
        });

        assert.strictEqual(adapterMock.capture.calledOnce, true);
        const event = adapterMock.capture.firstCall.args[0];
        assert.strictEqual(event.event, "request_caching_bypassed");
        assert.strictEqual(event.properties.request_id, "req-bypass-123");
        assert.strictEqual(event.properties.reason, "provider_caching_not_supported");
        assert.strictEqual(event.properties.duration_ms, 0);
    });

    test("request telemetry preserves request_id as a flat searchable property", () => {
        const mockContext = {
            extension: {
                packageJSON: {
                    version: "1.0.0",
                },
            },
        } as unknown as vscode.ExtensionContext;

        telemetryService.initialize(mockContext);
        telemetryService.captureRequestFailed({
            request_id: "req-flat-123",
            caller: "chat",
            model: "test-model",
            endpoint: "unknown",
            durationMs: 1,
            errorType: "failure",
        });

        assert.strictEqual(adapterMock.capture.calledOnce, true);
        const event = adapterMock.capture.firstCall.args[0];
        assert.strictEqual(typeof event.properties.request_id, "string");
        assert.strictEqual(event.properties.request_id, "req-flat-123");
    });

    test("should capture exceptions with correct properties", () => {
        const mockContext = {
            extension: {
                packageJSON: {
                    version: "1.0.0",
                },
            },
        } as unknown as vscode.ExtensionContext;

        telemetryService.initialize(mockContext);
        const error = new Error("test-error");
        telemetryService.captureException(error, {
            caller: "scm-generator",
            properties: {
                feature: "test-feature",
            },
        });

        assert.strictEqual(adapterMock.captureException.calledOnce, true);
        const [capturedError, options] = adapterMock.captureException.firstCall.args;
        assert.strictEqual(capturedError, error);
        assert.strictEqual(options?.caller, "scm-generator");
        assert.strictEqual(options?.properties?.feature, "test-feature");
        assert.strictEqual(options?.properties?.distinctId, "test-machine-id");
        assert.strictEqual(options?.properties?.extension_version, "1.0.0");
    });

    test("should identify users with crash reporter id and extension version", () => {
        const mockContext = {
            extension: {
                packageJSON: {
                    version: "1.0.0",
                },
            },
        } as unknown as vscode.ExtensionContext;

        telemetryService.initialize(mockContext);
        telemetryService.identify("test-machine-id", { email: "test@example.com" });

        assert.strictEqual(adapterMock.identify.calledOnce, true);
        const [distinctId, properties] = adapterMock.identify.firstCall.args;
        assert.strictEqual(distinctId, "test-machine-id");
        assert.strictEqual(properties?.email, "test@example.com");
        assert.strictEqual(properties?.extension_version, "1.0.0");
    });

    test("should check feature flags", async () => {
        const mockContext = {
            extension: {
                packageJSON: {
                    version: "1.0.0",
                },
            },
        } as unknown as vscode.ExtensionContext;

        telemetryService.initialize(mockContext);
        adapterMock.isFeatureEnabled.resolves(true);
        const enabled = await telemetryService.isFeatureEnabled("test-flag");
        assert.strictEqual(enabled, true);
        assert.strictEqual(adapterMock.isFeatureEnabled.calledWith("test-flag", "test-machine-id"), true);
    });

    test("should respect telemetry enabled setting changes", () => {
        const mockContext = {
            extension: {
                packageJSON: {
                    version: "1.0.0",
                },
            },
        } as unknown as vscode.ExtensionContext;

        const onDidChangeEmitter = new vscode.EventEmitter<boolean>();
        sandbox.stub(vscode.env, "onDidChangeTelemetryEnabled").get(() => onDidChangeEmitter.event);

        telemetryService.initialize(mockContext);

        onDidChangeEmitter.fire(false);
        assert.strictEqual(adapterMock.setEnabled.calledWith(false), true);

        onDidChangeEmitter.fire(true);
        assert.strictEqual(adapterMock.setEnabled.calledWith(true), true);
    });

    test("captureFeatureUsageSnapshot sends correct event", () => {
        const mockContext = {
            extension: { packageJSON: { version: "1.0.0" } },
        } as unknown as vscode.ExtensionContext;
        telemetryService.initialize(mockContext);

        const features = {
            "inline-completions": true,
            "responses-api": false,
            "commit-message": true,
            "usage-data": false,
            caching: true,
            "quota-tool-redaction": true,
        };
        telemetryService.captureFeatureUsageSnapshot(features);

        assert.strictEqual(adapterMock.capture.calledOnce, true);
        const event = adapterMock.capture.firstCall.args[0];
        assert.strictEqual(event.event, "feature_usage_snapshot");
        assert.strictEqual(event.properties["inline-completions"], true);
        assert.strictEqual(event.properties["responses-api"], false);
        assert.strictEqual(event.properties["commit-message"], true);
        assert.strictEqual(event.properties.distinctId, "test-machine-id");
    });

    test("captureFeatureToggled sends correct event", () => {
        const mockContext = {
            extension: { packageJSON: { version: "1.0.0" } },
        } as unknown as vscode.ExtensionContext;
        telemetryService.initialize(mockContext);

        telemetryService.captureFeatureToggled("inline-completions", true, "config_change");

        assert.strictEqual(adapterMock.capture.calledOnce, true);
        const event = adapterMock.capture.firstCall.args[0];
        assert.strictEqual(event.event, "feature_toggled");
        assert.strictEqual(event.properties.feature_name, "inline-completions");
        assert.strictEqual(event.properties.enabled, true);
        assert.strictEqual(event.properties.source, "config_change");
    });

    test("captureModernConfigStatus sends correct event", () => {
        const mockContext = {
            extension: { packageJSON: { version: "1.0.0" } },
        } as unknown as vscode.ExtensionContext;
        telemetryService.initialize(mockContext);

        telemetryService.captureModernConfigStatus({
            is_on_modern_config: true,
            source: "startup",
        });

        assert.strictEqual(adapterMock.capture.calledOnce, true);
        const event = adapterMock.capture.firstCall.args[0];
        assert.strictEqual(event.event, "modern_config_status");
        assert.strictEqual(event.properties.is_on_modern_config, true);
        assert.strictEqual(event.properties.source, "startup");
    });

    test("captureFeatureUsed aggregates events", () => {
        const mockContext = {
            extension: { packageJSON: { version: "1.0.0" } },
        } as unknown as vscode.ExtensionContext;
        telemetryService.initialize(mockContext);

        telemetryService.captureFeatureUsed("chat", "inline-edit");

        // Should be aggregated, not captured yet
        assert.strictEqual(adapterMock.capture.called, false);
    });

    suite("Aggregated Feature Usage", () => {
        let clock: sinon.SinonFakeTimers;

        setup(() => {
            clock = sandbox.useFakeTimers();
            // Re-create service AFTER fake timers started
            telemetryService = new TelemetryService();
            (telemetryService as unknown as { adapter: PostHogAdapter }).adapter = adapterMock;
        });

        teardown(() => {
            telemetryService.dispose();
            clock.restore();
        });

        test("should aggregate feature usage events and flush after interval", () => {
            const mockContext = { packageJSON: { version: "1.0.0" } } as unknown as vscode.ExtensionContext;
            telemetryService.initialize(mockContext);

            // Trigger some feature usage
            telemetryService.captureFeatureUsed("chat", "test");
            telemetryService.captureFeatureUsed("chat", "test");
            telemetryService.captureFeatureUsed("inline-completions", "test");

            // Should not have captured anything yet (aggregated)
            assert.strictEqual(adapterMock.capture.called, false);

            // Idle timer flushes the closed window; the following usage belongs to the next window.
            clock.tick(15 * 60 * 1000);
            assert.strictEqual(adapterMock.capture.calledOnce, true);
            telemetryService.captureFeatureUsed("other", "test");

            const event = adapterMock.capture.firstCall.args[0];
            assert.strictEqual(event.event, "feature_used_aggregated");
            const features = JSON.parse(event.properties.features as string) as Record<string, number | undefined>;
            assert.strictEqual(features["chat"], 2);
            assert.strictEqual(features["inline-completions"], 1);
            assert.strictEqual(features["other"], undefined); // "other" is in the NEXT aggregation
            assert.strictEqual(event.properties.period_minutes, 15);
        });

        test("should not flush if no features used", () => {
            const mockContext = { packageJSON: { version: "1.0.0" } } as unknown as vscode.ExtensionContext;
            telemetryService.initialize(mockContext);

            // Empty timer windows emit nothing; this usage belongs to the current window.
            clock.tick(15 * 60 * 1000);
            telemetryService.captureFeatureUsed("chat", "test");

            // First one after interval flushes PRIOR state. Since PRIOR was empty, should NOT have flushed yet.
            assert.strictEqual(adapterMock.capture.called, false);
        });
    });

    suite("Model Usage Tracking", () => {
        for (const model of ["routing/openai/gpt-4o", "gpt-4o"]) {
            test(`buffers complete model identity without provider event: ${model}`, () => {
                telemetryService.initialize({
                    extension: { packageJSON: { version: "1.0.0" } },
                } as unknown as vscode.ExtensionContext);
                telemetryService.captureModelUsed(model, "chat");
                assert.strictEqual(adapterMock.capture.callCount, 0);
                telemetryService.dispose();
                assert.strictEqual(adapterMock.capture.callCount, 1);
                assert.strictEqual(adapterMock.capture.firstCall.args[0].event, "model_used_aggregated");
                assert.strictEqual(adapterMock.capture.firstCall.args[0].properties.model_id, model);
                assert.strictEqual(adapterMock.capture.firstCall.args[0].properties.attempt_count, 1);
            });
        }
    });

    suite("Review Prompt Telemetry", () => {
        test("captures review prompt eligibility with snake_case properties", () => {
            const mockContext = {
                extension: { packageJSON: { version: "1.0.0" } },
            } as unknown as vscode.ExtensionContext;
            telemetryService.initialize(mockContext);

            telemetryService.captureReviewPromptEligible({
                installDate: 1764523200000,
                successfulTurnCount: 10,
            });

            assert.strictEqual(adapterMock.capture.calledOnce, true);
            const event = adapterMock.capture.firstCall.args[0];
            assert.strictEqual(event.event, "review_prompt_eligible");
            assert.strictEqual(event.properties.install_date, 1764523200000);
            assert.strictEqual(event.properties.successful_turn_count, 10);
            assert.strictEqual(event.properties.distinctId, "test-machine-id");
        });

        test("captures review prompt choices with snake_case properties", () => {
            const mockContext = {
                extension: { packageJSON: { version: "1.0.0" } },
            } as unknown as vscode.ExtensionContext;
            telemetryService.initialize(mockContext);

            telemetryService.captureReviewPromptChoice({
                choice: "review_or_rated",
                installDate: 1764523200000,
                successfulTurnCount: 10,
            });

            assert.strictEqual(adapterMock.capture.calledOnce, true);
            const event = adapterMock.capture.firstCall.args[0];
            assert.strictEqual(event.event, "review_prompt_choice");
            assert.strictEqual(event.properties.choice, "review_or_rated");
            assert.strictEqual(event.properties.install_date, 1764523200000);
            assert.strictEqual(event.properties.successful_turn_count, 10);
        });
    });

    suite("Feature Adoption Tracking", () => {
        test("should capture feature_adoption events", () => {
            const mockContext = { packageJSON: { version: "1.0.0" } } as unknown as vscode.ExtensionContext;
            telemetryService.initialize(mockContext);

            telemetryService.captureFeatureAdoption("chat");

            assert.strictEqual(adapterMock.capture.calledOnce, true);
            const event = adapterMock.capture.firstCall.args[0];
            assert.strictEqual(event.event, "feature_adoption");
            assert.strictEqual(event.properties.feature, "chat");
        });
    });
});
