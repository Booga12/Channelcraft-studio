// Where the game list layouts put things now (#83): text big enough to read from the couch, the
// clock's corner left free on flipped screens too, and names on a panel or a darkened area.
// Themes made before this keep the placement they were made with, in gameScreen() (designs.ts),
// until a layout is picked again; each screen notes which one it has (LAYOUT_REV).

import type { DesignEl, DesignVar } from './designs';
import type { GameArchetype } from './gameLayouts';
import { CART_TALL_LABEL, POSTCARD_PHOTO, PROP_BOX, TV_SCREEN, WINDOW_BAR, within, type Box } from './designArt';

type Extra = Record<string, string>;

/** What gameScreen() draws a design's parts with. */
export interface GameKit {
  video: boolean;
  art: string;
  /** The design's own logo animation. */
  logoAnim?: string;
  colour: (name: DesignVar) => string;
  fanart: (opacityHex: string) => DesignEl;
  panel: (name: string, pos: string, size: string, z?: number, colour?: string) => DesignEl;
  list: (pos: string, size: string, align?: string) => DesignEl;
  boxart: (pos: string, max: string, z?: number, extra?: Extra) => DesignEl;
  screenshot: (pos: string, max: string, extra?: Extra) => DesignEl;
  marquee: (pos: string, max: string, origin?: string) => DesignEl;
  title: (pos: string, size: string, fs?: string, align?: string, lineSpacing?: string) => DesignEl;
  desc: (pos: string, size: string, fs?: number) => DesignEl;
  details: (x: number, y: number, w: number, step?: number) => DesignEl[];
  /** The console logo, and its name (on up to two lines) where there's no logo picture. */
  logo: (pos: string, origin: string, max: string, nameSize?: string) => DesignEl[];
  vs: (pos: string, size: string) => DesignEl;
  prop: (name: string, file: string, b: Box, z: number, centred?: boolean) => DesignEl;
  rot: (e: DesignEl, deg: number) => DesignEl;
  straight: (e: DesignEl) => DesignEl;
  /** Width of the title font's capitals, in font sizes. */
  capital: number;
}

const r3 = (n: number) => String(Math.round(n * 1000) / 1000);
const mid = (b: Box) => `${r3(b.x + b.w / 2)} ${r3(b.y + b.h / 2)}`;

/** Capitals wider than this are written smaller on the trading card. */
const CARD_LETTER = 0.62;

/** Parts a layout leaves out. Said out loud: RetroBat draws its own where a theme is silent. */
const TYPES: Record<string, string> = { md_image: 'image', md_video: 'video', md_marquee: 'image' };
const without = (...names: string[]): DesignEl[] => names.map((n) => ({ type: TYPES[n] ?? 'text', name: n, props: { visible: 'false' } }));

