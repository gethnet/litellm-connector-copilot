import * as assert from "assert";
import * as vscode from "vscode";
import * as sinon from "sinon";
import { GitUtils, DIFF_TRUNCATION_MARKER } from "../gitUtils";
import type { GitAPI, GitExtension, Repository } from "../gitUtils";
import { countTokens } from "../../adapters/tokenUtils";

suite("GitUtils Unit Tests", () => {
    let sandbox: sinon.SinonSandbox;

    setup(() => {
        sandbox = sinon.createSandbox();
    });

    teardown(() => {
        sandbox.restore();
    });

    test("truncateToTokenLimit returns full text if within limits", () => {
        const text = "small diff";
        const maxTokens = 100;
        const result = GitUtils.truncateToTokenLimit(text, maxTokens);
        assert.strictEqual(result, text);
    });

    test("truncateToTokenLimit truncates text within the token limit", () => {
        const text = "a".repeat(800);
        const maxTokens = 100;
        const result = GitUtils.truncateToTokenLimit(text, maxTokens);

        assert.strictEqual(result.includes("[... Content truncated due to context limits ...]"), true);
        assert.ok(result.length < text.length);
        assert.ok(countTokens(result) <= maxTokens);
    });

    test("truncateToTokenLimit keeps the largest fitting prefix", () => {
        const text = "a".repeat(800);
        const marker = "\n\n[... Content truncated due to context limits ...]";
        const result = GitUtils.truncateToTokenLimit(text, 100);
        const keptChars = result.length - marker.length;
        assert.ok(keptChars > 0);
        assert.ok(countTokens(text.substring(0, keptChars + 1) + marker) > 100);
    });

    test("truncateToTokenLimit accepts a model id for token measurement", () => {
        const result = GitUtils.truncateToTokenLimit("word ".repeat(400), 50, "gpt-4o");
        assert.ok(countTokens(result, "gpt-4o") <= 50);
    });

    suite("diff command compression (Tier 1B)", () => {
        test("getStagedDiff requests minimal unified context from the internal git API", async () => {
            // The internal repo seam is what the production path uses; capture the
            // options object it forwards so we can assert compression flags.
            let captured: string | undefined;
            const internalRepo = {
                diff: async (cached: boolean, options?: { unified?: number }) => {
                    captured = `${String(cached)}|${options?.unified ?? 0}`;
                    return "";
                },
            };
            const repo = { rootUri: undefined, state: undefined } as unknown as Repository;
            (repo as unknown as { repository: unknown }).repository = internalRepo;
            sandbox.stub(vscode.extensions, "getExtension").returns({
                isActive: true,
                activate: async () => ({}),
                exports: { getAPI: () => ({ repositories: [repo] }) },
            } as unknown as vscode.Extension<GitExtension>);

            await GitUtils.getStagedDiff();

            // cached=true (--cached diff) and unified=1 (minimal context requested).
            assert.strictEqual(captured, "true|1");
        });

        test("stripDiffNoise removes index lines but keeps every change line", () => {
            const diff = [
                "diff --git a/src/a.ts b/src/a.ts",
                "index 1234567..89abcde 100644",
                "--- a/src/a.ts",
                "+++ b/src/a.ts",
                "@@ -1,3 +1,3 @@",
                " context line",
                "-old line",
                "+new line",
            ].join("\n");
            const out = GitUtils.stripDiffNoise(diff);
            assert.strictEqual(out.includes("index 1234567..89abcde 100644"), false);
            assert.strictEqual(out.includes("-old line"), true);
            assert.strictEqual(out.includes("+new line"), true);
            assert.strictEqual(out.includes("context line"), true); // unified=1 context survives
            assert.strictEqual(out.includes("diff --git a/src/a.ts b/src/a.ts"), true);
        });

        test("stripDiffNoise keeps exact change-line parity with the input", () => {
            const diff = "index abc..def 100644\n-a\n+b\n+second";
            const out = GitUtils.stripDiffNoise(diff);
            const changeLines = (s: string): string[] =>
                s.split("\n").filter((l) => /^[+-]/.test(l) && !l.startsWith("+++") && !l.startsWith("---"));
            assert.deepStrictEqual(changeLines(out), changeLines(diff));
        });

        test("stripDiffNoise preserves empty and short inputs", () => {
            assert.strictEqual(GitUtils.stripDiffNoise(""), "");
            assert.strictEqual(GitUtils.stripDiffNoise("index a..b"), "");
            assert.strictEqual(GitUtils.stripDiffNoise("+keep"), "+keep");
        });
    });

    suite("linear truncation (Tier 1B)", () => {
        test("truncateToTokenLimit preserves the largest-fitting-prefix contract at scale", () => {
            // Mixed content at scale: result must fit, end with the marker, and
            // keep whole lines (the new implementation cuts on line boundaries).
            const lines: string[] = [];
            for (let i = 0; i < 2000; i++) {
                lines.push(i % 2 === 0 ? `+code token ${i} with several words here` : ` context ${i}`);
            }
            const text = lines.join("\n");
            const result = GitUtils.truncateToTokenLimit(text, 500);
            assert.ok(countTokens(result) <= 500);
            assert.ok(result.length > 0);
            assert.strictEqual(result.endsWith(DIFF_TRUNCATION_MARKER), true);
        });

        test("truncateToTokenLimit keeps whole lines rather than cutting mid-line", () => {
            const line = "+change line with plenty of tokens to measure 12345 67890";
            const text = `${line}\n`.repeat(20000);
            const result = GitUtils.truncateToTokenLimit(text, 4000);
            assert.ok(countTokens(result) <= 4000);
            const body = result.slice(0, result.length - DIFF_TRUNCATION_MARKER.length);
            // Every retained line is a complete original line (possibly with the
            // trailing newline stripped by join).
            for (const l of body.split("\n")) {
                assert.strictEqual(line.startsWith(l) || l === "", true, `retained partial line: "${l.slice(0, 40)}"`);
            }
        });

        test("truncateToTokenLimit returns just the marker when nothing fits", () => {
            const result = GitUtils.truncateToTokenLimit("a very long line that will not fit", 1);
            assert.strictEqual(result, DIFF_TRUNCATION_MARKER);
        });

        test("truncateToTokenLimit falls back to character-level cut for single-line content", () => {
            // Regression pin for the pre-1B contract: single-line text (no newline)
            // must still keep the largest fitting character prefix, not drop to a
            // marker-only result.
            const text = "a".repeat(800);
            const result = GitUtils.truncateToTokenLimit(text, 100);
            assert.strictEqual(result.endsWith(DIFF_TRUNCATION_MARKER), true);
            const keptChars = result.length - DIFF_TRUNCATION_MARKER.length;
            assert.ok(keptChars > 0, "must keep a non-empty character prefix");
            assert.ok(countTokens(result) <= 100);
        });
    });

    test("getGitAPI returns undefined if extension missing", async () => {
        sandbox.stub(vscode.extensions, "getExtension").returns(undefined);
        const api = await GitUtils.getGitAPI();
        assert.strictEqual(api, undefined);
    });

    test("getStagedDiff returns undefined if API missing", async () => {
        sandbox.stub(GitUtils, "getGitAPI").resolves(undefined);
        const diff = await GitUtils.getStagedDiff();
        assert.strictEqual(diff, undefined);
    });

    test("getStagedDiff returns full diff from internal repository", async () => {
        const mockRepo = {
            repository: {
                diff: sandbox.stub().resolves("full-diff"),
            },
        };
        sandbox.stub(GitUtils, "getGitAPI").resolves({ repositories: [mockRepo] } as unknown as GitAPI);
        const diff = await GitUtils.getStagedDiff();
        assert.strictEqual(diff, "full-diff");
        assert.strictEqual((mockRepo.repository.diff as sinon.SinonStub).calledWith(true), true);
    });

    test("getStagedDiff falls back to manual diff aggregation", async () => {
        const mockRepo = {
            diffIndexWithHEAD: sandbox.stub().resolves([{ uri: { fsPath: "file1" } }, { uri: { fsPath: "file2" } }]),
            diff: sandbox.stub().callsFake(async (path: string) => `diff-${path}`),
        };
        sandbox.stub(GitUtils, "getGitAPI").resolves({ repositories: [mockRepo] } as unknown as GitAPI);
        const diff = await GitUtils.getStagedDiff();
        assert.strictEqual(diff, "diff-file1\ndiff-file2\n");
    });

    suite("compactDiff", () => {
        test("returns original diff if already small", () => {
            const diff = "--- a/file.ts\n+++ b/file.ts\n@@ -1,1 +1,1 @@\n-old\n+new";
            const result = GitUtils.compactDiff(diff, 100);
            assert.strictEqual(result, diff);
        });

        test("removes context lines to save space", () => {
            const diff = [
                "--- a/file.ts",
                "+++ b/file.ts",
                "@@ -1,10 +1,10 @@",
                " context1",
                " context2",
                "-old",
                "+new",
                " context3",
                " context4",
            ].join("\n");

            // Total length is roughly 100 chars. 50 tokens = 200 chars limit.
            // But we need the input diff to be LARGER than maxChars to trigger compacting.
            //const result = GitUtils.compactDiff(diff, 5); // 20 chars limit

            // Should contain changes, but may be truncated if 20 chars is too small
            // Let's use a more realistic limit for the test
            const result2 = GitUtils.compactDiff(diff, 20);
            assert.ok(result2.includes("-old"), `Should include removed line. Result: ${result2}`);
            assert.ok(result2.includes("+new"), `Should include added line. Result: ${result2}`);
            assert.ok(!result2.includes("context1"), "Should NOT include context1");
            assert.ok(!result2.includes("context3"), "Should NOT include context3");
            assert.ok(countTokens(result2) <= 20);
        });

        test("prioritizes hunk headers and changes over context", () => {
            const contextLine = " context";
            const largeDiff = [
                "--- a/file.ts",
                "+++ b/file.ts",
                "@@ -1,100 +1,100 @@",
                ...Array<string>(50).fill(contextLine),
                "-deleted line",
                "+added line",
                ...Array<string>(50).fill(contextLine),
            ].join("\n");

            const result = GitUtils.compactDiff(largeDiff, 30);
            assert.ok(result.length < largeDiff.length);
            assert.ok(result.includes("-deleted line"));
            assert.ok(result.includes("+added line"));
            assert.ok(countTokens(result) <= 30);
        });

        test("compactDiff removes context lines if too large", () => {
            const diff =
                "diff --git a/file.txt b/file.txt\n" +
                "index 123..456 100644\n" +
                "--- a/file.txt\n" +
                "+++ b/file.txt\n" +
                "@@ -1,5 +1,5 @@\n" +
                " context 1\n" +
                " context 2\n" +
                "-old line\n" +
                "+new line\n" +
                " context 3\n" +
                " context 4";

            // Use 20 tokens (80 chars) to allow headers + changes but still force context removal
            const result = GitUtils.compactDiff(diff, 25);
            assert.ok(!result.includes("context 1"));
            assert.ok(result.includes("-old line"));
            assert.ok(result.includes("+new line"));
            assert.ok(countTokens(result) <= 25);
        });

        test("truncates when the compacted form exceeds the budget", () => {
            const lines = Array.from({ length: 200 }, (_, i) => `+const line${i} = ${i};`);
            const diff = ["--- a/file.ts", "+++ b/file.ts", "@@ -1,200 +1,200 @@", ...lines].join("\n");
            const result = GitUtils.compactDiff(diff, 120);
            assert.ok(result.includes("[... Content truncated due to context limits ...]"));
            assert.ok(countTokens(result) <= 120);
        });

        test("truncates malformed content when compaction removes everything", () => {
            const result = GitUtils.compactDiff("plain text ".repeat(100), 40);
            assert.ok(result.startsWith("plain text"));
            assert.ok(countTokens(result) <= 40);
        });
    });
});

