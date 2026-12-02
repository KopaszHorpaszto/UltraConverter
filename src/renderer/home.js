document.querySelectorAll("[data-quick-conversion]").forEach((button) => {
  button.addEventListener("click", () => {
    window.parent.postMessage(
      {
        type: "ultraconverter:quick-conversion",
        category: button.dataset.category,
        sourceFormat: button.dataset.sourceFormat,
        targetFormat: button.dataset.targetFormat,
      },
      "*",
    );
  });
});