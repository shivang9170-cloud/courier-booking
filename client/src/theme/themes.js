// The 2 UI presets (user's choice 2026-10-28: Desktop Green and Premium Red only). Each one changes not only the colours but how the app works:
//   nav        where the menu is:            left | right | top
//   labels     where a field's label sits:   top | left | left-right (left of the box, right-aligned)
//   columns    how many boxes per line:      as-is | wide (bigger boxes, fewer per line) | single (one per line)
//                                            | dense (more per line)
//   editor     where a new / edit form opens: drawer-right | drawer-left | drawer-bottom | modal | fullscreen
//   save       where the Save button sits:   header | footer | both | float (a floating button)
//   confirm    ask "Save karein?" before saving
//   size       small | middle | large (text boxes, buttons, tables)
//   table      plain | bordered | striped;  card: outlined | shadow | accent (coloured top edge) | flat
//   controls   default | desktop (text boxes, buttons, grid cells, tables drawn the Desktop Green way in the theme's
//              own colours — theme/desktop-green.css [data-ui-controls="desktop"])
// (ui/antd.jsx applies them to every page; theme/ThemeContext.jsx sets the colours and CSS variables.)
import { theme as antdTheme } from 'antd/es/index.js';

const FONT = "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";

// ---- colour palettes --------------------------------------------------------------------------------------------
// Each palette: primary + a coordinated set. light/dark pick the algorithm; sider* are the dark menu colours; appBg is
// the page background, cardBg the surface. accentGlow drives the soft ring on hover/focus and the login sheen.
const P = {
  // Desktop Green, visual identity Obsidian Emerald (2026-10-28): obsidian-green menu bar and desk, ivory windows, emerald
  // accents with champagne-gold details — the look is finished in theme/desktop-green.css (its tokens match these)
  desktopgreen: { primary: '#176b4d', sider: '#101d19', siderSub: '#0c1613', siderSel: '#304b3b', appBg: '#101614', cardBg: '#f1f0e9', headerBg: '#e8e8de',
    container: '#ffffff', elevated: '#ffffff', headerBorder: '#969f91', logo: '#f2f0e8',
    login: 'radial-gradient(ellipse at 50% 35%, #1d3a30 0%, #131b18 55%, #101614 100%)' },
  // Premium Red (2026-10-28): near-black surfaces with crimson accents and a red glow on the cards (the user's reference
  // picture) — the look is finished in theme/premium-red.css
  premiumred: { primary: '#e3253f', dark: true, sider: '#17070b', siderSub: '#100508', siderSel: '#3f0e19', appBg: '#110609', cardBg: '#1a0a0e',
    container: '#17090c', elevated: '#1f0c11', headerBg: '#17070b', headerBorder: '#36161e', logo: '#ffffff',
    login: 'radial-gradient(ellipse at 20% 0%, #3a0712 0%, #120609 45%, #08080a 100%)' },
};

function shadows(dark) {
  if (dark) {
    return {
      boxShadow: '0 1px 2px rgba(0,0,0,.4), 0 2px 8px rgba(0,0,0,.35)',
      boxShadowSecondary: '0 6px 20px rgba(0,0,0,.5), 0 2px 8px rgba(0,0,0,.4)',
      boxShadowTertiary: '0 1px 2px rgba(0,0,0,.35)',
    };
  }
  return {
    boxShadow: '0 1px 2px rgba(16,24,40,.06), 0 1px 3px rgba(16,24,40,.08)',
    boxShadowSecondary: '0 8px 24px rgba(16,24,40,.09), 0 3px 8px rgba(16,24,40,.06)',
    boxShadowTertiary: '0 1px 2px rgba(16,24,40,.05)',
  };
}

