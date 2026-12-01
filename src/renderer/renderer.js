const windowControls = document.querySelector(".window-controls");
const pageTabs = [...document.querySelectorAll('[role="tab"]')];
const pageTabList = document.querySelector('[role="tablist"]');
const mainTitle = document.querySelector("#main-title");
const mainTitleWrap = document.querySelector(".main-title-wrap");
const mainTitleMenu = document.querySelector("#main-title-menu");
const settingsWindow = document.querySelector("#settings-window");
const exitWindow = document.querySelector("#exit-window");

function setMainTitleMenuOpen(isOpen) {
  mainTitle.setAttribute("aria-expanded", String(isOpen));
  mainTitleMenu.hidden = !isOpen;
}

function activateTab(tab, moveFocus = false) {
  for (const pageTab of pageTabs) {
    const isSelected = pageTab === tab;
    const page = document.getElementById(pageTab.getAttribute("aria-controls"));

    pageTab.setAttribute("aria-selected", String(isSelected));
    pageTab.tabIndex = isSelected ? 0 : -1;
    page.hidden = !isSelected;
  }

  if (moveFocus) {
    tab.focus();
  }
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
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && mainTitle.getAttribute("aria-expanded") === "true") {
    setMainTitleMenuOpen(false);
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

for (const tab of pageTabs) {
  tab.addEventListener("click", () => activateTab(tab));
}

pageTabList.addEventListener("keydown", (event) => {
  const activeTab = pageTabs.find((tab) => tab.getAttribute("aria-selected") === "true");
  const activeIndex = pageTabs.indexOf(activeTab);
  let nextIndex;

  if (event.key === "ArrowRight") {
    nextIndex = (activeIndex + 1) % pageTabs.length;
  } else if (event.key === "ArrowLeft") {
    nextIndex = (activeIndex - 1 + pageTabs.length) % pageTabs.length;
  } else if (event.key === "Home") {
    nextIndex = 0;
  } else if (event.key === "End") {
    nextIndex = pageTabs.length - 1;
  } else {
    return;
  }

  event.preventDefault();
  activateTab(pageTabs[nextIndex], true);
});