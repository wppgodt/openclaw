import path from "node:path";
import { describe, expect, it } from "vitest";
import { resolveAccountSummaryScriptPath } from "./account-reader.js";

describe("resolveAccountSummaryScriptPath", () => {
  it("resolves the source checkout script path from the source module url", async () => {
    const repoRoot = path.resolve(".");
    const scriptPath = await resolveAccountSummaryScriptPath({
      cwd: repoRoot,
      moduleUrl: new URL("./account-reader.ts", import.meta.url).href,
    });

    expect(path.normalize(scriptPath)).toBe(
      path.join(repoRoot, "extensions", "stock-tools", "scripts", "read_account_summary.ps1"),
    );
  });

  it("resolves the dist script path from the bundled module url", async () => {
    const repoRoot = path.resolve(".");
    const bundledModuleUrl = new URL("../index.js", import.meta.url).href;
    const scriptPath = await resolveAccountSummaryScriptPath({
      cwd: repoRoot,
      moduleUrl: bundledModuleUrl,
      pathExists: async (candidate) =>
        path.normalize(candidate) ===
        path.join(repoRoot, "dist", "extensions", "stock-tools", "scripts", "read_account_summary.ps1"),
    });

    expect(path.normalize(scriptPath)).toBe(
      path.join(repoRoot, "dist", "extensions", "stock-tools", "scripts", "read_account_summary.ps1"),
    );
  });
});
