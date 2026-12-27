import { expect, test } from "bun:test";

import { patchBridgePanel } from "./tinyjs-panel";

const bridge = `
        } else if (line === 'TRAYCLICK') {
          push('trayclick', {});
          fire('onTray', onTray, null, app);
        }`;

test("a click on the menu bar icon carries what the launcher said of it", () => {
  const patched = patchBridgePanel(bridge);
  const received: unknown[] = [];
  const run = new Function(
    "line",
    "push",
    "fire",
    "onTray",
    "app",
    `if (false) {${patched}`,
  );
  const click = {
    rect: { x: 1, y: 0, width: 30, height: 24 },
    closing: false,
  };
  run(
    `TRAYCLICK ${JSON.stringify(click)}`,
    () => undefined,
    (_name: string, _handler: unknown, ...args: unknown[]) =>
      received.push(...args),
    null,
    "app",
  );
  expect(received).toEqual([null, "app", click]);
});

test("a TinyJS that no longer matches fails the build", () => {
  expect(() => patchBridgePanel("something else")).toThrow("no longer matches");
});
