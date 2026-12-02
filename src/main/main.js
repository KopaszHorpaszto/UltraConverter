const path = require("node:path");
const fs = require("node:fs");
const { randomUUID } = require("node:crypto");
const { pathToFileURL } = require("node:url");
const { app, BrowserWindow, dialog, ipcMain, shell } = require("electron");
const {
  convertImage,
  supportedImageFormats,
} = require("./converter/imagesconverterlogic");
const {
  convertVideo,
  createVideoThumbnail,
  supportedVideoFormats,
} = require("./converter/videoconverterlogic");
const {
  convertAudio,
  supportedAudioFormats,
} = require("./converter/audioconverterlogic");
const ffmpegStaticPath = require("ffmpeg-static");

const UPDATE_CHECK_TIMEOUT_MS = Math.max(
  1000,
  Number(process.env.ULTRACONVERTER_UPDATE_TIMEOUT_MS) || 12000,
);
const SOURCE_FORMAT_EXTENSIONS = Object.freeze({
  JPG: ["jpg", "jpeg"],
  PNG: ["png"],
  WEBP: ["webp"],
  AVIF: ["avif"],
  GIF: ["gif"],
  TIFF: ["tif", "tiff"],
  BMP: ["bmp"],
  SVG: ["svg"],
  ICO: ["ico"],
  MP4: ["mp4"],
  MKV: ["mkv"],
  MOV: ["mov"],
  AVI: ["avi"],
  WEBM: ["webm"],
  WMV: ["wmv"],
  FLV: ["flv"],
  MP3: ["mp3"],
  WAV: ["wav"],
  FLAC: ["flac"],
  AAC: ["aac"],
  OGG: ["ogg"],
  M4A: ["m4a"],
  AIFF: ["aif", "aiff"],
  OPUS: ["opus"],
});
const SUPPORTED_IMAGE_FORMATS = new Set(supportedImageFormats);
const SUPPORTED_VIDEO_FORMATS = new Set(supportedVideoFormats);
const SUPPORTED_AUDIO_FORMATS = new Set(supportedAudioFormats);
const APP_ICON_PATH = path.join(__dirname, "..", "assets", "UltraConverter.ico");
const MAIN_WINDOW_PATH = path.join(__dirname, "..", "app", "index.html");
const CONVERSION_WINDOW_PATH = path.join(__dirname, "..", "app", "conversion.html");
const UPDATER_WINDOW_PATH = path.join(__dirname, "..", "renderer", "updater.html");
const UPDATER_PRELOAD_PATH = path.join(__dirname, "updater-preload.js");
const CONVERSION_PRELOAD_PATH = path.join(__dirname, "conversion-preload.js");
const FFMPEG_EXECUTABLE_PATH = app.isPackaged
  ? path.join(process.resourcesPath, "ffmpeg", "ffmpeg.exe")
  : ffmpegStaticPath;
const ADDON_SOURCE_URL = "https://github.com/KopaszHorpaszto/UltraConverter-Add-ons";
const FILE_PICKER_STATE_PATH = path.join(app.getPath("userData"), "file-picker-state.json");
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
const conversionSessions = new Map();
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

function getMainWindowFromEvent(event) {
  const window = getWindowFromEvent(event);

  if (window !== mainWindow) {
    throw new Error("File selection can only be used by the main app window.");
  }

  return window;
}

function getConversionSessionFromEvent(event) {
  const window = getWindowFromEvent(event);
  const session = conversionSessions.get(window.id);

  if (!session || session.window !== window) {
    throw new Error("Conversion actions can only be used by a conversion window.");
  }

  return session;
}

function getLastOpenDirectory() {
  let state;

  try {
    state = JSON.parse(fs.readFileSync(FILE_PICKER_STATE_PATH, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") {
      return app.getPath("documents");
    }

    console.error("Unable to read the saved file-picker location:", error);
    throw new Error("Unable to read the saved file-picker location.", { cause: error });
  }

  if (!state || typeof state.lastDirectory !== "string") {
    const error = new Error("The saved file-picker location is invalid.");
    console.error(error);
    throw error;
  }

  let directoryStats;
  try {
    directoryStats = fs.statSync(state.lastDirectory);
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "ENOTDIR") {
      console.warn("The saved file-picker location is unavailable; using Documents.");
      return app.getPath("documents");
    }

    console.error("Unable to access the saved file-picker location:", error);
    throw new Error("Unable to access the saved file-picker location.", { cause: error });
  }

  if (!directoryStats.isDirectory()) {
    console.warn("The saved file-picker location is not a folder; using Documents.");
    return app.getPath("documents");
  }

  return state.lastDirectory;
}

