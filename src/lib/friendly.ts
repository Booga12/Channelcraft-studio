// Plain-English names and help for the theme vocabulary, so the editor makes sense without
// knowing EmulationStation's XML. The real names stay visible in Advanced mode.

import { ELEMENT_LABELS } from './theme/schema';

interface Info {
  label: string;
  help?: string;
}

const PROPS: Record<string, Info> = {
  pos: { label: 'Position', help: 'Where it sits on the screen, measured from the top-left corner.' },
  size: { label: 'Size', help: 'How big it is compared to the screen. 0 means “keep the picture’s proportions”.' },
  maxSize: { label: 'Fit inside', help: 'The picture is shrunk or grown to fit inside this box without stretching.' },
  minSize: { label: 'Fill at least', help: 'The picture is grown to cover this box without stretching.' },
  origin: { label: 'Anchor point', help: 'Which point of the element the position refers to. 0 0 is its top-left corner, 0.5 0.5 its center.' },
  rotation: { label: 'Rotation', help: 'Turn it by this many degrees.' },
  rotationOrigin: { label: 'Rotate around', help: 'The point it turns around, inside the element.' },
  zIndex: { label: 'Layer', help: 'Higher numbers are drawn on top of lower ones.' },
  visible: { label: 'Visible', help: 'Untick to hide it on this screen.' },
  opacity: { label: 'Opacity', help: '1 is solid, 0 is invisible.' },
  path: { label: 'Picture file', help: 'The picture or video file it shows.' },
  default: { label: 'Fallback picture', help: 'Shown when the game or system has no picture of its own.' },
  color: { label: 'Color', help: 'For pictures this tints the image; white leaves it unchanged.' },
  colorEnd: { label: 'Gradient end color', help: 'With a different end color, the color fades into this one across the element.' },
  gradientType: { label: 'Gradient direction', help: 'Which way the color fades: across (horizontal) or down (vertical).' },
  tile: { label: 'Repeat as pattern', help: 'Repeats the picture to fill the element, like wallpaper, instead of stretching it.' },
  flipX: { label: 'Mirror left-right', help: 'Shows the picture mirrored, as if seen in a mirror.' },
  flipY: { label: 'Mirror top-bottom', help: 'Shows the picture upside down.' },
  saturation: { label: 'Color strength', help: '0 is black and white, 1 is normal.' },
  roundCorners: { label: 'Rounded corners', help: 'How rounded the corners are. 0 is square; 0.5 makes it a circle or pill.' },
  text: { label: 'Text', help: 'The words it shows. It can also show game or console information that RetroBat fills in.' },
  fontPath: { label: 'Font', help: 'The font file the text uses. Without one, RetroBat’s standard font is used.' },
  fontSize: { label: 'Text size', help: 'Height of the letters compared to the screen height.' },
  alignment: { label: 'Text alignment', help: 'Whether the text lines up on the left, in the center or on the right of its box.' },
  verticalAlignment: { label: 'Vertical alignment', help: 'Whether the text sits at the top, middle or bottom of its box.' },
  horizontalAlignment: { label: 'Horizontal alignment', help: 'Whether it lines up on the left, in the center or on the right.' },
  forceUppercase: { label: 'ALL CAPS', help: 'Shows every letter as a capital, whatever the text is.' },
  lineSpacing: { label: 'Line spacing', help: 'Space between lines of text. 1.5 is normal; bigger spreads the lines out.' },
  backgroundColor: { label: 'Background color', help: 'A color filled in behind the text. Leave it clear for none.' },
  glowColor: { label: 'Glow color', help: 'The color of the soft light around the text.' },
  glowSize: { label: 'Glow size', help: 'How far the glow spreads around the text. 0 is no glow.' },
  primaryColor: { label: 'Game name color', help: 'The color of game names in the list.' },
  secondaryColor: { label: 'Folder name color', help: 'The color of folder names in the list.' },
  selectedColor: { label: 'Selected game text color', help: 'The color of the game name you are on.' },
  selectorColor: { label: 'Highlight bar color', help: 'The color of the bar behind the game you are on.' },
  selectorColorEnd: { label: 'Highlight bar end color', help: 'With a different end color, the bar fades into this one.' },
  selectorHeight: { label: 'Highlight bar height', help: 'How tall the bar behind the selected game is.' },
  selectorImagePath: { label: 'Highlight bar picture', help: 'A picture used as the bar behind the selected game, instead of a color.' },
  horizontalMargin: { label: 'Side margin', help: 'Empty space on the left and right inside the list.' },
  scrollSound: { label: 'Scroll sound', help: 'The sound played when moving through the list.' },
  filledPath: { label: 'Full star picture', help: 'The picture used for a full star.' },
  unfilledPath: { label: 'Empty star picture', help: 'The picture used for an empty star.' },
  unfilledColor: { label: 'Empty star color', help: 'The color of empty stars.' },
  textColor: { label: 'Text color', help: 'The color of the words.' },
  iconColor: { label: 'Button icon color', help: 'The color of the button pictures, like the A and B buttons.' },
  format: { label: 'Date format', help: 'For example %d/%m/%Y.' },
  displayRelative: { label: 'Show as “2 days ago”', help: 'Shows dates like “2 days ago” instead of the full date.' },
  delay: { label: 'Wait before playing', help: 'Seconds before the video starts.' },
  showSnapshotNoVideo: { label: 'Show picture when there is no video', help: 'When a game has no video, its screenshot is shown instead.' },
  cornerSize: { label: 'Corner size', help: 'How much of each corner of the picture stays unstretched, in pixels.' },
  logoSize: { label: 'Logo size', help: 'How big each console logo is in the carousel.' },
  logoScale: { label: 'Selected logo zoom', help: 'How much bigger the selected logo gets. 1 is no zoom.' },
  maxLogoCount: { label: 'Logos shown', help: 'How many console logos fit on the screen at once.' },
  type: { label: 'Direction', help: 'Which way it scrolls: across or down.' },
  autoLayout: { label: 'Columns and rows', help: 'How many columns and rows of tiles there are.' },
  margin: { label: 'Gap between tiles', help: 'Empty space between the tiles.' },
  padding: { label: 'Inner spacing', help: 'Empty space inside each tile, around its picture.' },
  imageSource: { label: 'Picture shown', help: 'Which of the game’s pictures it shows, such as box art or a screenshot.' },
};

