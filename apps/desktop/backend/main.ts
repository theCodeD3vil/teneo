// tinyjs backend — full system access via txiki.js (the 'tjs' global).
// Every api method is callable from the page: await tiny.api.call('hello', {...})
import { openPanelHotkeyId, pickSettings } from "@teneo/shared/types/settings";

import { getAppIconUrl } from "./app-icons";
import { backdoorFoundAt, removeBackdoorAtLaunch } from "./backdoor-cleanup";
import { readClipboardItem } from "./clipboard-history";
import { getDataFolderUsage } from "./data-usage";
import {
  encryptSecretsInHistory,
  getClipboardItem,
  historyProtectionStatus,
  initializeDatabase,
  keepEncryptionFromEarlierVersion,
  listClipboardItems,
  lockProtectedHistory,
  protectHistorySecrets,
  refreshDetectionMetadata,
  restoreSecretHistoryAccess,
  saveClipboardItem,
  setClipboardItemPinned,
  softDeleteClipboardItem,
  turnOffSecretEncryption,
  turnOnSecretEncryption,
  unlockProtectedHistory,
} from "./database";
import { warnIfDevRunUsesRealData } from "./dev-run";
import { chooseAppToExclude, listExcludedApps } from "./excluded-apps";
import { getFilePreview } from "./file-previews";
import { logError } from "./files";
import { folderAccessStatus, setFolderPreviews } from "./folder-access";
import {
  pauseOpenPanelShortcut,
  syncOpenPanelShortcut,
} from "./global-shortcut";
import {
  clearClipboardHistory,
  countItemsDeletedBy,
  startTrimmingClipboardHistory,
  trimClipboardHistory,
} from "./history-limits";
import { parseListRequest } from "./history-query";
import { historyVersion } from "./history-version";
import {
  getLinkPreview,
  getLinkPreviewImage,
  removeStaleLinkPreviews,
} from "./link-previews";
import {
  downloadLocalAi,
  enableLocalAi,
  getLocalAiStatus,
  removeLocalAi,
} from "./local-ai";
import { suggestLocalAiAction } from "./local-ai-preview";
import { openItemFiles, openLink, revealItemFile } from "./open-targets";
import {
  closePanel,
  panelDrawn,
  panelKeyboardChanged,
  panelListDrawn,
  reloadCrashedPanel,
  togglePanel,
  type TrayClick,
} from "./panel";
import {
  HistoryKeychainAccessRequired,
  LockedHistoryError,
} from "./secret-encryption";
import { getSettings, loadSettings, updateSettings } from "./settings";
import {
  finishSetup,
  quitIfSetupClosedEarly,
  showMenuBarOrSetup,
} from "./setup";
import { createSyncManager, stopSyncWhenTold } from "./sync/app-sync";
import type { SyncManager } from "./sync/sync-manager";
import {
  checkForUpdatesInBackground,
  installUpdate,
  startCheckingForUpdates,
} from "./updates";
import {
  closeUpdateWindow,
  getAvailableUpdate,
  handleWindowClosed,
  openSettingsWindow,
  openSetupWindow,
  openUpdateWindow,
} from "./windows";

// made when first needed: it needs the app
let syncManager: SyncManager | undefined;
const sync = (app: TinyApp) => (syncManager ??= createSyncManager(app));

