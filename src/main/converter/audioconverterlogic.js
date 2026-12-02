"use strict";

const { spawn } = require("node:child_process");
const bundledFfmpegPath = require("ffmpeg-static");

const MAX_ERROR_OUTPUT_LENGTH = 12000;
const AUDIO_PROFILES = Object.freeze({
  MP3: ["-c:a", "libmp3lame", "-b:a", "192k"],
  WAV: ["-c:a", "pcm_s16le"],
  FLAC: ["-c:a", "flac", "-compression_level", "5"],
  AAC: ["-c:a", "aac", "-b:a", "192k"],
  OGG: ["-c:a", "libvorbis", "-q:a", "5"],
  M4A: ["-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart"],
  AIFF: ["-c:a", "pcm_s16be"],
  OPUS: ["-c:a", "libopus", "-b:a", "160k"],
});

function getFfmpegPath(ffmpegPath) {
  const resolvedPath = ffmpegPath || bundledFfmpegPath;
  if (!resolvedPath) {
    throw new Error("The bundled FFmpeg executable is unavailable on this platform.");
  }
  return resolvedPath;
}

function appendErrorOutput(current, chunk) {
  return `${current}${chunk}`.slice(-MAX_ERROR_OUTPUT_LENGTH);
}

function convertAudio(inputPath, outputPath, targetFormat, options = {}) {
  const profile = AUDIO_PROFILES[targetFormat];
  if (!profile) {
    return Promise.reject(new Error(`Unsupported target audio format: ${targetFormat}`));
  }
  if (typeof inputPath !== "string" || typeof outputPath !== "string") {
    return Promise.reject(new TypeError("Audio input and output paths must be strings."));
  }

  const executablePath = getFfmpegPath(options.ffmpegPath);
  const args = [
    "-hide_banner",
    "-nostdin",
    "-loglevel",
    "error",
    "-y",
    "-i",
    inputPath,
    "-map",
    "0:a:0",
    "-map_metadata",
    "0",
    "-map_chapters",
    "0",
    "-vn",
    "-sn",
    "-dn",
    ...profile,
    outputPath,
  ];

  return new Promise((resolve, reject) => {
    const process = spawn(executablePath, args, {
      windowsHide: true,
      stdio: ["ignore", "ignore", "pipe"],
    });
    let errorOutput = "";
    process.stderr.setEncoding("utf8");
    process.stderr.on("data", (chunk) => {
      errorOutput = appendErrorOutput(errorOutput, chunk);
    });
    process.once("error", (error) => {
      options.onProcess?.(null);
      reject(new Error(`Unable to start FFmpeg: ${error.message}`, { cause: error }));
    });
    process.once("close", (code, signal) => {
      options.onProcess?.(null);
      if (code === 0) {
        resolve();
        return;
      }

      const details = errorOutput.trim();
      const exitReason = signal
        ? `signal ${signal}`
        : `exit code ${code === null ? "unknown" : code}`;
      reject(
        new Error(
          details
            ? `FFmpeg audio conversion failed (${exitReason}): ${details}`
            : `FFmpeg audio conversion failed (${exitReason}).`,
        ),
      );
    });
    options.onProcess?.(process);
  });
}

module.exports = {
  convertAudio,
  supportedAudioFormats: Object.freeze(Object.keys(AUDIO_PROFILES)),
};
