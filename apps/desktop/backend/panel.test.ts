import { beforeEach, describe, expect, test } from "bun:test";

import { panelHiddenEvent, panelShownEvent } from "@teneo/shared/types/windows";

import { announceHistoryChange, historyVersion } from "./history-version";
import {
  closePanel,
  openPanel,
  panelDrawn,
  panelKeyboardChanged,
  panelListDrawn,
  reloadCrashedPanel,
  togglePanel,
  type TrayClick,
} from "./panel";
import { panelOpeningLine } from "./panel-log";

const written: string[] = [];
Object.assign(globalThis, {
  tjs: {
    pid: 1,
    env: {},
    makeDir: async () => undefined,
    readFile: async () => {
      throw new Error("no file");
    },
    writeFile: async (_path: string, bytes: Uint8Array) => {
      written.push(new TextDecoder().decode(bytes));
    },
  },
});

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const icon = { x: 1000, y: 0, width: 40, height: 24, visible: true };
const click = (rect: TrayClick["rect"] = icon): TrayClick => ({
  rect,
  closing: false,
});
// The press took the keyboard from the panel: scripts/tinyjs-panel.ts
const closingClick: TrayClick = { rect: icon, closing: true };

// A 1500 wide screen, and a second one to its right that the cursor is on
const screens = [
  { id: 7, primary: true, x: 0, y: 0, width: 1500, height: 930 },
  { id: 8, primary: false, x: 1500, y: 0, width: 2000, height: 1330 },
].map((screen) => ({
  ...screen,
  visible: { ...screen, y: 30, height: screen.height - 30 },
}));

function fakeApp({ tray = icon as typeof icon | null } = {}) {
  const calls: string[] = [];
  const state = { visible: false, position: null as number[] | null };
  const reloads = { count: 0 };
  const panel = {
    getState: async () => ({ visible: state.visible }),
    setPosition: (x: number, y: number) => {
      state.position = [x, y];
    },
    show: () => {
      state.visible = true;
      calls.push("show");
      void panelKeyboardChanged(app, true);
    },
    hide: () => {
      state.visible = false;
      calls.push("hide");
    },
    push: (event: string, data?: { id: number }) => {
      calls.push(event);
      if (event === panelShownEvent) panelDrawn(data?.id);
    },
  };
  const app = {
    window: () => panel,
    push: () => undefined,
    tray: { position: async () => tray },
    mousePosition: async () => ({ x: 2400, y: 500, screen: { id: 8 } }),
    screens: async () => screens,
    frontmostApp: async () => ({ pid: 2 }),
    paths: async () => ({ data: "/d", cache: "/c", logs: "/l" }),
    reload: async () => {
      reloads.count += 1;
    },
  } as unknown as TinyApp;
  return { app, calls, state, reloads };
}

const pageDrawsList = () => panelListDrawn(historyVersion());

beforeEach(async () => {
  await closePanel(fakeApp().app); // whatever the last test left open
  pageDrawsList();
  await sleep(5);
  written.length = 0;
});

describe("where the panel opens", () => {
  test("under the icon that was clicked, without asking where it is", async () => {
    const { app, state } = fakeApp({ tray: null });
    await togglePanel(app, "tray", click());
    expect(state.position).toEqual([740, 24]);
  });

  test("under the click, on a screen with its own copy of the icon", async () => {
    const { app, state } = fakeApp();
    const rect = { x: 3000, y: 0, width: 0, height: 30 };
    await togglePanel(app, "tray", click(rect));
    expect(state.position).toEqual([2720, 30]);
  });

  test("kept on the screen when the icon is near its edge", async () => {
    const { app, state } = fakeApp();
    await togglePanel(app, "tray", click({ ...icon, x: 1440 }));
    expect(state.position).toEqual([940, 24]);
  });

  test("under the icon with the shortcut", async () => {
    const { app, state } = fakeApp();
    await togglePanel(app, "shortcut");
    expect(state.position).toEqual([740, 24]);
  });

  test.each([
    ["hidden", { ...icon, visible: false }],
    ["not placed yet", { ...icon, height: 0 }],
    ["gone", null],
  ])("mid-screen with the shortcut when the icon is %s", async (_, tray) => {
    const { app, state } = fakeApp({ tray });
    await togglePanel(app, "shortcut");
    // the middle of the cursor's screen: 1500 + (2000 - 560) / 2, and so on
    expect(state.position).toEqual([2220, 320]);
  });
});

