# Change Log

## 0.2.0

- New: Windows and Linux support. Vibe Sync now works with the Spotify desktop app on macOS, Windows 10/11 and Linux.
  - Windows reads the song from Windows' built-in media controls (no setup needed).
  - Linux reads it over MPRIS with `playerctl` (install it once with your package manager).
- Fixed: the album-art link old Linux Spotify builds report (open.spotify.com/image) is rewritten to one that works.

## 0.1.1

- Fixed: turning Vibe Sync off (or closing VS Code) now always brings back your original colours. Vibe Sync now only adds and removes its own colour settings instead of restoring a saved snapshot.
- New: warns you if two copies of Vibe Sync are installed at once.

## 0.1.0

- First release: live album-art themes from Spotify on macOS, now-playing status bar item, on/off toggle, automatic reset.
