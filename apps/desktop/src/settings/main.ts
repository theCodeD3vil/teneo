import { VueQueryPlugin } from "@tanstack/vue-query";
import { createApp } from "vue";

import "../style.css";
import { createQueryClient } from "../lib/query-client";
import { initSentry } from "../lib/sentry";
import { disableBrowserBehaviorInProduction } from "../utils/browser-behavior";
import { syncThemeWithSystem } from "../utils/theme";
import SettingsApp from "./SettingsApp.vue";

import "./settings.css";

syncThemeWithSystem();
disableBrowserBehaviorInProduction();

const app = createApp(SettingsApp);
initSentry(app, "settings");
app.use(VueQueryPlugin, { queryClient: createQueryClient() });
app.mount("#app");
