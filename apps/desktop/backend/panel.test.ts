import { beforeEach, describe, expect, test } from "bun:test";

import {
  panelHiddenEvent,
  panelShownEvent,
  preparePanelEvent,
} from "@teneo/shared/types/windows";

import {
  openPanel,
  panelReady,
  reloadCrashedPanel,
  togglePanel,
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

const icon = { x: 1000, y: 0, width: 40, height: 24 };
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** An app whose page answers after pageMs, or never when it's null. */
function fakeApp({
  pageMs = 0 as number | null,
  tray = icon as typeof icon | null,
  visible = false,
} = {}) {
  const calls: string[] = [];
  const state = { visible, position: null as number[] | null, reloads: 0 };
  const panel = {
    getState: async () => ({ visible: state.visible }),
    setPosition: (x: number, y: number) => {
      state.position = [x, y];
    },
    show: () => {
      state.visible = true;
      calls.push("show");
    },
    hide: () => {
      state.visible = false;
      calls.push("hide");
    },
    push: (event: string, data?: { id: number }) => {
      calls.push(event);
      if (event === preparePanelEvent && pageMs !== null)
        setTimeout(() => panelReady(data?.id), pageMs);
    },
  };
  const screen = {
    id: 7,
    primary: true,
    visible: { x: 0, y: 30, width: 1500, height: 900 },
  };
  const app = {
    window: () => panel,
    tray: { position: async () => tray },
    mousePosition: async () => ({ x: 1400, y: 10, screen: { id: 7 } }),
    screens: async () => [screen],
    frontmostApp: async () => ({ pid: 2 }),
    paths: async () => ({ data: "/d", cache: "/c", logs: "/l" }),
    reload: async () => {
      state.reloads += 1;
    },
  } as unknown as TinyApp;
  return { app, calls, state };
}

beforeEach(async () => {
  written.length = 0;
  await sleep(310); // past the last test's double-click time
});

describe("the panel", () => {
  // before any test has given it a real position to remember
  test("opens at the top right when the icon's place was never known", async () => {
    const { app, state } = fakeApp({ tray: null });
    await openPanel(app, "shortcut");
    expect(state.position).toEqual([940, 30]);
  });

  test("shows once the page is ready, under the icon", async () => {
    const { app, calls, state } = fakeApp({ pageMs: 20 });
    await togglePanel(app, "tray");
    expect(calls).toEqual([preparePanelEvent, "show", panelShownEvent]);
    expect(state.position).toEqual([740, 24]);
  });

  test("shows without a page that doesn't answer", async () => {
    const { app, state } = fakeApp({ pageMs: null });
    const startedAt = performance.now();
    await togglePanel(app, "tray");
    expect(state.visible).toBe(true);
    expect(performance.now() - startedAt).toBeLessThan(400);
  });

  test("opens under the cursor when a hidden icon has no height", async () => {
    const { app, state } = fakeApp({
      tray: { x: 0, y: 900, width: 34, height: 0 },
    });
    await togglePanel(app, "tray");
    // kept on the screen: 1400 is too near its right edge to centre on
    expect(state.position).toEqual([940, 30]);
  });

  test("hides on the next click, and tells the page", async () => {
    const { app, calls } = fakeApp({ visible: true });
    await togglePanel(app, "tray");
    expect(calls).toEqual(["hide", panelHiddenEvent]);
  });

  test("stays open through a double click", async () => {
    const { app, state, calls } = fakeApp();
    const first = togglePanel(app, "tray");
    await togglePanel(app, "tray"); // while it's opening
    await first;
    await togglePanel(app, "tray"); // just after
    expect(state.visible).toBe(true);
    expect(calls).not.toContain("hide");
    expect(calls.at(-1)).toBe("show"); // has the keyboard again
  });

  test("ignores a late answer meant for an earlier opening", async () => {
    const { app } = fakeApp({ pageMs: null });
    const opening = openPanel(app, "tray");
    panelReady(-1);
    let done = false;
    void opening.then(() => (done = true));
    await sleep(50);
    expect(done).toBe(false);
    await opening;
  });

  test("reloads a crashed page, but not forever", async () => {
    const { app, state } = fakeApp();
    for (let i = 0; i < 5; i++) await reloadCrashedPanel(app);
    expect(state.reloads).toBe(3);
  });
});

test("the log line has timings only", () => {
  const now = new Date("2026-12-27T10:00:00.000Z");
  expect(
    panelOpeningLine(
      { trigger: "tray", shownMs: 203, pageMs: 1400 },
      now,
      now.getTime() - 90_000,
    ),
  ).toBe(
    "2026-12-27T10:00:00.000Z tray shown=203ms page=1400ms since-last=90s",
  );
  expect(
    panelOpeningLine(
      { trigger: "tray", shownMs: 200, pageMs: null },
      now,
      null,
    ),
  ).toContain("page=no answer since-last=first");
});
