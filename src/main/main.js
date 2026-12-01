const path = require("node:path");
const { app, BrowserWindow, ipcMain } = require("electron");

const UPDATE_CHECK_TIMEOUT_MS = Math.max(
  1000,
  Number(process.env.ULTRACONVERTER_UPDATE_TIMEOUT_MS) || 12000,
);
const APP_ICON_PATH = path.join(__dirname, "..", "assets", "UltraConverter.ico");
const MAIN_WINDOW_PATH = path.join(__dirname, "..", "app", "index.html");
const UPDATER_WINDOW_PATH = path.join(__dirname, "..", "renderer", "updater.html");
const UPDATER_PRELOAD_PATH = path.join(__dirname, "updater-preload.js");
const timers = {
  check: null,
  main: null,
  download: null,
  install: null,
  recovery: null,
};
const hasSingleInstanceLock = app.requestSingleInstanceLock();

let mainWindow = null;
let updaterWindow = null;
let autoUpdater = null;
let updateInfo = null;
let updateCheckInProgress = false;
let updateDownloadInProgress = false;
let installationStarted = false;
let startupResolved = false;
let mainWindowCreationStarted = false;
let appIsQuitting = false;
let allowUpdaterWindowClose = false;
let updaterEventsRegistered = false;
let updaterIpcHandlersRegistered = false;
let updaterContinueListener = null;
let updaterRetryListener = null;
let updateCheckSequence = 0;
let updaterState = {
  revision: 0,
  phase: "initializing",
  title: "Preparing UltraConverter...",
  description: "Preparing UltraConverter...",
  installedVersion: app.getVersion(),
  latestVersion: null,
  progress: null,
  errorMessage: null,
  errorKind: null,
  canRetry: false,
  canContinue: false,
  canInstall: false,
};

function getWindowFromEvent(event) {
  const window = BrowserWindow.fromWebContents(event.sender);

  if (!window) {
    throw new Error("Window controls can only be used by an app window.");
  }

  return window;
}

function getUpdaterWindowFromEvent(event) {
  if (
    !updaterWindow ||
    updaterWindow.isDestroyed() ||
    event.sender !== updaterWindow.webContents
  ) {
    throw new Error("Updater actions can only be used by the updater window.");
  }

  return updaterWindow;
}

function clearTimer(name) {
  if (timers[name]) {
    clearTimeout(timers[name]);
    timers[name] = null;
  }
}

function publishUpdaterState(patch) {
  updaterState = {
    ...updaterState,
    ...patch,
    revision: updaterState.revision + 1,
  };

  if (updaterWindow && !updaterWindow.isDestroyed()) {
    updaterWindow.webContents.send("updater:state", updaterState);
  }
}

function focusWindow(window) {
  if (!window || window.isDestroyed()) {
    return;
  }

  if (window.isMinimized()) {
    window.restore();
  }
  window.show();
  window.focus();
}

function closeUpdaterWindow() {
  if (!updaterWindow || updaterWindow.isDestroyed()) {
    return;
  }

  allowUpdaterWindowClose = true;
  updaterWindow.close();
  allowUpdaterWindowClose = false;
}

function createMainWindow() {
  if (!startupResolved || installationStarted || appIsQuitting) {
    return;
  }

  if (mainWindow && !mainWindow.isDestroyed()) {
    focusWindow(mainWindow);
    return;
  }

  if (mainWindowCreationStarted) {
    return;
  }

  mainWindowCreationStarted = true;
  const window = new BrowserWindow({
    width: 1080,
    height: 720,
    show: false,
    frame: false,
    icon: APP_ICON_PATH,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, "preload.js"),
    },
  });

  mainWindow = window;
  window.once("ready-to-show", () => {
    if (mainWindow === window && !window.isDestroyed() && !appIsQuitting) {
      window.show();
    }
  });
  window.on("closed", () => {
    if (mainWindow === window) {
      mainWindow = null;
      mainWindowCreationStarted = false;
    }
  });
  window.loadFile(MAIN_WINDOW_PATH).catch((error) => {
    console.error("Unable to load the UltraConverter window:", error);
  });
}

