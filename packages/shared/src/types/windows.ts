// Pushed to the main window once the panel is on screen, with an { id } to
// answer with panelDrawn({ id }), and once it's put away again
export const panelShownEvent = "panel-shown";
export const panelHiddenEvent = "panel-hidden";

// Pushed to the update window while the update downloads
export const updateProgressEvent = "update-progress";

export interface UpdateProgress {
  received: number;
  /** null while the server hasn't said how big the download is */
  total: number | null;
}
