"use strict";

const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("windowControls", {
  minimize: () => ipcRenderer.send("window:minimize"),
  close: () => ipcRenderer.send("window:close"),
});

contextBridge.exposeInMainWorld("conversionWindow", {
  onSetup: (callback) => {
    if (typeof callback !== "function") {
      throw new TypeError("A setup callback is required.");
    }

    const listener = (_event, setup) => callback(setup);
    ipcRenderer.on("conversion:setup", listener);
    return () => ipcRenderer.removeListener("conversion:setup", listener);
  },
  onProgress: (callback) => {
    if (typeof callback !== "function") {
      throw new TypeError("A progress callback is required.");
    }

    const listener = (_event, progress) => callback(progress);
    ipcRenderer.on("conversion:progress", listener);
    return () => ipcRenderer.removeListener("conversion:progress", listener);
  },
  start: () => ipcRenderer.invoke("conversion:start"),
  cancel: () => ipcRenderer.invoke("conversion:cancel"),
  openOutput: () => ipcRenderer.invoke("conversion:open-output"),
  showOutput: () => ipcRenderer.invoke("conversion:show-output"),
});
