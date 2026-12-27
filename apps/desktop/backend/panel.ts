// Opens and closes the panel. The backend does this, not the page: macOS slows
// a hidden page down, so nothing may wait on it once the user has clicked. The
// page draws each change to the history while it's hidden, and opening only
// puts it on screen.
import { panelHiddenEvent, panelShownEvent } from "@teneo/shared/types/windows";

import config from "../tinyjs.json";
import { logError } from "./files";
import { historyVersion } from "./history-version";
import { type ListState, logPanelOpening } from "./panel-log";
import { hidePanel } from "./windows";

export type PanelTrigger = "tray" | "shortcut" | "setup";
interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
/** What a click on the menu bar icon carries (scripts/tinyjs-panel.ts) */
export interface TrayClick {
  /** the icon clicked; no width when only the click's own place is known */
  rect: Rect | null;
  /** pressing the button took the keyboard from the panel, which closes it */
  closing: boolean;
}

const [panelWidth, panelHeight] = config.size.split("x").map(Number);
// The list is normally drawn long before the panel opens. Opened right after a
// copy, wait for it this long at most: the page may have crashed or frozen.
const listWaitMs = 200;
// A second click this soon after opening is a double click, not a close
const doubleClickMs = 300;
// A toggle that never finished stops blocking the next one after this
const stuckToggleMs = 2000;
// How long to listen for the page having drawn, for the log
const drawnWaitMs = 5000;

let toggleStartedAt: number | null = null;
let isOpen = false;
let hasKeyboard = false;
let shownAt = Number.NEGATIVE_INFINITY;

const wait = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

// --- what the page has drawn

let drawnVersion: number | null = null;
let onListDrawn: (() => void) | null = null;

const isListDrawn = () => drawnVersion === historyVersion();

/** The page has drawn the list the panel opens on, as of `version`. */
export function panelListDrawn(version: unknown): void {
  if (typeof version !== "number") return;
  drawnVersion = version;
  if (isListDrawn()) onListDrawn?.();
}

async function listDrawn(): Promise<ListState> {
  if (isListDrawn()) return "ready";
  const drawn = new Promise<ListState>((resolve) => {
    onListDrawn = () => resolve("waited");
  });
  return Promise.race([drawn, wait(listWaitMs).then(() => "late" as const)]);
}

let openingId = 0;
let onPanelDrawn: (() => void) | null = null;

/** The page's first frame since it was shown is on screen. */
export function panelDrawn(id: unknown): void {
  if (id === openingId) onPanelDrawn?.();
}

// --- where it opens

/** The menu bar icon, when it can be seen: not hidden by a menu bar manager or
 *  a full-screen app, nor so new that macOS hasn't placed it yet. */
async function visibleIcon(app: TinyApp): Promise<Rect | null> {
  const icon = (await app.tray.position()) as
    | (Rect & { visible?: boolean })
    | null;
  return icon?.visible && icon.width > 0 && icon.height > 0 ? icon : null;
}

/** Under the menu bar icon, or in the middle of the screen the user is on when
 *  there's no icon to be seen. */
async function panelPosition(
  app: TinyApp,
  click?: TrayClick,
): Promise<{ x: number; y: number } | null> {
  const [icon, mouse, screens] = await Promise.all([
    click?.rect ?? visibleIcon(app),
    app.mousePosition(),
    app.screens(),
  ]);
  const iconCentre = icon && icon.x + icon.width / 2;
  const screen =
    (iconCentre === null
      ? screens.find(({ id }) => id === mouse.screen?.id)
      : screens.find(
          ({ x, y, width, height }) =>
            iconCentre >= x &&
            iconCentre < x + width &&
            icon!.y >= y &&
            icon!.y < y + height,
        )) ??
    screens.find(({ primary }) => primary) ??
    screens[0];
  if (!screen) return null;

  const { x, y, width, height } = screen.visible;
  const centre = iconCentre ?? x + width / 2;
  return {
    x: Math.round(
      Math.max(x, Math.min(centre - panelWidth / 2, x + width - panelWidth)),
    ),
    y: icon
      ? icon.y + icon.height
      : Math.round(y + Math.max(0, (height - panelHeight) / 2)),
  };
}

// --- opening and closing

