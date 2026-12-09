import * as vscode from 'vscode';
import { execFile } from 'child_process';
import { Vibrant } from 'node-vibrant/node';

// AppleScript that asks the Spotify app what's playing.
// Returns "" when Spotify is closed or paused.
const SCRIPT = `
if application "Spotify" is running then
  tell application "Spotify"
    if player state is playing then
      return (id of current track) & "|||" & (name of current track) & "|||" & (artist of current track) & "|||" & (artwork url of current track)
    end if
  end tell
end if
return ""`;

type Track = { id: string; name: string; artist: string; artUrl: string };

// Runs the AppleScript and turns its output into a Track (or null).
function getNowPlaying(): Promise<Track | null> {
  return new Promise((resolve) => {
    // timeout: give up after 2 seconds so a stuck osascript can't freeze us
    execFile('osascript', ['-e', SCRIPT], { timeout: 2000 }, (err, stdout) => {
      if (err) {
        console.log('[vibe-sync] osascript error:', err.message);
        return resolve(null);
      }
      if (!stdout.trim()) { return resolve(null); }
      const [id, name, artist, artUrl] = stdout.trim().split('|||');
      resolve({ id, name, artist, artUrl });
    });
  });
}

// ---------- Look & feel: tweak these to taste ----------

// Your theme's background colour. Everything is blended from this.
const BASE = '#0d1017';
// How much of the album's muted colour goes into the backgrounds (0 = none, 1 = full).
const BG_TINT = 0.28;
// How pastel the highlight colours are (0 = raw album colour, 1 = white).
const PASTEL = 0.3;
// Recolour code (keywords, functions, strings) with the album's colours too?
const SYNTAX = true;

// Blends two hex colours. t = 0 gives a, t = 1 gives b.
function mix(a: string, b: string, t: number): string {
  const ca = parseInt(a.slice(1), 16);
  const cb = parseInt(b.slice(1), 16);
  const channel = (shift: number) => {
    const x = (ca >> shift) & 255;
    const y = (cb >> shift) & 255;
    return Math.round(x + (y - x) * t);
  };
  const hex = (channel(16) << 16) | (channel(8) << 8) | channel(0);
  return '#' + hex.toString(16).padStart(6, '0');
}

// Adds transparency to a hex colour. alpha is 0 to 1.
function fade(hex: string, alpha: number): string {
  return hex + Math.round(alpha * 255).toString(16).padStart(2, '0');
}

type Theme = { colors: Record<string, string>; tokens: object | undefined };

// ---------- Changing VS Code's colours ----------

// Writes our theme on top of the user's own customisations.
async function applyTheme(context: vscode.ExtensionContext, theme: Theme) {
  const config = vscode.workspace.getConfiguration('editor');
  const workbench = vscode.workspace.getConfiguration('workbench');

  // The first time we change anything, remember the user's own settings
  // so the reset command can put them back exactly.
  if (context.globalState.get('vibeSync.original') === undefined) {
    await context.globalState.update('vibeSync.original', workbench.get('colorCustomizations') ?? {});
  }
  if (context.globalState.get('vibeSync.originalTokens') === undefined) {
    // Wrapped in { value } because "no setting" (undefined) is a valid thing to remember.
    await context.globalState.update('vibeSync.originalTokens', { value: config.get('tokenColorCustomizations') });
  }

  const original = context.globalState.get<Record<string, string>>('vibeSync.original') ?? {};
  await workbench.update('colorCustomizations', { ...original, ...theme.colors }, vscode.ConfigurationTarget.Global);

  const originalTokens = context.globalState.get<{ value: object | undefined }>('vibeSync.originalTokens');
  await config.update('tokenColorCustomizations', theme.tokens ?? originalTokens?.value, vscode.ConfigurationTarget.Global);
}

