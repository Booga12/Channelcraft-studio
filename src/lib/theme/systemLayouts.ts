// Layouts of the system screen (the console picker). Each one says where RetroBat's own carousel
// or grid goes and where a design puts the console's name, maker, game count, console picture
// and the band behind the logos. Plain layout presets and every design use this same table, so
// any design can be shown with any layout.

import type { Rect } from './presets';

type Props = Record<string, string>;
type Align = 'left' | 'center' | 'right';
/** pos, size, alignment, optional font size */
type TextSpot = [string, string, Align, string?];

export interface SystemLayout {
  id: string;
  label: string;
  description: string;
  /** Mini picture of the layout, in screen fractions. */
  diagram: Rect[];
  /** RetroBat carousel properties (type, pos, size, logoSize, maxLogoCount, wheel settings...). */
  carousel?: Props;
  /**
   * RetroBat imagegrid properties, for layouts that show consoles as tiles. RetroBat cuts everything
   * off at the grid's box, so its padding is the room the selected tile has to grow.
   */
  grid?: Props;
  /** Where the plain preset puts RetroBat's "N games available" line. */
  info: [string, string, Align];
  /** Panel behind the logos, in designs. */
  band?: [string, string];
  name: TextSpot;
  maker: TextSpot;
  count: TextSpot;
  /** Console picture: pos (centre) and max size. */
  console: [string, string];
  /** No room for the console picture: it is hidden (Layers can bring it back at `console`). */
  noConsole?: boolean;
  /** Opacity (hex) of the random game art behind everything, in designs. */
  art?: string;
  /** Darkens the left and bottom so text stays readable over strong art. */
  fade?: boolean;
  /** Left and right arrow pictures beside a single big logo (pos of each centre), in designs. */
  arrows?: [string, string];
  /**
   * The logos stand on a shelf or floor, so on Strong depth they're reflected in it. RetroBat cuts
   * the reflections off at the carousel's box, so it goes on below the logos (logoPos keeps them up).
   */
  floor?: boolean;
}

/** Diagram cells for a grid. */
function cells(x: number, y: number, w: number, h: number, cols: number, rows: number): Rect[] {
  const out: Rect[] = [];
  const gw = w / cols;
  const gh = h / rows;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) out.push({ x: x + c * gw + gw * 0.06, y: y + r * gh + gh * 0.08, w: gw * 0.88, h: gh * 0.84, role: r === 0 && c === 0 ? 'carousel' : 'art' });
  return out;
}

/** Diagram logos along an arc (for the wheel layouts). */
function arc(cx: number, cy: number, r: number, from: number, to: number, n: number, w: number, h: number): Rect[] {
  const out: Rect[] = [];
  for (let i = 0; i < n; i++) {
    const a = ((from + ((to - from) * i) / (n - 1)) * Math.PI) / 180;
    out.push({ x: cx + Math.cos(a) * r - w / 2, y: cy + Math.sin(a) * r - h / 2, w, h, role: i === Math.floor(n / 2) ? 'carousel' : 'art' });
  }
  return out;
}

const info = (x: number, y: number, w = 0.4): Rect => ({ x, y, w, h: 0.045, role: 'info' });
const pic = (x: number, y: number, w: number, h: number): Rect => ({ x, y, w, h, role: 'logo' });