export async function openPanel(
  app: TinyApp,
  trigger: PanelTrigger,
  click?: TrayClick,
): Promise<void> {
  const startedAt = performance.now();
  const elapsed = () => Math.round(performance.now() - startedAt);
  const panel = app.window("main");

  const [position, list] = await Promise.all([
    // opening where it last was beats not opening
    panelPosition(app, click).catch((error) => {
      logError("finding the panel's place failed:", error);
      return null;
    }),
    listDrawn(),
  ]);
  if (position) panel.setPosition(position.x, position.y);
  // The main window is a panel (tinyjs.json): show() gives it the keyboard
  // without activating Teneo, so macOS stays on a full-screen Space
  panel.show();
  isOpen = true;
  shownAt = performance.now();
  const shownMs = elapsed();

  const id = ++openingId;
  const drawn = new Promise<number>((resolve) => {
    onPanelDrawn = () => resolve(elapsed());
  });
  panel.push(panelShownEvent, { id });
  void Promise.race([drawn, wait(drawnWaitMs).then(() => null)])
    .then((drawnMs) =>
      logPanelOpening(app, { trigger, shownMs, drawnMs, list }),
    )
    .catch((error) => logError("logging a panel opening failed:", error));
}

/** Put the panel away. A page that asked for it itself (`byPage`) sees to its
 *  own reset, so isn't told. */
export async function closePanel(
  app: TinyApp,
  { byPage = false } = {},
): Promise<void> {
  isOpen = false;
  shownAt = Number.NEGATIVE_INFINITY;
  await hidePanel(app);
  if (!byPage) app.window("main").push(panelHiddenEvent);
}

/** The menu bar icon was clicked, or the panel's shortcut pressed. */
export async function togglePanel(
  app: TinyApp,
  trigger: PanelTrigger,
  click?: TrayClick,
): Promise<void> {
  const startedAt = performance.now();
  if (toggleStartedAt !== null && startedAt - toggleStartedAt < stuckToggleMs)
    return;
  toggleStartedAt = startedAt;
  try {
    const panel = app.window("main");
    if (startedAt - shownAt < doubleClickMs) {
      // The click took the keyboard from the panel, and without it the panel
      // wouldn't notice a click elsewhere: give it back
      panel.show();
    } else if ((await panel.getState())?.visible) {
      await closePanel(app);
    } else if (!click?.closing) {
      await openPanel(app, trigger, click);
    }
  } finally {
    if (toggleStartedAt === startedAt) toggleStartedAt = null;
  }
}

/** The panel closes when it loses the keyboard: a click elsewhere, another
 *  window of Teneo's, or the press of a click on the menu bar icon. */
export async function panelKeyboardChanged(
  app: TinyApp,
  focused: boolean,
): Promise<void> {
  hasKeyboard = focused;
  if (focused || !isOpen) return;

  // It may be the second press of a double click, which gives it back
  const opening = shownAt;
  const doubleClickLeft = opening + doubleClickMs - performance.now();
  if (doubleClickLeft > 0) {
    await wait(doubleClickLeft);
    if (hasKeyboard || shownAt !== opening) return;
  }
  isOpen = false;
  shownAt = Number.NEGATIVE_INFINITY;
  const panel = app.window("main");
  // Only the panel: the keyboard is elsewhere already, and a bare hide() would
  // hide the whole app, settings window included
  panel.hide({ app: false });
  panel.push(panelHiddenEvent);
}

/** Wait for a menu bar icon added a moment ago to take its place. */
async function waitForIconToSettle(app: TinyApp): Promise<void> {
  // A new icon first reports a zero-height placeholder at the bottom of the
  // screen, then slides up into the menu bar (~350ms)
  // performance.now(), not Date.now(): a change to the Mac's clock mustn't
  // shorten or stretch the wait (see waitForFocusToLeave)
  const deadline = performance.now() + 2000;
  let previous: Rect | null = null;
  while (performance.now() < deadline) {
    const icon = await visibleIcon(app);
    if (icon && icon.x === previous?.x && icon.y === previous.y) return;
    previous = icon;
    await wait(50);
  }
}

/** Open the panel once the menu bar icon, just added, is in place. */
export async function showPanel(app: TinyApp): Promise<void> {
  await waitForIconToSettle(app);
  await openPanel(app, "setup");
}

// --- the page crashing

const maxReloads = 3;
const reloadWindowMs = 60_000;
let reloadTimes: number[] = [];

/** macOS can end the panel's page, for one when memory runs low. Load it
 *  again, but not forever if it crashes as it loads. */
export async function reloadCrashedPanel(app: TinyApp): Promise<void> {
  drawnVersion = null;
  const now = performance.now();
  reloadTimes = reloadTimes.filter((time) => now - time < reloadWindowMs);
  if (reloadTimes.length >= maxReloads) return;
  reloadTimes.push(now);
  await app.reload();
}