/** A game list layout's parts, where they go now. */
export function placeGame(k: GameKit, archetype: GameArchetype): DesignEl[] {
  const { fanart, panel, list, boxart, screenshot, marquee, title, desc, details, logo, prop, rot, straight } = k;
  const listPanel = k.colour('designListPanel');
  // Top left on flipped screens too: the mirrored spot is RetroBat's clock.
  const corner = (y = 0.03, h = 0.065, max = 0.22, nameW = 0.3) => logo(`0.04 ${y}`, '0 0', `${max} ${h}`, `${nameW} ${h}`).map((e) => ({ ...e, keepSide: true }));
  // Behind the clock over full-screen art, in the design's background colour, so it always reads.
  const clockShade: DesignEl = { type: 'image', name: 'ccs_clockshade', props: { pos: '0.7 0', size: '0.3 0.16', path: `${k.art}/clock-shade.png`, zIndex: '2.5' }, keepSide: true };
  // A cover standing on its own reflection: placed by its foot, so a wide cover still touches it.
  const standing = (x: number, foot: number, max: string, alpha: string): DesignEl[] => {
    const r = straight(boxart(`${x} ${foot}`, max, 31, { origin: '0.5 0', flipY: 'true', color: `FFFFFF${alpha}` }));
    return [boxart(`${x} ${foot}`, max, 32, { origin: '0.5 1' }), { ...r, name: 'ccs_reflection', anim: undefined }];
  };

  // Text that belongs together, `w` wide from `x`: on flipped screens it moves as one, so it reads
  // in the same order (name, details, then the story) and keeps one left edge.
  const block = (x: number, w: number, els: DesignEl[]): DesignEl[] => els.map((e) => ({ ...e, group: [x, w] as [number, number] }));

  switch (archetype) {
    case 'showcase':
      // Everything to read in a panel on the left; the cover and its reflection have the middle.
      return [
        fanart('20'),
        ...corner(),
        panel('ccs_infopanel', '0.03 0.12', '0.3 0.81', 10),
        marquee('0.18 0.14', '0.24 0.08', '0.5 0'),
        title('0.045 0.235', '0.27 0.055', '0.034'),
        ...details(0.045, 0.3, 0.27, 0.036),
        screenshot('0.18 0.57', '0.24 0.2'),
        desc('0.045 0.695', '0.27 0.22'),
        ...standing(0.53, 0.78, '0.36 0.64', '2E'),
        panel('ccs_listpanel', '0.74 0.1', '0.23 0.82', 20, listPanel),
        list('0.75 0.12', '0.21 0.78'),
      ];
    case 'hero':
      return [
        fanart('FF'),
        clockShade,
        marquee('0.05 0.11', '0.36 0.24', '0 0'),
        panel('ccs_heroband', '0 0.42', '1 0.58', 5, listPanel),
        ...logo('0.05 0.435', '0 0', '0.3 0.055', '0.4 0.055'),
        list('0.05 0.51', '0.42 0.42'),
        boxart('0.595 0.68', '0.17 0.44'),
        title('0.7 0.45', '0.26 0.06', '0.038'),
        ...details(0.7, 0.52, 0.26, 0.036),
        desc('0.7 0.675', '0.26 0.25'),
        ...without(k.video ? 'md_video' : 'md_image'),
      ];
    case 'sidebar':
      return [
        fanart('FF'),
        clockShade,
        // Wide enough for the button hints, which would otherwise straddle its edge.
        panel('ccs_listpanel', '0 0', '0.36 1', 20, listPanel),
        // Below the clock's line, so it stays in the panel on either side.
        ...logo('0.03 0.095', '0 0', '0.3 0.065'),
        list('0.02 0.18', '0.32 0.75'),
        marquee('0.4 0.06', '0.24 0.1', '0 0'),
        screenshot('0.84 0.32', '0.22 0.26'),
        panel('ccs_infopanel', '0.39 0.6', '0.58 0.34', 10),
        boxart('0.465 0.77', '0.12 0.29'),
        title('0.54 0.615', '0.41 0.055', '0.04'),
        ...details(0.54, 0.675, 0.41, 0.034),
        desc('0.54 0.82', '0.41 0.11'),
      ];
    case 'tvguide':
      return [
        fanart('22'),
        ...corner(0.02, 0.06, 0.18),
        screenshot('0.255 0.32', '0.43 0.42'),
        boxart('0.57 0.32', '0.17 0.4'),
        ...block(0.675, 0.285, [
          title('0.675 0.1', '0.285 0.055', '0.036'),
          marquee('0.675 0.16', '0.2 0.07', '0 0'),
          ...details(0.675, 0.245, 0.285, 0.034),
          desc('0.675 0.395', '0.285 0.16'),
        ]),
        panel('ccs_listpanel', '0.04 0.58', '0.92 0.34', 20, listPanel),
        list('0.06 0.6', '0.88 0.3'),
      ];
    case 'trading-card':
      return [
        fanart('1A'),
        ...corner(0.025),
        rot(panel('ccs_cardpanel', '0.07 0.12', '0.32 0.78', 8, k.colour('designAccent')), -4),
        rot(boxart('0.225 0.435', '0.28 0.57'), -4),
        // Along the card's own lean. On two lines or more: RetroBat doesn't stop at the box, so a
        // wide font is written smaller, or a long name would run off the card.
        rot(title('0.1 0.75', '0.28 0.11', r3(0.04 * Math.min(1, CARD_LETTER / k.capital)), 'center', '1.2'), -4),
        panel('ccs_infopanel', '0.42 0.12', '0.24 0.8', 10),
        marquee('0.54 0.14', '0.2 0.07', '0.5 0'),
        screenshot('0.54 0.31', '0.2 0.15'),
        ...details(0.43, 0.41, 0.22, 0.034),
        desc('0.43 0.565', '0.22 0.33'),
        panel('ccs_listpanel', '0.69 0.12', '0.28 0.8', 20, listPanel),
        list('0.705 0.14', '0.25 0.76'),
      ];
    case 'manga-spread':
      return [
        fanart('1A'),
        ...corner(0.025, 0.06),
        rot(panel('ccs_coverpanel', '0.04 0.12', '0.3 0.56', 8), -3),
        rot(boxart('0.19 0.4', '0.24 0.48'), -3),
        marquee('0.19 0.76', '0.24 0.1', '0.5 0'),
        rot(panel('ccs_shotpanel', '0.37 0.1', '0.3 0.34', 8), 2),
        rot(screenshot('0.52 0.27', '0.26 0.28'), 2),
        rot(panel('ccs_infopanel', '0.37 0.47', '0.3 0.46', 8), -1.5),
        title('0.385 0.485', '0.27 0.055', '0.036'),
        ...details(0.385, 0.545, 0.27, 0.034),
        desc('0.385 0.71', '0.27 0.2'),
        // Straight, like the list on it.
        panel('ccs_listpanel', '0.7 0.1', '0.27 0.82', 20, listPanel),
        list('0.715 0.12', '0.24 0.78'),
      ];
    case 'versus':
      return [
        fanart('22'),
        // Between the cover and the details, and flipped with them.
        { type: 'image', name: 'ccs_slash', props: { pos: '0 0', size: '1 1', path: `${k.art}/slash-narrow.png`, color: k.colour('designAccent'), opacity: '0.4', zIndex: '4' }, flipArt: true },
        ...corner(),
        boxart('0.18 0.48', '0.28 0.62'),
        k.vs('0.284 0.79', '0.1 0.1'),
        title('0.43 0.14', '0.28 0.06', '0.036'),
        marquee('0.43 0.21', '0.2 0.07', '0 0'),
        ...details(0.43, 0.295, 0.28, 0.035),
        screenshot('0.57 0.56', '0.28 0.2'),
        desc('0.43 0.69', '0.28 0.23'),
        panel('ccs_listpanel', '0.73 0.12', '0.24 0.8', 20, listPanel),
        list('0.74 0.14', '0.22 0.76'),
      ];
    case 'marquee-top':
      return [
        fanart('1E'),
        ...corner(0.03, 0.075, 0.18, 0.2),
        { ...marquee('0.5 0.03', '0.5 0.18', '0.5 0'), anim: k.logoAnim ?? 'breathe' },
        panel('ccs_listpanel', '0.335 0.25', '0.33 0.67', 20, listPanel),
        list('0.35 0.27', '0.3 0.63', 'center'),
        boxart('0.17 0.43', '0.26 0.36'),
        title('0.035 0.625', '0.27 0.055', '0.034'),
        ...details(0.035, 0.695, 0.27, 0.038),
        screenshot('0.83 0.42', '0.27 0.34'),
        desc('0.695 0.625', '0.27 0.3', 0.026),
      ];
    case 'terminal':
      return [
        fanart('10'),
        ...corner(),
        panel('ccs_listpanel', '0.03 0.12', '0.49 0.8', 20, listPanel),
        list('0.05 0.14', '0.45 0.76'),
        panel('ccs_infopanel', '0.55 0.12', '0.42 0.8', 10),
        title('0.57 0.14', '0.38 0.055', '0.038'),
        ...details(0.57, 0.21, 0.38, 0.036),
        boxart('0.65 0.5', '0.16 0.26'),
        screenshot('0.85 0.5', '0.2 0.24'),
        desc('0.57 0.655', '0.38 0.25'),
        ...without('md_marquee'),
      ];
    case 'handheld':
      // No description: the column beside the console is too narrow for text you can read.
      return [
        fanart('16'),
        ...logo('0.5 0.01', '0.5 0', '0.3 0.06', '0.32 0.06'),
        panel('ccs_device', '0.22 0.08', '0.56 0.86', 6),
        panel('ccs_screen', '0.27 0.13', '0.46 0.5', 8, k.colour('designBackground')),
        list('0.29 0.15', '0.42 0.46', 'center'),
        title('0.27 0.665', '0.46 0.065', '0.038', 'center'),
        panel('ccs_dpad_h', '0.29 0.825', '0.08 0.025', 9, k.colour('designDimText')),
        panel('ccs_dpad_v', '0.3175 0.7875', '0.025 0.1', 9, k.colour('designDimText')),
        panel('ccs_btn_a', '0.65 0.8', '0.035 0.06', 9, k.colour('designAccent')),
        panel('ccs_btn_b', '0.6 0.83', '0.035 0.06', 9, k.colour('designAccent')),
        boxart('0.11 0.37', '0.18 0.44'),
        marquee('0.11 0.64', '0.18 0.1', '0.5 0'),
        screenshot('0.89 0.29', '0.18 0.26'),
        ...details(0.795, 0.48, 0.19, 0.055),
        ...without('md_description'),
      ];
    case 'scrapbook':
      return [
        fanart('18'),
        ...corner(),
        rot(boxart('0.2 0.36', '0.22 0.42'), -6),
        rot(screenshot('0.46 0.3', '0.24 0.24'), 4),
        rot(marquee('0.36 0.49', '0.2 0.08', '0 0'), -3),
        ...block(0.06, 0.53, [
          rot(title('0.06 0.605', '0.5 0.07', '0.05'), -2),
          ...details(0.06, 0.705, 0.24, 0.04),
          desc('0.33 0.705', '0.26 0.2', 0.025),
        ]),
        rot(panel('ccs_listpanel', '0.62 0.1', '0.35 0.82', 20, listPanel), 2),
        list('0.64 0.13', '0.31 0.76'),
      ];
    case 'magazine-cover':
      return [
        fanart('16'),
        title('0.04 0.085', '0.6 0.1', '0.08'),
        marquee('0.04 0.195', '0.2 0.06', '0 0'),
        boxart('0.22 0.59', '0.32 0.64'),
        ...details(0.41, 0.21, 0.24, 0.036),
        desc('0.41 0.365', '0.24 0.325'),
        screenshot('0.53 0.815', '0.24 0.19'),
        // The console's name heads the list, inside its panel on either side.
        panel('ccs_listpanel', '0.69 0.1', '0.28 0.82', 20, listPanel),
        ...logo('0.705 0.115', '0 0', '0.25 0.065'),
        list('0.705 0.195', '0.25 0.71'),
      ];
    case 'tv-set': {
      const screen = within(PROP_BOX.tv, TV_SCREEN);
      return [
        fanart('18'),
        ...corner(0.02, 0.06, 0.18),
        prop('ccs_tv', 'tv.svg', PROP_BOX.tv, 8),
        screenshot(mid(screen), `${r3(screen.w - 0.02)} ${r3(screen.h - 0.025)}`),
        panel('ccs_shelf', '0.03 0.7', '0.6 0.23', 10),
        boxart('0.1 0.815', '0.09 0.19'),
        ...block(0.17, 0.445, [
          title('0.17 0.705', '0.44 0.05', '0.036'),
          ...details(0.17, 0.765, 0.21, 0.036),
          desc('0.395 0.765', '0.22 0.155'),
        ]),
        panel('ccs_listpanel', '0.65 0.1', '0.32 0.82', 20, listPanel),
        list('0.665 0.12', '0.29 0.78'),
        ...without('md_marquee'),
      ];
    }
    case 'desktop': {
      const info = PROP_BOX.windowInfo;
      const win = PROP_BOX.windowList;
      const bar = WINDOW_BAR / 1080;
      const inBar = (b: Box) => `${r3(b.x + 0.016)} ${r3(b.y + 0.006)}`;
      const barW = (b: Box) => r3(b.w - 0.1);
      const onBar = (e: DesignEl): DesignEl => straight({ ...e, props: { ...e.props, color: k.colour('designSelectedText') } });
      const [mark, name] = logo(inBar(win), '0 0', `${barW(win)} ${r3(bar - 0.012)}`);
      return [
        fanart('14'),
        prop('ccs_window_info', 'window-info.svg', info, 8),
        onBar(title(inBar(info), `${barW(info)} ${r3(bar - 0.008)}`, '0.028')),
        boxart('0.155 0.35', '0.17 0.36'),
        screenshot('0.43 0.29', '0.28 0.22'),
        marquee('0.43 0.48', '0.24 0.08', '0.5 0.5'),
        ...details(0.07, 0.565, 0.5, 0.036),
        desc('0.07 0.72', '0.5 0.18'),
        prop('ccs_window_list', 'window-list.svg', win, 8),
        mark,
        // One line in the thin title bar.
        onBar({ ...name, props: { ...name.props, size: `${barW(win)} ${r3(bar - 0.008)}`, fontSize: '0.026' } }),
        list(`${r3(win.x + 0.015)} ${r3(win.y + bar + 0.02)}`, `${r3(win.w - 0.03)} ${r3(win.h - bar - 0.04)}`),
      ];
    }
    case 'cartridge': {
      // A tall label, so an upright cover nearly fills it.
      const label = within(PROP_BOX.cartridgeTall, CART_TALL_LABEL);
      return [
        fanart('16'),
        ...corner(0.012, 0.055, 0.18),
        prop('ccs_cartridge', 'cartridge-tall.svg', PROP_BOX.cartridgeTall, 8),
        straight(boxart(mid(label), `${r3(label.w - 0.016)} ${r3(label.h - 0.025)}`)),
        screenshot('0.475 0.27', '0.27 0.3'),
        marquee('0.475 0.555', '0.24 0.13', '0.5 0.5'),
        panel('ccs_infopanel', '0.03 0.69', '0.6 0.24', 10),
        ...block(0.05, 0.56, [
          title('0.05 0.695', '0.56 0.055', '0.038'),
          ...details(0.05, 0.76, 0.3, 0.034),
          desc('0.37 0.76', '0.24 0.16'),
        ]),
        panel('ccs_listpanel', '0.65 0.1', '0.32 0.82', 20, listPanel),
        list('0.665 0.12', '0.29 0.78'),
      ];
    }
    case 'postcard': {
      // Low enough that its raised corner stays off the clock on flipped screens.
      const front = PROP_BOX.postcardLow;
      const photo = within(front, POSTCARD_PHOTO);
      const stamp = PROP_BOX.stamp;
      // The first address line of postcard-back.svg; the rows between the lines are 0.03 apart.
      const line = 0.745;
      return [
        fanart('16'),
        ...corner(0.015, 0.06, 0.18),
        rot(prop('ccs_postcard', 'postcard-front.svg', front, 8, true), -3),
        rot(screenshot(mid(photo), `${r3(photo.w)} ${r3(photo.h)}`), -3),
        marquee('0.51 0.27', '0.2 0.2', '0.5 0.5'),
        prop('ccs_postcard_back', 'postcard-back.svg', PROP_BOX.postcardBack, 6),
        desc('0.06 0.53', '0.25 0.36', 0.026),
        rot(prop('ccs_stamp', 'stamp.svg', stamp, 33, true), 5),
        rot(straight(boxart(mid(stamp), `${r3(stamp.w - 0.018)} ${r3(stamp.h - 0.032)}`, 34)), 5),
        straight(title(`0.35 ${r3(line - 0.05)}`, '0.25 0.05', '0.032')),
        ...details(0.35, line + 0.005, 0.25, 0.03),
        panel('ccs_listpanel', '0.65 0.1', '0.32 0.82', 20, listPanel),
        list('0.665 0.12', '0.29 0.78'),
      ];
    }
    case 'record': {
      const sleeve = PROP_BOX.sleeve;
      // Sized by maxSize, so the disc stays round on a 4:3 screen too.
      const vinyl = prop('ccs_vinyl', 'vinyl.svg', PROP_BOX.vinyl, 28, true);
      const { size: discSize, ...discProps } = vinyl.props;
      return [
        fanart('16'),
        ...corner(0.015, 0.06, 0.18),
        { ...vinyl, props: { ...discProps, maxSize: discSize }, anim: 'slide-spin' },
        prop('ccs_sleeve', 'sleeve.svg', sleeve, 29),
        straight(boxart(mid(sleeve), `${r3(sleeve.w - 0.02)} ${r3(sleeve.h - 0.035)}`)),
        screenshot('0.565 0.23', '0.13 0.2'),
        marquee('0.565 0.43', '0.13 0.09', '0.5 0.5'),
        panel('ccs_infopanel', '0.03 0.66', '0.61 0.27', 10),
        ...block(0.05, 0.57, [
          title('0.05 0.67', '0.57 0.055', '0.042'),
          ...details(0.05, 0.735, 0.27, 0.037),
          desc('0.34 0.735', '0.28 0.18', 0.024),
        ]),
        panel('ccs_listpanel', '0.67 0.1', '0.3 0.82', 20, listPanel),
        list('0.685 0.12', '0.27 0.78'),
      ];
    }
    case 'list-only': {
      // The strip has the name, stars, year and two lines of the story; the rest is left out.
      const row = details(0.32, 0.775, 0.6, 0.036);
      const y = (e: DesignEl) => Number(String(e.props.pos).split(' ')[1]);
      const up = y(row.find((e) => e.name === 'ccs_favorite')!) - 0.775;
      const top = row
        .filter((e) => ['md_rating', 'md_releasedate', 'ccs_favorite', 'ccs_badge_favorite'].includes(e.name))
        // The favorite mark goes up beside the stars.
        .map((e) => (y(e) < 0.8 ? e : { ...e, props: { ...e.props, pos: `${String(e.props.pos).split(' ')[0]} ${(y(e) - up).toFixed(3)}` } }));
      return [
        fanart('1E'),
        ...logo('0.5 0.025', '0.5 0', '0.3 0.075', '0.32 0.075'),
        panel('ccs_listpanel', '0.2 0.12', '0.6 0.55', 20, listPanel),
        list('0.22 0.14', '0.56 0.51', 'center'),
        panel('ccs_infopanel', '0.06 0.69', '0.88 0.24', 10),
        boxart('0.115 0.81', '0.09 0.21'),
        screenshot('0.23 0.81', '0.12 0.18'),
        title('0.32 0.705', '0.6 0.06', '0.04'),
        ...top,
        desc('0.32 0.825', '0.6 0.08'),
        ...without('md_genre', 'md_developer', 'md_players', 'md_lbl_genre', 'md_lbl_developer', 'md_lbl_players', 'md_marquee'),
      ];
    }
    case 'cinema':
      return [
        fanart('FF'),
        { type: 'image', name: 'ccs_fade', props: { pos: '0 0', size: '1 1', path: `${k.art}/fade.png`, zIndex: '2' } },
        clockShade,
        marquee('0.05 0.09', '0.36 0.15'),
        title('0.05 0.26', '0.42 0.06', '0.05'),
        ...details(0.05, 0.34, 0.42),
        desc('0.05 0.495', '0.42 0.15'),
        screenshot('0.155 0.785', '0.21 0.22'),
        boxart('0.35 0.785', '0.12 0.24'),
        // The console's name heads the list, on its panel rather than on the art.
        panel('ccs_listpanel', '0.65 0.1', '0.32 0.82', 20, listPanel),
        ...logo('0.665 0.115', '0 0', '0.29 0.065'),
        list('0.665 0.195', '0.29 0.71'),
      ];
    case 'cover':
      return [
        fanart('22'),
        ...corner(),
        // The reflection ends level with the panels, before the button hints (RetroBat's own way to
        // cut a picture off), so it covers no background, still or moving.
        ...standing(0.22, 0.75, '0.3 0.56', '33').map((e) => (e.name === 'ccs_reflection' ? { ...e, props: { ...e.props, clipRect: '0 0 1 0.92' } } : e)),
        panel('ccs_infopanel', '0.41 0.12', '0.24 0.8', 10),
        marquee('0.53 0.135', '0.2 0.07', '0.5 0'),
        title('0.42 0.215', '0.22 0.06', '0.03'),
        ...details(0.42, 0.285, 0.22, 0.034),
        screenshot('0.53 0.53', '0.2 0.16'),
        desc('0.42 0.64', '0.22 0.26'),
        panel('ccs_listpanel', '0.67 0.12', '0.3 0.8', 10),
        list('0.685 0.14', '0.27 0.76'),
      ];
    case 'centered':
      // The art across the top, then the story and a list of real length side by side.
      return [
        fanart('26'),
        ...logo('0.5 0.015', '0.5 0', '0.3 0.07', '0.32 0.07'),
        panel('ccs_artpanel', '0.08 0.1', '0.84 0.32', 8),
        boxart('0.2 0.26', '0.18 0.28'),
        screenshot('0.5 0.26', '0.32 0.28'),
        marquee('0.8 0.26', '0.2 0.16', '0.5 0.5'),
        panel('ccs_infopanel', '0.08 0.44', '0.41 0.49', 10),
        title('0.1 0.455', '0.37 0.06', '0.04'),
        ...details(0.1, 0.525, 0.37, 0.037),
        desc('0.1 0.685', '0.37 0.23'),
        panel('ccs_listpanel', '0.51 0.44', '0.41 0.49', 20),
        list('0.525 0.46', '0.38 0.45'),
      ];
    default:
      return [
        fanart('26'),
        ...corner(0.035, 0.08, 0.28, 0.32),
        panel('ccs_infopanel', '0.03 0.14', '0.46 0.78', 10),
        title('0.05 0.16', '0.42 0.06'),
        boxart('0.137 0.415', '0.175 0.33'),
        screenshot('0.35 0.415', '0.23 0.31'),
        ...details(0.05, 0.6, 0.27, 0.036),
        // Beside the details, clear of the screenshot.
        marquee('0.4 0.665', '0.13 0.11', '0.5 0.5'),
        desc('0.05 0.755', '0.42 0.16'),
        panel('ccs_listpanel', '0.52 0.14', '0.45 0.78', 10),
        list('0.54 0.16', '0.41 0.74'),
      ];
  }
}

