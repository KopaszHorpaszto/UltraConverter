const statusMessage = document.querySelector("#conversion-status");
const conversionTitle = document.querySelector("#conversion-window-title");
const conversionEyebrow = document.querySelector("#conversion-eyebrow");
const conversionPipeline = document.querySelector("#conversion-pipeline");
const sourceFileName = document.querySelector("#source-file-name");
const sourceFileCaption = document.querySelector("#source-file-caption");
const sourceFormat = document.querySelector("#source-format");
const targetFormat = document.querySelector("#target-format");
const sourceStepCaption = document.querySelector("#source-step-caption");
const targetStepCaption = document.querySelector("#target-step-caption");
const startButton = document.querySelector("#start-conversion");
const cancelButton = document.querySelector("#cancel-conversion");
const resultPlaceholder = document.querySelector("#result-placeholder");
const resultPlaceholderText = document.querySelector("#result-placeholder-text");
const resultPreview = document.querySelector("#result-preview");
const resultAudio = document.querySelector("#result-audio");
const resultFileName = document.querySelector("#result-file-name");
const resultOutputPath = document.querySelector("#result-output-path");
const resultFileActions = document.querySelector("#result-file-actions");
let mediaType = "image";

function setStatus(message, kind = "") {
  statusMessage.textContent = message;
  statusMessage.classList.toggle("is-error", kind === "error");
  statusMessage.classList.toggle("is-success", kind === "success");
}

function renderSetup(setup) {
  if (
    !setup ||
    typeof setup.fileName !== "string" ||
    typeof setup.sourceFormat !== "string" ||
    typeof setup.targetFormat !== "string" ||
    !["image", "video", "audio"].includes(setup.mediaType)
  ) {
    setStatus("The conversion details could not be loaded.", "error");
    return;
  }

  mediaType = setup.mediaType;
  const isVideo = mediaType === "video";
  const mediaLabel = mediaType;
  document.title = `${mediaLabel[0].toUpperCase()}${mediaLabel.slice(1)} Conversion - UltraConverter`;
  conversionTitle.textContent = `${mediaLabel[0].toUpperCase()}${mediaLabel.slice(1)} conversion`;
  conversionEyebrow.textContent = `${mediaLabel.toUpperCase()} CONVERTER`;
  conversionPipeline.setAttribute("aria-label", `${mediaLabel} conversion steps`);
  sourceFileCaption.textContent = `Selected ${mediaLabel}`;
  sourceStepCaption.textContent = isVideo ? "Demux / decode" : "Decode";
  targetStepCaption.textContent = isVideo ? "Mux / encode" : "Encode";
  resultPlaceholderText.textContent = `Your converted ${mediaLabel} will appear here.`;
  resultPreview.alt = isVideo ? "Converted video thumbnail" : "Converted image preview";
  sourceFileName.textContent = setup.fileName;
  sourceFileName.title = setup.fileName;
  sourceFormat.textContent = setup.sourceFormat;
  targetFormat.textContent = setup.targetFormat;
  setStatus(`Choose Start to pick where the converted ${mediaLabel} will be saved.`);
  startButton.disabled = false;
}

function renderResult(result) {
  const isAudio = mediaType === "audio";
  resultPreview.hidden = isAudio;
  resultAudio.hidden = !isAudio;
  if (isAudio) {
    resultAudio.src = result.audioUrl;
    resultAudio.load();
  } else {
    resultAudio.pause();
    resultAudio.removeAttribute("src");
    resultAudio.load();
    resultPreview.src = result.previewDataUrl;
  }
  resultPlaceholder.hidden = true;
  resultFileName.textContent = result.fileName;
  resultFileName.title = result.fileName;
  resultFileName.hidden = false;
  resultOutputPath.textContent = result.outputPath;
  resultOutputPath.title = result.outputPath;
  resultOutputPath.hidden = false;
  resultFileActions.hidden = false;
  setStatus("Conversion completed successfully.", "success");
  startButton.textContent = "Convert again";
  cancelButton.hidden = true;
}

async function runConversion() {
  startButton.disabled = true;
  cancelButton.hidden = true;
  resultAudio.pause();
  setStatus("Choose an output location in the Save As dialog.");

  try {
    const result = await window.conversionWindow.start();
    if (result.status === "cancelled") {
      setStatus(
        result.reason === "save-dialog"
          ? "Save cancelled. Choose Start when you are ready to convert."
          : "Conversion cancelled.",
      );
      return;
    }

    if (
      result.status !== "completed" ||
      typeof result.fileName !== "string" ||
      typeof result.outputPath !== "string" ||
      (mediaType === "audio"
        ? typeof result.audioUrl !== "string"
        : typeof result.previewDataUrl !== "string")
    ) {
      throw new Error("The conversion did not return a valid result.");
    }

    renderResult(result);
  } catch (error) {
    console.error(`${mediaType} conversion failed:`, error);
    setStatus(
      error instanceof Error ? error.message : `The ${mediaType} conversion failed.`,
      "error",
    );
  } finally {
    startButton.disabled = false;
    cancelButton.hidden = true;
  }
}

async function cancelConversion() {
  cancelButton.disabled = true;
  setStatus("Cancelling conversion…");

  try {
    const result = await window.conversionWindow.cancel();
    if (result.status === "not-running") {
      setStatus(`No ${mediaType} conversion is currently running.`, "error");
    }
  } catch (error) {
    console.error(`Unable to cancel the ${mediaType} conversion:`, error);
    setStatus(
      error instanceof Error ? error.message : `Unable to cancel the ${mediaType} conversion.`,
      "error",
    );
    cancelButton.disabled = false;
  }
}

async function runOutputAction(action, failureMessage) {
  try {
    await action();
  } catch (error) {
    console.error(failureMessage, error);
    setStatus(error instanceof Error ? error.message : failureMessage, "error");
  }
}

const unsubscribeSetup = window.conversionWindow.onSetup(renderSetup);
const unsubscribeProgress = window.conversionWindow.onProgress((progress) => {
  if (typeof progress?.message === "string") {
    setStatus(progress.message);
    cancelButton.hidden = mediaType === "image";
    cancelButton.disabled = false;
  }
});
window.addEventListener(
  "unload",
  () => {
    unsubscribeSetup();
    unsubscribeProgress();
  },
  { once: true },
);

startButton.addEventListener("click", runConversion);
cancelButton.addEventListener("click", cancelConversion);
document.querySelector("#open-output-file").addEventListener("click", () => {
  runOutputAction(
    () => window.conversionWindow.openOutput(),
    "Unable to open the converted file.",
  );
});
document.querySelector("#show-output-file").addEventListener("click", () => {
  runOutputAction(
    () => window.conversionWindow.showOutput(),
    "Unable to show the converted file location.",
  );
});
document.querySelector("#minimize-conversion-window").addEventListener("click", () => {
  window.windowControls.minimize();
});
document.querySelector("#close-conversion-window").addEventListener("click", () => {
  window.windowControls.close();
});
