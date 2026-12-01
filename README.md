# UltraConverter

**UltraConverter** is a desktop application designed to convert files between supported formats quickly and reliably.

## Features

- Multi-format file conversion
- Image and video conversion
- Automatic application updates
- GitHub Releases integration
- Dedicated update manager
- Modern desktop interface
- Windows desktop support

## Technology

- Electron
- JavaScript
- HTML & CSS
- Node.js
- electron-updater
- electron-builder
- FFmpeg for video encoding

## Video conversions

Video conversion supports MP4, MKV, MOV, AVI, WEBM, WMV, and FLV. The Windows build
bundles FFmpeg 6.1.1 from the `ffmpeg-static` package. FFmpeg is distributed under
GPL-3.0-or-later; its license, build information, and third-party notice are included
in the installed application under `resources/ffmpeg`.

## Installation

Download the latest Windows installer from the [Releases](../../releases) page.

## Updates

UltraConverter automatically checks GitHub Releases for new versions whenever the application starts.

Available updates can be downloaded and installed through the built-in update manager.

## License

See the repository license for usage and distribution terms.

---

Developed as UltraConverter by KopaszGereblye.