suite("GitUtils — multi-repo support", () => {
    let sandbox: sinon.SinonSandbox;

    setup(() => {
        sandbox = sinon.createSandbox();
    });

    teardown(() => {
        sandbox.restore();
    });

    test("findRepositoryByRootUri returns matching repo by rootUri", () => {
        const repoA = { rootUri: vscode.Uri.file("/workspace/repo-a"), inputBox: { value: "" } };
        const repoB = { rootUri: vscode.Uri.file("/workspace/repo-b"), inputBox: { value: "" } };
        const api = { repositories: [repoA, repoB] } as unknown as GitAPI;

        const result = GitUtils.findRepositoryByRootUri(api, vscode.Uri.file("/workspace/repo-b"));
        assert.strictEqual(result, repoB);
    });

    test("findRepositoryByRootUri returns undefined when no match found", () => {
        const repoA = { rootUri: vscode.Uri.file("/workspace/repo-a"), inputBox: { value: "" } };
        const api = { repositories: [repoA] } as unknown as GitAPI;

        const result = GitUtils.findRepositoryByRootUri(api, vscode.Uri.file("/workspace/other"));
        assert.strictEqual(result, undefined);
    });

    test("findRepositoryByRootUri returns undefined for empty repositories", () => {
        const api = { repositories: [] } as unknown as GitAPI;
        const result = GitUtils.findRepositoryByRootUri(api, vscode.Uri.file("/workspace/repo-a"));
        assert.strictEqual(result, undefined);
    });

    test("getStagedDiff uses correct repository when rootUri is provided", async () => {
        const repoA = {
            rootUri: vscode.Uri.file("/workspace/repo-a"),
            state: { indexChanges: [] },
            diffIndexWithHEAD: async () => [],
            diff: async () => "diff-a",
        };
        const repoB = {
            rootUri: vscode.Uri.file("/workspace/repo-b"),
            state: { indexChanges: [{ uri: vscode.Uri.file("/workspace/repo-b/file.ts"), status: 1 }] },
            diffIndexWithHEAD: async () => [{ uri: vscode.Uri.file("/workspace/repo-b/file.ts"), status: 1 }],
            diff: async () => "diff-b-content",
        };

        const mockApi = { repositories: [repoA, repoB] } as unknown as GitAPI;
        sandbox.stub(GitUtils, "getGitAPI").resolves(mockApi);

        const result = await GitUtils.getStagedDiff(vscode.Uri.file("/workspace/repo-b"));
        // Should NOT get repoA's diff, even though repoA is first
        assert.notStrictEqual(result, "diff-a");
    });

    test("getStagedDiff falls back to first repo when no rootUri provided (backward compat)", async () => {
        const repoA = {
            rootUri: vscode.Uri.file("/workspace/repo-a"),
            state: { indexChanges: [{ uri: vscode.Uri.file("/workspace/repo-a/file.ts"), status: 1 }] },
            diffIndexWithHEAD: async () => [{ uri: vscode.Uri.file("/workspace/repo-a/file.ts"), status: 1 }],
            diff: async () => "diff-a",
        };
        const mockApi = { repositories: [repoA] } as unknown as GitAPI;
        sandbox.stub(GitUtils, "getGitAPI").resolves(mockApi);

        const result = await GitUtils.getStagedDiff();
        // Fallback: uses first repo
        assert.ok(result?.includes("diff-a"));
    });
});
