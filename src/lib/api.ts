import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { SvelteMap } from 'svelte/reactivity';

export interface RootInfo {
  root: string;
  themesDir: string;
  esHome: string;
  resourcesDir: string;
  activeTheme: string | null;
  /** RetroBat settings that change how themes look (from es_settings.cfg). */
  es: { clock12: boolean; drawClock: boolean; transitionStyle: string; powerSaver: string; music: boolean; themeMusic: boolean };
}

export interface ThemeInfo {
  name: string;
  path: string;
  preview: string | null;
  modified: number;
  /** Made or changed in ChannelCraft (it has the app's _inc/ccs folder). */
  made?: boolean;
}

export interface FileEntry {
  rel: string;
  kind: 'xml' | 'image' | 'font' | 'video' | 'sound' | 'shader' | 'text' | 'other';
  size: number;
}

export interface BackupInfo {
  path: string;
  fileName: string;
  /** Unix seconds. */
  created: number;
  note: string;
  size: number;
  files: number;
  restorable: boolean;
  problem: string | null;
}

/** A saved version of a theme (#78). */
export interface VersionInfo {
  id: string;
  path: string;
  name: string;
  /** Made by the user, by the app before a design, or kept before going back to another one. */
  kind: 'named' | 'auto' | 'before';
  /** It holds edits that weren't saved in the theme. */
  unsaved: boolean;
  /** Unix milliseconds. */
  created: number;
  theme: string;
  size: number;
}

/** A theme file as it is written: its text, or `remove` to delete it. */
export interface SaveFile {
  rel: string;
  text: string;
  bom: boolean;
  remove?: boolean;
}

export interface TextFile {
  path: string;
  text: string;
  bom: boolean;
}

/** File access the theme engine needs; Tauri in the app, Node in tests. */
export interface ThemeFs {
  listFiles(dir: string): Promise<FileEntry[]>;
  readXmlFiles(dir: string): Promise<TextFile[]>;
  /** Both in one walk of the folder, when the file system can (much faster on big themes). */
  loadAll?(dir: string): Promise<{ entries: FileEntry[]; xml: TextFile[] }>;
}

/** One thing in a folder the Explorer panel looks at. */
export interface ExplorerEntry {
  name: string;
  path: string;
  isDir: boolean;
  /** What a file is to a theme ("" for folders, "other" for files a theme can't use). */
  kind: 'image' | 'video' | 'sound' | 'font' | 'other' | '';
  size: number;
  /** Unix seconds. */
  modified: number;
  /** Why a file can't be added, or null when it can. */
  problem: string | null;
  /** For folders: how many things are inside. */
  items: number | null;
}

export interface ExplorerPlace {
  name: string;
  path: string;
  group: 'place' | 'drive' | 'retrobat';
  detail: string;
}

export interface LibraryAsset {
  path: string;
  /** Path inside the library folder, with forward slashes. */
  rel: string;
  kind: 'image' | 'video' | 'sound' | 'font';
  size: number;
  /** Unix seconds. */
  modified: number;
}

export interface ImportPlan {
  suggestedName: string;
  root: string;
  files: number;
  bytes: number;
  skipped: { path: string; reason: string }[];
  outside: number;
  hasSplash: boolean;
}

/** RetroBat's intro video settings ([SplashScreen] in retrobat.ini). */
/** The AI connector (#86): whether it's on, who is connected, and what's wrong with it. */
export interface AiStatus {
  enabled: boolean;
  clients: { id: number; name: string }[];
  problem: string | null;
}

/** Something a connected AI app asks for. After `expiresAt` (ms since 1970) it no longer waits. */
export interface AiRequest {
  id: number;
  tool: string;
  args: unknown;
  expiresAt: number;
  client: string;
}

export interface AiReply {
  text: string;
  /** A picture, as base64. */
  image?: { data: string; mime: string };
}