export const SYSTEM_LAYOUTS: SystemLayout[] = [
  {
    id: 'carousel-middle',
    label: 'Carousel in the middle',
    description: 'Three big console logos across the middle, the classic RetroBat look.',
    diagram: [pic(0.38, 0.08, 0.24, 0.24), { x: 0, y: 0.38, w: 1, h: 0.24, role: 'carousel' }, info(0.3, 0.66)],
    carousel: { type: 'horizontal', pos: '0 0.38', size: '1 0.24', logoSize: '0.22 0.15', maxLogoCount: '3' },
    info: ['0 0.64', '1 0.05', 'center'],
    band: ['0 0.37', '1 0.26'],
    name: ['0.1 0.66', '0.8 0.07', 'center'],
    maker: ['0.1 0.73', '0.8 0.045', 'center'],
    count: ['0.1 0.775', '0.8 0.045', 'center'],
    console: ['0.5 0.19', '0.3 0.26'],
  },
  {
    id: 'wheel-right',
    label: 'Wheel on the right',
    description: 'Console logos curve down the right side on a wheel, like an arcade cabinet.',
    diagram: [...arc(1.45, 0.53, 0.82, 154, 206, 5, 0.2, 0.09), pic(0.12, 0.2, 0.36, 0.44), info(0.05, 0.84)],
    carousel: { type: 'vertical_wheel', pos: '0.6 0.1', size: '0.4 0.84', logoSize: '0.22 0.09', maxLogoCount: '5', logoRotation: '-6.6', logoRotationOrigin: '4.32 0.5' },
    info: ['0.04 0.88', '0.5 0.05', 'left'],
    band: ['0.6 0', '0.4 1'],
    name: ['0.05 0.76', '0.54 0.07', 'left'],
    maker: ['0.05 0.83', '0.5 0.045', 'left'],
    count: ['0.05 0.875', '0.5 0.045', 'left'],
    console: ['0.3 0.42', '0.44 0.46'],
  },
  {
    id: 'wheel-left',
    label: 'Wheel on the left',
    description: 'The arcade-cabinet wheel, curving down the left side instead.',
    diagram: [...arc(-0.62, 0.47, 0.82, -26, 26, 5, 0.24, 0.1), pic(0.52, 0.2, 0.36, 0.44), info(0.55, 0.84)],
    carousel: { type: 'vertical_wheel', pos: '0 0.004', size: '0.4 0.93', logoSize: '0.25 0.104', maxLogoCount: '5', logoRotation: '5', logoRotationOrigin: '-4.41 0.5' },
    info: ['0.46 0.88', '0.5 0.05', 'right'],
    band: ['0 0', '0.4 0.935'],
    name: ['0.46 0.69', '0.5 0.14', 'right', '0.05'],
    maker: ['0.46 0.83', '0.5 0.045', 'right'],
    count: ['0.46 0.875', '0.5 0.045', 'right'],
    console: ['0.7 0.42', '0.44 0.46'],
  },
  {
    id: 'carousel-bottom',
    label: 'Carousel at the bottom',
    description: 'A strip of logos along the bottom, with a big console picture above.',
    diagram: [pic(0.3, 0.08, 0.4, 0.42), { x: 0, y: 0.72, w: 1, h: 0.22, role: 'carousel' }, info(0.3, 0.57)],
    carousel: { type: 'horizontal', pos: '0 0.73', size: '1 0.2', logoSize: '0.16 0.11', maxLogoCount: '5' },
    info: ['0 0.64', '1 0.05', 'center'],
    band: ['0 0.72', '1 0.22'],
    name: ['0.1 0.53', '0.8 0.07', 'center'],
    maker: ['0.1 0.605', '0.8 0.045', 'center'],
    count: ['0.1 0.65', '0.8 0.045', 'center'],
    console: ['0.5 0.29', '0.5 0.42'],
  },
  {
    id: 'carousel-top',
    label: 'Carousel at the top',
    description: 'Logos across the top, the console picture and its details filling the screen below.',
    diagram: [{ x: 0, y: 0.1, w: 1, h: 0.2, role: 'carousel' }, pic(0.1, 0.4, 0.4, 0.46), info(0.56, 0.6, 0.36)],
    carousel: { type: 'horizontal', pos: '0 0.11', size: '1 0.2', logoSize: '0.16 0.11', maxLogoCount: '5' },
    info: ['0 0.33', '1 0.04', 'center'],
    band: ['0 0.1', '1 0.22'],
    name: ['0.56 0.49', '0.4 0.14', 'left', '0.046'],
    maker: ['0.56 0.63', '0.4 0.045', 'left'],
    count: ['0.56 0.675', '0.4 0.045', 'left'],
    console: ['0.3 0.635', '0.42 0.5'],
  },
  {
    id: 'cover-flow',
    label: 'Cover flow',
    description: 'Five logos in a row under a big console picture.',
    diagram: [pic(0.33, 0.04, 0.34, 0.33), { x: 0, y: 0.41, w: 1, h: 0.25, role: 'carousel' }, info(0.3, 0.74)],
    carousel: { type: 'horizontal', pos: '0 0.4', size: '1 0.29', logoSize: '0.155 0.16', maxLogoCount: '5', logoScale: '1.4', minLogoOpacity: '0.4' },
    info: ['0 0.72', '1 0.05', 'center'],
    name: ['0.1 0.72', '0.8 0.07', 'center'],
    maker: ['0.1 0.79', '0.8 0.045', 'center'],
    count: ['0.1 0.835', '0.8 0.045', 'center'],
    console: ['0.5 0.21', '0.4 0.34'],
  },
  {
    id: 'spotlight',
    label: 'Spotlight',
    description: 'One huge logo over the game art, with nothing around it.',
    diagram: [{ x: 0, y: 0, w: 1, h: 1, role: 'art' }, pic(0.42, 0.06, 0.16, 0.2), { x: 0.2, y: 0.33, w: 0.6, h: 0.33, role: 'carousel' }, info(0.3, 0.74)],
    carousel: { type: 'horizontal', pos: '0.15 0.32', size: '0.7 0.38', logoSize: '0.52 0.3', maxLogoCount: '1', logoScale: '1.1' },
    info: ['0 0.7', '1 0.05', 'center'],
    name: ['0.1 0.71', '0.8 0.07', 'center'],
    maker: ['0.1 0.78', '0.8 0.045', 'center'],
    count: ['0.1 0.825', '0.8 0.045', 'center'],
    console: ['0.5 0.17', '0.26 0.24'],
    art: '55',
  },
  {
    id: 'arc-bottom',
    label: 'Arch',
    description: 'Logos fan out in an arch along the bottom, the selected one on top.',
    diagram: [info(0.05, 0.06), pic(0.33, 0.18, 0.34, 0.34), ...arc(0.5, 1.98, 1.38, -109, -71, 5, 0.15, 0.09)],
    carousel: { type: 'horizontal_wheel', pos: '0 0.546', size: '1 0.361', logoSize: '0.165 0.13', maxLogoCount: '5', logoScale: '1.3', logoRotation: '12.5', logoRotationOrigin: '0.5 13.85', logoAlignment: 'top' },
    info: ['0.05 0.06', '0.6 0.05', 'left'],
    name: ['0.05 0.05', '0.6 0.07', 'left'],
    maker: ['0.05 0.12', '0.27 0.045', 'left'],
    count: ['0.05 0.165', '0.27 0.045', 'left'],
    console: ['0.5 0.355', '0.36 0.34'],
  },
  {
    id: 'arc-top',
    label: 'Hanging arc',
    description: 'Logos hang in a smile-shaped curve across the top, details and console picture below.',
    diagram: [...arc(0.5, -1.0, 1.38, 109, 71, 5, 0.15, 0.09), pic(0.56, 0.52, 0.36, 0.38), info(0.06, 0.66)],
    carousel: { type: 'horizontal_wheel', pos: '0 0.105', size: '1 0.371', logoSize: '0.169 0.13', maxLogoCount: '5', logoRotation: '-13.1', logoRotationOrigin: '0.5 -12.22', logoAlignment: 'bottom' },
    info: ['0.06 0.6', '0.5 0.05', 'left'],
    name: ['0.06 0.55', '0.44 0.14', 'left', '0.046'],
    maker: ['0.06 0.69', '0.44 0.045', 'left'],
    count: ['0.06 0.735', '0.44 0.045', 'left'],
    console: ['0.74 0.71', '0.36 0.38'],
  },
  {
    id: 'list-left',
    label: 'Logo list on the left',
    description: 'A straight column of console logos down the left side.',
    diagram: [{ x: 0, y: 0, w: 0.3, h: 0.93, role: 'carousel' }, pic(0.45, 0.15, 0.4, 0.5), info(0.36, 0.86)],
    carousel: { type: 'vertical', pos: '0 0.005', size: '0.3 0.925', logoSize: '0.21 0.094', maxLogoCount: '7' },
    info: ['0.36 0.9', '0.6 0.05', 'left'],
    band: ['0 0', '0.3 0.935'],
    name: ['0.36 0.74', '0.6 0.07', 'left'],
    maker: ['0.36 0.81', '0.6 0.045', 'left'],
    count: ['0.36 0.855', '0.6 0.045', 'left'],
    console: ['0.65 0.4', '0.5 0.5'],
  },
  {
    id: 'list-right',
    label: 'Logo list on the right',
    description: 'A straight column of logos down the right side, a big console picture on the left.',
    diagram: [{ x: 0.7, y: 0.1, w: 0.3, h: 0.84, role: 'carousel' }, pic(0.15, 0.15, 0.4, 0.5), info(0.04, 0.86)],
    carousel: { type: 'vertical', pos: '0.7 0.1', size: '0.3 0.84', logoSize: '0.21 0.088', maxLogoCount: '7' },
    info: ['0.04 0.9', '0.6 0.05', 'left'],
    band: ['0.7 0', '0.3 1'],
    name: ['0.04 0.74', '0.62 0.07', 'left'],
    maker: ['0.04 0.81', '0.62 0.045', 'left'],
    count: ['0.04 0.855', '0.62 0.045', 'left'],
    console: ['0.35 0.4', '0.5 0.5'],
  },
  {
    id: 'channel-grid',
    label: 'Channel grid',
    description: 'Consoles as a 4 × 3 grid of rounded tiles, like a classic console home screen.',
    diagram: [...cells(0.075, 0.1, 0.85, 0.54, 4, 3), info(0.075, 0.72), pic(0.72, 0.68, 0.22, 0.26)],
    grid: { pos: '0.075 0.1', size: '0.85 0.54', autoLayout: '4 3', margin: '0.014 0.028', scrollDirection: 'vertical', centerSelection: 'false' },
    info: ['0 0.7', '1 0.05', 'center'],
    name: ['0.075 0.69', '0.6 0.07', 'left'],
    maker: ['0.075 0.76', '0.6 0.045', 'left'],
    count: ['0.075 0.8', '0.6 0.045', 'left'],
    console: ['0.835 0.8', '0.26 0.28'],
  },
  {
    id: 'grid-shelf',
    label: 'Two-row shelf',
    description: 'Two rows of wide tiles in the middle, the console name above them.',
    diagram: [...cells(0.06, 0.31, 0.88, 0.54, 5, 2), info(0.06, 0.1), pic(0.68, 0.04, 0.16, 0.23)],
    grid: { pos: '0.06 0.31', size: '0.88 0.54', autoLayout: '5 2', margin: '0.012 0.026', scrollDirection: 'horizontal', centerSelection: 'false' },
    info: ['0.06 0.87', '0.6 0.05', 'left'],
    name: ['0.06 0.03', '0.58 0.14', 'left', '0.05'],
    maker: ['0.06 0.17', '0.58 0.045', 'left'],
    count: ['0.06 0.215', '0.58 0.045', 'left'],
    console: ['0.76 0.155', '0.2 0.24'],
  },
  {
    id: 'grid-wall',
    label: 'Grid wall',
    description: 'Lots of small tiles filling the screen, to see many consoles at once.',
    diagram: [...cells(0.04, 0.11, 0.92, 0.74, 6, 3), info(0.04, 0.88, 0.92)],
    grid: { pos: '0.04 0.11', size: '0.92 0.74', autoLayout: '6 3', margin: '0.01 0.018', scrollDirection: 'vertical', centerSelection: 'false' },
    info: ['0 0.89', '1 0.04', 'center'],
    name: ['0.04 0.875', '0.48 0.06', 'left', '0.04'],
    maker: ['0.53 0.875', '0.27 0.06', 'right'],
    count: ['0.81 0.875', '0.15 0.06', 'right'],
    console: ['0.08 0.05', '0.08 0.08'],
    noConsole: true,
  },
  {
    id: 'tile-row',
    label: 'Dashboard row',
    description: 'A row of tiles across the top like a modern console dashboard, with big artwork below.',
    diagram: [...cells(0.04, 0.1, 0.92, 0.2, 7, 1), pic(0.62, 0.45, 0.32, 0.4), info(0.05, 0.62)],
    grid: { pos: '0.04 0.1', size: '0.92 0.2', autoLayout: '7 1', margin: '0.01 0', scrollDirection: 'horizontal', centerSelection: 'false' },
    info: ['0.05 0.72', '0.9 0.05', 'left'],
    name: ['0.05 0.6', '0.66 0.08', 'left'],
    maker: ['0.05 0.68', '0.6 0.045', 'left'],
    count: ['0.05 0.725', '0.6 0.045', 'left'],
    console: ['0.78 0.64', '0.34 0.42'],
    art: 'B3',
    fade: true,
  },
  {
    id: 'big-tiles',
    label: 'Big tiles',
    description: 'Five large tiles across the middle, the selected one in the center. A modern handheld feel.',
    diagram: [...cells(0.04, 0.3, 0.92, 0.36, 5, 1), info(0.3, 0.12), pic(0.42, 0.72, 0.16, 0.21)],
    grid: { pos: '0.04 0.277', size: '0.92 0.406', padding: '0.012 0.035 0.012 0.035', autoLayout: '5 1', margin: '0.016 0', scrollDirection: 'horizontal', centerSelection: 'true', autoLayoutSelectedZoom: '1.12' },
    info: ['0 0.72', '1 0.05', 'center'],
    name: ['0.1 0.065', '0.76 0.08', 'center', '0.06'],
    maker: ['0.1 0.145', '0.8 0.045', 'center'],
    count: ['0.1 0.19', '0.8 0.045', 'center'],
    console: ['0.5 0.825', '0.24 0.22'],
  },
  {
    id: 'coverflow-3d',
    label: 'Cover flow 3D',
    description: 'Five logos on a stage: the selected one big and close, the rest shrinking and fading into the distance.',
    diagram: [pic(0.38, 0.05, 0.24, 0.24), { x: 0.38, y: 0.34, w: 0.24, h: 0.28, role: 'carousel' }, ...[0.03, 0.22, 0.65, 0.84].map((x): Rect => ({ x, y: 0.47, w: 0.13, h: 0.15, role: 'art' })), { x: 0, y: 0.63, w: 1, h: 0.3, role: 'art' }, info(0.3, 0.74)],
    carousel: { type: 'horizontal', pos: '0 0.28', size: '1 0.44', logoSize: '0.138 0.17', maxLogoCount: '5', logoScale: '1.7', minLogoOpacity: '0.35', logoAlignment: 'bottom', logoPos: '-1 0.173' },
    info: ['0 0.72', '1 0.05', 'center'],
    band: ['0 0.623', '1 0.312'],
    floor: true,
    name: ['0.1 0.72', '0.8 0.07', 'center'],
    maker: ['0.1 0.79', '0.8 0.045', 'center'],
    count: ['0.1 0.835', '0.8 0.045', 'center'],
    console: ['0.5 0.17', '0.26 0.24'],
  },
  {
    id: 'fanned-cards',
    label: 'Fanned cards',
    description: 'Logos fanned out like a hand of cards, the selected one standing upright in the middle.',
    diagram: [...arc(0.5, 0.86, 0.5, -150, -30, 5, 0.14, 0.18), pic(0.39, 0.57, 0.22, 0.32), info(0.3, 0.06)],
    carousel: { type: 'horizontal_wheel', pos: '0 0.22', size: '1 0.7', logoSize: '0.14 0.2', maxLogoCount: '5', logoRotation: '35', logoRotationOrigin: '0.5 3.36', logoAlignment: 'top', logoScale: '1.2', minLogoOpacity: '0.6' },
    info: ['0 0.14', '1 0.05', 'center'],
    name: ['0.1 0.05', '0.8 0.07', 'center'],
    maker: ['0.1 0.12', '0.8 0.045', 'center'],
    count: ['0.1 0.165', '0.8 0.045', 'center'],
    console: ['0.5 0.73', '0.28 0.34'],
  },
  {
    id: 'gentle-curve',
    label: 'Gentle curve',
    description: 'Seven logos on a softly curving line across the middle of the screen.',
    diagram: [...arc(0.5, 2.03, 1.7, -105, -75, 7, 0.11, 0.09), pic(0.68, 0.66, 0.24, 0.26), info(0.06, 0.76)],
    carousel: { type: 'horizontal_wheel', pos: '0 0.24', size: '1 0.36', logoSize: '0.112 0.1', maxLogoCount: '5', logoRotation: '5.9', logoRotationOrigin: '0.5 26', logoAlignment: 'top', logoScale: '1.3' },
    info: ['0.06 0.88', '0.6 0.05', 'left'],
    name: ['0.06 0.74', '0.6 0.07', 'left'],
    maker: ['0.06 0.81', '0.6 0.045', 'left'],
    count: ['0.06 0.855', '0.6 0.045', 'left'],
    console: ['0.8 0.79', '0.26 0.3'],
  },
  {
    id: 'big-arrows',
    label: 'Big logo with arrows',
    description: 'One big logo in the middle with arrows either side, so it is clear you can scroll.',
    diagram: [pic(0.42, 0.06, 0.16, 0.18), { x: 0.2, y: 0.3, w: 0.6, h: 0.36, role: 'carousel' }, { x: 0.11, y: 0.44, w: 0.04, h: 0.08, role: 'art' }, { x: 0.85, y: 0.44, w: 0.04, h: 0.08, role: 'art' }, info(0.3, 0.72)],
    carousel: { type: 'horizontal', pos: '0.2 0.3', size: '0.6 0.36', logoSize: '0.4 0.26', maxLogoCount: '1', logoScale: '1.08' },
    info: ['0 0.7', '1 0.05', 'center'],
    band: ['0.18 0.28', '0.64 0.4'],
    name: ['0.1 0.71', '0.8 0.07', 'center'],
    maker: ['0.1 0.78', '0.8 0.045', 'center'],
    count: ['0.1 0.825', '0.8 0.045', 'center'],
    console: ['0.5 0.15', '0.22 0.2'],
    arrows: ['0.13 0.48', '0.87 0.48'],
  },
  {
    id: 'deep-wheel',
    label: 'Deep wheel',
    description: 'A tall wheel of logos on the left: the selected one big and bright, the others shrinking away as if further off.',
    diagram: [...arc(-0.75, 0.47, 0.98, -24, 24, 5, 0.2, 0.09), pic(0.56, 0.16, 0.38, 0.46), info(0.56, 0.8)],
    carousel: { type: 'vertical_wheel', pos: '0.02 0.014', size: '0.5 0.909', logoSize: '0.21 0.093', maxLogoCount: '7', logoScale: '1.54', minLogoOpacity: '0.35', logoRotation: '5.3', logoRotationOrigin: '-5 0.5' },
    info: ['0.55 0.88', '0.42 0.05', 'left'],
    name: ['0.55 0.66', '0.42 0.14', 'left', '0.046'],
    maker: ['0.55 0.8', '0.42 0.045', 'left'],
    count: ['0.55 0.845', '0.42 0.045', 'left'],
    console: ['0.75 0.39', '0.4 0.46'],
  },
  {
    id: 'dock',
    label: 'Dock',
    description: 'A row of small logos in a dock along the bottom; the selected one rises up big as you scroll.',
    diagram: [pic(0.28, 0.16, 0.44, 0.5), { x: 0.03, y: 0.78, w: 0.94, h: 0.13, role: 'carousel' }, info(0.06, 0.06)],
    carousel: { type: 'horizontal', pos: '0.04 0.7', size: '0.92 0.21', logoSize: '0.0975 0.11', maxLogoCount: '7', logoScale: '1.5', logoAlignment: 'bottom', minLogoOpacity: '0.6' },
    info: ['0.06 0.18', '0.6 0.05', 'left'],
    band: ['0.03 0.79', '0.94 0.125'],
    name: ['0.06 0.05', '0.6 0.07', 'left'],
    maker: ['0.06 0.12', '0.6 0.045', 'left'],
    count: ['0.06 0.165', '0.6 0.045', 'left'],
    console: ['0.5 0.45', '0.46 0.48'],
  },
  {
    id: 'orbit',
    label: 'Orbit',
    description: 'Logos circle round the console picture like moons; the selected one sits at the top.',
    diagram: [...arc(0.5, 0.43, 0.32, -250, 70, 9, 0.08, 0.08), pic(0.42, 0.31, 0.16, 0.24), info(0.3, 0.84)],
    carousel: { type: 'horizontal_wheel', pos: '0.2 0.061', size: '0.6 0.73', logoSize: '0.088 0.09', maxLogoCount: '5', logoRotation: '40', logoRotationOrigin: '0.5 3.944', logoAlignment: 'top', logoScale: '1.25', minLogoOpacity: '0.6' },
    info: ['0 0.86', '1 0.05', 'center'],
    name: ['0.1 0.785', '0.8 0.07', 'center'],
    maker: ['0.1 0.855', '0.8 0.045', 'center'],
    count: ['0.1 0.9', '0.8 0.045', 'center'],
    console: ['0.5 0.435', '0.19 0.28'],
  },
  {
    id: 'shelf',
    label: 'Shelf',
    description: 'Logos standing on a shelf across the middle, the selected one stepping forward.',
    diagram: [pic(0.36, 0.06, 0.28, 0.26), { x: 0, y: 0.4, w: 1, h: 0.24, role: 'carousel' }, { x: 0, y: 0.64, w: 1, h: 0.04, role: 'info' }, info(0.3, 0.74)],
    carousel: { type: 'horizontal', pos: '0 0.38', size: '1 0.297', logoSize: '0.15 0.13', maxLogoCount: '5', logoAlignment: 'bottom', logoPos: '-1 0.117', logoScale: '1.35' },
    info: ['0 0.72', '1 0.05', 'center'],
    band: ['0 0.627', '1 0.05'],
    floor: true,
    name: ['0.1 0.72', '0.8 0.07', 'center'],
    maker: ['0.1 0.79', '0.8 0.045', 'center'],
    count: ['0.1 0.835', '0.8 0.045', 'center'],
    console: ['0.5 0.19', '0.3 0.28'],
  },
  {
    id: 'center-column',
    label: 'Center column',
    description: 'A column of console logos down the middle, the name on the left and the picture on the right.',
    diagram: [{ x: 0.36, y: 0, w: 0.28, h: 1, role: 'carousel' }, pic(0.7, 0.24, 0.26, 0.44), info(0.04, 0.46, 0.28)],
    carousel: { type: 'vertical', pos: '0.36 0', size: '0.28 1', logoSize: '0.2 0.09', maxLogoCount: '7' },
    info: ['0.03 0.6', '0.31 0.05', 'right'],
    band: ['0.36 0', '0.28 1'],
    // Long names get up to three lines in the narrow side column.
    name: ['0.03 0.33', '0.31 0.17', 'right', '0.044'],
    maker: ['0.03 0.5', '0.31 0.045', 'right'],
    count: ['0.03 0.545', '0.31 0.045', 'right'],
    console: ['0.82 0.46', '0.3 0.5'],
  },
  {
    id: 'corner-wheel',
    label: 'Corner wheel',
    description: 'Console logos sweep round the bottom-right corner like a dial, a big console picture top-left.',
    diagram: [...arc(1.2, 1.2, 0.72, 200, 250, 5, 0.13, 0.08), pic(0.06, 0.1, 0.4, 0.5), info(0.05, 0.68)],
    // Every logo sits on one spot and turns round a point just past the bottom-right corner, so
    // they sweep round it; the selected one points at the corner from straight up-left.
    carousel: { type: 'vertical_wheel', pos: '0.497 0.112', size: '0.492 0.88', logoSize: '0.13 0.078', maxLogoCount: '5', logoScale: '1.35', logoRotation: '14.7', logoRotationOrigin: '3.04 6.85' },
    info: ['0.05 0.84', '0.42 0.05', 'left'],
    name: ['0.05 0.63', '0.42 0.14', 'left', '0.046'],
    maker: ['0.05 0.77', '0.42 0.045', 'left'],
    count: ['0.05 0.815', '0.42 0.045', 'left'],
    console: ['0.26 0.34', '0.42 0.46'],
  },
  {
    id: 'tall-cards',
    label: 'Tall cards',
    description: 'A row of tall portrait cards, like game boxes standing side by side.',
    diagram: [...cells(0.04, 0.28, 0.92, 0.58, 5, 1), info(0.3, 0.1)],
    // RetroBat works out how many cards fit from cellProportion (width / height of one card) when
    // autoLayout leaves the columns at 0: five on a 16:9 screen, four on 4:3, always tall.
    grid: { pos: '0.04 0.262', size: '0.92 0.616', padding: '0.012 0.035 0.012 0.035', autoLayout: '0 1', cellProportion: '0.52', margin: '0.012 0', scrollDirection: 'horizontal', centerSelection: 'true', autoLayoutSelectedZoom: '1.06' },
    info: ['0 0.88', '1 0.05', 'center'],
    name: ['0.15 0.04', '0.7 0.08', 'center', '0.056'],
    maker: ['0.15 0.12', '0.7 0.045', 'center'],
    count: ['0.15 0.165', '0.7 0.045', 'center'],
    console: ['0.91 0.175', '0.12 0.13'],
    noConsole: true,
  },
  {
    id: 'side-grid',
    label: 'Side grid',
    description: 'A compact 3 × 3 grid of tiles on the right, a big console picture and details on the left.',
    diagram: [...cells(0.5, 0.1, 0.46, 0.78, 3, 3), pic(0.06, 0.14, 0.38, 0.42), info(0.04, 0.66)],
    grid: { pos: '0.5 0.11', size: '0.46 0.77', autoLayout: '3 3', margin: '0.012 0.022', scrollDirection: 'vertical', centerSelection: 'false' },
    info: ['0.04 0.86', '0.42 0.05', 'left'],
    name: ['0.04 0.61', '0.42 0.14', 'left', '0.046'],
    maker: ['0.04 0.75', '0.42 0.045', 'left'],
    count: ['0.04 0.795', '0.42 0.045', 'left'],
    console: ['0.25 0.35', '0.4 0.44'],
  },
  {
    id: 'billboard',
    label: 'Billboard',
    description: "A game's artwork fills the screen, with one big console logo and the name in the lower-left, like a movie poster.",
    diagram: [{ x: 0, y: 0, w: 1, h: 1, role: 'art' }, { x: 0.06, y: 0.46, w: 0.36, h: 0.22, role: 'carousel' }, info(0.05, 0.74)],
    carousel: { type: 'horizontal', pos: '0.04 0.44', size: '0.42 0.26', logoSize: '0.34 0.2', maxLogoCount: '1', logoScale: '1.05' },
    info: ['0.05 0.88', '0.5 0.05', 'left'],
    name: ['0.05 0.715', '0.72 0.07', 'left', '0.046'],
    maker: ['0.05 0.79', '0.5 0.045', 'left'],
    count: ['0.05 0.835', '0.5 0.045', 'left'],
    console: ['0.87 0.23', '0.18 0.2'],
    art: 'FF',
    fade: true,
    noConsole: true,
  },
];

