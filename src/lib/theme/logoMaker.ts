// Console logos drawn by the app (#75), for consoles with no logo picture: the plain name RetroBat
// shows, in the theme's heading font and colours, as a PNG. Made logos sit in a folder of their
// own and come after your logo folder in the logo's picture list, so your own always win.
// The theme's design variable names the folder; each new set of logos gets a new folder, so
// undo goes back exactly. Colour and font changes redraw them in place.

export const LOGOS_VAR = 'designLogos';
export const MADE_DIR = '_inc/ccs/logos';
export const LOGO_W = 640;
export const LOGO_H = 320;

export type LogoStyle = 'plain' | 'outlined' | 'badge';
export const LOGO_STYLES: { id: LogoStyle; label: string; help: string }[] = [
  { id: 'plain', label: 'Plain', help: 'The name in the theme’s text color' },
  { id: 'outlined', label: 'Outlined', help: 'The name with an accent-colored outline' },
  { id: 'badge', label: 'Badge', help: 'The name on an accent-colored badge' },
];

/** What the variable holds: the style and the folder (in MADE_DIR) of the made logos. */
export function parseLogos(value: string | undefined): { style: LogoStyle; folder: string } | null {
  const m = (value ?? '').trim().match(/^(plain|outlined|badge)\/([a-z0-9-]+)$/);
  return m ? { style: m[1] as LogoStyle, folder: m[2] } : null;
}

export const logosValue = (style: LogoStyle, folder: string) => `${style}/${folder}`;

/** A folder name for a set of made pictures (logos, and backgrounds #80): the style and the consoles in it. */
export function folderHash(style: string, themes: string[]): string {
  let h = 2166136261;
  for (const ch of `${style}|${[...themes].sort().join(',')}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return `${style}-${(h >>> 0).toString(16).padStart(8, '0').slice(0, 6)}`;
}

/** A folder for a set of logos (redraws keep the folder). */
export const logoFolder = (style: LogoStyle, themes: string[]): string => folderHash(style, themes);

/** The name on one line, or two when it's long ("Super Nintendo / Entertainment System"). */
export function logoLines(name: string): string[] {
  const n = name.trim().replace(/\s+/g, ' ');
  if (n.length <= 14 || !n.includes(' ')) return [n];
  const mid = n.length / 2;
  let best = -1;
  for (let i = n.indexOf(' '); i >= 0; i = n.indexOf(' ', i + 1)) {
    // Not just before a dash ("Megadrive - Genesis" breaks after it).
    if (n[i + 1] === '-') continue;
    if (best < 0 || Math.abs(i - mid) < Math.abs(best - mid)) best = i;
  }
  if (best < 0) return [n];
  return [n.slice(0, best), n.slice(best + 1)];
}

export interface LogoColours {
  text: string;
  accent: string;
  /** Text on the accent (a badge's text). */
  accentText: string;
}

/** The part of a 2D canvas context the drawing uses. */
export type LogoCtx = Pick<CanvasRenderingContext2D, 'clearRect' | 'beginPath' | 'roundRect' | 'fill' | 'fillText' | 'strokeText' | 'measureText'> & {
  font: string;
  fillStyle: string | CanvasGradient | CanvasPattern;
  strokeStyle: string | CanvasGradient | CanvasPattern;
  lineWidth: number;
  lineJoin: CanvasLineJoin;
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
};

const css = (c: string) => `#${c.slice(0, 6)}`;

/** Draws a console's name logo, `family` being a loaded font family, in a LOGO_W × LOGO_H canvas. */
export function drawLogo(c: LogoCtx, name: string, style: LogoStyle, colours: LogoColours, family: string) {
  const lines = logoLines(name);
  c.clearRect(0, 0, LOGO_W, LOGO_H);
  const pad = style === 'badge' ? 56 : style === 'outlined' ? 28 : 16;
  const maxW = LOGO_W - pad * 2;
  // As big as fits: the longest line fills the width, the lines fill the height.
  let size = lines.length === 1 ? 150 : 104;
  const widest = () => {
    c.font = `${size}px ${family}`;
    return Math.max(...lines.map((l) => c.measureText(l).width));
  };
  while (size > 24 && widest() > maxW) size -= 4;
  const lineH = size * 1.08;
  const blockH = lineH * lines.length;
  if (style === 'badge') {
    const w = Math.min(LOGO_W - 8, widest() + pad * 1.4);
    const h = Math.min(LOGO_H - 8, blockH + 56);
    c.fillStyle = css(colours.accent);
    c.beginPath();
    c.roundRect((LOGO_W - w) / 2, (LOGO_H - h) / 2, w, h, Math.min(36, h / 4));
    c.fill();
  }
  c.font = `${size}px ${family}`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.lineJoin = 'round';
  lines.forEach((l, i) => {
    const y = LOGO_H / 2 - blockH / 2 + lineH * (i + 0.5);
    if (style === 'outlined') {
      c.strokeStyle = css(colours.accent);
      c.lineWidth = Math.max(6, size / 9);
      c.strokeText(l, LOGO_W / 2, y);
    }
    c.fillStyle = css(style === 'badge' ? colours.accentText : colours.text);
    c.fillText(l, LOGO_W / 2, y);
  });
}