const VIEWS: Record<string, Info> = {
  system: { label: 'System menu', help: 'The first screen, where you pick a console.' },
  basic: { label: 'Game list (simple)', help: 'The list of games, used when games have no pictures.' },
  detailed: { label: 'Game list (detailed)', help: 'The list of games with a picture and description.' },
  video: { label: 'Game list (video)', help: 'The detailed game list with a video preview.' },
  grid: { label: 'Game grid', help: 'Games shown as a grid of covers.' },
  gamecarousel: { label: 'Game carousel', help: 'Games shown as a sliding row of covers.' },
  menu: { label: 'Settings menu', help: 'The look of RetroBat’s own menus.' },
  screen: { label: 'Screen overlay', help: 'Things drawn on top of every screen.' },
  splash: { label: 'Loading screen', help: 'Shown while RetroBat starts.' },
};

export const TYPE_LABELS: Record<string, Info> = {
  image: { label: 'Picture', help: 'A logo, background or any image file.' },
  text: { label: 'Text', help: 'A label or a piece of game information.' },
  textlist: { label: 'Game list', help: 'The scrolling list of game names.' },
  rating: { label: 'Star rating', help: 'Shows the game’s rating as stars.' },
  datetime: { label: 'Date', help: 'A release date or last played date.' },
  clock: { label: 'Clock', help: 'The current time.' },
  video: { label: 'Video', help: 'Plays the game’s video preview.' },
  ninepatch: { label: 'Panel', help: 'A box that stretches without blurring its corners.' },
  carousel: { label: 'System carousel', help: 'The sliding row of console logos.' },
  imagegrid: { label: 'Grid', help: 'A grid of tiles, for systems or games.' },
  helpsystem: { label: 'Button hints', help: 'The “A Launch, B Back” hints.' },
  container: { label: 'Group', help: 'Holds other elements together.' },
  stackpanel: { label: 'Row of elements' },
  sound: { label: 'Sound' },
  gridtile: { label: 'Grid tile style' },
};

/** Settings shown in Simple mode; everything else is one click away. */
export const SIMPLE_PROPS = new Set([
  'pos',
  'size',
  'maxSize',
  'zIndex',
  'visible',
  'opacity',
  'path',
  'color',
  'text',
  'fontPath',
  'fontSize',
  'alignment',
  'forceUppercase',
  'backgroundColor',
  'primaryColor',
  'secondaryColor',
  'selectedColor',
  'selectorColor',
  'textColor',
  'iconColor',
  'filledPath',
  'unfilledPath',
  'logoSize',
  'maxLogoCount',
]);

