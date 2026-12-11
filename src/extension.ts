import * as vscode from 'vscode';
import { execFile } from 'child_process';
import { readFile } from 'fs/promises';
import { fileURLToPath } from 'url';
import { writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { Vibrant } from 'node-vibrant/node';
 
// ---------- Reading what Spotify is playing (one way per OS) ----------
 
// art is where the album cover lives: a web address (macOS, Linux) or a file on disk (Windows).
type Track = { id: string; name: string; artist: string; art: string };
 
// Small helper: run a program and hand back its text output ('' if it failed).
// onError lets a caller react to a specific failure, like the program not being installed.
function run(cmd: string, args: string[], timeout: number, onError?: (err: NodeJS.ErrnoException) => void): Promise<string> {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout, windowsHide: true }, (err, stdout) => {
      if (err) {
        console.log(`[vibe-sync] ${cmd} error:`, err.message);
        onError?.(err as NodeJS.ErrnoException);
        return resolve('');
      }
      resolve(stdout.trim());
    });
  });
}
 
// macOS: ask the Spotify app directly with AppleScript.
const MAC_SCRIPT = `
if application "Spotify" is running then
  tell application "Spotify"
    if player state is playing then
      return (id of current track) & "|||" & (name of current track) & "|||" & (artist of current track) & "|||" & (artwork url of current track)
    end if
  end tell
end if
return ""`;
 
async function nowPlayingMac(): Promise<Track | null> {
  const out = await run('osascript', ['-e', MAC_SCRIPT], 2000);
  if (!out) { return null; }
  const [id, name, artist, art] = out.split('|||');
  return { id, name, artist, art };
}
 
// Linux: Spotify publishes what it's playing over MPRIS, and playerctl reads it.
let warnedNoPlayerctl = false;
 
async function nowPlayingLinux(): Promise<Track | null> {
  const format = '{{status}}|||{{mpris:trackid}}|||{{xesam:title}}|||{{xesam:artist}}|||{{mpris:artUrl}}';
  const out = await run('playerctl', ['--player=spotify', 'metadata', '--format', format], 2000, (err) => {
    if (err.code === 'ENOENT' && !warnedNoPlayerctl) {
      warnedNoPlayerctl = true;
      vscode.window.showWarningMessage(
        'Vibe Sync needs playerctl to see what Spotify is playing on Linux. ' +
        'Install it with your package manager (for example: sudo apt install playerctl), then reload VS Code.'
      );
    }
  });
  if (!out) { return null; }
  const [status, id, name, artist, art] = out.split('|||');
  if (status !== 'Playing') { return null; }
  // Older Spotify builds report a broken open.spotify.com/image link; the same image lives on i.scdn.co.
  const fixedArt = (art ?? '').replace('https://open.spotify.com/image/', 'https://i.scdn.co/image/');
  return { id, name, artist, art: fixedArt };
}
 