function openMainApplication() {
  if (!startupResolved || installationStarted || appIsQuitting) {
    return;
  }

  clearTimer("main");
  closeUpdaterWindow();
  createMainWindow();
}

function createUpdaterWindow() {
  if (updaterWindow && !updaterWindow.isDestroyed()) {
    focusWindow(updaterWindow);
    return updaterWindow;
  }

  registerUpdaterIpcHandlers();

  const window = new BrowserWindow({
    width: 460,
    height: 360,
    show: false,
    center: true,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    frame: false,
    autoHideMenuBar: true,
    backgroundColor: "#0b1020",
    title: "UltraConverter Software Update Manager",
    icon: APP_ICON_PATH,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: UPDATER_PRELOAD_PATH,
    },
  });

  updaterWindow = window;
  window.on("close", (event) => {
    if (!allowUpdaterWindowClose && !installationStarted && !appIsQuitting) {
      event.preventDefault();
    }
  });
  window.once("ready-to-show", () => {
    if (updaterWindow === window && !window.isDestroyed()) {
      window.show();
      window.webContents.send("updater:state", updaterState);
    }
  });
  window.webContents.on("did-finish-load", () => {
    if (updaterWindow === window && !window.isDestroyed()) {
      window.webContents.send("updater:state", updaterState);
    }
  });
  window.webContents.on("render-process-gone", () => {
    if (updaterWindow === window && !window.isDestroyed()) {
      window.webContents.reload();
    }
  });
  window.on("closed", () => {
    if (updaterWindow === window) {
      updaterWindow = null;
    }
    unregisterUpdaterIpcHandlers();

    if (!startupResolved && !installationStarted && !appIsQuitting) {
      clearTimer("recovery");
      timers.recovery = setTimeout(() => {
        timers.recovery = null;
        if (!updaterWindow && !startupResolved && !installationStarted && !appIsQuitting) {
          createUpdaterWindow();
        }
      }, 250);
    }
  });
  window.loadFile(UPDATER_WINDOW_PATH).catch((error) => {
    console.error("Unable to load the UltraConverter updater window:", error);
  });

  return window;
}

function isUnsafeUpdateError(error) {
  const detail = `${error.code || ""} ${error.message || ""}`;
  return /(signature|integrity|sha-?512|checksum|invalid.*(update|release|feed|metadata|response)|(update|release|feed|metadata|response).*invalid)/i.test(detail);
}

function showUpdateError(error, operation) {
  if (startupResolved || installationStarted || updaterState.phase === "error") {
    return;
  }

  clearTimer("check");
  updateCheckInProgress = false;
  updateDownloadInProgress = false;

  const unsafe = isUnsafeUpdateError(error);
  const errorMessage = unsafe
    ? "The update could not be verified. No update was installed."
    : operation === "download"
      ? "The update download failed."
      : "Unable to check for updates.";

  if (unsafe) {
    console.error("UltraConverter rejected update information or files:", error);
  } else {
    console.error(`UltraConverter update ${operation} failed:`, error);
  }

  publishUpdaterState({
    phase: "error",
    title: unsafe
      ? "Update could not be verified"
      : operation === "download"
        ? "Download failed"
        : "Update check unavailable",
    description: unsafe
      ? `${errorMessage} You can continue using the installed version.`
      : operation === "download"
        ? `${errorMessage} You can retry or continue using UltraConverter.`
        : "Unable to check for updates. You can continue using UltraConverter.",
    latestVersion: updateInfo ? updateInfo.version : null,
    progress: null,
    errorMessage,
    errorKind: unsafe ? "integrity" : operation,
    canRetry: operation === "download" && !unsafe,
    canContinue: true,
    canInstall: false,
  });
}

