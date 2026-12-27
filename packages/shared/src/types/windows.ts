// Pushed to the main window around the panel opening: get the list ready and
// answer with panelReady({ id }), then that it's on screen, or put away again
export const preparePanelEvent = "prepare-panel";
export const panelShownEvent = "panel-shown";
export const panelHiddenEvent = "panel-hidden";

// Pushed to the update window while the update downloads
export const updateProgressEvent = "update-progress";

export interface UpdateProgress {
  received: number;
  /** null while the server hasn't said how big the download is */
  total: number | null;
}
