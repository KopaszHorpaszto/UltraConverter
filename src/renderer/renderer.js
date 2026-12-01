const windowControls = document.querySelector(".window-controls");
const homeTab = document.querySelector("#home-tab");
const convertersButton = document.querySelector("#converters-button");
const converterMenuWrap = document.querySelector(".converter-menu-wrap");
const converterMenu = document.querySelector("#converter-menu");
const convertersWindow = document.querySelector("#converters-window");
const converterCategoryFormats = {
  images: ["JPG", "PNG", "WEBP", "AVIF", "GIF", "TIFF", "BMP", "SVG", "ICO"],
  video: ["MP4", "MKV", "MOV", "AVI", "WEBM", "WMV", "FLV"],
  audio: ["MP3", "WAV", "FLAC", "AAC", "OGG", "M4A", "AIFF", "OPUS"],
  "documents-office": ["PDF", "DOCX", "DOC", "ODT", "RTF", "TXT", "MD"],
};
const browserCategoryButtons = [...document.querySelectorAll("[data-browser-category]")];
const converterCategoryMessage = document.querySelector("#converter-category-message");
const converterSupportNote = document.querySelector("#converter-support-note");
const converterFormatOptions = document.querySelector("#converter-format-options");
const sourceSlot = document.querySelector("#source-slot");
const targetSlot = document.querySelector("#target-slot");
const chooseSourceFileButton = document.querySelector("#choose-source-file");
const filePickerStatus = document.querySelector("#file-picker-status");
const converterDropTargets = [
  { element: sourceSlot, slot: "source" },
  { element: targetSlot, slot: "target" },
];
let activeFormatMenu = null;
let activeFormatCategoryButton = null;
let selectedConverterCategory = null;
const supportedImageFormats = new Set(converterCategoryFormats.images);
const supportedVideoFormats = new Set(converterCategoryFormats.video);
const selectedConversionFormats = {
  source: null,
  target: null,
};
const mainTitle = document.querySelector("#main-title");
const mainTitleWrap = document.querySelector(".main-title-wrap");
const mainTitleMenu = document.querySelector("#main-title-menu");
const settingsWindow = document.querySelector("#settings-window");
const exitWindow = document.querySelector("#exit-window");

function setConverterMenuOpen(isOpen) {
  if (!isOpen) {
    closeFormatMenu();
  }

  convertersButton.setAttribute("aria-expanded", String(isOpen));
  converterMenu.hidden = !isOpen;
}

function renderConversionSlot(slot, side) {
  const format = selectedConversionFormats[side];
  const placeholder = slot.querySelector(".conversion-slot-placeholder");
  const existingValue = slot.querySelector(".conversion-slot-value");

  if (existingValue) {
    existingValue.remove();
  }

  slot.dataset.filled = String(Boolean(format));
  placeholder.hidden = Boolean(format);

  if (!format) {
    return;
  }

  const value = document.createElement("div");
  value.className = "conversion-slot-value";

  const label = document.createElement("span");
  label.textContent = format;

  const removeButton = document.createElement("button");
  removeButton.className = "conversion-slot-remove";
  removeButton.type = "button";
  removeButton.dataset.removeSlot = side;
  removeButton.setAttribute("aria-label", `Remove ${format} from ${side} slot`);
  removeButton.textContent = "×";

  value.append(label, removeButton);
  slot.append(value);
}

function renderConversionSlots() {
  renderConversionSlot(sourceSlot, "source");
  renderConversionSlot(targetSlot, "target");
  chooseSourceFileButton.disabled = !canStartConversion();
  converterSupportNote.hidden =
    !selectedConverterCategory ||
    selectedConverterCategory === "images" ||
    selectedConverterCategory === "video";
  filePickerStatus.hidden = true;
}

function canStartConversion() {
  const sourceFormat = selectedConversionFormats.source;
  const targetFormat = selectedConversionFormats.target;
  return (
    selectedConverterCategory === "images" &&
    supportedImageFormats.has(sourceFormat) &&
    supportedImageFormats.has(targetFormat)
  ) || (
    selectedConverterCategory === "video" &&
    supportedVideoFormats.has(sourceFormat) &&
    supportedVideoFormats.has(targetFormat)
  );
}

function placeFormatInSlot(format, category, requestedSlot) {
  const supportedFormats = converterCategoryFormats[category] || [];

  if (category !== selectedConverterCategory || !supportedFormats.includes(format)) {
    return false;
  }

  let slot = requestedSlot;
  if (slot === "next") {
    slot = selectedConversionFormats.source ? "target" : "source";
    if (selectedConversionFormats.source && selectedConversionFormats.target) {
      return false;
    }
  }

  selectedConversionFormats[slot] = format;
  renderConversionSlots();
  return true;
}

