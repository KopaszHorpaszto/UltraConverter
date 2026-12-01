"use strict";

const { spawn } = require("node:child_process");
const bundledFfmpegPath = require("ffmpeg-static");

const MAX_ERROR_OUTPUT_LENGTH = 12000;
const MAX_THUMBNAIL_SIZE = 8 * 1024 * 1024;
const VIDEO_PROFILES = Object.freeze({
  MP4: [
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p",
    "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart",
  ],
  MKV: [
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p",
    "-c:a", "aac", "-b:a", "192k",
  ],
  MOV: [
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p",
    "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart",
  ],
  AVI: ["-c:v", "mpeg4", "-q:v", "5", "-c:a", "libmp3lame", "-b:a", "192k"],
  WEBM: [
    "-c:v", "libvpx-vp9", "-deadline", "realtime", "-cpu-used", "5", "-crf", "32",
    "-b:v", "0", "-c:a", "libopus", "-b:a", "128k",
  ],
  WMV: ["-c:v", "wmv2", "-q:v", "4", "-c:a", "wmav2", "-b:a", "192k"],
  FLV: ["-c:v", "flv1", "-q:v", "5", "-c:a", "libmp3lame", "-b:a", "128k"],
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

function convertVideo(inputPath, outputPath, targetFormat, options = {}) {
  const profile = VIDEO_PROFILES[targetFormat];
  if (!profile) {
    return Promise.reject(new Error(`Unsupported target video format: ${targetFormat}`));
  }
  if (typeof inputPath !== "string" || typeof outputPath !== "string") {
    return Promise.reject(new TypeError("Video input and output paths must be strings."));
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
    "0:v:0",
    "-map",
    "0:a?",
    "-map_metadata",
    "0",
    "-map_chapters",
    "0",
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
            ? `FFmpeg conversion failed (${exitReason}): ${details}`
            : `FFmpeg conversion failed (${exitReason}).`,
        ),
      );
    });
    options.onProcess?.(process);
  });
}

function createVideoThumbnail(inputPath, options = {}) {
  if (typeof inputPath !== "string") {
    return Promise.reject(new TypeError("Video input path must be a string."));
  }

  const executablePath = getFfmpegPath(options.ffmpegPath);
  const args = [
    "-hide_banner",
    "-nostdin",
    "-loglevel",
    "error",
    "-i",
    inputPath,
    "-map",
    "0:v:0",
    "-frames:v",
    "1",
    "-vf",
    "scale=640:360:force_original_aspect_ratio=decrease",
    "-f",
    "image2pipe",
    "-vcodec",
    "png",
    "pipe:1",
  ];

  return new Promise((resolve, reject) => {
    const process = spawn(executablePath, args, {
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const chunks = [];
    let thumbnailSize = 0;
    let errorOutput = "";
    let settled = false;
    process.stderr.setEncoding("utf8");
    process.stderr.on("data", (chunk) => {
      errorOutput = appendErrorOutput(errorOutput, chunk);
    });
    process.stdout.on("data", (chunk) => {
      thumbnailSize += chunk.length;
      if (thumbnailSize > MAX_THUMBNAIL_SIZE) {
        process.kill();
        settled = true;
        reject(new Error("The video preview exceeded the allowed size."));
        return;
      }
      chunks.push(chunk);
    });
    process.once("error", (error) => {
      options.onProcess?.(null);
      if (!settled) {
        settled = true;
        reject(new Error(`Unable to create the video preview: ${error.message}`, { cause: error }));
      }
    });
    process.once("close", (code, signal) => {
      options.onProcess?.(null);
      if (settled) {
        return;
      }
      settled = true;

      if (code !== 0) {
        const details = errorOutput.trim();
        const exitReason = signal
          ? `signal ${signal}`
          : `exit code ${code === null ? "unknown" : code}`;
        reject(
          new Error(
            details
              ? `Unable to create the video preview (${exitReason}): ${details}`
              : `Unable to create the video preview (${exitReason}).`,
          ),
        );
        return;
      }

      const thumbnail = Buffer.concat(chunks);
      if (thumbnail.length === 0) {
        reject(new Error("FFmpeg produced an empty video preview."));
        return;
      }
      resolve(thumbnail);
    });
    options.onProcess?.(process);
  });
}

module.exports = {
  convertVideo,
  createVideoThumbnail,
  supportedVideoFormats: Object.freeze(Object.keys(VIDEO_PROFILES)),
};
