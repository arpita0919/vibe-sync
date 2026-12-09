Vibe Sync
Your editor, styled by whatever you're listening to.

Vibe Sync reads the song playing in Spotify and re-themes VS Code from its album art. Backgrounds take on the album's muted tones, while the cursor, selections, keywords and accents pick up its brightest colours. Skip a track and your whole setup changes with it.

Features
Live album-art themes. Every new song repaints the editor, sidebar, terminal, tabs and status bar within about 3 seconds.
Readable by design. Backgrounds stay dark; album colours are softened into pastel highlights.
Code colours too. Keywords, function names, strings and comments follow the album palette.
Now playing in the status bar. See the current song and artist at a glance.
One-click toggle. Click the song in the status bar to turn Vibe Sync off and get your normal theme back.
Leaves no trace. Your original colours are restored when you turn it off, close VS Code or uninstall.
Requirements
macOS with the Spotify desktop app. No Spotify login or Premium needed.
The first time it runs, macOS asks whether VS Code may control Spotify. Click OK. If you clicked "Don't Allow", turn it on in System Settings → Privacy & Security → Automation → Visual Studio Code → Spotify.
Windows and Linux aren't supported yet.

Commands
Command	What it does
Vibe Sync: Turn On/Off	Same as clicking the song in the status bar
Vibe Sync: Reset Colours	Puts your original theme colours back
How it works
Every 3 seconds Vibe Sync asks the Spotify app (through AppleScript) what's playing. When the song changes, it downloads the album art, extracts a palette with node-vibrant, and writes the colours to your workbench.colorCustomizations and editor.tokenColorCustomizations settings. Your own customisations are saved first and restored afterwards.

Known issues
Vibe Sync changes your global VS Code settings while it's on, so every open VS Code window follows the music.
Settings Sync users: the album colours may sync to other machines while Vibe Sync is on.
Release notes
See CHANGELOG.md.

Made by Arpita.