function renderConverterCategory(category, initialFormat = null) {
  selectedConverterCategory = category;
  const supportedFormats = converterCategoryFormats[category] || [];

  for (const button of browserCategoryButtons) {
    button.setAttribute("aria-pressed", String(button.dataset.browserCategory === category));
  }

  selectedConversionFormats.source =
    supportedFormats.includes(initialFormat) ? initialFormat : null;
  selectedConversionFormats.target = null;
  renderConversionSlots();
  converterFormatOptions.replaceChildren();

  if (!category) {
    converterCategoryMessage.textContent =
      "Select a category on the left to show supported options.";
    converterCategoryMessage.hidden = false;
    converterFormatOptions.hidden = true;
    return;
  }

  if (supportedFormats.length === 0) {
    converterCategoryMessage.textContent = "No supported formats inside this category.";
    converterCategoryMessage.hidden = false;
    converterFormatOptions.hidden = true;
    return;
  }

  converterCategoryMessage.hidden = true;
  converterFormatOptions.hidden = false;

  for (const format of supportedFormats) {
    const option = document.createElement("button");
    option.className = "converter-format-option";
    option.type = "button";
    option.draggable = true;
    option.dataset.format = format;
    option.dataset.formatCategory = category;
    option.textContent = format;
    option.title = "Drag into a conversion slot or select to add";

    option.addEventListener("click", () => {
      placeFormatInSlot(format, category, "next");
    });
    option.addEventListener("dragstart", (event) => {
      event.dataTransfer.setData("application/x-ultraconverter-format", format);
      event.dataTransfer.setData("application/x-ultraconverter-category", category);
      event.dataTransfer.effectAllowed = "copy";
      option.classList.add("is-dragging");
    });
    option.addEventListener("dragend", () => {
      option.classList.remove("is-dragging");
      for (const { element } of converterDropTargets) {
        element.classList.remove("is-drop-target");
      }
    });

    converterFormatOptions.append(option);
  }
}

function openConvertersWindow(category = null, initialFormat = null) {
  renderConverterCategory(category, initialFormat);
  if (!convertersWindow.open) {
    convertersWindow.showModal();
  }
}

function positionActiveFormatMenu() {
  if (!activeFormatMenu || activeFormatMenu.hidden || !activeFormatCategoryButton) {
    return;
  }

  const categoryBounds = activeFormatCategoryButton.getBoundingClientRect();
  const menuBounds = converterMenu.getBoundingClientRect();
  const submenuWidth = activeFormatMenu.offsetWidth;
  const submenuHeight = activeFormatMenu.offsetHeight;
  const edgePadding = 8;
  let left = menuBounds.right + 6;
  let top = categoryBounds.top;

  if (left + submenuWidth > window.innerWidth - edgePadding) {
    left = Math.max(edgePadding, menuBounds.left - submenuWidth - 6);
  }
  if (top + submenuHeight > window.innerHeight - edgePadding) {
    top = window.innerHeight - submenuHeight - edgePadding;
  }

  activeFormatMenu.style.left = `${left}px`;
  activeFormatMenu.style.top = `${Math.max(edgePadding, top)}px`;
}

function closeFormatMenu(restoreFocus = false) {
  if (!activeFormatMenu) {
    return;
  }

  activeFormatMenu.hidden = true;
  activeFormatMenu = null;

  if (activeFormatCategoryButton) {
    activeFormatCategoryButton.setAttribute("aria-expanded", "false");
    if (restoreFocus) {
      activeFormatCategoryButton.focus();
    }
    activeFormatCategoryButton = null;
  }
}

function openFormatMenu(categoryButton) {
  const menuId = categoryButton.dataset.formatMenu;
  const menu = document.getElementById(menuId);

  if (!menu) {
    return;
  }

  if (activeFormatCategoryButton === categoryButton) {
    closeFormatMenu(true);
    return;
  }

  closeFormatMenu();
  activeFormatMenu = menu;
  activeFormatCategoryButton = categoryButton;
  categoryButton.setAttribute("aria-expanded", "true");
  menu.hidden = false;
  positionActiveFormatMenu();
  menu.querySelector('[role="menuitem"]').focus();
}

function moveMenuFocus(event, menu) {
  const items = [...menu.querySelectorAll('[role="menuitem"]')];
  const activeIndex = items.indexOf(document.activeElement);
  let nextIndex;

  if (event.key === "ArrowDown") {
    nextIndex = (activeIndex + 1) % items.length;
  } else if (event.key === "ArrowUp") {
    nextIndex = (activeIndex - 1 + items.length) % items.length;
  } else if (event.key === "Home") {
    nextIndex = 0;
  } else if (event.key === "End") {
    nextIndex = items.length - 1;
  } else {
    return false;
  }

  event.preventDefault();
  items[nextIndex].focus();
  return true;
}

function setMainTitleMenuOpen(isOpen) {
  mainTitle.setAttribute("aria-expanded", String(isOpen));
  mainTitleMenu.hidden = !isOpen;
}

windowControls.addEventListener("click", (event) => {
  const button = event.target.closest("[data-window-action]");

  if (!button) {
    return;
  }

  const action = button.dataset.windowAction;
  window.windowControls[action]();
});

mainTitle.addEventListener("click", () => {
  setMainTitleMenuOpen(mainTitle.getAttribute("aria-expanded") !== "true");
});

convertersButton.addEventListener("click", () => {
  setConverterMenuOpen(convertersButton.getAttribute("aria-expanded") !== "true");
});