function saveLastOpenDirectory(directory) {
  try {
    fs.writeFileSync(
      FILE_PICKER_STATE_PATH,
      JSON.stringify({ lastDirectory: directory }),
      "utf8",
    );
  } catch (error) {
    console.error("Unable to save the file-picker location:", error);
    throw new Error("Unable to save the file-picker location.", { cause: error });
  }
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

function resolveConversionOutputPath(selectedPath, targetFormat, sourcePath) {
  const extensions = SOURCE_FORMAT_EXTENSIONS[targetFormat];
  if (!extensions || typeof selectedPath !== "string" || !selectedPath.trim()) {
    throw new Error("Choose a valid output file path.");
  }

  const selectedExtension = path.extname(selectedPath).slice(1).toLowerCase();
  let outputPath = selectedPath;

  if (!selectedExtension) {
    outputPath = `${selectedPath}.${extensions[0]}`;
  } else if (!extensions.includes(selectedExtension)) {
    throw new Error(`The output filename must use a .${extensions[0]} extension.`);
  }

  const normalizedOutputPath = path.resolve(outputPath);
  const normalizedSourcePath = path.resolve(sourcePath);
  const pathsMatch =
    process.platform === "win32"
      ? normalizedOutputPath.toLowerCase() === normalizedSourcePath.toLowerCase()
      : normalizedOutputPath === normalizedSourcePath;

  if (pathsMatch) {
    throw new Error("Choose a different output file so the source is not overwritten.");
  }

  return outputPath;
}

function getTemporaryOutputPath(outputPath) {
  const extension = path.extname(outputPath);
  const baseName = path.basename(outputPath, extension);
  return path.join(
    path.dirname(outputPath),
    `.${baseName}.ultraconverter-${randomUUID()}${extension}`,
  );
}

function sendConversionProgress(session, message) {
  if (!session.window.isDestroyed() && !session.window.webContents.isDestroyed()) {
    session.window.webContents.send("conversion:progress", { message });
  }
}

async function createConversionWindow(
  parentWindow,
  inputPath,
  sourceFormat,
  targetFormat,
  mediaType,
) {
  const window = new BrowserWindow({
    width: 980,
    height: 700,
    minWidth: 820,
    minHeight: 620,
    resizable: true,
    maximizable: false,
    fullscreenable: false,
    show: false,
    frame: false,
    parent: parentWindow,
    modal: true,
    icon: APP_ICON_PATH,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: CONVERSION_PRELOAD_PATH,
    },
  });
  const session = {
    window,
    inputPath,
    sourceFormat,
    targetFormat,
    mediaType,
    outputPath: null,
    isConverting: false,
    cancelRequested: false,
    ffmpegProcess: null,
  };

  conversionSessions.set(window.id, session);
  window.once("ready-to-show", () => {
    if (!window.isDestroyed() && !appIsQuitting) {
      window.show();
    }
  });
  window.webContents.once("did-finish-load", () => {
    if (!window.isDestroyed()) {
      window.webContents.send("conversion:setup", {
        fileName: path.basename(inputPath),
        sourceFormat,
        targetFormat,
        mediaType,
      });
    }
  });
  window.on("close", () => {
    if (session.mediaType !== "image" && session.isConverting) {
      session.cancelRequested = true;
      session.ffmpegProcess?.kill();
    }
  });
  window.once("closed", () => {
    conversionSessions.delete(window.id);
  });

  try {
    await window.loadFile(CONVERSION_WINDOW_PATH);
  } catch (error) {
    console.error("Unable to load the conversion window:", error);
    if (!window.isDestroyed()) {
      window.destroy();
    }
    throw new Error("Unable to open the conversion window.", { cause: error });
  }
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
    resizable: false,
    maximizable: false,
    fullscreenable: false,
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
        autoUpdater.quitAndInstall(true, true);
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

  ipcMain.on("window:close", (event) => {
    getWindowFromEvent(event).close();
  });

  ipcMain.handle("addons:open-source", async (event) => {
    getMainWindowFromEvent(event);
    await shell.openExternal(ADDON_SOURCE_URL);
  });

  ipcMain.handle("conversion:start", async (event) => {
    const session = getConversionSessionFromEvent(event);
    if (session.isConverting) {
      throw new Error("This conversion is already in progress.");
    }

    session.isConverting = true;
    session.cancelRequested = false;
    let temporaryOutputPath = null;
    try {
      const extensions = SOURCE_FORMAT_EXTENSIONS[session.targetFormat];
      const baseName = path.basename(session.inputPath, path.extname(session.inputPath));
      const defaultPath = path.join(
        path.dirname(session.inputPath),
        `${baseName}-converted.${extensions[0]}`,
      );
      const saveResult = await dialog.showSaveDialog(session.window, {
        title: `Save converted ${session.targetFormat} ${session.mediaType}`,
        buttonLabel: "Save converted file",
        defaultPath,
        filters: [{ name: `${session.targetFormat} ${session.mediaType}`, extensions }],
      });

      if (saveResult.canceled) {
        return { status: "cancelled", reason: "save-dialog" };
      }
      if (!saveResult.filePath) {
        throw new Error("The save dialog returned no output file path.");
      }

      const outputPath = resolveConversionOutputPath(
        saveResult.filePath,
        session.targetFormat,
        session.inputPath,
      );
      let previewData;

      if (session.mediaType === "image") {
        const inputData = await fs.promises.readFile(session.inputPath);
        const outputData = await convertImage(
          inputData,
          session.sourceFormat,
          session.targetFormat,
        );
        previewData =
          session.targetFormat === "PNG"
            ? outputData
            : await convertImage(outputData, session.targetFormat, "PNG");

        await fs.promises.writeFile(outputPath, outputData);
      } else {
        temporaryOutputPath = getTemporaryOutputPath(outputPath);
        sendConversionProgress(
          session,
          session.mediaType === "video"
            ? "Converting video and audio streams…"
            : "Converting audio…",
        );
        const onProcess = (childProcess) => {
          session.ffmpegProcess = childProcess;
          if (childProcess && session.cancelRequested) {
            childProcess.kill();
          }
        };

        const convertMedia = session.mediaType === "video" ? convertVideo : convertAudio;
        await convertMedia(
          session.inputPath,
          temporaryOutputPath,
          session.targetFormat,
          { ffmpegPath: FFMPEG_EXECUTABLE_PATH, onProcess },
        );
        if (session.cancelRequested) {
          return { status: "cancelled" };
        }

        if (session.mediaType === "video") {
          sendConversionProgress(session, "Preparing the video preview…");
          previewData = await createVideoThumbnail(temporaryOutputPath, {
            ffmpegPath: FFMPEG_EXECUTABLE_PATH,
            onProcess,
          });
          if (session.cancelRequested) {
            return { status: "cancelled" };
          }
        }

        await fs.promises.rename(temporaryOutputPath, outputPath);
        temporaryOutputPath = null;
      }

      session.outputPath = outputPath;

      const result = {
        status: "completed",
        mediaType: session.mediaType,
        fileName: path.basename(outputPath),
        outputPath,
      };
      if (session.mediaType === "audio") {
        result.audioUrl = pathToFileURL(outputPath).href;
      } else {
        result.previewDataUrl = `data:image/png;base64,${previewData.toString("base64")}`;
      }
      return result;
    } catch (error) {
      if (session.cancelRequested) {
        return { status: "cancelled" };
      }
      throw error;
    } finally {
      session.ffmpegProcess = null;
      if (temporaryOutputPath) {
        await fs.promises.rm(temporaryOutputPath, { force: true });
      }
      session.cancelRequested = false;
      session.isConverting = false;
    }
  });

  ipcMain.handle("conversion:cancel", (event) => {
    const session = getConversionSessionFromEvent(event);
    if (!session.isConverting || session.mediaType === "image") {
      return { status: "not-running" };
    }

    session.cancelRequested = true;
    session.ffmpegProcess?.kill();
    return { status: "cancelling" };
  });

  ipcMain.handle("conversion:open-output", async (event) => {
    const session = getConversionSessionFromEvent(event);
    if (!session.outputPath) {
      throw new Error("Convert a file before opening the output.");
    }

    const error = await shell.openPath(session.outputPath);
    if (error) {
      throw new Error(`Unable to open the output file: ${error}`);
    }
  });

  ipcMain.handle("conversion:show-output", (event) => {
    const session = getConversionSessionFromEvent(event);
    if (!session.outputPath) {
      throw new Error("Convert a file before showing its output location.");
    }

    shell.showItemInFolder(session.outputPath);
  });

  ipcMain.handle(
    "file-picker:choose-source",
    async (event, format, targetFormat) => {
      const window = getMainWindowFromEvent(event);
      const isImageConversion =
        SUPPORTED_IMAGE_FORMATS.has(format) &&
        SUPPORTED_IMAGE_FORMATS.has(targetFormat);
      const isVideoConversion =
        SUPPORTED_VIDEO_FORMATS.has(format) &&
        SUPPORTED_VIDEO_FORMATS.has(targetFormat);
      const isAudioConversion =
        SUPPORTED_AUDIO_FORMATS.has(format) &&
        SUPPORTED_AUDIO_FORMATS.has(targetFormat);

      if (!isImageConversion && !isVideoConversion && !isAudioConversion) {
        throw new Error("Choose supported source and target formats from the same category.");
      }
      const mediaType = isImageConversion
        ? "image"
        : isVideoConversion
          ? "video"
          : "audio";

      const extensions = SOURCE_FORMAT_EXTENSIONS[format];
      const result = await dialog.showOpenDialog(window, {
        title: `Choose ${format} file`,
        defaultPath: getLastOpenDirectory(),
        properties: ["openFile"],
        filters: [{ name: `${format} files`, extensions }],
      });

      if (result.canceled) {
        return { status: "cancelled" };
      }

      const selectedFile = result.filePaths[0];
      if (!selectedFile) {
        throw new Error("The file picker returned no selected file.");
      }

      saveLastOpenDirectory(path.dirname(selectedFile));
      await createConversionWindow(
        window,
        selectedFile,
        format,
        targetFormat,
        mediaType,
      );
      return { status: "opened" };
    },
  );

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