/** "fontPath" → "Font path", "system-console-name" → "System console name". */
/** Names of the parts ChannelCraft designs add. */
const DESIGN_NAMES: Record<string, string> = {
  ccs_background: 'Backdrop',
  staticBackground: 'Backdrop',
  staticBackgroundMoving: 'Moving background',
  ccs_movingbg: 'Moving background',
  ccs_fanart: 'Fan art',
  ccs_fade: 'Fade',
  ccs_boxart: 'Box art',
  ccs_reflection: 'Box art reflection',
  ccs_title: 'Game name',
  ccs_favorite: 'Favorite badge',
  ccs_badge_favorite: 'Favorite heart',
  ccs_badge_players: 'Players icon',
  ccs_clock: 'Clock',
  ccs_console: 'Console picture',
  ccs_systemart: 'Random game art',
  ccs_consolebg: 'Console background',
  ccs_systemname: 'System name',
  ccs_systemmaker: 'Maker and year',
  ccs_systemcount: 'Game count',
  ccs_listpanel: 'Game list panel',
  ccs_infopanel: 'Info panel',
  ccs_artpanel: 'Artwork panel',
  ccs_band: 'Carousel band',
  ccs_wheelpanel: 'Wheel panel',
  ccs_column: 'Logo column',
  ccs_scanlines: 'Scanlines',
  ccs_bezel: 'Screen bezel',
  ccs_deco: 'Decoration',
  ccs_cardpanel: 'Card panel',
  ccs_coverpanel: 'Cover panel',
  ccs_shotpanel: 'Screenshot panel',
  ccs_heroband: 'Banner band',
  ccs_device: 'Handheld frame',
  ccs_screen: 'Handheld screen',
  ccs_dpad_h: 'D-pad (across)',
  ccs_dpad_v: 'D-pad (down)',
  ccs_btn_a: 'A button',
  ccs_btn_b: 'B button',
  ccs_arrow_left: 'Left arrow',
  ccs_arrow_right: 'Right arrow',
  ccs_slash: 'Slash',
  ccs_vs: 'VS badge',
  ccs_tv: 'TV set',
  ccs_shelf: 'Shelf',
  ccs_window_info: 'Game window',
  ccs_window_list: 'List window',
  ccs_cartridge: 'Cartridge',
  ccs_postcard: 'Postcard front',
  ccs_postcard_back: 'Back of the postcard',
  ccs_stamp: 'Stamp',
  ccs_sleeve: 'Record sleeve',
  ccs_vinyl: 'Record',
  ccs_screenfx: 'Screen effect',
  ccs_featured_cover: 'Featured cover',
  ccs_featured_video: 'Featured video',
  timesplayedtag: 'Times played',
  achievementstag: 'Achievements tag',
  manualtag: 'Manual tag',
  savedgametag: 'Saved game tag',
};

export function humanize(name: string): string {
  if (DESIGN_NAMES[name]) return DESIGN_NAMES[name];
  // The soft shadow a design puts under each panel: "Info panel shadow" (#35).
  const shadowOf = /^(.+)_shadow$/.exec(name)?.[1];
  if (shadowOf && DESIGN_NAMES[shadowOf]) return `${DESIGN_NAMES[shadowOf]} shadow`;
  const s = name
    .replace(/^ccs_/, '')
    .replace(/^md_lbl_/, 'label ')
    .replace(/^md_/, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[-_.:]+/g, ' ')
    // text2 → "Text 2"
    .replace(/([a-z])(\d+)$/i, '$1 $2')
    .trim()
    .toLowerCase();
  return s ? s[0].toUpperCase() + s.slice(1) : name;
}

export function propLabel(name: string): string {
  return PROPS[name]?.label ?? humanize(name);
}

export function propHelp(name: string): string | undefined {
  return PROPS[name]?.help;
}

export function viewLabel(name: string, displayName?: string | null): string {
  // A display name still holding a ${variable} isn't a name to show (#40).
  const shown = displayName && !displayName.includes('${') ? displayName : null;
  return VIEWS[name]?.label ?? shown ?? humanize(name);
}

export function viewHelp(name: string): string | undefined {
  return VIEWS[name]?.help;
}

/**
 * The known plain name of an element, if it has one. `label` is the loading text only on the
 * loading screens (splash.xml, gamesplash.xml); elsewhere it's just a text (older versions named
 * every added text `label`).
 */
export function knownLabel(name: string, view?: string): string | undefined {
  if (name === 'label' && view && view !== 'splash') return undefined;
  return ELEMENT_LABELS[name];
}

export function elementLabel(name: string, view?: string): string {
  if (name === 'label' && view && view !== 'splash') return 'Text';
  return knownLabel(name, view) ?? humanize(name);
}

export function typeLabel(type: string): string {
  return TYPE_LABELS[type]?.label ?? humanize(type);
}

/** A moment (Unix milliseconds) as people write it, e.g. "Dec 20, 2026, 3:15 PM". */
export const whenMs = (ms: number) => new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** A size in the unit that reads best, e.g. "240 MB". */
export function fileSize(bytes: number): string {
  const mb = bytes / 1024 / 1024;
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`;
  if (mb >= 1) return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
