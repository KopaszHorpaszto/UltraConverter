import { addonPacks } from "../addons/addon-registry.js";

const converterPacks = addonPacks.map((pack) => pack.name);
const converterPackFormats = addonPacks.map((pack) => pack.formats);
const recommendedPackOrder = [0, 5, 2, 1, 3, 4, 6, 7];
const converterPacksContainer = document.querySelector("#converter-packs");
const packCarousel = document.querySelector(".pack-carousel");
const packCarouselArrows = [...document.querySelectorAll("[data-pack-direction]")];
const toggleAllPacksButton = document.querySelector("#toggle-all-packs");
const showAllPacksLabel = document.querySelector("#show-all-packs-label");
const packDetailsWindow = document.querySelector("#pack-details-window");
const packDetailsTitle = document.querySelector("#pack-details-title");
const packFormatList = document.querySelector("#pack-format-list");
const packDownloadButton = document.querySelector("#pack-download-button");
const packSourceLink = document.querySelector("#pack-source-link");
const packSourceStatus = document.querySelector("#pack-source-status");
let packCarouselOffset = 0;
let areAllPacksVisible = false;

function renderConverterPacks(direction = "next") {
  const packIndexes = areAllPacksVisible
    ? converterPacks.map((_pack, index) => index)
    : Array.from(
        { length: 3 },
        (_value, index) =>
          recommendedPackOrder[(packCarouselOffset + index) % recommendedPackOrder.length],
      );
  const cards = packIndexes.map((packIndex) => {
    const card = document.createElement("article");
    card.className = "converter-pack-card";

    const header = document.createElement("div");
    header.className = "converter-pack-card-header";

    const number = document.createElement("span");
    number.className = "converter-pack-number";
    number.setAttribute("aria-hidden", "true");
    number.textContent = String(packIndex + 1).padStart(2, "0");

    const seeMoreButton = document.createElement("button");
    seeMoreButton.className = "converter-pack-see-more";
    seeMoreButton.type = "button";
    seeMoreButton.dataset.packIndex = String(packIndex);
    seeMoreButton.textContent = "See more";
    seeMoreButton.setAttribute("aria-label", `See more about ${converterPacks[packIndex]}`);
    header.append(number, seeMoreButton);

    const title = document.createElement("h2");
    title.textContent = converterPacks[packIndex];
    card.append(header, title);
    return card;
  });

  packCarousel.classList.toggle("is-expanded", areAllPacksVisible);
  packCarousel.classList.toggle("is-previous", direction === "previous");
  converterPacksContainer.classList.toggle("is-expanded", areAllPacksVisible);
  converterPacksContainer.replaceChildren(...cards);
  packCarouselArrows.forEach((arrow) => {
    arrow.hidden = areAllPacksVisible;
  });
  toggleAllPacksButton.setAttribute("aria-expanded", String(areAllPacksVisible));
  showAllPacksLabel.textContent = areAllPacksVisible ? "Show less" : "Show all";
  toggleAllPacksButton.setAttribute(
    "aria-label",
    areAllPacksVisible ? "Show recommended converter packs" : "Show all converter packs",
  );
}

function movePackCarousel(direction) {
  packCarouselOffset =
    (packCarouselOffset + direction + recommendedPackOrder.length) %
    recommendedPackOrder.length;
  renderConverterPacks(direction < 0 ? "previous" : "next");
}

function showPackDetails(packIndex) {
  const packName = converterPacks[packIndex];
  const formats = converterPackFormats[packIndex];
  if (!packName || !formats) {
    console.error("A converter pack has no details.", { packIndex });
    return;
  }

  packDetailsTitle.textContent = packName;
  packFormatList.replaceChildren(
    ...formats.map((format) => {
      const item = document.createElement("li");
      item.textContent = format;
      return item;
    }),
  );
  packDownloadButton.setAttribute("aria-label", `Download ${packName} add-on`);
  packDownloadButton.title = `${packName} downloads are not available yet.`;
  packSourceStatus.textContent = "";
  if (!packDetailsWindow.open) {
    packDetailsWindow.showModal();
  }
}

converterPacksContainer.addEventListener("click", (event) => {
  const button = event.target.closest("[data-pack-index]");
  if (!button) {
    return;
  }

  showPackDetails(Number(button.dataset.packIndex));
});

document.querySelector("#close-pack-details").addEventListener("click", () => {
  packDetailsWindow.close();
});

packDetailsWindow.addEventListener("click", (event) => {
  if (event.target === packDetailsWindow) {
    packDetailsWindow.close();
  }
});

packSourceLink.addEventListener("click", (event) => {
  event.preventDefault();
  packSourceStatus.textContent = "";
  window.parent.postMessage({ type: "ultraconverter:open-addon-source" }, "*");
});

window.addEventListener("message", (event) => {
  if (
    event.source === window.parent &&
    event.data &&
    event.data.type === "ultraconverter:open-addon-source-error"
  ) {
    packSourceStatus.textContent =
      "Unable to open the add-on source page. Please try again.";
  }
});

packCarouselArrows.forEach((arrow) => {
  arrow.addEventListener("click", () => {
    movePackCarousel(Number(arrow.dataset.packDirection));
  });
});

toggleAllPacksButton.addEventListener("click", () => {
  areAllPacksVisible = !areAllPacksVisible;
  if (!areAllPacksVisible) {
    packCarouselOffset = 0;
  }
  renderConverterPacks();
});

renderConverterPacks();