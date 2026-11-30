/**
 * The app's state: the Haven session, what is on screen (country and period) and the
 * data for it, plus the agent tools that read and change it.
 *
 * Launch parameters (set in Haven): `country` (Energy-Charts code, default "de") and
 * `period` ("today", "yesterday", "last_7_days", "last_30_days", "this_month",
 * "last_month", a day YYYY-MM-DD or a month YYYY-MM).
 *
 * @module app/useEnergyApp
 */
import { computed, onBeforeUnmount, ref, shallowRef, watch } from "vue";
import { useI18n } from "vue-i18n";
import {
  createMindooDBAppBridge,
  type MindooDBAppHostTheme,
  type MindooDBAppSession,
} from "mindoodb-app-sdk";

import { applyHostTheme } from "@/app/theme";
import { pricePoints, summarizeMix, summarizePrices, type SeriesRow } from "@/domain/mix";
import { PERIOD_PRESETS, presetRange, resolvePeriod, type DateRange, type PeriodPreset } from "@/domain/period";
import { addDays, DEFAULT_COUNTRY, localDate, regionFor, type Region } from "@/domain/regions";
import { createEnergyAgentTools, type EnergyView } from "@/features/agent/energyAgentTools";
import { detectLocale, matchLocale, toBcp47, type AppLocale } from "@/i18n";
import { fetchPrices, fetchPublicPower, type ProxyAnswer } from "@/services/energyApi";

/** While the view includes today, look again this often (the proxy refreshes every 15 min). */
const LIVE_REFRESH_MS = 5 * 60_000;
const CONTEXT_DEBOUNCE_MS = 300;

export type PresetChoice = PeriodPreset | "custom";

function todayFor(region: Region) {
  return localDate(Date.now(), region.timeZone);
}