// Puts back whatever the user had before Vibe Sync touched anything.
async function resetColors(context: vscode.ExtensionContext) {
  const original = context.globalState.get<Record<string, string>>('vibeSync.original');
  if (original !== undefined) {
    const value = Object.keys(original).length > 0 ? original : undefined; // undefined = remove the setting
    await vscode.workspace.getConfiguration('workbench').update('colorCustomizations', value, vscode.ConfigurationTarget.Global);
    await context.globalState.update('vibeSync.original', undefined);
  }
  const originalTokens = context.globalState.get<{ value: object | undefined }>('vibeSync.originalTokens');
  if (originalTokens !== undefined) {
    await vscode.workspace.getConfiguration('editor').update('tokenColorCustomizations', originalTokens.value, vscode.ConfigurationTarget.Global);
    await context.globalState.update('vibeSync.originalTokens', undefined);
  }
}

// Turns three album colours into a full look:
//   muted     -> all the backgrounds (editor, sidebar, panel, bars), kept dark
//   primary   -> the main highlights (cursor, accent lines, keywords)
//   secondary -> second-level highlights (selection, brackets, functions)
function buildTheme(muted: string, primary: string, secondary: string): Theme {
  const editorBg = mix(BASE, muted, BG_TINT);
  const sideBg = mix(BASE, muted, BG_TINT * 0.75);  // a little darker than the editor
  const barBg = mix(BASE, muted, BG_TINT * 0.6);    // darkest: title + status bar
  const accent = mix(primary, '#ffffff', PASTEL);
  const accent2 = mix(secondary, '#ffffff', PASTEL);

  const colors: Record<string, string> = {
    // Backgrounds: muted album colour
    'editor.background': editorBg,
    'editorGutter.background': editorBg,
    'tab.activeBackground': editorBg,
    'sideBar.background': sideBg,
    'activityBar.background': sideBg,
    'panel.background': sideBg,
    'terminal.background': sideBg,
    'editorGroupHeader.tabsBackground': sideBg,
    'tab.inactiveBackground': sideBg,
    'titleBar.activeBackground': barBg,
    'statusBar.background': barBg,

    // Main highlights: primary colour
    'editorCursor.foreground': accent,
    'editorLineNumber.activeForeground': accent,
    'editor.lineHighlightBackground': fade(accent, 0.07),
    'editor.findMatchBackground': fade(accent, 0.35),
    'tab.activeBorder': accent,
    'activityBar.activeBorder': accent,
    'activityBarBadge.background': accent,
    'activityBarBadge.foreground': BASE,
    'focusBorder': accent,
    'progressBar.background': accent,
    'statusBar.border': fade(accent, 0.6),
    'statusBar.foreground': mix(accent, '#ffffff', 0.5),

    // Buttons, links and other spots your theme colours purple/blue
    'button.background': accent,
    'button.foreground': BASE,
    'button.hoverBackground': mix(accent, '#ffffff', 0.15),
    'button.secondaryBackground': fade(accent2, 0.2),
    'textLink.foreground': accent2,
    'textLink.activeForeground': accent,
    'editorLink.activeForeground': accent,
    'notificationLink.foreground': accent2,
    'badge.background': accent,
    'badge.foreground': BASE,
    'welcomePage.progress.foreground': accent,
    'inputOption.activeBorder': accent,
    'inputOption.activeBackground': fade(accent, 0.2),
    'list.highlightForeground': accent,
    'list.focusOutline': accent,
    'menu.selectionBackground': fade(accent, 0.25),
    'pickerGroup.foreground': accent2,
    'quickInputList.focusBackground': fade(accent, 0.2),
    'statusBarItem.remoteBackground': accent,
    'statusBarItem.remoteForeground': BASE,
    'checkbox.border': accent2,
    'textBlockQuote.border': accent,

    // Secondary highlights: secondary colour
    'editor.selectionBackground': fade(accent2, 0.25),
    'editorBracketMatch.border': accent2,
    'list.activeSelectionBackground': fade(accent2, 0.2),
    'list.hoverBackground': fade(accent2, 0.1),
    'scrollbarSlider.background': fade(accent2, 0.15),
  };

  const tokens = SYNTAX ? {
    textMateRules: [
      { scope: ['keyword', 'storage.type', 'storage.modifier'], settings: { foreground: accent } },
      { scope: ['entity.name.function', 'support.function'], settings: { foreground: accent2 } },
      { scope: ['string'], settings: { foreground: mix(muted, '#ffffff', 0.6) } },
      { scope: ['comment'], settings: { foreground: mix(muted, '#ffffff', 0.35), fontStyle: 'italic' } },
    ],
  } : undefined;

  return { colors, tokens };
}