function buildAntd(p, size, radius) {
  const algorithm = [p.dark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm];
  if (size === 'small') algorithm.push(antdTheme.compactAlgorithm);
  const fontSize = size === 'small' ? 13 : size === 'large' ? 15 : 14;
  // boxes / popups: white unless the palette names its own surface (Desktop Green has no white anywhere)
  const container = p.container ?? (p.dark ? p.cardBg : '#ffffff');
  const elevated = p.elevated ?? (p.dark ? (p.headerBg ?? p.cardBg) : '#ffffff');
  const layout = p.light
    ? { siderBg: '#ffffff', headerBg: 'rgba(255,255,255,0.8)', triggerBg: p.selBg, triggerColor: p.primary, bodyBg: p.appBg }
    : { siderBg: p.sider, headerBg: p.headerBg ?? '#111826', triggerBg: p.siderSub, bodyBg: p.appBg };
  const menu = p.light
    ? { itemSelectedBg: p.selBg, itemSelectedColor: p.primary, itemHoverBg: p.hoverBg, subMenuItemBg: 'transparent', itemBorderRadius: 10, itemMarginInline: 8, itemHeight: 42 }
    : { darkItemBg: 'transparent', darkSubMenuItemBg: 'transparent', darkItemSelectedBg: p.siderSel ?? p.primary, darkItemHoverBg: 'rgba(255,255,255,0.08)', darkPopupBg: p.sider, itemBorderRadius: 10, itemMarginInline: 8, itemHeight: 42 };
  return {
    algorithm,
    token: {
      colorPrimary: p.primary,
      colorInfo: p.primary,
      colorLink: p.primary,
      borderRadius: radius,
      borderRadiusLG: radius + 4,
      borderRadiusSM: Math.max(radius - 2, 2),
      fontSize,
      fontFamily: FONT,
      wireframe: false,
      colorBgLayout: p.appBg,
      colorBgContainer: container,
      colorBgElevated: elevated,
      controlOutlineWidth: 3,
      lineWidthFocus: 3,
      motionDurationMid: '0.18s',
      ...shadows(Boolean(p.dark)),
    },
    components: {
      Layout: layout,
      Menu: menu,
      Card: { paddingLG: 20, borderRadiusLG: radius + 4, boxShadowTertiary: shadows(Boolean(p.dark)).boxShadow },
      Button: { fontWeight: 500, primaryShadow: 'none', defaultShadow: 'none', controlHeight: 36 },
      Table: { headerBg: p.dark ? 'rgba(255,255,255,0.03)' : '#f7f9fc', headerColor: p.dark ? undefined : '#475467', headerSplitColor: 'transparent', borderColor: p.dark ? 'rgba(255,255,255,0.08)' : '#eef1f5', rowHoverBg: p.dark ? 'rgba(255,255,255,0.04)' : (p.hoverBg ?? '#f5f8fc'), cellPaddingBlock: 10 },
      Input: { activeShadow: `0 0 0 3px ${p.primary}22` },
      Select: { controlHeight: 36 },
      Tabs: { horizontalItemGutter: 24, titleFontSize: fontSize },
      Segmented: { borderRadius: radius, trackPadding: 3 },
      Modal: { borderRadiusLG: radius + 6 },
      Drawer: {},
    },
  };
}

function cssFor(p) {
  const container = p.container ?? (p.dark ? p.cardBg : '#ffffff');
  return {
    'app-bg': p.appBg,
    'card-bg': container,
    'header-bg': p.light ? 'rgba(255,255,255,0.72)' : `${(p.headerBg ?? p.sider)}cc`,
    'header-border': p.headerBorder ?? '#e6e9ef',
    'logo-color': p.logo ?? '#ffffff',
    accent: p.primary,
    'accent-soft': `${p.primary}1f`,
    'login-bg': p.login,
    'sider-bg': p.light ? '#ffffff' : p.sider,
    'menu-letter-bg': p.light ? 'rgba(0, 0, 0, 0.06)' : 'rgba(255, 255, 255, 0.14)',
    'group-title': p.light ? 'rgba(0, 0, 0, 0.42)' : 'rgba(255, 255, 255, 0.5)',
    'sider-border': p.siderBorder ?? 'transparent',
    stripe: p.dark ? 'rgba(255, 255, 255, 0.035)' : 'rgba(15, 23, 42, 0.022)',
    shadow: p.dark ? '0 8px 24px rgba(0,0,0,.45)' : '0 8px 24px rgba(16,24,40,.09)',
    'shadow-sm': p.dark ? '0 1px 2px rgba(0,0,0,.4)' : '0 1px 3px rgba(16,24,40,.08)',
  };
}

