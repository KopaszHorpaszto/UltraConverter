const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("windowControls", {
  minimize: () => ipcRenderer.send("window:minimize"),
  close: () => ipcRenderer.send("window:close"),
});

contextBridge.exposeInMainWorld("filePicker", {
  chooseSourceFile: (format, targetFormat) =>
    ipcRenderer.invoke("file-picker:choose-source", format, targetFormat),
});

contextBridge.exposeInMainWorld("externalLinks", {
  openAddonSource: () => ipcRenderer.invoke("addons:open-source"),
});
