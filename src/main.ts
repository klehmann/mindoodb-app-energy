import { isLaunchedByHaven, renderHavenAppLandingPage } from "mindoodb-app-sdk";
import "primeicons/primeicons.css";

import "@/assets/styles.css";

// Opened from Haven: run the app. Opened directly (a shared link, a bookmark): there is
// no host to talk to, so show what the app is and a button that installs it in Haven.
// The app is loaded only in the first case, so nothing in it can keep the landing page
// from showing.
async function start() {
  if (!isLaunchedByHaven()) {
    await renderHavenAppLandingPage();
    return;
  }
  const [{ createApp }, { default: PrimeVue }, { default: App }, { ENERGY_THEME_PRESET }, { createAppI18n }] =
    await Promise.all([
      import("vue"),
      import("primevue/config"),
      import("@/App.vue"),
      import("@/app/theme"),
      import("@/i18n"),
    ]);
  createApp(App)
    .use(createAppI18n())
    .use(PrimeVue, { theme: { preset: ENERGY_THEME_PRESET, options: { darkModeSelector: ".energy-dark" } } })
    .mount("#app");
}

void start();