// Windows: read Windows' own "now playing" media controls (the same ones the volume
// pop-up shows) with PowerShell, and save the album cover to a temp file.
const WIN_SCRIPT = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and
  $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1'
} | Select-Object -First 1
function Await($op, [Type]$type) {
  $task = $asTask.MakeGenericMethod($type).Invoke($null, @($op))
  $task.Wait(-1) | Out-Null
  $task.Result
}
[Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType=WindowsRuntime] | Out-Null
$manager = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
$session = $manager.GetSessions() | Where-Object {
  $_.SourceAppUserModelId -like '*Spotify*' -and $_.GetPlaybackInfo().PlaybackStatus -eq 'Playing'
} | Select-Object -First 1
if (-not $session) { exit 0 }
$props = Await ($session.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
$art = ''
# Saving the cover is the fiddly part, so a failure here still reports the song.
try {
  if ($props.Thumbnail) {
    [Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType=WindowsRuntime] | Out-Null
    [Windows.Storage.Streams.DataReader, Windows.Storage.Streams, ContentType=WindowsRuntime] | Out-Null
    $stream = Await ($props.Thumbnail.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
    $size = [uint32]$stream.Size
    $reader = [Windows.Storage.Streams.DataReader]::new($stream)
    Await ($reader.LoadAsync($size)) ([uint32]) | Out-Null
    $bytes = New-Object byte[] $size
    $reader.ReadBytes($bytes)
    $reader.Dispose()
    $art = Join-Path $env:TEMP 'vibe-sync-art.jpg'
    [System.IO.File]::WriteAllBytes($art, $bytes)
  }
} catch {
  [Console]::Error.WriteLine('cover: ' + $_.Exception.Message)
  $art = ''
}
Write-Output ($props.Title + '|||' + $props.Artist + '|||' + $art)
`;
 
// The script is saved to a temp .ps1 file and run from there. (Some antivirus tools
// block PowerShell's -EncodedCommand, and long scripts don't survive command-line quoting.)
let winScriptPath = '';
 
async function nowPlayingWindows(): Promise<Track | null> {
  if (!winScriptPath) {
    winScriptPath = join(tmpdir(), 'vibe-sync-now-playing.ps1');
    // The BOM tells Windows PowerShell the file is UTF-8.
    writeFileSync(winScriptPath, '\ufeff' + WIN_SCRIPT, 'utf8');
  }
  // PowerShell is slow to start, so give it longer than the other platforms.
  const out = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', winScriptPath], 10000);
  if (!out) { return null; }
  const [name, artist, art] = out.split('|||');
  // Windows doesn't give us Spotify's track id, so title + artist stands in for it.
  return { id: `${name}|${artist}`, name, artist, art: art ?? '' };
}
 
// Picks the right reader for this computer. null = nothing playing (or not supported).
function getNowPlaying(): Promise<Track | null> {
  switch (process.platform) {
    case 'darwin': return nowPlayingMac();
    case 'linux': return nowPlayingLinux();
    case 'win32': return nowPlayingWindows();
    default: return Promise.resolve(null);
  }
}
 
// Loads the album cover as raw bytes, whether it's a web address or a file on disk.
async function loadArt(art: string): Promise<Buffer> {
  if (art.startsWith('http://') || art.startsWith('https://')) {
    const res = await fetch(art);
    return Buffer.from(await res.arrayBuffer());
  }
  const path = art.startsWith('file://') ? fileURLToPath(art) : art;
  return readFile(path);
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
 
type Theme = { colors: Record<string, string>; tokens: { textMateRules: object[] } | undefined };
 
// ---------- Changing VS Code's colours ----------
//
// We never take a "snapshot" of the user's settings any more (v0.1.0 did, and a
// snapshot taken while album colours were already applied would bring them back
// on reset). Instead we only ever add or remove OUR OWN keys and rules, so
// whatever else the user has customised is never touched.
 
// Marks the code-colour rules we add, so we can find and remove exactly those.
const RULE_NAME = 'vibe-sync';
 
// Every colour key Vibe Sync may set (filled in from buildTheme below).
let ourColorKeys: string[] = [];
 
type TokenSettings = { textMateRules?: { name?: string }[]; [key: string]: unknown };
 
// Returns the user's own (global) value of a setting, ignoring workspace overrides.
function globalValue<T>(section: string, key: string): T | undefined {
  return vscode.workspace.getConfiguration(section).inspect<T>(key)?.globalValue;
}
 
// colorCustomizations without our keys.
function withoutOurColors(): Record<string, string> {
  const current = { ...(globalValue<Record<string, string>>('workbench', 'colorCustomizations') ?? {}) };
  for (const key of ourColorKeys) { delete current[key]; }
  return current;
}
 
// tokenColorCustomizations without our rules.
function withoutOurTokens(): TokenSettings {
  const current = { ...(globalValue<TokenSettings>('editor', 'tokenColorCustomizations') ?? {}) };
  if (Array.isArray(current.textMateRules)) {
    current.textMateRules = current.textMateRules.filter((rule) => rule.name !== RULE_NAME);
    if (current.textMateRules.length === 0) { delete current.textMateRules; }
  }
  return current;
}
 
// Saving an empty object would leave "{}" in settings.json, so remove the setting instead.
function orUndefined(value: object): object | undefined {
  return Object.keys(value).length > 0 ? value : undefined;
}
 
// Paints our theme on top of the user's own customisations.
async function applyTheme(theme: Theme) {
  const colors = { ...withoutOurColors(), ...theme.colors };
  await vscode.workspace.getConfiguration('workbench')
    .update('colorCustomizations', colors, vscode.ConfigurationTarget.Global);
 
  const tokens = withoutOurTokens();
  if (theme.tokens) {
    tokens.textMateRules = [...(tokens.textMateRules ?? []), ...theme.tokens.textMateRules];
  }
  await vscode.workspace.getConfiguration('editor')
    .update('tokenColorCustomizations', orUndefined(tokens), vscode.ConfigurationTarget.Global);
}
 
// Removes everything Vibe Sync added, leaving the user's own settings exactly as they were.
async function resetColors() {
  await vscode.workspace.getConfiguration('workbench')
    .update('colorCustomizations', orUndefined(withoutOurColors()), vscode.ConfigurationTarget.Global);
  await vscode.workspace.getConfiguration('editor')
    .update('tokenColorCustomizations', orUndefined(withoutOurTokens()), vscode.ConfigurationTarget.Global);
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
      { name: RULE_NAME, scope: ['keyword', 'storage.type', 'storage.modifier'], settings: { foreground: accent } },
      { name: RULE_NAME, scope: ['entity.name.function', 'support.function'], settings: { foreground: accent2 } },
      { name: RULE_NAME, scope: ['string'], settings: { foreground: mix(muted, '#ffffff', 0.6) } },
      { name: RULE_NAME, scope: ['comment'], settings: { foreground: mix(muted, '#ffffff', 0.35), fontStyle: 'italic' } },
    ],
  } : undefined;
 
  return { colors, tokens };
}
 
// ---------- Album art -> colours ----------
 
// Loads the album art and builds a theme from its palette.
async function themeFromArt(art: string): Promise<Theme | null> {
  try {
    const image = await loadArt(art);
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
  // Vibe Sync knows how to talk to Spotify on macOS, Windows and Linux only.
  if (!['darwin', 'win32', 'linux'].includes(process.platform)) {
    vscode.window.showWarningMessage('Vibe Sync works on macOS, Windows and Linux with the Spotify desktop app.');
    return;
  }
  savedContext = context;
  ourColorKeys = Object.keys(buildTheme('#000000', '#000000', '#000000').colors);
 
  // Clean up the snapshots v0.1.0 stored; they're no longer used.
  context.globalState.update('vibeSync.original', undefined);
  context.globalState.update('vibeSync.originalTokens', undefined);
 
  // Two copies of Vibe Sync (e.g. one from the Marketplace and one installed from a
  // .vsix file) fight over the colours, so warn about any other copy.
  const others = vscode.extensions.all.filter(
    (ext) => ext.packageJSON?.name === 'vibe-sync' && ext.id !== context.extension.id
  );
  if (others.length > 0) {
    vscode.window.showWarningMessage(
      `Another copy of Vibe Sync is installed (${others.map((e) => e.id).join(', ')}). ` +
      'Uninstall it from the Extensions view so the two copies don\'t fight over your colours.'
    );
  }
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
      showLabel(`${track.name} · ${track.artist}`);
      // No cover yet (Windows sometimes sends it a moment late): leave lastId alone so we try again.
      if (!track.art) { return; }
      lastId = track.id;
 
      if (!enabled) { return; } // switched off: show the song, leave colours alone
 
      // New song: pull colours from its album art and paint VS Code with them.
      const theme = await themeFromArt(track.art);
      if (theme) {
        await applyTheme(theme);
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
      await resetColors();
    }
    vscode.window.setStatusBarMessage(enabled ? 'Vibe Sync on' : 'Vibe Sync off', 2000);
  }
 
  tick();
  const timer = setInterval(tick, 3000);
 
  context.subscriptions.push(
    status,
    { dispose: () => clearInterval(timer) },
    vscode.commands.registerCommand('vibe-sync.toggle', toggle),
    vscode.commands.registerCommand('vibe-sync.reset', () => resetColors())
  );
}
 
// Runs when VS Code closes or the extension is disabled/uninstalled:
// put the user's normal colours back so nothing is left behind.
export function deactivate() {
  if (savedContext) {
    return resetColors();
  }
}
 