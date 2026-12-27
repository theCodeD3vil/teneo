import { expect, test } from "bun:test";

import { activeItemAfterChange } from "./active-item";

const items = [{ id: "new" }, { id: "old" }];

test("a copy made while the panel is hidden takes the selection", () => {
  expect(activeItemAfterChange(items, "old", false)).toBe("new");
});

test("a copy made while the panel is shown leaves the selection alone", () => {
  expect(activeItemAfterChange(items, "old", true)).toBe("old");
});

test("the first item is selected when the selected one is gone", () => {
  expect(activeItemAfterChange(items, "deleted", true)).toBe("new");
  expect(activeItemAfterChange(items, null, true)).toBe("new");
});

test("an empty list selects nothing", () => {
  expect(activeItemAfterChange([], "deleted", true)).toBeNull();
  expect(activeItemAfterChange([], null, false)).toBeNull();
});
