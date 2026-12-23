// Free fonts (SIL Open Font License) from the Google Fonts repository, downloaded into a theme
// when chosen. All of these work in EmulationStation (TTF).

export interface CatalogFont {
  id: string;
  label: string;
  file: string;
  url: string;
  style: string;
}

const BASE = 'https://raw.githubusercontent.com/google/fonts/main/ofl/';

const f = (id: string, label: string, path: string, style: string): CatalogFont => ({
  id,
  label,
  file: decodeURIComponent(path.split('/').pop()!).replace(/[[\],]/g, '_'),
  url: BASE + path,
  style,
});

export const FONT_CATALOG: CatalogFont[] = [
  f('bebas', 'Bebas Neue', 'bebasneue/BebasNeue-Regular.ttf', 'Tall, bold headlines'),
  f('orbitron', 'Orbitron', 'orbitron/Orbitron%5Bwght%5D.ttf', 'Futuristic, techy'),
  f('vt323', 'VT323', 'vt323/VT323-Regular.ttf', 'Old terminal screen'),
  f('pressstart', 'Press Start 2P', 'pressstart2p/PressStart2P-Regular.ttf', '8-bit arcade pixels'),
  f('nunito', 'Nunito', 'nunito/Nunito%5Bwght%5D.ttf', 'Soft and friendly'),
  f('exo2', 'Exo 2', 'exo2/Exo2%5Bwght%5D.ttf', 'Modern, sporty'),
  f('poppins', 'Poppins', 'poppins/Poppins-SemiBold.ttf', 'Clean and geometric'),
  f('audiowide', 'Audiowide', 'audiowide/Audiowide-Regular.ttf', 'Retro-future racing'),
  f('inter', 'Inter', 'inter/Inter%5Bopsz%2Cwght%5D.ttf', 'Neutral, very readable'),
  f('playfair', 'Playfair Display', 'playfairdisplay/PlayfairDisplay%5Bwght%5D.ttf', 'Elegant magazine serif'),
  f('silkscreen', 'Silkscreen', 'silkscreen/Silkscreen-Regular.ttf', 'Tiny pixel caps'),
  f('montserrat', 'Montserrat', 'montserrat/Montserrat%5Bwght%5D.ttf', 'Smart and modern'),
  f('righteous', 'Righteous', 'righteous/Righteous-Regular.ttf', 'Rounded retro display'),
  f('russo', 'Russo One', 'russoone/RussoOne-Regular.ttf', 'Heavy, punchy'),
  f('monoton', 'Monoton', 'monoton/Monoton-Regular.ttf', 'Neon tube lettering (titles only)'),
  f('rajdhani', 'Rajdhani', 'rajdhani/Rajdhani-SemiBold.ttf', 'Narrow sci-fi'),
  f('pixelify', 'Pixelify Sans', 'pixelifysans/PixelifySans%5Bwght%5D.ttf', 'Readable pixel font'),
  f('lilita', 'Lilita One', 'lilitaone/LilitaOne-Regular.ttf', 'Chunky cartoon'),
  f('fredoka', 'Fredoka', 'fredoka/Fredoka%5Bwdth%2Cwght%5D.ttf', 'Bubbly and playful'),
  f('spacegrotesk', 'Space Grotesk', 'spacegrotesk/SpaceGrotesk%5Bwght%5D.ttf', 'Quirky grotesk'),
  f('manrope', 'Manrope', 'manrope/Manrope%5Bwght%5D.ttf', 'Crisp and businesslike'),
  f('dmserif', 'DM Serif Display', 'dmserifdisplay/DMSerifDisplay-Regular.ttf', 'Friendly display serif'),
  f('lora', 'Lora', 'lora/Lora%5Bwght%5D.ttf', 'Warm book serif'),
  f('cinzel', 'Cinzel', 'cinzel/Cinzel%5Bwght%5D.ttf', 'Classical capitals, luxurious'),
  f('quicksand', 'Quicksand', 'quicksand/Quicksand%5Bwght%5D.ttf', 'Rounded and gentle'),
  f('mochiy', 'Mochiy Pop One', 'mochiypopone/MochiyPopOne-Regular.ttf', 'Cute and chunky'),
  f('pacifico', 'Pacifico', 'pacifico/Pacifico-Regular.ttf', 'Flowing script (titles)'),
  f('bangers', 'Bangers', 'bangers/Bangers-Regular.ttf', 'Comic-book shouting'),
  f('bungee', 'Bungee', 'bungee/Bungee-Regular.ttf', 'Chunky arcade signage'),
  f('michroma', 'Michroma', 'michroma/Michroma-Regular.ttf', 'Wide space-age'),
  f('sharetech', 'Share Tech Mono', 'sharetechmono/ShareTechMono-Regular.ttf', 'Terminal monospace'),
  f('creepster', 'Creepster', 'creepster/Creepster-Regular.ttf', 'Spooky drips (titles)'),
];