function finishWithoutUpdate(info) {
  if (
    startupResolved ||
    installationStarted ||
    updateDownloadInProgress ||
    updaterState.phase === "downloaded" ||
    updaterState.errorKind === "download"
  ) {
    return;
  }

  clearTimer("check");
  updateCheckInProgress = false;
  startupResolved = true;

  publishUpdaterState({
    phase: "up-to-date",
    title: "You're up to date!",
    description: "You are running the latest version of UltraConverter.",
    installedVersion: app.getVersion(),
    latestVersion: info && info.version ? info.version : app.getVersion(),
    progress: null,
    errorMessage: null,
    errorKind: null,
    canRetry: false,
    canContinue: false,
    canInstall: false,
  });

  clearTimer("main");
  timers.main = setTimeout(openMainApplication, 850);
}

function beginDownload() {
  if (
    !autoUpdater ||
    !updateInfo ||
    startupResolved ||
    installationStarted ||
    updateDownloadInProgress
  ) {
    return;
  }

  clearTimer("download");
  updateCheckInProgress = false;
  clearTimer("check");
  updateDownloadInProgress = true;

  publishUpdaterState({
    phase: "downloading",
    title: "Downloading update...",
    description: `Downloading UltraConverter ${updateInfo.version}.`,
    installedVersion: app.getVersion(),
    latestVersion: updateInfo.version,
    progress: null,
    errorMessage: null,
    errorKind: null,
    canRetry: false,
    canContinue: false,
    canInstall: false,
  });

  let downloadPromise;
  try {
    downloadPromise = autoUpdater.downloadUpdate();
  } catch (error) {
    showUpdateError(error, "download");
    return;
  }

  Promise.resolve(downloadPromise).catch((error) => {
    if (!startupResolved && updateDownloadInProgress) {
      showUpdateError(error, "download");
    }
  });
}

function acceptUpdateAvailable(info) {
  if (
    startupResolved ||
    installationStarted ||
    updateDownloadInProgress ||
    updaterState.phase === "downloaded" ||
    updaterState.phase === "installing"
  ) {
    return;
  }

  if (!info || typeof info.version !== "string") {
    showUpdateError(new Error("The release did not contain valid version metadata."), "check");
    return;
  }

  clearTimer("check");
  updateCheckInProgress = false;
  updateInfo = info;

  publishUpdaterState({
    phase: "available",
    title: "Update available!",
    description: `UltraConverter ${info.version} is available. The download will begin automatically.`,
    installedVersion: app.getVersion(),
    latestVersion: info.version,
    progress: null,
    errorMessage: null,
    errorKind: null,
    canRetry: false,
    canContinue: false,
    canInstall: false,
  });

  clearTimer("download");
  timers.download = setTimeout(beginDownload, 250);
}

function handleUpdateCheckResult(result) {
  if (!result || startupResolved || installationStarted) {
    return;
  }

  if (result.isUpdateAvailable) {
    acceptUpdateAvailable(result.updateInfo);
  } else {
    finishWithoutUpdate(result.updateInfo);
  }
}

function startUpdateCheck() {
  if (
    !autoUpdater ||
    !app.isPackaged ||
    startupResolved ||
    installationStarted ||
    updateCheckInProgress ||
    updateDownloadInProgress
  ) {
    return;
  }

  clearTimer("check");
  updateCheckInProgress = true;
  const checkSequence = ++updateCheckSequence;

  publishUpdaterState({
    phase: "checking",
    title: "Checking for updates...",
    description: "Connecting to the UltraConverter update server.",
    installedVersion: app.getVersion(),
    latestVersion: null,
    progress: null,
    errorMessage: null,
    errorKind: null,
    canRetry: false,
    canContinue: false,
    canInstall: false,
  });

  timers.check = setTimeout(() => {
    if (
      checkSequence === updateCheckSequence &&
      updateCheckInProgress &&
      !startupResolved
    ) {
      updateCheckInProgress = false;
      showUpdateError(new Error("The update check timed out."), "check");
    }
  }, UPDATE_CHECK_TIMEOUT_MS);

  let checkPromise;
  try {
    checkPromise = autoUpdater.checkForUpdates();
  } catch (error) {
    showUpdateError(error, "check");
    return;
  }

  Promise.resolve(checkPromise)
    .then((result) => {
      if (checkSequence === updateCheckSequence && result) {
        handleUpdateCheckResult(result);
      } else if (
        checkSequence === updateCheckSequence &&
        !result &&
        updateCheckInProgress
      ) {
        showUpdateError(
          new Error("The update service returned no release information."),
          "check",
        );
      }
    })
    .catch((error) => {
      if (checkSequence === updateCheckSequence && !startupResolved) {
        showUpdateError(error, "check");
      }
    });
}