// ---------- Album art -> colours ----------

// Downloads the album art and builds a theme from its palette.
async function themeFromArt(artUrl: string): Promise<Theme | null> {
  try {
    const res = await fetch(artUrl);
    const image = Buffer.from(await res.arrayBuffer());
    const p = await Vibrant.from(image).getPalette();
    const muted = p.DarkMuted ?? p.Muted ?? p.DarkVibrant;
    const primary = p.Vibrant ?? p.LightVibrant ?? p.Muted;
    const secondary = p.LightVibrant ?? p.LightMuted ?? p.Muted ?? primary;
    if (!muted || !primary || !secondary) { return null; }
    return buildTheme(muted.hex, primary.hex, secondary.hex);
  } catch (err) {
    console.log('[vibe-sync] could not read album art:', err);
    return null;
  }
}

// Kept so deactivate() can reset colours when VS Code closes.
let savedContext: vscode.ExtensionContext | undefined;

export function activate(context: vscode.ExtensionContext) {
  // Vibe Sync talks to the Spotify app through AppleScript, which only exists on macOS.
  if (process.platform !== 'darwin') {
    vscode.window.showWarningMessage('Vibe Sync only works on macOS with the Spotify desktop app for now.');
    return;
  }
  savedContext = context;
  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  status.text = '$(music) Vibe Sync starting...';
  status.command = 'vibe-sync.toggle'; // clicking the song turns Vibe Sync on/off
  status.show();
  console.log('[vibe-sync] activated');

  // On/off switch, remembered between VS Code sessions. On by default.
  let enabled = context.globalState.get<boolean>('vibeSync.enabled', true);
  let lastId = '';
  let lastLabel = '';
  let busy = false; // stops two checks overlapping if a download is slow

  function showLabel(label: string) {
    lastLabel = label;
    status.text = enabled ? `$(music) ${label}` : `$(circle-slash) ${label}`;
    status.tooltip = enabled ? 'Vibe Sync is on. Click to turn it off.' : 'Vibe Sync is off. Click to turn it on.';
  }

  // Called every 3 seconds: update the status bar and colours if the song changed.
  async function tick() {
    if (busy) { return; }
    busy = true;
    try {
      const track = await getNowPlaying();
      if (!track) {
        showLabel('Nothing playing');
        lastId = '';
        return;
      }
      if (track.id === lastId) { return; } // same song, nothing to do
      lastId = track.id;
      showLabel(`${track.name} · ${track.artist}`);

      if (!enabled) { return; } // switched off: show the song, leave colours alone

      // New song: pull colours from its album art and paint VS Code with them.
      const theme = await themeFromArt(track.artUrl);
      if (theme) {
        await applyTheme(context, theme);
        console.log(`[vibe-sync] ${track.name}: accent ${theme.colors['focusBorder']}`);
      }
    } finally {
      busy = false;
    }
  }

  async function toggle() {
    enabled = !enabled;
    await context.globalState.update('vibeSync.enabled', enabled);
    showLabel(lastLabel);
    if (enabled) {
      lastId = ''; // forget the last song so the next check repaints right away
      await tick();
    } else {
      await resetColors(context);
    }
    vscode.window.setStatusBarMessage(enabled ? 'Vibe Sync on' : 'Vibe Sync off', 2000);
  }

  tick();
  const timer = setInterval(tick, 3000);

  context.subscriptions.push(
    status,
    { dispose: () => clearInterval(timer) },
    vscode.commands.registerCommand('vibe-sync.toggle', toggle),
    vscode.commands.registerCommand('vibe-sync.reset', () => resetColors(context))
  );
}

// Runs when VS Code closes or the extension is disabled/uninstalled:
// put the user's normal colours back so nothing is left behind.
export function deactivate() {
  if (savedContext) {
    return resetColors(savedContext);
  }
}