/**
 * Columns and rows of a RetroBat imagegrid. An autoLayout of 0 columns (or rows) is worked out
 * from the grid's shape and cellProportion (one tile's width / height), as RetroBat's
 * ImageGridComponent does; `w` and `h` are the grid's size in pixels.
 */
export function gridCounts(autoLayout: string | undefined, w: number, h: number, cellProportion?: string): [number, number] {
  const [c, r] = (autoLayout ?? '').trim().split(/\s+/).filter(Boolean).map(Number);
  let cols = Number.isFinite(c) ? c : 4;
  let rows = Number.isFinite(r) ? r : 3;
  const prop = Number(cellProportion) || 1;
  const shape = h > 0 ? w / h : 16 / 9;
  if (rows === 0) rows = Math.round((cols / shape) * prop);
  else if (cols === 0) cols = Math.round((rows * shape) / prop);
  return [Math.max(1, Math.round(cols)), Math.max(1, Math.round(rows))];
}

/**
 * Where the layouts changed in #82 put things before (placement 1, see LAYOUT_REV in designs.ts).
 * Themes made then keep it until a layout is picked again, so these numbers never change.
 */
const BEFORE_82: Record<string, Partial<SystemLayout>> = {
  'wheel-right': {
    carousel: { type: 'vertical_wheel', pos: '0.6 0', size: '0.4 1', logoSize: '0.24 0.11', maxLogoCount: '5', logoRotation: '-7', logoRotationOrigin: '4 0.5' },
    band: ['0.6 0', '0.4 1'],
    name: ['0.05 0.76', '0.5 0.07', 'left'],
    maker: ['0.05 0.83', '0.5 0.04', 'left'],
    count: ['0.05 0.875', '0.5 0.04', 'left'],
    console: ['0.3 0.42', '0.44 0.46'],
  },
  'carousel-bottom': {
    carousel: { type: 'horizontal', pos: '0 0.73', size: '1 0.2', logoSize: '0.16 0.11', maxLogoCount: '5' },
    band: ['0 0.72', '1 0.22'],
    name: ['0.1 0.6', '0.8 0.07', 'center'],
    maker: ['0.1 0.665', '0.8 0.04', 'center'],
    count: ['0.1 0.94', '0.8 0.03', 'center'],
    console: ['0.5 0.34', '0.5 0.44'],
  },
  'list-right': {
    carousel: { type: 'vertical', pos: '0.7 0', size: '0.3 1', logoSize: '0.24 0.1', maxLogoCount: '7' },
    band: ['0.7 0', '0.3 1'],
    name: ['0.04 0.74', '0.62 0.07', 'left'],
    maker: ['0.04 0.81', '0.62 0.04', 'left'],
    count: ['0.04 0.855', '0.62 0.04', 'left'],
    console: ['0.35 0.4', '0.5 0.5'],
  },
  'grid-wall': {
    grid: { pos: '0.04 0.05', size: '0.92 0.8', autoLayout: '6 4', margin: '0.008 0.014', scrollDirection: 'vertical', centerSelection: 'false' },
    name: ['0.04 0.865', '0.5 0.055', 'left', '0.04'],
    maker: ['0.04 0.915', '0.5 0.035', 'left'],
    count: ['0.5 0.875', '0.36 0.04', 'right'],
    console: ['0.93 0.9', '0.08 0.1'],
  },
  'fanned-cards': {
    carousel: { type: 'horizontal_wheel', pos: '0.1 0.22', size: '0.8 0.62', logoSize: '0.12 0.16', maxLogoCount: '5', logoRotation: '18', logoRotationOrigin: '0.5 3.2', logoAlignment: 'top', logoScale: '1.2', minLogoOpacity: '0.6' },
    name: ['0.1 0.06', '0.8 0.07', 'center'],
    maker: ['0.1 0.13', '0.8 0.04', 'center'],
    count: ['0.1 0.88', '0.8 0.04', 'center'],
    console: ['0.11 0.8', '0.16 0.2'],
  },
  'gentle-curve': {
    carousel: { type: 'horizontal_wheel', pos: '0 0.24', size: '1 0.46', logoSize: '0.13 0.1', maxLogoCount: '7', logoRotation: '6', logoRotationOrigin: '0.5 9', logoAlignment: 'top', logoScale: '1.35' },
    name: ['0.06 0.74', '0.6 0.07', 'left'],
    maker: ['0.06 0.81', '0.6 0.04', 'left'],
    count: ['0.06 0.855', '0.6 0.04', 'left'],
    console: ['0.8 0.79', '0.26 0.3'],
  },
  'dock': {
    carousel: { type: 'horizontal', pos: '0.1 0.78', size: '0.8 0.18', logoSize: '0.075 0.085', maxLogoCount: '9', logoScale: '1.9', logoAlignment: 'bottom', minLogoOpacity: '0.6' },
    band: ['0.08 0.85', '0.84 0.11'],
    name: ['0.06 0.05', '0.6 0.07', 'left'],
    maker: ['0.06 0.12', '0.6 0.04', 'left'],
    count: ['0.06 0.165', '0.6 0.04', 'left'],
    console: ['0.5 0.45', '0.46 0.48'],
  },
  'orbit': {
    carousel: { type: 'horizontal_wheel', pos: '0.25 0.03', size: '0.5 0.7', logoSize: '0.1 0.09', maxLogoCount: '9', logoRotation: '32', logoRotationOrigin: '0.5 3.4', logoAlignment: 'top', logoScale: '1.3' },
    name: ['0.1 0.76', '0.8 0.07', 'center'],
    maker: ['0.1 0.83', '0.8 0.04', 'center'],
    count: ['0.1 0.875', '0.8 0.04', 'center'],
    console: ['0.5 0.42', '0.2 0.24'],
  },
  'carousel-middle': {
    maker: ['0.1 0.73', '0.8 0.04', 'center'],
    count: ['0.1 0.775', '0.8 0.04', 'center'],
  },
  'wheel-left': {
    carousel: { type: 'vertical_wheel', pos: '0 0', size: '0.4 1', logoSize: '0.24 0.11', maxLogoCount: '5', logoRotation: '7', logoRotationOrigin: '-3 0.5' },
    band: ['0 0', '0.4 1'],
    name: ['0.46 0.76', '0.5 0.07', 'right'],
    maker: ['0.46 0.83', '0.5 0.04', 'right'],
    count: ['0.46 0.875', '0.5 0.04', 'right'],
  },
  'carousel-top': {
    carousel: { type: 'horizontal', pos: '0 0.06', size: '1 0.2', logoSize: '0.16 0.11', maxLogoCount: '5' },
    band: ['0 0.05', '1 0.22'],
    name: ['0.56 0.5', '0.4 0.07', 'left'],
    maker: ['0.56 0.57', '0.4 0.04', 'left'],
    count: ['0.56 0.615', '0.4 0.04', 'left'],
    console: ['0.3 0.62', '0.42 0.46'],
  },
  'cover-flow': {
    carousel: { type: 'horizontal', pos: '0 0.32', size: '1 0.36', logoSize: '0.18 0.18', maxLogoCount: '5', logoScale: '1.5', minLogoOpacity: '0.3' },
    maker: ['0.1 0.79', '0.8 0.04', 'center'],
    count: ['0.1 0.835', '0.8 0.04', 'center'],
    console: ['0.5 0.16', '0.24 0.2'],
  },
  'spotlight': {
    carousel: { type: 'horizontal', pos: '0.25 0.36', size: '0.5 0.3', logoSize: '0.38 0.24', maxLogoCount: '1', logoScale: '1.1' },
    band: ['0.22 0.34', '0.56 0.34'],
    art: '40',
    maker: ['0.1 0.78', '0.8 0.04', 'center'],
    count: ['0.1 0.825', '0.8 0.04', 'center'],
    console: ['0.5 0.19', '0.26 0.24'],
  },
  'arc-bottom': {
    carousel: { type: 'horizontal_wheel', pos: '0 0.52', size: '1 0.48', logoSize: '0.18 0.13', maxLogoCount: '5', logoRotation: '20', logoRotationOrigin: '0.5 8', logoAlignment: 'top' },
    name: ['0.05 0.06', '0.6 0.07', 'left'],
    maker: ['0.05 0.13', '0.6 0.04', 'left'],
    count: ['0.55 0.08', '0.4 0.04', 'right'],
    console: ['0.5 0.31', '0.36 0.34'],
  },
  'arc-top': {
    carousel: { type: 'horizontal_wheel', pos: '0 0', size: '1 0.46', logoSize: '0.18 0.13', maxLogoCount: '5', logoRotation: '-20', logoRotationOrigin: '0.5 -7', logoAlignment: 'bottom' },
    name: ['0.06 0.6', '0.46 0.07', 'left'],
    maker: ['0.06 0.67', '0.46 0.04', 'left'],
    count: ['0.06 0.715', '0.46 0.04', 'left'],
  },
  'list-left': {
    carousel: { type: 'vertical', pos: '0 0', size: '0.3 1', logoSize: '0.24 0.1', maxLogoCount: '7' },
    band: ['0 0', '0.3 1'],
    maker: ['0.36 0.81', '0.6 0.04', 'left'],
    count: ['0.36 0.855', '0.6 0.04', 'left'],
  },
  'channel-grid': {
    grid: { pos: '0.075 0.08', size: '0.85 0.56', autoLayout: '4 3', margin: '0.014 0.028', scrollDirection: 'vertical', centerSelection: 'false' },
    maker: ['0.075 0.76', '0.6 0.04', 'left'],
    count: ['0.075 0.8', '0.6 0.04', 'left'],
    console: ['0.84 0.78', '0.22 0.24'],
  },
  'grid-shelf': {
    grid: { pos: '0.06 0.24', size: '0.88 0.5', autoLayout: '5 2', margin: '0.012 0.026', scrollDirection: 'horizontal', centerSelection: 'false' },
    name: ['0.06 0.07', '0.7 0.08', 'left', '0.056'],
    maker: ['0.06 0.15', '0.7 0.04', 'left'],
    count: ['0.06 0.79', '0.6 0.04', 'left'],
    console: ['0.88 0.85', '0.16 0.18'],
  },
  'tile-row': {
    maker: ['0.05 0.68', '0.6 0.04', 'left'],
    count: ['0.05 0.725', '0.6 0.04', 'left'],
  },
  'big-tiles': {
    grid: { pos: '0.04 0.3', size: '0.92 0.36', autoLayout: '5 1', margin: '0.016 0', scrollDirection: 'horizontal', centerSelection: 'true', autoLayoutSelectedZoom: '1.12' },
    name: ['0.1 0.1', '0.8 0.08', 'center', '0.06'],
    maker: ['0.1 0.19', '0.8 0.04', 'center'],
    count: ['0.1 0.72', '0.8 0.04', 'center'],
    console: ['0.5 0.84', '0.2 0.16'],
  },
  'coverflow-3d': {
    carousel: { type: 'horizontal', pos: '0 0.34', size: '1 0.34', logoSize: '0.12 0.15', maxLogoCount: '7', logoScale: '1.9', minLogoOpacity: '0.18' },
    band: ['0 0.6', '1 0.09'],
    maker: ['0.1 0.79', '0.8 0.04', 'center'],
    count: ['0.1 0.835', '0.8 0.04', 'center'],
  },
  'big-arrows': {
    maker: ['0.1 0.78', '0.8 0.04', 'center'],
    count: ['0.1 0.825', '0.8 0.04', 'center'],
  },
  'deep-wheel': {
    carousel: { type: 'vertical_wheel', pos: '0.02 0', size: '0.5 1', logoSize: '0.2 0.09', maxLogoCount: '7', logoScale: '1.7', minLogoOpacity: '0.15', logoRotation: '9', logoRotationOrigin: '-2.4 0.5' },
    name: ['0.55 0.72', '0.42 0.07', 'left'],
    maker: ['0.55 0.79', '0.42 0.04', 'left'],
    count: ['0.55 0.835', '0.42 0.04', 'left'],
    console: ['0.75 0.4', '0.4 0.44'],
  },
  'shelf': {
    carousel: { type: 'horizontal', pos: '0 0.38', size: '1 0.26', logoSize: '0.15 0.13', maxLogoCount: '5', logoAlignment: 'bottom', logoScale: '1.35' },
    band: ['0 0.635', '1 0.05'],
    maker: ['0.1 0.79', '0.8 0.04', 'center'],
    count: ['0.1 0.835', '0.8 0.04', 'center'],
  },
  'center-column': {
    maker: ['0.03 0.51', '0.31 0.04', 'right'],
    count: ['0.03 0.555', '0.31 0.04', 'right'],
  },
  'corner-wheel': {
    carousel: { type: 'vertical_wheel', pos: '0.505 0.12', size: '0.495 0.88', logoSize: '0.2 0.1', maxLogoCount: '5', logoRotation: '20', logoRotationOrigin: '1.53 4.17' },
    name: ['0.05 0.66', '0.42 0.12', 'left', '0.046'],
    maker: ['0.05 0.79', '0.42 0.04', 'left'],
    count: ['0.05 0.835', '0.42 0.04', 'left'],
  },
  'tall-cards': {
    grid: { pos: '0.04 0.25', size: '0.92 0.5', autoLayout: '0 1', cellProportion: '0.62', margin: '0.012 0', scrollDirection: 'horizontal', centerSelection: 'true', autoLayoutSelectedZoom: '1.06' },
    name: ['0.15 0.06', '0.7 0.08', 'center', '0.056'],
    maker: ['0.15 0.15', '0.7 0.04', 'center'],
    count: ['0.15 0.8', '0.7 0.04', 'center'],
  },
  'side-grid': {
    grid: { pos: '0.5 0.1', size: '0.46 0.78', autoLayout: '3 3', margin: '0.012 0.022', scrollDirection: 'vertical', centerSelection: 'false' },
    name: ['0.04 0.63', '0.42 0.12', 'left', '0.046'],
    maker: ['0.04 0.76', '0.42 0.04', 'left'],
    count: ['0.04 0.805', '0.42 0.04', 'left'],
  },
  'billboard': {
    maker: ['0.05 0.79', '0.5 0.04', 'left'],
    count: ['0.05 0.835', '0.5 0.04', 'left'],
  },
};

/** A layout by id, with the placement `rev` had (the newest when not given). */
export function systemLayout(id: string, rev = Infinity): SystemLayout | undefined {
  const l = SYSTEM_LAYOUTS.find((x) => x.id === id);
  return l && rev < 2 && BEFORE_82[id] ? { ...l, noConsole: undefined, ...BEFORE_82[id] } : l;
}