function registerUpdaterEvents() {
  if (updaterEventsRegistered) {
    return;
  }

  updaterEventsRegistered = true;
  autoUpdater.on("checking-for-update", () => {
    if (
      !startupResolved &&
      !installationStarted &&
      updaterState.phase === "initializing"
    ) {
      publishUpdaterState({
        phase: "checking",
        title: "Checking for updates...",
        description: "Connecting to the UltraConverter update server.",
      });
    }
  });
  autoUpdater.on("update-available", acceptUpdateAvailable);
  autoUpdater.on("update-not-available", finishWithoutUpdate);
  autoUpdater.on("download-progress", (progress) => {
    if (
      startupResolved ||
      installationStarted ||
      !updateDownloadInProgress ||
      updaterState.phase !== "downloading"
    ) {
      return;
    }

    publishUpdaterState({
      progress: {
        percent: progress.percent,
        transferred: progress.transferred,
        total: progress.total,
        bytesPerSecond: progress.bytesPerSecond,
      },
    });
  });
  autoUpdater.on("update-downloaded", (event) => {
    if (
      startupResolved ||
      installationStarted ||
      !updateDownloadInProgress
    ) {
      return;
    }

    updateDownloadInProgress = false;
    updateInfo = event;
    publishUpdaterState({
      phase: "downloaded",
      title: "Update ready to install!",
      description: `UltraConverter ${event.version} has been downloaded and is ready to install.`,
      latestVersion: event.version,
      progress: null,
      errorMessage: null,
      errorKind: null,
      canRetry: false,
      canContinue: false,
      canInstall: true,
    });
  });
  autoUpdater.on("error", (error) => {
    if (updaterState.phase === "checking" || updaterState.phase === "downloading") {
      showUpdateError(error, updaterState.phase === "downloading" ? "download" : "check");
    }
  });
}

function registerUpdaterIpcHandlers() {
  if (updaterIpcHandlersRegistered) {
    return;
  }
  updaterIpcHandlersRegistered = true;

  ipcMain.handle("updater:get-state", (event) => {
    getUpdaterWindowFromEvent(event);
    return updaterState;
  });

  ipcMain.handle("updater:install", (event) => {
    getUpdaterWindowFromEvent(event);

    if (
      !autoUpdater ||
      updaterState.phase !== "downloaded" ||
      !updaterState.canInstall ||
      installationStarted ||
      startupResolved
    ) {
      return false;
    }

    installationStarted = true;
    startupResolved = true;
    clearTimer("check");
    clearTimer("main");
    publishUpdaterState({
      phase: "installing",
      title: "Installing update...",
      description: "UltraConverter is restarting with the latest version.",
      canRetry: false,
      canContinue: false,
      canInstall: false,
    });

    clearTimer("install");
    timers.install = setTimeout(() => {
      timers.install = null;
      closeUpdaterWindow();
      try {
        autoUpdater.quitAndInstall(false, true);
      } catch (error) {
        installationStarted = false;
        startupResolved = false;
        publishUpdaterState({
          phase: "downloaded",
          title: "Update ready to install!",
          description: `The installer could not be started: ${error.message}`,
          errorMessage: error.message,
          canRetry: false,
          canContinue: false,
          canInstall: true,
        });
        createUpdaterWindow();
      }
    }, 500);

    return true;
  });

  updaterContinueListener = (event) => {
    getUpdaterWindowFromEvent(event);

    if (
      startupResolved ||
      installationStarted ||
      updaterState.phase !== "error" ||
      !updaterState.canContinue
    ) {
      return;
    }

    startupResolved = true;
    publishUpdaterState({
      phase: "opening-app",
      title: "Opening UltraConverter...",
      description: "Starting the installed version.",
      canRetry: false,
      canContinue: false,
      canInstall: false,
    });
    clearTimer("main");
    timers.main = setTimeout(openMainApplication, 250);
  };
  ipcMain.on("updater:continue", updaterContinueListener);

  updaterRetryListener = (event) => {
    getUpdaterWindowFromEvent(event);

    if (
      startupResolved ||
      installationStarted ||
      updaterState.phase !== "error" ||
      !updaterState.canRetry
    ) {
      return;
    }

    if (updateInfo) {
      beginDownload();
    } else {
      startUpdateCheck();
    }
  };
  ipcMain.on("updater:retry", updaterRetryListener);
}

