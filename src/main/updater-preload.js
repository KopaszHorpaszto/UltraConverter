const { contextBridge, ipcRenderer } = require("electron");

const stateListeners = new Set();
let listening = false;

function forwardState(_event, state) {
  for (const listener of stateListeners) {
    listener(state);
  }
}

function addStateListener(listener) {
  stateListeners.add(listener);

  if (!listening) {
    ipcRenderer.on("updater:state", forwardState);
    listening = true;
  }

  return () => {
    stateListeners.delete(listener);

    if (stateListeners.size === 0 && listening) {
      ipcRenderer.removeListener("updater:state", forwardState);
      listening = false;
    }
  };
}

contextBridge.exposeInMainWorld("updater", {
  getState: () => ipcRenderer.invoke("updater:get-state"),
  onState: (listener) => {
    if (typeof listener !== "function") {
      throw new TypeError("The updater state listener must be a function.");
    }

    return addStateListener(listener);
  },
  install: () => ipcRenderer.invoke("updater:install"),
  continueToApp: () => ipcRenderer.send("updater:continue"),
  retry: () => ipcRenderer.send("updater:retry"),
});
