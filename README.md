# Mindoo Energy: Haven sample app

Where does our electricity come from, and what does it cost? **Mindoo Energy** is a
[MindooDB Haven](https://mindoodb.com) app that shows the electricity mix, the renewable
share and day-ahead prices for Germany and other European countries, with data from
[Energy-Charts](https://www.energy-charts.info) by Fraunhofer ISE. It also offers tools to
AI agents through Haven (WebMCP), so an assistant can answer "How much solar power was
there yesterday?" or "When is electricity cheapest tomorrow?".

![Mindoo Energy on a desktop](public/listing/01-desktop.webp)

It is an open source example next to [Mindoo Weather](https://github.com/klehmann/mindoodb-app-weather).
Both apps have no database. They show how a Haven app works with live data from a public API:

- **Read a public API that browsers cannot reach directly.** Energy-Charts sends no
  usable CORS headers and allows each client only a few requests per minute. The app
  therefore brings its own small proxy, a Cloudflare Worker with a day-block cache (see
  [The proxy](#the-proxy)).
- **Give agents answers, not raw data.** The tools sum, filter and rank the 15-minute
  values in the app before an agent sees them. A question like "solar yesterday" costs one
  tool call and a few hundred bytes.
- **Keep the house style.** It uses flat PrimeVue (Aura in Mindoo blue), Figtree and
  Haven's light and dark theme. All texts are in Haven's eight languages.

## What it shows

- **Key numbers**: the renewable share of generation, solar and wind energy,
  consumption with net export or import, and the average day-ahead price in ct/kWh.
- **Generation by source**: a stacked area chart of average power (GW) by source, with
  consumption as a dashed line. Steps are 15 minutes for up to two days and hourly
  averages beyond that. Hover or touch shows every value at that time, and "Show as
  table" lists them.
- **Day-ahead price**: a step chart in €/MWh. When the period ends today, tomorrow's
  prices are added as soon as they are published (around 1 pm CET).
- **Energy by source**: GWh and share per source in the period.
- **Tables into other apps**: generation, prices and energy by source can be dragged into
  [TeamGrid](https://github.com/klehmann/mindoodb-app-teamgrid) or any other app that takes
  tables. Use the "Drag into an app" handle or the open table view. This goes through Haven's
  host drag in the shared format `mindoo.table@1` (typed JSON, tab-separated text and
  Markdown): times as local `YYYY-MM-DD HH:mm`, days as dates, values as numbers.
- **Countries and periods**: 20 countries plus the EU, with today, yesterday, 7 days,
  30 days or any range of up to 31 days back to 2015.

The sources are grouped into eight bands: coal (lignite + hard coal), hydro (run-of-river,
reservoir, pumped storage), gas, nuclear, other (oil, waste, others, geothermal),
biomass, wind (onshore + offshore) and solar. The agent tools can also return each of
Energy-Charts' own series (`detail: true`).

![Mindoo Energy on a phone](public/listing/02-phone.webp)

## Data source and license

| Data | Source | License |
| --- | --- | --- |
| Public net electricity generation, consumption (load), cross-border trade, renewable shares | [Energy-Charts.info](https://www.energy-charts.info), Fraunhofer ISE, API v2 [`/v2/public_power`](https://api.energy-charts.info/#/power_v2) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Day-ahead spot prices | Bundesnetzagentur \| [SMARD.de](https://www.smard.de), served by Energy-Charts [`/v2/price`](https://api.energy-charts.info/#/price_v2) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |

The app names both sources in its footer, and every agent tool result carries a `source`
field. If you build on this app, keep the attribution. See also Energy-Charts'
[publishing notes](https://energy-charts.info/publishing-notes.html).

What the API has, as checked in November 2026:

- Generation for Germany back to 2015 in 15-minute steps (about 20 series in MW,
  including nuclear until April 2023). Today's values are updated about every 15
  minutes and can still be corrected.
- Day-ahead prices for the DE-LU zone from 2019 on. They are hourly until 30 September
  2025 and in 15-minute steps since then. Tomorrow's prices appear around 1 pm.
- Forecasts only for the current day, which this app does not use.
- Rate limits per client IP and endpoint: about 2 requests per minute (`/price`
  without burst). The API answers more with HTTP 429.

## Tools for AI agents

When the user allows agent access for the app in Haven, it registers four tools. Haven
prefixes them with `energy_` (`agentToolPrefix` in `haven-app.json`):

| Tool | What it does |
| --- | --- |
| `energy_get_context` | The country and period on screen with their key numbers, today's date in that country, the countries and source groups the app knows |
| `energy_mix_get` | Generation by source for a country and period: GWh and % per source, peaks, renewable share, consumption, net import/export. Optional `sources` filter, `resolution` `hour` (≤ 7 days) or `day` for a timeline, `detail` for Energy-Charts' own series |
| `energy_price_get` | Day-ahead prices: average, min and max with their time, cheapest and most expensive hours, hours with negative prices. Optional hourly series. `start: "tomorrow"` works from about 1 pm |
| `energy_view_show` | Switch the app to a country and period |

Periods are given as `start` (and optional `end`): `today`, `yesterday`, `tomorrow`
(prices only), `last_7_days`, `last_30_days`, `this_month`, `last_month`, a day
`YYYY-MM-DD` or a month `YYYY-MM`. A period is at most 31 days, counted in the
country's time zone. The tools validate their input and return errors that tell the
agent what to do instead (`INVALID_INPUT` with a hint, `FAILED` when the data service is
down). Empty placeholders that some agents send (`""`, `0`, `[]`) count as "not set".

Example: `energy_mix_get { "start": "yesterday", "sources": ["solar"] }` returns

```json
{
  "country": "de",
  "period": { "start": "2026-11-28", "end": "2026-11-28", "days": 1, "timeZone": "Europe/Berlin" },
  "generationGWh": 1505.74,
  "renewableSharePercent": 57,
  "loadGWh": 1364.69,
  "netImportGWh": -176.75,
  "trade": "net export",
  "sources": [
    { "id": "solar", "label": "Solar", "energyGWh": 76.47, "sharePercent": 5.1, "peakMW": 16737, "peakAt": "2026-11-28T12:30:00+01:00" }
  ],
  "dataAsOf": "2026-11-29T14:13:47.199Z",
  "source": "Energy-Charts.info (Fraunhofer ISE), CC BY 4.0"
}
```

The tools live in `src/features/agent/energyAgentTools.ts`. They are plain objects and
are unit-tested with real API answers in `src/tests/fixtures`. What agents learn before
the app runs is the `agent` block in `public/haven-app.json` and
`public/agent/agent.en.md`. `src/tests/agentProfile.test.ts` keeps both in step with the
tools.

## The proxy

`api.energy-charts.info` answers every browser request with
`Access-Control-Allow-Origin: https://www.api.energy-charts.info`, so no other web page
can read it, including a Haven app. Haven's `networkAllowlist` limits where an app may
connect but does not proxy anything. The app therefore ships its own proxy in the same
Cloudflare Worker that serves it (`src/worker/`). It is reachable at
`https://app-energy.mindoodb.com/api/*`, and that URL is the only entry in the app's
`networkAllowlist`.

All users of the app share this proxy. So it keeps the load on Energy-Charts independent
of the number of users and never fetches on a timer:

- **Day blocks.** Answers are stored per endpoint, region and calendar day (in the
  region's time zone) in Cloudflare KV (binding `ENERGY_DATA`). A request for any period
  is put together from those blocks.
- **On demand only.** A block is fetched when someone asks for it. A closed day (before
  yesterday) is fetched once and kept. Yesterday, today and tomorrow are refreshed at
  most every 15 minutes, the API's update interval. Days that cannot have data yet are
  never requested.
- **One request per gap.** Missing days next to each other are fetched with one range
  request and split into days. A 30-day view costs one request, once.
- **Old data over no data.** When Energy-Charts refuses (429, 5xx, network), the last
  stored blocks are served with `stale: true` and their fetch time, and the app shows
  "Energy-Charts is busy right now. Showing data from …".
- **Not an open proxy.** It allows two endpoints (`public_power`, `price`), known
  parameters with checked values, at most 31 days and only GET. Answers carry
  `Access-Control-Allow-Origin: *`: the data is public and requests carry no
  credentials.

```
GET /api/public_power?country=de&start=2026-11-01&end=2026-11-28
GET /api/price?bzn=DE-LU&start=2026-11-29&end=2026-11-30
```

The answer is the API's v2 envelope cut to what the app needs: `series`, `data` (rows
with a local ISO `timestamp` and `values`), `unit`, `intervalMinutes`, `timeZone`,
`fetchedAt`, `stale`, `missingDays`, `license` and `source`.

`vite dev` runs the same proxy code as middleware with an in-memory store, so local
development talks to exactly what production answers. The proxy has its own tests in
`src/tests/energyProxy.test.ts`.

## App parameters

Set per app instance in Haven:

| Name | Default | Meaning |
| --- | --- | --- |
| `country` | `de` | Energy-Charts country code: `de`, `at`, `ch`, `fr`, `nl`, `be`, `lu`, `dk`, `pl`, `cz`, `it`, `es`, `pt`, `no`, `se`, `fi`, `uk`, `ie`, `hu`, `gr` or `eu` |
| `period` | `today` | `today`, `yesterday`, `last_7_days`, `last_30_days`, `this_month`, `last_month`, a day `YYYY-MM-DD` or a month `YYYY-MM` |

Prices come from the country's day-ahead bidding zone (DE-LU for Germany and
Luxembourg, DK1, NO1, SE3 and IT-North for the countries with several zones).
Energy-Charts has no day-ahead prices for the United Kingdom and the EU as a whole.

## Development

```bash
pnpm install
pnpm dev          # http://127.0.0.1:4830/__haven-test/
pnpm test         # proxy, mix and price maths, agent tools, i18n, haven-app.json
pnpm build        # type check + production build into dist/ (with the Haven bundle)
```

`/__haven-test/` runs the app inside a mock Haven with a control panel for theme,
language and the agent tools. Useful URL parameters are `locale=de`, `theme=dark`,
`country=fr` and `period=last_7_days`. To call a tool from the browser console:

```js
await __havenTestHost.agent.call("energy_price_get", { start: "tomorrow" });
```

Opened directly without Haven, the app shows its landing page with an install button.

### Project layout

```
src/
  worker/energyProxy.ts       the /api proxy (Worker and vite dev)
  worker/index.ts             Cloudflare Worker entry: /api/* → proxy, rest → static assets
  domain/mix.ts               energy, shares, peaks, buckets, price statistics
  domain/period.ts            periods ("yesterday", "2026-10", …) → dates
  domain/regions.ts           countries, bidding zones, time zones
  services/energyApi.ts       client for the proxy (absolute publicUrl inside Haven)
  features/agent/             WebMCP tools
  app/useEnergyApp.ts         Haven session, view state, loading, agent context
  domain/tables.ts            the tables as mindoo.table@1 for dragging into other apps
  components/                 KPI tiles, SVG charts (stacked area, price steps, bars), drag handle
  i18n/                       en, de, es, fr, it, nb, nl, pl
public/
  haven-app.json              app definition, store listing, agent profile
  agent/agent.en.md           guide for agents
  listing/                    icon, screenshots, link preview
```

### Charts and colours

The charts are plain SVG, with no chart library. Each source group has one fixed colour,
and the stack order from bottom to top is coal, hydro, gas, nuclear, other, biomass,
wind and solar. This order was picked so that every pair of neighbouring bands stays
distinguishable under protanopia, deuteranopia and tritanopia, in both themes. Legends
and the table view always name each source, so colour is never the only cue.

## Deployment

The app runs as one Cloudflare Worker at `app-energy.mindoodb.com`. The route is in
`wrangler.jsonc`, and deploying creates the DNS record and certificate.

Once, create the KV namespace and put its id into `wrangler.jsonc`:

```bash
pnpm exec wrangler kv namespace create ENERGY_DATA
```

Then:

```bash
pnpm run deploy
```

Static files are served by the assets layer. Only `/api/*` runs the Worker
(`run_worker_first`). Each request refreshes at most a handful of KV keys, and only for
the current days. Older days are written once.

## License

Code: Apache License 2.0, see [LICENSE](LICENSE). Data: CC BY 4.0, see
[Data source and license](#data-source-and-license). Figtree font: SIL Open Font
License 1.1.
