const elements = {
  title: document.getElementById("status-title"),
  description: document.getElementById("status-description"),
  indicator: document.getElementById("status-indicator"),
  installedVersion: document.getElementById("installed-version"),
  latestVersion: document.getElementById("latest-version"),
  progressSection: document.getElementById("progress-section"),
  progressFill: document.getElementById("progress-fill"),
  progressPercent: document.getElementById("progress-percent"),
  progressSize: document.getElementById("progress-size"),
  errorMessage: document.getElementById("error-message"),
  retryButton: document.getElementById("retry-button"),
  continueButton: document.getElementById("continue-button"),
  installButton: document.getElementById("install-button"),
};

let latestState = null;
let unsubscribeFromState = null;
let installRequested = false;

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return "";
  }
  if (bytes < 1024) {
    return `${Math.round(bytes)} B`;
  }

  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${value.toFixed(1)} ${units[unitIndex]}`;
}

function updateProgress(progress) {
  if (!progress) {
    elements.progressFill.style.width = "0%";
    elements.progressPercent.textContent = "Waiting for download progress...";
    elements.progressSize.textContent = "";
    return;
  }

  const percent = Number.isFinite(progress.percent) ? progress.percent : null;
  if (percent === null) {
    elements.progressFill.style.width = "0%";
    elements.progressPercent.textContent = "Receiving download progress...";
  } else {
    elements.progressFill.style.width = `${Math.max(0, Math.min(percent, 100))}%`;
    elements.progressPercent.textContent = `${percent.toFixed(1)}%`;
  }

  const transferred = formatBytes(progress.transferred);
  const total = formatBytes(progress.total);
  elements.progressSize.textContent =
    transferred && total ? `${transferred} / ${total}` : transferred;
}

function render(state) {
  if (!state || typeof state !== "object") {
    return;
  }

  if (Number.isFinite(state.revision) && latestState && state.revision < latestState.revision) {
    return;
  }
  if (state.phase === "downloaded" && state.errorMessage) {
    installRequested = false;
  }
  latestState = state;
  elements.title.textContent = state.title || "UltraConverter";
  elements.description.textContent = state.description || "";
  elements.installedVersion.textContent = state.installedVersion || "—";
  elements.latestVersion.textContent = state.latestVersion || "Checking...";
  elements.indicator.dataset.state =
    state.phase === "error" ? "error" :
      state.phase === "downloaded" || state.phase === "up-to-date" ? "ready" : "working";
  elements.progressSection.hidden = state.phase !== "downloading";
  elements.errorMessage.hidden = !state.errorMessage;
  elements.errorMessage.textContent = state.errorMessage || "";
  elements.retryButton.hidden = !state.canRetry;
  elements.continueButton.hidden = !state.canContinue;
  elements.installButton.hidden = !state.canInstall;
  elements.installButton.disabled = installRequested || state.phase !== "downloaded";

  if (state.phase === "downloading") {
    updateProgress(state.progress);
  } else {
    updateProgress(null);
  }
}

elements.retryButton.addEventListener("click", () => {
  if (latestState && latestState.canRetry) {
    window.updater.retry();
  }
});

elements.continueButton.addEventListener("click", () => {
  if (latestState && latestState.canContinue) {
    window.updater.continueToApp();
  }
});

elements.installButton.addEventListener("click", async () => {
  if (!latestState || !latestState.canInstall || installRequested) {
    return;
  }

  installRequested = true;
  elements.installButton.disabled = true;
  try {
    const accepted = await window.updater.install();
    if (!accepted) {
      installRequested = false;
      render(latestState);
    }
  } catch (error) {
    installRequested = false;
    render(latestState);
    elements.errorMessage.textContent =
      error && error.message ? error.message : "Unable to start the update installation.";
    elements.errorMessage.hidden = false;
  }
});

unsubscribeFromState = window.updater.onState(render);
window.updater.getState()
  .then(render)
  .catch((error) => {
    elements.title.textContent = "Update check unavailable";
    elements.description.textContent = "The updater could not load its current status.";
    elements.errorMessage.textContent =
      error && error.message ? error.message : "Unable to retrieve update status.";
    elements.errorMessage.hidden = false;
  });

window.addEventListener("unload", () => {
  if (unsubscribeFromState) {
    unsubscribeFromState();
    unsubscribeFromState = null;
  }
});