export const api: Record<string, TinyApiHandler> = {
  appIcon: ({ bundleId }, app) => getAppIconUrl(bundleId, app),
  clipboardItems: async (request, app) => {
    const version = historyVersion(); // before reading, as it may change during
    const page = await listClipboardItems(app, parseListRequest(request));
    return { ...page, version };
  },
  clipboardItem: ({ id }, app) =>
    typeof id === "string" ? getClipboardItem(id, app) : null,
  deleteClipboardItem: ({ id }, app) => softDeleteClipboardItem(id, app),
  pinClipboardItem: ({ id, pinned }, app) =>
    setClipboardItemPinned(id, pinned === true, app),
  chooseAppToExclude: (_parameters, app) => chooseAppToExclude(app),
  excludedApps: ({ addedBundleIds }, app) =>
    listExcludedApps(addedBundleIds, app),
  filePreview: ({ path, size }, app) => getFilePreview(path, size, app),
  folderAccessStatus: (_parameters, app) => folderAccessStatus(app),
  setFolderPreviews: ({ name, enabled }, app) =>
    setFolderPreviews(name, enabled, app),
  openLink: ({ url }, app) => openLink(url, app),
  openItemFiles: ({ id }, app) => openItemFiles(id, app),
  revealItemFile: ({ id }, app) => revealItemFile(id, app),
  linkPreview: ({ url }, app) => getLinkPreview(url, app),
  linkPreviewImage: ({ url }, app) => getLinkPreviewImage(url, app),
  hidePanel: (_parameters, app) => closePanel(app, { byPage: true }),
  panelListDrawn: ({ version }) => panelListDrawn(version),
  panelDrawn: ({ id }) => panelDrawn(id),
  openSettings: (_parameters, app) => openSettingsWindow(app),
  finishSetup: (_parameters, app) => finishSetup(app),
  openSetup: (_parameters, app) => openSetupWindow(app),
  openUpdate: (update, app) => openUpdateWindow(update, app),
  availableUpdate: () => getAvailableUpdate(),
  securityNotice: (_parameters, app) => backdoorFoundAt(app),
  closeUpdate: (_parameters, app) => closeUpdateWindow(app),
  installUpdate: (_parameters, app) => installUpdate(app),
  pauseOpenPanelShortcut: ({ paused }, app) =>
    pauseOpenPanelShortcut(paused, app),
  settings: () => getSettings(),
  updateSettings: async (changes, app) => {
    const wasCheckingForUpdates = getSettings().checkForUpdates;
    // encryption moves saved keys too, so it only changes through
    // setSecretEncryption; sync starts and stops an engine and sends held-back
    // items, so it has its own api
    const {
      encryptSecrets: _encryptSecrets,
      syncEnabled: _syncEnabled,
      syncSecrets: _syncSecrets,
      ...otherChanges
    } = pickSettings(changes);
    const settings = await updateSettings(otherChanges, app);
    await syncOpenPanelShortcut(app);
    await trimClipboardHistory(app); // a tighter history limit applies now
    // turning update checks on looks now, not only at the next launch
    if (settings.checkForUpdates && !wasCheckingForUpdates) {
      void checkForUpdatesInBackground(app);
    }
    return settings;
  },
  setSecretEncryption: ({ enabled }, app) => {
    if (typeof enabled !== "boolean")
      throw new Error("Choose whether to encrypt saved secrets.");
    return enabled ? turnOnSecretEncryption(app) : turnOffSecretEncryption(app);
  },
  historyProtectionStatus: (_parameters, app) => historyProtectionStatus(app),
  restoreSecretHistoryAccess: async (_parameters, app) => {
    await restoreSecretHistoryAccess(app);
    return historyProtectionStatus(app);
  },
  protectHistorySecrets: async ({ requireAuthentication }, app) => {
    if (typeof requireAuthentication !== "boolean")
      throw new Error("Choose a history protection mode.");
    await protectHistorySecrets(app, requireAuthentication);
    return historyProtectionStatus(app);
  },
  unlockHistorySecrets: async (_parameters, app) => {
    await unlockProtectedHistory(app);
    return historyProtectionStatus(app);
  },
  lockHistorySecrets: async (_parameters, app) => {
    lockProtectedHistory();
    return historyProtectionStatus(app);
  },
  clearHistory: (_parameters, app) => clearClipboardHistory(app),
  countItemsDeletedBy: ({ changes }, app) => countItemsDeletedBy(changes, app),
  dataFolderUsage: (_parameters, app) => getDataFolderUsage(app),
  localAiStatus: (_parameters, app) => getLocalAiStatus(app),
  localAiDownload: ({ id }, app) => downloadLocalAi(id, app),
  localAiEnable: ({ enabled }, app) => enableLocalAi(enabled === true, app),
  localAiRemove: (parameters, app) => removeLocalAi(app, parameters?.id),
  localAiPreviewAction: ({ id }, app) => suggestLocalAiAction(id, app),
  syncStatus: (_parameters, app) => sync(app).status(),
  syncTurnOn: async (_parameters, app) => {
    await refreshDetectionMetadata(app);
    return sync(app).turnOn();
  },
  syncResume: async (_parameters, app) => {
    await refreshDetectionMetadata(app);
    await sync(app).startIfEnabled();
    return sync(app).status();
  },
  syncJoin: async ({ code }, app) => {
    await refreshDetectionMetadata(app);
    return sync(app).join(typeof code === "string" ? code : "");
  },
  syncTurnOff: (_parameters, app) => sync(app).turnOff(),
  syncPairingInfo: (_parameters, app) => sync(app).pairingInfo(),
  syncUpgradeTrusted: async (_parameters, app) => {
    await refreshDetectionMetadata(app);
    return sync(app).upgradeTrusted();
  },
  syncRotateTrusted: ({ deviceId }, app) =>
    sync(app).rotateTrusted(
      typeof deviceId === "string" ? deviceId : undefined,
    ),
  syncAnswerEnrollment: ({ deviceId, fingerprint, accept }, app) => {
    if (
      typeof deviceId === "string" &&
      typeof fingerprint === "string" &&
      typeof accept === "boolean"
    )
      sync(app).answerEnrollment(deviceId, fingerprint, accept);
  },
  syncCancelEnrollment: (_parameters, app) => sync(app).cancelEnrollment(),
  syncRemoveDevice: ({ deviceId }, app) =>
    sync(app).removeDevice(typeof deviceId === "string" ? deviceId : ""),
  setSyncSecrets: ({ enabled }, app) =>
    sync(app).setSyncSecrets(enabled === true),
};

