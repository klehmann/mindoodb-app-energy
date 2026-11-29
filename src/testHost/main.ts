/**
 * The app's test URL, `/__haven-test/`: the real app in an iframe, launched by a mock
 * Haven with a control panel (theme, locale, viewport, agent tools). The app has no
 * database; its data comes live from `/api/*`, which `vite dev` serves with the same
 * proxy code as the Worker.
 *
 * Built only for `pnpm dev` and when `HAVEN_TEST_HOST=1` is set (preview deployments),
 * never for the production deploy.
 */
import type { MindooDBAppDefinition } from "mindoodb-app-sdk";
import { mountHavenTestHost } from "mindoodb-app-sdk/testing";

async function start() {
  const response = await fetch(new URL("../haven-app.json", window.location.href));
  const definition = (await response.json()) as MindooDBAppDefinition;
  const params = new URLSearchParams(window.location.search);

  mountHavenTestHost({
    appUrl: "../",
    title: definition.label,
    launchContext: {
      appId: definition.appId,
      launchParameters: {
        ...(definition.launchParameters ?? {}),
        ...(params.get("country") ? { country: params.get("country")! } : {}),
        ...(params.get("period") ? { period: params.get("period")! } : {}),
      },
    },
    databases: [],
  });
}

void start();