export function useEnergyApp() {
  const { locale: i18nLocale } = useI18n();
  const session = shallowRef<MindooDBAppSession | null>(null);
  const locale = ref<AppLocale>(detectLocale());
  const intlLocale = computed(() => toBcp47(locale.value));

  const country = ref(DEFAULT_COUNTRY);
  const region = computed(() => regionFor(country.value) ?? regionFor(DEFAULT_COUNTRY)!);
  const preset = ref<PresetChoice>("today");
  const range = ref<DateRange>(presetRange("today", todayFor(region.value)));

  const power = shallowRef<ProxyAnswer | null>(null);
  const prices = shallowRef<ProxyAnswer | null>(null);
  const loading = ref(false);
  const error = ref<string | null>(null);
  let generation = 0;

  const mix = computed(() => (power.value?.data.length ? summarizeMix(power.value.data as SeriesRow[], power.value.intervalMinutes) : null));
  const priceSummary = computed(() => {
    // The key numbers describe the period on screen; tomorrow's prices only appear in the chart.
    const points = prices.value
      ? pricePoints(prices.value.data as SeriesRow[]).filter((point) => point.timestamp.slice(0, 10) <= range.value.end)
      : [];
    return points.length ? summarizePrices(points) : null;
  });
  /** Tomorrow's prices, shown next to today's once they are published. */
  const includesToday = computed(() => range.value.end >= todayFor(region.value));

  function setLocale(tag: string | null | undefined) {
    const next = matchLocale(tag) ?? "en";
    locale.value = next;
    i18nLocale.value = next;
    document.documentElement.lang = next;
  }

  async function load() {
    const current = ++generation;
    const view = { country: region.value, range: range.value };
    loading.value = true;
    error.value = null;
    // Prices of a view that ends today also show tomorrow, once published.
    const priceEnd = view.range.end === todayFor(view.country) ? addDays(view.range.end, 1) : view.range.end;
    const [powerResult, priceResult] = await Promise.allSettled([
      fetchPublicPower(view.country.country, view.range),
      view.country.biddingZone
        ? fetchPrices(view.country.biddingZone, { start: view.range.start, end: priceEnd })
        : Promise.resolve(null),
    ]);
    if (current !== generation) return;
    loading.value = false;
    if (powerResult.status === "fulfilled") power.value = powerResult.value;
    else {
      power.value = null;
      error.value = powerResult.reason instanceof Error ? powerResult.reason.message : String(powerResult.reason);
    }
    prices.value = priceResult.status === "fulfilled" ? priceResult.value : null;
  }

  function setView(next: { country?: string; preset?: PresetChoice; range?: DateRange }) {
    if (next.country && regionFor(next.country)) country.value = next.country;
    if (next.preset && next.preset !== "custom") {
      preset.value = next.preset;
      range.value = presetRange(next.preset, todayFor(region.value));
    } else if (next.range) {
      preset.value = matchingPreset(next.range) ?? "custom";
      range.value = next.range;
    } else if (preset.value !== "custom") {
      // Same preset, new country: "today" may be another date there.
      range.value = presetRange(preset.value, todayFor(region.value));
    }
    void load();
  }

  function matchingPreset(candidate: DateRange): PeriodPreset | null {
    const today = todayFor(region.value);
    return (
      PERIOD_PRESETS.find((name) => {
        const resolved = presetRange(name, today);
        return resolved.start === candidate.start && resolved.end === candidate.end;
      }) ?? null
    );
  }

  function applyLaunchParameters(parameters: Record<string, string>) {
    const code = parameters.country?.trim().toLowerCase();
    if (code && regionFor(code)) country.value = code;
    const period = parameters.period?.trim();
    if (period && (PERIOD_PRESETS as readonly string[]).includes(period)) {
      preset.value = period as PeriodPreset;
      range.value = presetRange(preset.value, todayFor(region.value));
    } else if (period) {
      try {
        const today = todayFor(region.value);
        const resolved = resolvePeriod(period, undefined, today, today);
        range.value = resolved;
        preset.value = matchingPreset(resolved) ?? "custom";
      } catch {
        // Keep "today" for a period Energy-Charts cannot have.
      }
    }
  }

  // ── Agent tools ─────────────────────────────────────────────────────
  const onScreen = computed(() => {
    const summary = mix.value;
    if (!summary) return null;
    const group = (id: string) => summary.groups.find((entry) => entry.id === id);
    return {
      renewableSharePercent: summary.renewableSharePercent,
      solarGWh: group("solar")?.energyGWh ?? 0,
      windGWh: group("wind")?.energyGWh ?? 0,
      loadGWh: summary.loadGWh,
      averagePriceEurPerMWh: priceSummary.value?.average ?? null,
      dataAsOf: power.value?.fetchedAt ?? null,
    };
  });
  const tools = createEnergyAgentTools({
    view: () => ({ country: country.value, range: range.value }),
    onScreen: () => onScreen.value,
    show: async (view: EnergyView) => setView({ country: view.country, range: view.range }),
    fetchPower: (code, period) => fetchPublicPower(code, period),
    fetchPrices: (zone, period) => fetchPrices(zone, period),
  });
  const agentContext = computed(() => ({
    country: country.value,
    period: range.value,
    onScreen: onScreen.value,
  }));
  let contextTimer: ReturnType<typeof setTimeout> | null = null;
  watch(
    () => JSON.stringify(agentContext.value),
    () => {
      if (contextTimer) clearTimeout(contextTimer);
      contextTimer = setTimeout(() => {
        contextTimer = null;
        void session.value?.agent?.setContext(agentContext.value).catch(() => undefined);
      }, CONTEXT_DEBOUNCE_MS);
    },
  );

  // ── Haven ───────────────────────────────────────────────────────────
  const unsubscribers: (() => void)[] = [];

  async function connect() {
    try {
      const bridge = createMindooDBAppBridge();
      const next = await bridge.connect();
      session.value = next;
      const context = await next.getLaunchContext();
      applyHostTheme(context.theme);
      unsubscribers.push(next.onThemeChange((theme: MindooDBAppHostTheme) => applyHostTheme(theme)));
      setLocale(context.locale);
      unsubscribers.push(next.onLocaleChange((tag) => setLocale(tag)));
      applyLaunchParameters((context.launchParameters ?? {}) as Record<string, string>);
      if (next.agent) {
        next.agent
          .registerTools(tools)
          .then(() => next.agent?.setContext(agentContext.value))
          .catch((agentError: unknown) => console.warn("[Mindoo Energy] Could not offer agent tools.", agentError));
      }
    } catch (connectError) {
      console.warn("[Mindoo Energy] Running without Haven.", connectError);
      setLocale(navigator.language);
    }
    await load();
  }

  const timer = setInterval(() => {
    if (includesToday.value && document.visibilityState === "visible" && !loading.value) void load();
  }, LIVE_REFRESH_MS);

  onBeforeUnmount(() => {
    clearInterval(timer);
    for (const unsubscribe of unsubscribers) unsubscribe();
    void session.value?.disconnect().catch(() => undefined);
  });

  return {
    connect,
    session,
    country,
    error,
    includesToday,
    intlLocale,
    load,
    loading,
    locale,
    mix,
    power,
    preset,
    prices,
    priceSummary,
    range,
    region,
    setView,
  };
}

export type EnergyApp = ReturnType<typeof useEnergyApp>;