// ---- the themes --------------------------------------------------------------------------------------------------
// WHERE things are is the same in every theme (user's choice 2026-10-09: "sab theme me location pehle theme jaisi"):
// the Desktop Green layout — menu bar on top, caption strip above each box with the boxes joined in a grid, more boxes per
// line, forms open as a centred window, Save at the bottom, status bar at the bottom of the screen (and Docket Entry's
// charges + Save bar). Each theme keeps only its own DESIGN: colours, corner roundness, card / table style, size.
// POSITIONS is applied last, so a preset cannot move anything.
const POSITIONS = {
  nav: 'top', labels: 'grid', columns: 'dense', editor: 'modal', save: 'footer', confirm: false, statusBar: true,
};
// defaults for the *visual* knobs (a theme may override any of these)
const BASE_STYLE = { size: 'middle', table: 'plain', card: 'shadow', radius: 10, controls: 'default' };

// [key, name, palette, description, visualStyle]. POSITIONS overrides the `nav` / layout values.
const PRESETS = [
  // ---- the house theme, first in the list (user's choice 2026-10-08): looks and works like a desktop application —
  // menu bar + toolbar on top, every page a window with a title bar, forms open as dialog windows, labels left of the
  // boxes and the boxes joined edge to edge in a grid, status bar at the bottom; obsidian green, ivory and champagne gold.
  // The look is in theme/desktop-green.css ([data-ui-theme="desktop-green"]); labels 'grid' is in ui/antd.jsx. ----
  ['desktop-green', 'Desktop Green', 'desktopgreen', 'Obsidian Emerald: desktop software look — menu bar, windows, joined boxes, status bar',
    { nav: 'top', labels: 'grid', columns: 'dense', editor: 'modal', radius: 0, size: 'small', card: 'outlined', table: 'bordered', statusBar: true, controls: 'desktop' }],
  // ---- Premium Red: black surfaces with about a quarter crimson, red-glow cards (theme/premium-red.css); its text boxes,
  // buttons, grid cells and tables are the Desktop Green ones in red (user, 2026-10-28) ----
  ['premium-red', 'Premium Red', 'premiumred', 'Black and crimson: red-glow cards, desktop boxes and buttons in crimson',
    { radius: 0, size: 'small', card: 'outlined', table: 'bordered', controls: 'desktop' }],
];

export const THEMES = Object.fromEntries(PRESETS.map(([key, name, pal, description, style]) => {
  const p = P[pal];
  const layout = { ...BASE_STYLE, ...style, ...POSITIONS };
  return [key, {
    key,
    name,
    description,
    dark: Boolean(p.dark),
    menuTheme: p.light ? 'light' : 'dark',
    swatch: [p.light ? '#ffffff' : p.sider, p.primary, p.appBg],
    layout,
    antd: buildAntd(p, layout.size, layout.radius),
    css: cssFor(p),
  }];
}));

export const THEME_KEYS = Object.keys(THEMES);
export const DEFAULT_THEME = 'desktop-green';

// Short style tags for the chooser: the theme's visual personality (positions are the same in every theme).
export function styleTags(l) {
  return [
    (l.radius >= 14 ? 'Zyada rounded' : l.radius <= 6 ? 'Sharp corners' : 'Rounded'),
    { shadow: 'Soft shadow', outlined: 'Bordered cards', accent: 'Coloured top', flat: 'Flat cards' }[l.card],
    { striped: 'Striped table', bordered: 'Bordered table', plain: null }[l.table],
    { small: 'Compact', large: 'Large', middle: null }[l.size],
  ].filter(Boolean);
}