/**
 * Each font's capital letters and tallest character, as shares of the text size. Measured from the
 * font files: the width of a letter in "ENTERTAINMENT", and the tallest of the plain characters,
 * which is what RetroBat spaces lines by.
 */
const CAPITALS: Record<string, [width: number, tall: number]> = {
  bebas: [0.381, 1],
  orbitron: [0.76, 1.02],
  vt323: [0.4, 0.72],
  pressstart: [1, 1],
  nunito: [0.63, 0.96],
  exo2: [0.604, 0.96],
  poppins: [0.62, 1.13],
  audiowide: [0.758, 0.98],
  inter: [0.612, 1.21],
  playfair: [0.632, 1.06],
  silkscreen: [0.702, 0.89],
  montserrat: [0.678, 0.95],
  righteous: [0.609, 0.96],
  russo: [0.664, 1.05],
  monoton: [0.731, 1.1],
  rajdhani: [0.504, 0.87],
  pixelify: [0.576, 0.92],
  lilita: [0.576, 1.15],
  fredoka: [0.627, 0.94],
  spacegrotesk: [0.595, 1.06],
  manrope: [0.605, 1.11],
  dmserif: [0.596, 1.01],
  lora: [0.658, 1.03],
  cinzel: [0.662, 0.97],
  quicksand: [0.618, 0.97],
  mochiy: [0.84, 1.01],
  pacifico: [0.784, 1.31],
  bangers: [0.395, 1.02],
  bungee: [0.696, 0.9],
  michroma: [0.954, 0.97],
  sharetech: [0.54, 0.94],
  creepster: [0.452, 0.81],
};

/** How wide a capital letter is in a font of the catalogue, and how tall its lines are, against the text size. */
export function capitals(id: string): { width: number; tall: number } {
  const [width, tall] = CAPITALS[id] ?? [0.7, 1.1];
  return { width, tall };
}

/** Fonts whose small letters are as wide as their capitals: one width for all, or capitals only. */
const NO_SMALL = new Set(['bebas', 'vt323', 'pressstart', 'sharetech', 'monoton', 'bungee', 'bangers', 'creepster', 'silkscreen']);

/** Fonts whose small letters are wider than most, measured on a long console name. */
const WIDE_SMALL: Record<string, number> = { poppins: 0.9, spacegrotesk: 0.9, cinzel: 0.9, rajdhani: 0.9, pixelify: 0.97 };

/** How wide text in small letters is against the same in capitals. */
export const smallLetters = (id: string): number => (NO_SMALL.has(id) ? 1 : (WIDE_SMALL[id] ?? 0.85));

/** A font's name from its file path: "Inter_opsz_wght_.ttf" and "Inter[opsz,wght].ttf" give "Inter". */
export function fontName(path: string): string {
  return (
    path
      .replace(/^.*[\\/]/, '')
      .replace(/\.[^.]+$/, '')
      // Variable-font axis tags, as [wght] or saved as _wght_ (the catalogue swaps [ ] , for _).
      .replace(/_(?:[a-z]{4}|[A-Z]{4})(?:_(?:[a-z]{4}|[A-Z]{4}))*_$/, '')
      .replace(/\[.*?\]|-(Regular|VariableFont.*)$/gi, '')
      .replace(/[-_]+/g, ' ')
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .trim() || 'Font'
  );
}

export function catalogFont(id: string): CatalogFont | undefined {
  return FONT_CATALOG.find((x) => x.id === id);
}
