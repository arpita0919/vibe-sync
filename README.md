# Vibe Sync

**Your editor, styled by whatever you're listening to.**

Vibe Sync reads the song playing in Spotify and re-themes VS Code from its album art. Backgrounds take on the album's muted tones, while the cursor, selections, keywords and accents pick up its brightest colours. Skip a track and your whole setup changes with it.

Works on **macOS, Windows and Linux**.

## Features

- **Live album-art themes.** Every new song repaints the editor, sidebar, terminal, tabs and status bar within a few seconds.
- **Readable by design.** Backgrounds stay dark; album colours are softened into pastel highlights.
- **Code colours too.** Keywords, function names, strings and comments follow the album palette.
- **Now playing in the status bar.** See the current song and artist at a glance.
- **One-click toggle.** Click the song in the status bar to turn Vibe Sync off and get your normal theme back.
- **Leaves no trace.** Your own colours come back when you turn it off, close VS Code or uninstall.

## Requirements

You need the **Spotify desktop app**. No Spotify login, API key or Premium needed.

### macOS

- The first time it runs, macOS asks whether VS Code may control Spotify. Click **OK**. If you clicked "Don't Allow", turn it on in **System Settings → Privacy & Security → Automation → Visual Studio Code → Spotify**.

### Windows

- Windows 10 (1809 or newer) or Windows 11. Nothing to install: Vibe Sync reads the song from Windows' built-in media controls, the same ones the volume pop-up shows.

### Linux

- Install **playerctl** once, for example:
  - Ubuntu / Debian: `sudo apt install playerctl`
  - Fedora: `sudo dnf install playerctl`
  - Arch: `sudo pacman -S playerctl`
- Works with the Spotify deb, snap and flatpak apps. Check it can see Spotify with `playerctl -p spotify metadata`.

## Commands

| Command | What it does |
| --- | --- |
| `Vibe Sync: Turn On/Off` | Same as clicking the song in the status bar |
| `Vibe Sync: Reset Colours` | Removes Vibe Sync's colours and puts your theme back |

## How it works

Every 3 seconds Vibe Sync asks what Spotify is playing: through AppleScript on macOS, Windows' media controls (via PowerShell) on Windows, and MPRIS (via playerctl) on Linux. When the song changes, it loads the album art, extracts a palette with [node-vibrant](https://github.com/Vibrant-Colors/node-vibrant), and writes the colours to your `workbench.colorCustomizations` and `editor.tokenColorCustomizations` settings. When it's turned off, it removes only the colours it added.

## Known issues

- Vibe Sync changes your global VS Code settings while it's on, so every open VS Code window follows the music.
- Settings Sync users: the album colours may sync to other machines while Vibe Sync is on.
- Windows: the album cover can arrive a second after the song changes; Vibe Sync waits and retries.

## Release notes

See [CHANGELOG.md](CHANGELOG.md).

---

Made by Arpita.
