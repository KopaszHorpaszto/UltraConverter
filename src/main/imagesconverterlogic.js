"use strict";

const fs = require("node:fs");
const { Resvg } = require("@resvg/resvg-js");
const {
  ImageMagick,
  Magick,
  MagickFormat,
  initializeImageMagick,
} = require("@imagemagick/magick-wasm");

const IMAGE_FORMATS = Object.freeze({
  JPG: { read: MagickFormat.Jpg, write: MagickFormat.Jpg },
  PNG: { read: MagickFormat.Png, write: MagickFormat.Png },
  WEBP: { read: MagickFormat.WebP, write: MagickFormat.WebP },
  AVIF: { read: MagickFormat.Avif, write: MagickFormat.Avif },
  GIF: { read: MagickFormat.Gif, write: MagickFormat.Gif },
  TIFF: { read: MagickFormat.Tiff, write: MagickFormat.Tiff },
  BMP: { read: MagickFormat.Bmp, write: MagickFormat.Bmp },
  SVG: { read: MagickFormat.Png, write: MagickFormat.Svg },
  ICO: { read: MagickFormat.Ico, write: MagickFormat.Ico },
});

let initializationPromise;

async function initializeConverterLogic() {
  if (!initializationPromise) {
    initializationPromise = (async () => {
      const wasmPath = require.resolve("@imagemagick/magick-wasm/magick.wasm");
      const wasmBytes = fs.readFileSync(wasmPath);
      await initializeImageMagick(wasmBytes);

      const capabilities = new Map(
        Magick.supportedFormats.map((format) => [format.format, format]),
      );

      for (const [name, formats] of Object.entries(IMAGE_FORMATS)) {
        const reader = capabilities.get(formats.read);
        const writer = capabilities.get(formats.write);
        if (!reader?.supportsReading || !writer?.supportsWriting) {
          throw new Error(`The image backend does not support reading and writing ${name}.`);
        }
      }
    })();
  }

  await initializationPromise;
}

async function convertImage(inputData, sourceFormat, targetFormat) {
  if (!Buffer.isBuffer(inputData) && !(inputData instanceof Uint8Array)) {
    throw new TypeError("Image input must be a Buffer or Uint8Array.");
  }
  if (inputData.byteLength === 0) {
    throw new Error("Image input is empty.");
  }

  const source = IMAGE_FORMATS[sourceFormat];
  if (!source) {
    throw new Error(`Unsupported source image format: ${sourceFormat}`);
  }

  const target = IMAGE_FORMATS[targetFormat];
  if (!target) {
    throw new Error(`Unsupported target image format: ${targetFormat}`);
  }

  await initializeConverterLogic();

  const decodedData =
    sourceFormat === "SVG"
      ? Buffer.from(new Resvg(Buffer.from(inputData)).render().asPng())
      : inputData;

  return ImageMagick.readCollection(decodedData, source.read, (images) => {
    if (images.length === 0) {
      throw new Error("The image decoder returned no frames.");
    }

    const targetCapability = Magick.supportedFormats.find(
      (format) => format.format === target.write,
    );
    if (!targetCapability) {
      throw new Error(`The image backend does not support encoding ${targetFormat}.`);
    }

    const write = (imageOrCollection) =>
      imageOrCollection.write(target.write, (data) => Buffer.from(data));

    // Keep every frame/page when the output format supports it; otherwise use the first.
    return targetCapability.supportsMultipleFrames
      ? write(images)
      : write(images[0]);
  });
}

module.exports = {
  convertImage,
  initializeConverterLogic,
  supportedImageFormats: Object.freeze(Object.keys(IMAGE_FORMATS)),
};