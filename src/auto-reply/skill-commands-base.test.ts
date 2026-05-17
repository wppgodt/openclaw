import { describe, expect, it } from "vitest";
import { resolveSkillCommandInvocation } from "./skill-commands-base.js";

describe("resolveSkillCommandInvocation direct skill aliases", () => {
  it("accepts hyphenated direct skill commands for underscored command names", () => {
    const invocation = resolveSkillCommandInvocation({
      commandBodyNormalized: "/stock-monitor start 每1分钟",
      skillCommands: [
        {
          name: "stock_monitor",
          skillName: "stock-monitor",
          description: "Stock monitor",
        },
      ],
    });

    expect(invocation?.command.name).toBe("stock_monitor");
    expect(invocation?.args).toBe("start 每1分钟");
  });
});
