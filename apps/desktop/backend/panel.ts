// Opens and closes the panel. The backend does this, not the page: macOS slows
// a hidden page down, so a click it had to handle itself could wait a second.
import {
  panelHiddenEvent,
  panelShownEvent,
  preparePanelEvent,
} from "@teneo/shared/types/windows";

import config from "../tinyjs.json";
import { logError } from "./files";
import { logPanelOpening } from "./panel-log";
import { hidePanel } from "./windows";

export type PanelTrigger = "tray" | "shortcut" | "setup";
type TrayRect = Awaited<ReturnType<TinyApp["tray"]["position"]>>;
interface Point {
  x: number;
  y: number;
}

const panelWidth = Number.parseInt(config.size, 10);
// How long the page may take to bring its list up to date before the panel
// opens without it
const pageReadyWaitMs = 200;
// A second click this soon after opening is a double click, not a close
const doubleClickMs = 300;
// A toggle that never finished stops blocking the next one after this
const stuckToggleMs = 2000;
// How long to listen for a late page, for the log
const latePageMs = 5000;

let toggleStartedAt: number | null = null;
let shownAt = Number.NEGATIVE_INFINITY;
let lastTrayRect: NonNullable<TrayRect> | null = null;

const wait = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

// --- the page getting ready

let openingId = 0;
let onPageReady: (() => void) | null = null;

/** The page has its list up to date and laid out for this opening. */
export function panelReady(id: unknown): void {
  if (id === openingId) onPageReady?.();
}

/** Ask the page to get ready. Resolves when it has, however long that takes. */
function preparePage(app: TinyApp): Promise<void> {
  const id = ++openingId;
  const ready = new Promise<void>((resolve) => (onPageReady = resolve));
  app.window("main").push(preparePanelEvent, { id });
  return ready;
}

// --- where it opens

/** A rect macOS has really laid out: an icon that is new, or hidden by a menu
 *  bar manager, reports zero height at the bottom of the screen. */
function isPlaced(rect: TrayRect): rect is NonNullable<TrayRect> {
  return !!rect && rect.width > 0 && rect.height > 0;
}

const underIcon = (rect: NonNullable<TrayRect>): Point => ({
  x: rect.x + rect.width / 2 - panelWidth / 2,
  y: rect.y + rect.height,
});

/** Under the menu bar icon, or as near as can be told without its position:
 *  where it last was, else under the cursor that clicked it, else top right. */
async function panelPosition(
  app: TinyApp,
  trigger: PanelTrigger,
): Promise<Point | null> {
  const rect = await app.tray.position();
  if (isPlaced(rect)) {
    lastTrayRect = rect;
    return underIcon(rect);
  }
  if (trigger !== "tray" && lastTrayRect) return underIcon(lastTrayRect);

  const [mouse, screens] = await Promise.all([
    app.mousePosition(),
    app.screens(),
  ]);
  const screen =
    screens.find(({ id }) => id === mouse.screen?.id) ??
    screens.find(({ primary }) => primary) ??
    screens[0];
  if (!screen) return null;
  const { x: left, y, width } = screen.visible;
  const right = left + width - panelWidth;
  const wanted = trigger === "tray" ? mouse.x - panelWidth / 2 : right;
  return { x: Math.max(left, Math.min(wanted, right)), y };
}

// --- opening and closing

export async function openPanel(
  app: TinyApp,
  trigger: PanelTrigger,
): Promise<void> {
  const startedAt = performance.now();
  const elapsed = () => Math.round(performance.now() - startedAt);
  const panel = app.window("main");

  let pageMs: number | null = null;
  const pageReady = preparePage(app).then(() => {
    pageMs = elapsed();
  });
  const [position] = await Promise.all([
    // opening where it last was beats not opening
    panelPosition(app, trigger).catch((error) => {
      logError("finding the menu bar icon failed:", error);
      return null;
    }),
    Promise.race([pageReady, wait(pageReadyWaitMs)]),
  ]);
  if (position) panel.setPosition(position.x, position.y);
  // The main window is a panel (tinyjs.json): show() gives it the keyboard
  // without activating Teneo, so macOS stays on a full-screen Space
  panel.show();
  shownAt = performance.now();
  panel.push(panelShownEvent);

  const shownMs = elapsed();
  void Promise.race([pageReady, wait(latePageMs)])
    .then(() => logPanelOpening(app, { trigger, shownMs, pageMs }))
    .catch((error) => logError("logging a panel opening failed:", error));
}

/** The menu bar icon was clicked, or the panel's shortcut pressed. */
export async function togglePanel(
  app: TinyApp,
  trigger: PanelTrigger,
): Promise<void> {
  const startedAt = performance.now();
  if (toggleStartedAt !== null && startedAt - toggleStartedAt < stuckToggleMs)
    return;
  toggleStartedAt = startedAt;
  try {
    const panel = app.window("main");
    if (!(await panel.getState())?.visible) {
      await openPanel(app, trigger);
    } else if (startedAt - shownAt < doubleClickMs) {
      // The click took the keyboard from the panel, and without it the panel
      // wouldn't notice a click elsewhere: give it back
      panel.show();
    } else {
      await hidePanel(app);
      panel.push(panelHiddenEvent);
    }
  } finally {
    if (toggleStartedAt === startedAt) toggleStartedAt = null;
  }
}

function isSameRect(rect: TrayRect, other: TrayRect): boolean {
  return (
    rect?.x === other?.x &&
    rect?.y === other?.y &&
    rect?.width === other?.width &&
    rect?.height === other?.height
  );
}

/** Wait for a menu bar icon added a moment ago to take its place. */
async function waitForTrayToSettle(app: TinyApp): Promise<boolean> {
  // A new icon first reports a zero-height placeholder at the bottom of the
  // screen, then slides up into the menu bar (~350ms)
  // performance.now(), not Date.now(): a change to the Mac's clock mustn't
  // shorten or stretch the wait (see waitForFocusToLeave)
  const deadline = performance.now() + 2000;
  let previousRect: TrayRect = null;
  while (performance.now() < deadline) {
    const rect = await app.tray.position();
    if (isPlaced(rect) && isSameRect(rect, previousRect)) return true;
    previousRect = rect;
    await wait(50);
  }
  return false;
}

/** Open the panel once the menu bar icon, just added, is in place. */
export async function showPanel(app: TinyApp): Promise<void> {
  // Without the icon's real position the panel would open in a screen
  // corner; the user can still click the icon
  if (await waitForTrayToSettle(app)) await openPanel(app, "setup");
}

// --- the page crashing

const maxReloads = 3;
const reloadWindowMs = 60_000;
let reloadTimes: number[] = [];

/** macOS can end the panel's page, for one when memory runs low. Load it
 *  again, but not forever if it crashes as it loads. */
export async function reloadCrashedPanel(app: TinyApp): Promise<void> {
  const now = performance.now();
  reloadTimes = reloadTimes.filter((time) => now - time < reloadWindowMs);
  if (reloadTimes.length >= maxReloads) return;
  reloadTimes.push(now);
  await app.reload();
}