// Defining this handler makes tinyjs start watching the clipboard.
export async function onClipboardChange(
  { self }: { changeCount: number; self: boolean },
  app: TinyApp,
) {
  if (self) return; // our own write, e.g. pasting a history item back
  const item = await readClipboardItem(app);
  if (!item) return;
  try {
    await saveClipboardItem(item, app);
  } catch (error) {
    // A secret copied while locked stays out of history, never in plaintext.
    if (
      error instanceof LockedHistoryError ||
      error instanceof HistoryKeychainAccessRequired
    )
      return;
    throw error;
  }
  await trimClipboardHistory(app); // keeps "Maximum items" as copies come in
}

// A bare click on the menu bar icon has no id (a menu item's click would)
export async function onTray(
  id: string | null,
  app: TinyApp,
  click?: TrayClick,
) {
  if (id === null) await togglePanel(app, "tray", click);
}

export async function onWindowState(
  { win, focused }: { win: string; focused: boolean },
  app: TinyApp,
) {
  if (win === "main") await panelKeyboardChanged(app, focused);
}

export async function onHotkey(id: string, app: TinyApp) {
  if (id === openPanelHotkeyId) await togglePanel(app, "shortcut");
}

// Also asked whether pages may navigate: no answer keeps tinyjs's own rules
export async function onNavigate(
  { window, kind }: TinyNavEvent,
  app: TinyApp,
): Promise<void> {
  if (window === "main" && kind === "crash") await reloadCrashedPanel(app);
}

export function onWindowClosed(windowId: string, app: TinyApp) {
  void handleWindowClosed(windowId, app);
  void quitIfSetupClosedEarly(windowId, app);
  // settings may close mid-recording; bring the shortcut back
  void pauseOpenPanelShortcut(false, app);
}

export async function init(app: TinyApp) {
  // first, before anything is awaited: see stopSyncWhenTold
  stopSyncWhenTold(sync(app), app);
  warnIfDevRunUsesRealData();
  // not awaited: launch shouldn't wait on stopping the 0.4.2 backdoor
  void removeBackdoorAtLaunch(app);
  await loadSettings(app);
  await initializeDatabase(app);
  await keepEncryptionFromEarlierVersion(app);
  // Don't prompt or block showing the UI while restoring saved access.
  void (async () => {
    try {
      if (!(await restoreSecretHistoryAccess(app, false))) {
        if (getSettings().encryptSecrets) await encryptSecretsInHistory(app);
        await refreshDetectionMetadata(app);
      }
    } catch (error) {
      logError("refreshing encrypted history at launch failed:", error);
    }
    await sync(app).startIfEnabled(false);
  })().catch((error) => logError("starting sync at launch failed:", error));
  startTrimmingClipboardHistory(app);
  void removeStaleLinkPreviews(app);
  app.setHideOnClose(true);
  // Open the panel on the current Space, over full-screen apps too
  app.setAllSpaces(true);
  // Stay above other apps' windows until hidden: closing takes a few IPC round
  // trips, and a normal-level panel drops behind the app that just took focus
  app.window("main").setLevel("floating");
  await showMenuBarOrSetup(app);
  // `TENEO_PREVIEW_SETUP=1 tinyjs dev` opens setup even when it's done
  if (tjs.env.TENEO_PREVIEW_SETUP) await openSetupWindow(app);
  startCheckingForUpdates(app);
  await previewUpdateWindow(app);
}

// Dev runs never find updates. `TENEO_PREVIEW_UPDATE=notes.md tinyjs dev`
// opens the update window with that file as the release notes.
async function previewUpdateWindow(app: TinyApp): Promise<void> {
  const notesPath = tjs.env.TENEO_PREVIEW_UPDATE;
  if (!notesPath) return;
  const notes = new TextDecoder().decode(await tjs.readFile(notesPath));
  await openUpdateWindow(
    { current: (await app.info()).version, latest: "9.9.9", notes },
    app,
  );
}
