import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildWorkspaceSkillCommandSpecs } from "./command-specs.js";
import type { SkillEntry } from "./types.js";

const tempDirs: string[] = [];

async function makeTempDir(prefix: string) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function makeSkillEntry(params: {
  filePath: string;
  skillName: string;
  frontmatter?: Record<string, string>;
}): SkillEntry {
  return {
    skill: {
      name: params.skillName,
      description: `${params.skillName} description`,
      filePath: params.filePath,
      content: "",
    },
    frontmatter: params.frontmatter ?? {},
    invocation: {
      userInvocable: true,
      disableModelInvocation: false,
    },
  };
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe("buildWorkspaceSkillCommandSpecs", () => {
  it("reads multiline command-help from frontmatter", async () => {
    const tempDir = await makeTempDir("openclaw-skill-command-help-");
    const filePath = path.join(tempDir, "stock-monitor", "SKILL.md");
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, "# stock-monitor\n", "utf8");

    const specs = buildWorkspaceSkillCommandSpecs(tempDir, {
      entries: [
        makeSkillEntry({
          filePath,
          skillName: "stock-monitor",
          frontmatter: {
            "command-help": "📊 /stock-monitor\n\n帮助文本",
          },
        }),
      ],
    });

    expect(specs).toHaveLength(1);
    expect(specs[0]?.helpText).toBe("📊 /stock-monitor\n\n帮助文本");
  });

  it("falls back to sibling help.md when command-help is absent", async () => {
    const tempDir = await makeTempDir("openclaw-skill-help-file-");
    const skillDir = path.join(tempDir, "stock-account");
    const filePath = path.join(skillDir, "SKILL.md");
    await fs.mkdir(skillDir, { recursive: true });
    await fs.writeFile(filePath, "# stock-account\n", "utf8");
    await fs.writeFile(path.join(skillDir, "help.md"), "账户帮助\n", "utf8");

    const specs = buildWorkspaceSkillCommandSpecs(tempDir, {
      entries: [
        makeSkillEntry({
          filePath,
          skillName: "stock-account",
        }),
      ],
    });

    expect(specs).toHaveLength(1);
    expect(specs[0]?.helpText).toBe("账户帮助");
  });
});