/** Where the covers grid and the sliding row of covers put things: the same text sizes and corners. */
export function placeCovers(k: GameKit, view: 'grid' | 'gamecarousel', covers: DesignEl[]): DesignEl[] {
  const { fanart, panel, screenshot, marquee, title, desc, details, logo } = k;
  const corner = logo('0.04 0.03', '0 0', '0.22 0.065', '0.3 0.065');
  if (view === 'grid') {
    return [
      fanart('1A'),
      ...corner,
      ...covers,
      panel('ccs_infopanel', '0.04 0.705', '0.92 0.23', 10),
      title('0.06 0.71', '0.33 0.055', '0.036'),
      ...details(0.06, 0.77, 0.32, 0.036),
      desc('0.4 0.725', '0.36 0.19'),
      screenshot('0.865 0.82', '0.15 0.19'),
    ];
  }
  return [
    fanart('FF'),
    { type: 'image', name: 'ccs_fade', props: { pos: '0 0', size: '1 1', path: `${k.art}/fade.png`, zIndex: '2' } },
    { type: 'image', name: 'ccs_clockshade', props: { pos: '0.7 0', size: '0.3 0.16', path: `${k.art}/clock-shade.png`, zIndex: '2.5' } },
    ...corner,
    marquee('0.05 0.11', '0.3 0.11', '0 0'),
    title('0.05 0.23', '0.5 0.06', '0.046'),
    ...details(0.05, 0.3, 0.42, 0.036),
    desc('0.05 0.45', '0.42 0.1'),
    screenshot('0.77 0.32', '0.36 0.4'),
    ...covers,
  ];
}
