/**
 * The `agent` block of public/haven-app.json and public/agent/agent.en.md tell agents
 * what the app's tools do before the app runs (`haven_apps_describe`). This test keeps
 * them in step with the tools.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { checkAgentManifest } from "mindoodb-app-sdk/testing";
import { describe, expect, it } from "vitest";

import { createEnergyAgentTools, type EnergyAgentDeps } from "@/features/agent/energyAgentTools";
import { APP_LOCALES } from "@/i18n";

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

describe("Mindoo Energy's agent profile", () => {
  const definition = JSON.parse(read("public/haven-app.json"));

  it("matches the registered tools and the agent guide", () => {
    const tools = createEnergyAgentTools({} as EnergyAgentDeps);
    const result = checkAgentManifest({
      definition,
      tools,
      guideTexts: {
        "agent.en.md": read(`public/${definition.agent.guide.en}`),
        ...Object.fromEntries(tools.map((tool) => [`${tool.name} description`, tool.description])),
      },
    });
    expect(result).toEqual({ errors: [], warnings: [] });
  });

  it("is in every language Haven offers", () => {
    const agent = definition.agent;
    for (const texts of [agent.summary, agent.examples, agent.limits, ...agent.capabilities.map((c: { title: unknown }) => c.title)]) {
      expect(Object.keys(texts).sort()).toEqual([...APP_LOCALES].sort());
    }
  });

  it("keeps the guide within what Haven loads", () => {
    expect(new TextEncoder().encode(read("public/agent/agent.en.md")).length).toBeLessThanOrEqual(8 * 1024);
  });
});