/** The AI apps there is a ready-made setup for. */
export type AiSetup = 'claude-desktop' | 'claude-code' | 'lm-studio';

export interface IntroSettings {
  enableIntro: boolean;
  fileName: string;
  /** "default" (RetroBat's video folder) or a folder of your own. */
  filePath: string;
  randomVideo: boolean;
  videoDelay: number;
  waitForVideoEnd: boolean;
  killVideoWhenEsReady: boolean;
  gamepadVideoKill: boolean;
}

export interface IntroInfo {
  settings: IntroSettings;
  /** retrobat.ini exists (RetroBat makes it the first time it runs). */
  found: boolean;
  folder: string;
  videos: { name: string; path: string; size: number }[];
}

export const api = {
  /** The app window is ready: the start-up splash can hand over to it (#61). */
  appReady: () => invoke<void>('app_ready'),
  detectRetrobat: () => invoke<string | null>('detect_retrobat'),
  setRetrobatRoot: (path: string) => invoke<RootInfo>('set_retrobat_root', { path }),
  rootStatus: () => invoke<RootInfo>('root_status'),
  listThemes: () => invoke<ThemeInfo[]>('list_themes'),
  listThemeFiles: (dir: string) => invoke<FileEntry[]>('list_theme_files', { dir }),
  readThemeXml: (dir: string) => invoke<TextFile[]>('read_theme_xml', { dir }),
  loadTheme: (dir: string) => invoke<{ entries: FileEntry[]; xml: TextFile[] }>('load_theme', { dir }),
  readText: (path: string) => invoke<TextFile>('read_text', { path }),
  writeText: (path: string, text: string, bom: boolean) => invoke<void>('write_text', { path, text, bom }),
  backupTheme: (dir: string, keep?: number, note?: string) => invoke<string>('backup_theme', { dir, keep, note }),
  /** Locks the theme for this window, repairs an interrupted save/restore, remembers its files. */
  openProject: (dir: string) => invoke<{ recovered: string | null }>('open_project', { dir }),
  closeProject: (dir: string) => invoke<void>('close_project', { dir }),
  /** XML files changed by another program since the theme was opened or saved. */
  changedFiles: (dir: string) => invoke<string[]>('changed_files', { dir }),
  acceptChanges: (dir: string) => invoke<void>('accept_changes', { dir }),
  /** Saves all files as one transaction; fails with "CHANGED_OUTSIDE:[...]" unless forced. */
  saveFiles: (dir: string, files: SaveFile[], force: boolean) => invoke<void>('save_files', { dir, files, force }),
  /** Which of these files exist. */
  existingFiles: (paths: string[]) => invoke<boolean[]>('existing_files', { paths }),
  /** Copies a picture or video into the theme under its hash; returns the theme-relative path. */
  copyMediaIntoTheme: (themeDir: string, src: string, destRelDir: string) => invoke<string>('copy_media_into_theme', { themeDir, src, destRelDir }),
  /** Makes folders inside a theme (theme-relative paths); returns how many were new. */
  makeThemeDirs: (themeDir: string, rels: string[]) => invoke<number>('make_theme_dirs', { themeDir, rels }),
  /** Saves a .csv report where the user chose. */
  writeReport: (path: string, text: string) => invoke<void>('write_report', { path, text }),
  /** Saves a shared design (.ccdesign) where the user chose. */
  writeDesignFile: (path: string, text: string) => invoke<void>('write_design_file', { path, text }),
  listBackups: (dir: string) => invoke<BackupInfo[]>('list_backups', { dir }),
  /** Keeps a version of the theme with its unsaved edits; with `backupKeep` it can be the session's backup too. */
  keepVersion: (dir: string, name: string, kind: VersionInfo['kind'], unsaved: SaveFile[], backupKeep?: number) => invoke<{ version: VersionInfo; backedUp: boolean }>('keep_version', { dir, name, kind, unsaved, backupKeep }),
  listVersions: (dir: string) => invoke<VersionInfo[]>('list_versions', { dir }),
  /** Versions made from other theme folders. */
  listOtherVersions: (dir: string) => invoke<VersionInfo[]>('list_other_versions', { dir }),
  /** About how many bytes a version of this theme takes. */
  versionSize: (dir: string) => invoke<number>('version_size', { dir }),
  renameVersion: (id: string, name: string) => invoke<void>('rename_version', { id, name }),
  /** Moves a version to the Recycle Bin. */
  deleteVersion: (id: string) => invoke<void>('delete_version', { id }),
  /** Puts the theme back as it was in a version or backup; returns the version kept of it first. */
  goBack: (dir: string, zip: string, unsaved: SaveFile[]) => invoke<VersionInfo>('go_back', { dir, zip, unsaved }),
  /** Makes a new theme from a version; returns its folder. */
  versionAsTheme: (id: string, name: string) => invoke<string>('version_as_theme', { id, name }),
  exportTheme: (dir: string, dest: string) => invoke<string>('export_theme', { dir, dest }),
  /** Share theme: the zip without console art copied from another installed theme (Import adds it back). */
  /** Export for ES-DE: writes the converted theme's files (theme/esde.ts) to `dest` as a zip. */
  exportEsde: (dest: string, entries: { dest: string; text?: string; src?: string; data?: string }[]) => invoke<number>('export_esde', { dest, entries }),
  shareTheme: (dir: string, dest: string, systems: string[]) => invoke<{ path: string; leftOut: number }>('share_theme', { dir, dest, systems }),
  /** Zips the theme as Share theme does and publishes it to the gallery at `site`. */
  publishTheme: (dir: string, name: string, maker: string, site: string, systems: string[]) => invoke<{ slug: string; url: string; leftOut: string[] }>('publish_theme', { dir, name, maker, site, systems }),
  writeBinary: (path: string, base64: string) => invoke<void>('write_binary', { path, base64 }),
  /** A picture picked on this PC, as its bytes (read here, never uploaded), to make a palette from. */
  readPicture: (path: string) => invoke<ArrayBuffer>('read_picture', { path }),
  copyFolderIntoTheme: (src: string, themeDir: string, destRel: string) => invoke<number>('copy_folder_into_theme', { src, themeDir, destRel }),
  saveRecovery: (key: string, data: string) => invoke<void>('save_recovery', { key, data }),
  loadRecovery: (key: string) => invoke<string | null>('load_recovery', { key }),
  clearRecovery: (key: string) => invoke<void>('clear_recovery', { key }),
  /** Systems with a gamelist.xml in their ROM folder (from es_systems paths when given). */
  listGamelists: (systems?: { name: string; path?: string }[]) => invoke<string[]>('list_gamelists', { systems }),
  readGamelist: (system: string, path?: string) => invoke<TextFile | null>('read_gamelist', { system, path }),
  /** A system's game files (`./sub/Game.nsp`), found the way RetroBat finds them. */
  listRomFiles: (system: string, path: string | undefined, extensions: string[]) => invoke<string[]>('list_rom_files', { system, path, extensions }),
  listFonts: () => invoke<{ name: string; path: string; source: string }[]>('list_fonts'),
  addFontToTheme: (themeDir: string, src: string) => invoke<string>('add_font_to_theme', { themeDir, src }),
  downloadFont: (themeDir: string, url: string, fileName: string) => invoke<string>('download_font', { themeDir, url, fileName }),
  /** Every Google Fonts family, by name and category. */
  googleFonts: () => invoke<{ family: string; category: string }[]>('google_fonts'),
  /** Where a Google Fonts family's regular font file is (Open Font License families only). */
  googleFontFile: (family: string) => invoke<{ url: string; file_name: string }>('google_font_file', { family }),
  backupsDir: () => invoke<string>('backups_dir'),
  noticesPath: () => invoke<string>('notices_path'),
  copyTheme: (src: string, name: string) => invoke<string>('copy_theme', { src, name }),
  /** Zips a backup, then moves the folder to the Recycle Bin. Returns the backup path. */
  deleteTheme: (dir: string) => invoke<void>('delete_theme', { dir }),
  /** Deletes the theme's moving background videos (in _inc/ccs/moving only) not named in `keep`; the names removed. */
  removeUnusedMoving: (dir: string, keep: string[]) => invoke<string[] | null>('remove_unused_moving', { dir, keep }),
  /** Deletes the folders of made console logos (in _inc/ccs/logos only) other than `keep`; the names removed. */
  removeUnusedLogos: (dir: string, keep: string | null) => invoke<string[] | null>('remove_unused_logos', { dir, keep }),
  /** The same for made console backgrounds (in _inc/ccs/backgrounds only). */
  removeUnusedBackgrounds: (dir: string, keep: string | null) => invoke<string[] | null>('remove_unused_backgrounds', { dir, keep }),
  createThemeFromStarter: (name: string) => invoke<string>('create_theme_from_starter', { name }),
  /** Looks inside a theme .zip or folder (nothing is written): what would come in and what wouldn't. */
  inspectThemeImport: (source: string) => invoke<ImportPlan>('inspect_theme_import', { source }),
  /** Imports a theme .zip or folder as a new theme folder; returns its path. */
  /** `systems` are the systems' theme names, to find console art for a gallery download. */
  importTheme: (source: string, name: string, systems: string[]) => invoke<{ path: string; note: string | null }>('import_theme', { source, name, systems }),
  importAsset: (themeDir: string, src: string, destRelDir: string) =>
    invoke<string>('import_asset', { themeDir, src, destRelDir }),
  /** The asset library folder (in the app's data folder); created if needed. */
  assetLibraryDir: () => invoke<string>('asset_library_dir'),
  listLibraryAssets: () => invoke<LibraryAsset[]>('list_library_assets'),
  /** Copies files into the library by kind; nothing there is overwritten. */
  addLibraryAssets: (paths: string[]) => invoke<{ added: string[]; existing: string[]; problems: string[] }>('add_library_assets', { paths }),
  /** One folder's contents for the Explorer panel (folders first; capped for huge folders). */
  explorerList: (path: string) => invoke<{ path: string; parent: string | null; entries: ExplorerEntry[]; total: number; truncated: boolean }>('explorer_list', { path }),
  /** Files whose names contain `query`, in a folder and the folders inside it. */
  explorerSearch: (path: string, query: string) => invoke<{ entries: ExplorerEntry[]; truncated: boolean }>('explorer_search', { path, query }),
  /** Every file a theme can use in a folder and the folders inside it. */
  explorerFolderFiles: (path: string) => invoke<{ files: { path: string; size: number }[]; truncated: boolean }>('explorer_folder_files', { path }),
  /** Windows' own folders, the drives and RetroBat's folders. */
  explorerPlaces: () => invoke<ExplorerPlace[]>('explorer_places'),
  /** Copies files into the theme by kind; returns theme-relative paths. */
  explorerAddToTheme: (themeDir: string, paths: string[]) => invoke<{ added: string[]; existing: string[]; problems: string[] }>('explorer_add_to_theme', { themeDir, paths }),
  /** Moves a library file to the Recycle Bin. */
  removeLibraryAsset: (path: string) => invoke<void>('remove_library_asset', { path }),
  readThemesettings: (theme: string) => invoke<string>('read_themesettings', { theme }),
  setActiveTheme: (theme: string) => invoke<void>('set_active_theme', { theme }),
  /** Adds an error to the problem log on this PC (see problems.rs). */
  logProblem: (text: string) => invoke<void>('log_problem', { text }),
  /** The newest part of the problem log ("" when there is none). */
  readProblemLog: () => invoke<string>('read_problem_log'),
  problemLogPath: () => invoke<string>('problem_log_path'),
  clearProblemLog: () => invoke<void>('clear_problem_log'),
  launchRetrobat: () => invoke<void>('launch_retrobat'),
  /** Whether RetroBat's menus (EmulationStation) are open. */
  retrobatRunning: () => invoke<boolean>('retrobat_running'),
  /** Closes RetroBat the gentle way and waits for it; fails if it stays open. */
  closeRetrobat: () => invoke<void>('close_retrobat'),
  /** Turns on RetroBat's menu music and lets themes choose it (RetroBat must be closed). */
  enableThemeMusic: () => invoke<void>('enable_theme_music'),
  /** Copies a song or sound into the theme, keeping its name; returns the theme-relative path. */
  copySoundIntoTheme: (themeDir: string, src: string, destRelDir: string) => invoke<string>('copy_sound_into_theme', { themeDir, src, destRelDir }),
  readIntro: () => invoke<IntroInfo>('read_intro'),
  /** Writes the intro settings into retrobat.ini (backed up the first time). */
  writeIntro: (settings: IntroSettings) => invoke<IntroInfo>('write_intro', { settings }),
  aiStatus: () => invoke<AiStatus>('ai_status'),
  aiSetEnabled: (enabled: boolean) => invoke<AiStatus>('ai_set_enabled', { enabled }),
  /** A new code: setups copied before stop working. */
  aiNewCode: () => invoke<AiStatus>('ai_new_code'),
  /** The text to paste into an AI app (it has the code in it). */
  aiSetup: (kind: AiSetup) => invoke<string>('ai_setup', { kind }),
  /** The page listens for AI apps' requests now. */
  aiReady: () => invoke<void>('ai_ready'),
  aiReply: (id: number, ok: boolean, result: AiReply) => invoke<void>('ai_reply', { id, ok, result }),
};