describe("the list", () => {
  test("drawn while hidden, the panel opens at once", async () => {
    const { app, calls } = fakeApp();
    announceHistoryChange(app);
    pageDrawsList();
    await togglePanel(app, "tray", click());
    expect(calls).toEqual(["show", panelShownEvent]);
    await sleep(5);
    expect(written[0]).toContain("list=ready");
  });

  test("still being drawn, the panel waits for the latest", async () => {
    const { app, state } = fakeApp();
    announceHistoryChange(app);
    const older = historyVersion();
    announceHistoryChange(app);
    const opening = togglePanel(app, "tray", click());
    panelListDrawn(older);
    await sleep(20);
    expect(state.visible).toBe(false);
    pageDrawsList();
    await opening;
    expect(state.visible).toBe(true);
    await sleep(5);
    expect(written[0]).toContain("list=waited");
  });

  test("never drawn by a frozen page, the panel opens anyway", async () => {
    const { app, state } = fakeApp();
    announceHistoryChange(app);
    await togglePanel(app, "tray", click());
    expect(state.visible).toBe(true);
    await sleep(5);
    expect(written[0]).toContain("list=late");
  });
});

describe("closing", () => {
  async function openedAWhileAgo() {
    const opened = fakeApp();
    await openPanel(opened.app, "tray", click());
    await sleep(310); // past the double-click time
    opened.calls.length = 0;
    return opened;
  }

  test("the shortcut hides it, and tells the page", async () => {
    const { app, calls } = await openedAWhileAgo();
    await togglePanel(app, "shortcut");
    expect(calls).toEqual(["hide", panelHiddenEvent]);
  });

  test("a click elsewhere hides it", async () => {
    const { app, calls } = await openedAWhileAgo();
    await panelKeyboardChanged(app, false);
    expect(calls).toEqual(["hide", panelHiddenEvent]);
  });

  test("a click on the icon doesn't open it again", async () => {
    const { app, calls } = await openedAWhileAgo();
    await panelKeyboardChanged(app, false); // the press
    await togglePanel(app, "tray", closingClick); // the release
    expect(calls).toEqual(["hide", panelHiddenEvent]);
  });

  test("the click after that one opens it", async () => {
    const { app, state } = await openedAWhileAgo();
    await panelKeyboardChanged(app, false);
    await togglePanel(app, "tray", closingClick);
    await togglePanel(app, "tray", click());
    expect(state.visible).toBe(true);
  });

  test("a double click leaves it open, with the keyboard", async () => {
    const { app, calls, state } = fakeApp();
    await togglePanel(app, "tray", click());
    const secondPress = panelKeyboardChanged(app, false);
    await togglePanel(app, "tray", closingClick);
    await secondPress;
    expect(state.visible).toBe(true);
    expect(calls).toEqual(["show", panelShownEvent, "show"]);
  });

  test("a page that asked for it isn't told", async () => {
    const { app, calls } = await openedAWhileAgo();
    await closePanel(app, { byPage: true });
    await panelKeyboardChanged(app, false); // follows from hiding it
    expect(calls).toEqual(["hide"]);
  });
});

test("a crashed page is reloaded, but not forever, and has no list", async () => {
  const { app, reloads } = fakeApp();
  for (let i = 0; i < 5; i++) await reloadCrashedPanel(app);
  expect(reloads.count).toBe(3);
  await openPanel(app, "tray", click());
  await sleep(5);
  expect(written[0]).toContain("list=late");
});

test("the log line has timings only", () => {
  const now = new Date("2026-12-27T10:00:00.000Z");
  expect(
    panelOpeningLine(
      { trigger: "tray", shownMs: 3, drawnMs: 21, list: "ready" },
      now,
      now.getTime() - 90_000,
    ),
  ).toBe(
    "2026-12-27T10:00:00.000Z tray shown=3ms drawn=21ms list=ready since-last=90s",
  );
  expect(
    panelOpeningLine(
      { trigger: "tray", shownMs: 200, drawnMs: null, list: "late" },
      now,
      null,
    ),
  ).toContain("drawn=no answer list=late since-last=first");
});
