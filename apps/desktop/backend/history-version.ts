// Counts the history's changes. A list says which version it was read at, so
// the backend can tell whether the hidden panel has drawn the latest one.
import { clipboardHistoryChangedEvent } from "./types/clipboard";

let version = 0;

export const historyVersion = (): number => version;

/** Tell the windows that what they list has changed. */
export function announceHistoryChange(app: TinyApp): void {
  version += 1;
  app.push(clipboardHistoryChangedEvent);
}