export const tauriFs: ThemeFs = {
  listFiles: api.listThemeFiles,
  readXmlFiles: api.readThemeXml,
  loadAll: api.loadTheme,
};

const urlCache = new Map<string, string>();
/** Files created in this session (design artwork), shown before or without being on disk. */
// Reactive, so the preview picks up artwork the editor has just drawn (a SvelteMap works outside
// components too).
const virtualFiles = new SvelteMap<string, string>();

export function registerVirtualFile(path: string, content: string, mime = 'image/svg+xml') {
  virtualFiles.set(path.toLowerCase().replace(/\//g, '\\'), `data:${mime};charset=utf-8,${encodeURIComponent(content)}`);
}

/** A PNG the app just wrote (base64), shown from memory so the preview doesn't keep the old one. */
export function registerVirtualPng(path: string, base64: string) {
  virtualFiles.set(path.toLowerCase().replace(/\//g, '\\'), `data:image/png;base64,${base64}`);
}

const fileKey = (path: string) => path.toLowerCase().replace(/\//g, '\\');
/** Theme folders whose files were all replaced, and how often: part of the address, so nothing old is shown. */
const replaced = new Map<string, number>();

/** The files in `dir` were replaced (going back to a version, #78): shows them afresh from disk. */
export function forgetFiles(dir: string) {
  const under = `${fileKey(dir)}\\`;
  for (const k of [...virtualFiles.keys()]) if (k.startsWith(under)) virtualFiles.delete(k);
  for (const k of [...urlCache.keys()]) if (fileKey(k).startsWith(under)) urlCache.delete(k);
  replaced.set(under, (replaced.get(under) ?? 0) + 1);
}

/** URL the webview can load a local file from. */
export function fileUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const v = virtualFiles.get(path.toLowerCase().replace(/\//g, '\\'));
  if (v) return v;
  let u = urlCache.get(path);
  if (!u) {
    u = convertFileSrc(path);
    for (const [under, n] of replaced) if (fileKey(path).startsWith(under)) u += `${u.includes('?') ? '&' : '?'}v=${n}`;
    urlCache.set(path, u);
  }
  return u;
}
