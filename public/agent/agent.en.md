# Working with Mindoo Energy

Mindoo Energy shows where electricity comes from and what it costs, with data from Energy-Charts (Fraunhofer ISE): public net generation by source, consumption, imports and exports, and day-ahead prices, for Germany and other European countries. It has no database: the tools read the data live through the app's own proxy. The app's tools appear only while it runs; parameter details are in each tool's description.

## Typical steps

- "How much solar power was there yesterday?": `energy_mix_get` with `start` "yesterday" and `sources` ["solar"]. One call is enough; read `energyGWh` and `sharePercent`.
- "What was the renewable share last week?": `energy_mix_get` with `start` "last_7_days"; read `renewableSharePercent`.
- "When is electricity cheapest tomorrow?": `energy_price_get` with `start` "tomorrow"; read `cheapestHours`.
- "How did wind develop over the month?": `energy_mix_get` with `start` "last_30_days", `sources` ["wind"] and `resolution` "day".
- "What am I looking at?", "this period": `energy_get_context` names the country and period on screen and their key numbers; `energy_mix_get` and `energy_price_get` without `start` use that period.
- "Show me France last week": `energy_view_show` with `country` "fr" and `start` "last_7_days".
- Comparing countries or months: one call per country or month, then compare the totals.

## Periods and countries

- `start` takes "today", "yesterday", "tomorrow" (prices only), "last_7_days", "last_30_days", "this_month", "last_month", a day YYYY-MM-DD or a month YYYY-MM; `end` optionally closes a range of days.
- Days count in the country's time zone (`period.timeZone`), not the user's. `energy_get_context` gives `todayInCountry`.
- At most 31 days per call. Generation data reaches back to 2015, prices to 2019. Split longer periods into months.
- Countries use Energy-Charts' lower-case codes ("de", "fr", "dk", "uk", "eu"); the list is in `energy_get_context`. Prices come from the country's bidding zone (Germany: "DE-LU").

## Reading the result

- Energy is in GWh, power in MW (`peakMW`) or GW (`timeline`), prices in EUR/MWh; `ctPerKWh` is the same price in cents per kWh.
- `sharePercent` is the share of all generation. `renewableShareOfLoadPercent` relates renewables to consumption and can exceed 100 in single hours.
- `netImportGWh` is negative for a net export.
- Day-ahead prices are wholesale: no grid fees, taxes or supplier margin. Household prices are much higher.
- `dataAsOf` says when the data was fetched. `stale` means Energy-Charts was busy and the last stored state was used; say so if it matters.
- Mention the source when you quote numbers: Energy-Charts.info (Fraunhofer ISE), prices from Bundesnetzagentur | SMARD.de, both CC BY 4.0.

## Pitfalls

- There are no forecasts and no generation data for tomorrow; only tomorrow's prices, from about 1 pm.
- Today's numbers grow during the day: say "so far today".
- Hourly timelines cover at most 7 days; use `resolution` "day" for longer periods.
- If a tool returns FAILED, the data service did not answer; try once more after a minute, then tell the user.