function unregisterUpdaterIpcHandlers() {
  if (!updaterIpcHandlersRegistered) {
    return;
  }

  ipcMain.removeHandler("updater:get-state");
  ipcMain.removeHandler("updater:install");
  if (updaterContinueListener) {
    ipcMain.removeListener("updater:continue", updaterContinueListener);
    updaterContinueListener = null;
  }
  if (updaterRetryListener) {
    ipcMain.removeListener("updater:retry", updaterRetryListener);
    updaterRetryListener = null;
  }
  updaterIpcHandlersRegistered = false;
}

function startProductionUpdater() {
  publishUpdaterState({
    phase: "initializing",
    title: "Preparing UltraConverter...",
    description: "Preparing UltraConverter...",
    installedVersion: app.getVersion(),
  });
  createUpdaterWindow();

  try {
    const updaterModule = require("electron-updater");
    autoUpdater = updaterModule.autoUpdater;
  } catch (error) {
    showUpdateError(error, "check");
    return;
  }

  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.autoRunAppAfterInstall = true;
  autoUpdater.allowPrerelease = false;
  autoUpdater.allowDowngrade = false;
  registerUpdaterEvents();
  startUpdateCheck();
}

function focusStartupWindow() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    focusWindow(mainWindow);
  } else if (updaterWindow && !updaterWindow.isDestroyed()) {
    focusWindow(updaterWindow);
  }
}

if (hasSingleInstanceLock) {
  ipcMain.on("window:minimize", (event) => {
    getWindowFromEvent(event).minimize();
  });

  ipcMain.on("window:toggle-maximize", (event) => {
    const window = getWindowFromEvent(event);

    if (window.isMaximized()) {
      window.unmaximize();
    } else {
      window.maximize();
    }
  });

  ipcMain.on("window:close", (event) => {
    getWindowFromEvent(event).close();
  });

  app.on("second-instance", () => {
    focusStartupWindow();
  });

  app.on("before-quit", () => {
    appIsQuitting = true;
    Object.keys(timers).forEach(clearTimer);
    unregisterUpdaterIpcHandlers();
  });

  app.on("activate", () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      focusWindow(mainWindow);
    } else if (startupResolved && !installationStarted) {
      createMainWindow();
    } else if (updaterWindow && !updaterWindow.isDestroyed()) {
      focusWindow(updaterWindow);
    } else if (app.isPackaged) {
      createUpdaterWindow();
    }
  });

  app.on("window-all-closed", () => {
    if (installationStarted || (!startupResolved && process.platform !== "darwin")) {
      return;
    }

    if (process.platform !== "darwin") {
      app.quit();
    }
  });

  app.whenReady().then(() => {
    if (app.isPackaged) {
      startProductionUpdater();
    } else {
      startupResolved = true;
      createMainWindow();
    }
  }).catch((error) => {
    console.error("Unable to initialize UltraConverter:", error);
    app.quit();
  });
} else {
  app.quit();
}