convertersButton.addEventListener("keydown", (event) => {
  if (event.key === "ArrowDown") {
    event.preventDefault();
    setConverterMenuOpen(true);
    converterMenu.querySelector('[role="menuitem"]').focus();
  }
});

converterMenu.addEventListener("click", (event) => {
  const categoryButton = event.target.closest("[data-converter-category]");

  if (!categoryButton) {
    return;
  }

  if (categoryButton.dataset.formatMenu) {
    openFormatMenu(categoryButton);
  } else if (categoryButton.dataset.converterCategory === "other") {
    setConverterMenuOpen(false);
    openConvertersWindow();
  } else {
    setConverterMenuOpen(false);
    convertersButton.focus();
  }
});

for (const button of browserCategoryButtons) {
  button.addEventListener("click", () => {
    renderConverterCategory(button.dataset.browserCategory);
  });
}

converterMenu.addEventListener("keydown", (event) => {
  if (event.key === "ArrowRight") {
    const categoryButton = document.activeElement.closest("[data-format-menu]");
    if (categoryButton) {
      event.preventDefault();
      openFormatMenu(categoryButton);
    }
    return;
  }

  if (event.key === "Escape") {
    event.preventDefault();
    setConverterMenuOpen(false);
    convertersButton.focus();
    return;
  }

  moveMenuFocus(event, converterMenu);
});

for (const menu of document.querySelectorAll(".converter-format-menu")) {
  menu.addEventListener("click", (event) => {
    const formatButton = event.target.closest("[data-format]");
    const category = activeFormatCategoryButton
      ? activeFormatCategoryButton.dataset.converterCategory
      : null;

    if (!formatButton || !category) {
      return;
    }

    setConverterMenuOpen(false);
    openConvertersWindow(category, formatButton.dataset.format);
  });

  menu.addEventListener("keydown", (event) => {
    if (event.key === "Escape" || event.key === "ArrowLeft") {
      event.preventDefault();
      closeFormatMenu(true);
      return;
    }

    moveMenuFocus(event, menu);
  });
}

for (const { element, slot } of converterDropTargets) {
  element.addEventListener("dragover", (event) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    element.classList.add("is-drop-target");
  });

  element.addEventListener("dragleave", (event) => {
    if (!element.contains(event.relatedTarget)) {
      element.classList.remove("is-drop-target");
    }
  });

  element.addEventListener("drop", (event) => {
    event.preventDefault();
    element.classList.remove("is-drop-target");
    const format = event.dataTransfer.getData("application/x-ultraconverter-format");
    const category = event.dataTransfer.getData("application/x-ultraconverter-category");
    placeFormatInSlot(format, category, slot);
  });
}

convertersWindow.addEventListener("click", (event) => {
  const removeButton = event.target.closest("[data-remove-slot]");

  if (!removeButton) {
    return;
  }

  selectedConversionFormats[removeButton.dataset.removeSlot] = null;
  renderConversionSlots();
});

chooseSourceFileButton.addEventListener("click", async () => {
  const sourceFormat = selectedConversionFormats.source;
  const targetFormat = selectedConversionFormats.target;

  if (!canStartConversion()) {
    filePickerStatus.textContent = "Choose supported source and target formats first.";
    filePickerStatus.hidden = false;
    return;
  }

  filePickerStatus.hidden = true;
  chooseSourceFileButton.disabled = true;

  try {
    await window.filePicker.chooseSourceFile(sourceFormat, targetFormat);
  } catch (error) {
    console.error("Unable to open the source-file picker:", error);
    filePickerStatus.textContent =
      error instanceof Error ? error.message : "Unable to open the file picker.";
    filePickerStatus.hidden = false;
  } finally {
    chooseSourceFileButton.disabled = !canStartConversion();
  }
});

converterMenu.addEventListener("scroll", positionActiveFormatMenu);
window.addEventListener("resize", positionActiveFormatMenu);

mainTitleMenu.addEventListener("click", (event) => {
  const actionButton = event.target.closest("[data-main-menu-action]");

  if (!actionButton) {
    return;
  }

  setMainTitleMenuOpen(false);

  if (actionButton.dataset.mainMenuAction === "settings") {
    settingsWindow.showModal();
  } else if (actionButton.dataset.mainMenuAction === "exit") {
    exitWindow.showModal();
  }
});

document.addEventListener("click", (event) => {
  if (!mainTitleWrap.contains(event.target)) {
    setMainTitleMenuOpen(false);
  }

  if (!converterMenuWrap.contains(event.target)) {
    setConverterMenuOpen(false);
  }
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && mainTitle.getAttribute("aria-expanded") === "true") {
    setMainTitleMenuOpen(false);
    mainTitle.focus();
  }
});

document.querySelectorAll("[data-close-dialog]").forEach((button) => {
  button.addEventListener("click", () => {
    document.getElementById(button.dataset.closeDialog).close();
  });
});

document.querySelector("[data-cancel-exit]").addEventListener("click", () => {
  exitWindow.close();
});

document.querySelector("[data-confirm-exit]").addEventListener("click", () => {
  window.windowControls.close();
});

homeTab.addEventListener("click", () => setConverterMenuOpen(false));