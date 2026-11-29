# AGENTS.md

Notes for people and coding agents working on this repo. The README explains what the
app does, the proxy and the tools; read it first.

## Languages

Every user-facing string ships in all languages Haven supports, in the same change that
adds it: **en, de, es, fr, it, nb, nl, pl**. That covers labels, buttons, empty states,
errors and `aria-label`s, never only English or only English and German.

- Strings are in `src/i18n/<locale>.ts`. Each file is typed `satisfies Messages` (from
  `en.ts`), so a missing key fails the type check. `src/tests/i18n.test.ts` compares keys
  and `{placeholders}` and checks French no-break spaces, also in `haven-app.json`.
- PrimeVue's date picker gets month and day names and the date order from `Intl`, and
  its button labels from `datepicker.*` (`src/app/primeLocale.ts`).
- Numbers, dates and times go through `Intl` with the active locale. Times are shown in
  the region's time zone, not the viewer's.
- Use Haven's form of address: German *du*, Spanish *tú*, French *vous*, Italian *tu*,
  Norwegian *du*, Dutch *je* and informal Polish.
- Store listing and agent profile texts in `public/haven-app.json` are in all eight
  languages too.

## Rules

- **Attribution stays.** The data is CC BY 4.0. The footer names Energy-Charts.info
  (Fraunhofer ISE) and Bundesnetzagentur | SMARD.de, and every tool result has a `source`.
- **Never call `api.energy-charts.info` from the app.** It sends no usable CORS headers
  and is rate-limited per IP. Everything goes through `/api/*` (`src/worker/energyProxy.ts`).
  A new endpoint means a new entry in `ENDPOINTS` there, a test in
  `src/tests/energyProxy.test.ts`, and nothing in `networkAllowlist`, because the app
  only talks to its own origin.
- **No timers against Energy-Charts.** The proxy fetches on demand only and refreshes a
  day at most every 15 minutes. Keep it that way.
- **Agent tools return digested data.** Keep results small: sums, shares, peaks and the
  few hours that matter, plus timelines only on request. When a tool or its description
  changes, update `public/agent/agent.en.md` and the `agent` block in `haven-app.json`.
  `src/tests/agentProfile.test.ts` fails otherwise.
- **Colours follow the source, not the rank.** Chart colours are CSS variables
  `--src-<group>` in `src/assets/styles.css`, checked for colour-vision separation in the
  stack order of `SOURCE_GROUPS`. If you change a colour or the order, check it again.

## Checks before a commit

```bash
pnpm exec vue-tsc --noEmit
pnpm test
pnpm build
```
