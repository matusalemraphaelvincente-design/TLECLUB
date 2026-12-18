import type {
  BodyFontOption,
  CornerStyleOption,
  DisplayFontOption,
  ThemeCustomization,
  ThemePresetOption,
  ThreeDMetalFinishOption,
  ThreeDModelStyleOption,
  TypeScaleOption,
} from '../types';

export const DISPLAY_FONT_OPTIONS: {
  id: DisplayFontOption;
  label: string;
  character: string;
  cssFamily: string;
}[] = [
  {
    id: 'Crimson Pro',
    label: 'Crimson Pro',
    character: 'Scholarly Editorial',
    cssFamily: '"Crimson Pro", Georgia, serif',
  },
  {
    id: 'Playfair Display',
    label: 'Playfair Display',
    character: 'Classic Academic Editorial',
    cssFamily: '"Playfair Display", Georgia, serif',
  },
  {
    id: 'Cormorant Garamond',
    label: 'Cormorant Garamond',
    character: 'Aristocratic & Poetic',
    cssFamily: '"Cormorant Garamond", Georgia, serif',
  },
  {
    id: 'Fraunces',
    label: 'Fraunces',
    character: 'Warm Modern Heritage',
    cssFamily: '"Fraunces", Georgia, serif',
  },
  {
    id: 'Bodoni Moda',
    label: 'Bodoni Moda',
    character: 'High-Contrast Atelier',
    cssFamily: '"Bodoni Moda", Georgia, serif',
  },
  {
    id: 'Cinzel',
    label: 'Cinzel',
    character: 'Chiseled Monumental',
    cssFamily: '"Cinzel", Georgia, serif',
  },
  {
    id: 'Plus Jakarta Sans',
    label: 'Plus Jakarta Sans',
    character: 'Architectural Neo-Grotesk',
    cssFamily: '"Plus Jakarta Sans", system-ui, sans-serif',
  },
];

export const BODY_FONT_OPTIONS: {
  id: BodyFontOption;
  label: string;
  character: string;
  cssFamily: string;
}[] = [
  {
    id: 'Atkinson Hyperlegible',
    label: 'Atkinson Hyperlegible',
    character: 'Accessible, High-Legibility Sans',
    cssFamily: '"Atkinson Hyperlegible", system-ui, sans-serif',
  },
  {
    id: 'Plus Jakarta Sans',
    label: 'Plus Jakarta Sans',
    character: 'Crisp Institutional Sans',
    cssFamily: '"Plus Jakarta Sans", system-ui, sans-serif',
  },
  {
    id: 'DM Sans',
    label: 'DM Sans',
    character: 'Geometric Clarity',
    cssFamily: '"DM Sans", system-ui, sans-serif',
  },
  {
    id: 'Manrope',
    label: 'Manrope',
    character: 'Refined Technical Sans',
    cssFamily: '"Manrope", system-ui, sans-serif',
  },
  {
    id: 'Public Sans',
    label: 'Public Sans',
    character: 'Civic & Governance Standard',
    cssFamily: '"Public Sans", system-ui, sans-serif',
  },
  {
    id: 'Source Serif 4',
    label: 'Source Serif 4',
    character: 'Scholarly Longform Serif',
    cssFamily: '"Source Serif 4", Georgia, serif',
  },
  {
    id: 'Lora',
    label: 'Lora',
    character: 'Literary Manuscript',
    cssFamily: '"Lora", Georgia, serif',
  },
];

export interface ThemePaletteDefinition {
  id: ThemePresetOption;
  label: string;
  subtitle: string;
  isDark: boolean;
  heroDark: boolean;
  bg: string;
  surface: string;
  surfaceAlt: string;
  sidebarBg: string;
  ink: string;
  inkMuted: string;
  border: string;
  warm: string;
}

export const THEME_PRESETS: Record<ThemePresetOption, ThemePaletteDefinition> = {
  emerald: {
    id: 'emerald',
    label: 'Luminaries Emerald',
    subtitle: 'Forest emerald banner, sage canvas & gold',
    isDark: false,
    heroDark: true,
    bg: '#F2F6F4',
    surface: '#FFFFFF',
    surfaceAlt: '#E9F0EC',
    sidebarBg: '#0C3529',
    ink: '#0D241D',
    inkMuted: '#466158',
    border: '#D6E2DC',
    warm: '#D97706',
  },
  alabaster: {
    id: 'alabaster',
    label: 'Warm Alabaster',
    subtitle: 'Editorial stone & sunlit parchment',
    isDark: false,
    heroDark: false,
    bg: '#F8F7F4',
    surface: '#FFFFFF',
    surfaceAlt: '#F1EFE9',
    sidebarBg: '#FFFFFF',
    ink: '#0F172A',
    inkMuted: '#475569',
    border: '#E2DDD5',
    warm: '#B45309',
  },
  ivory: {
    id: 'ivory',
    label: 'Gallery Ivory',
    subtitle: 'Crisp archival paper & bronze',
    isDark: false,
    heroDark: false,
    bg: '#FCFBF8',
    surface: '#FFFFFF',
    surfaceAlt: '#F5F2EB',
    sidebarBg: '#FFFFFF',
    ink: '#18181B',
    inkMuted: '#52525B',
    border: '#E7E2D8',
    warm: '#9A6B2F',
  },
  oxford: {
    id: 'oxford',
    label: 'Oxford Midnight',
    subtitle: 'Deep academic navy & gilt brass',
    isDark: true,
    heroDark: true,
    bg: '#0B1221',
    surface: '#111C33',
    surfaceAlt: '#172542',
    sidebarBg: '#080F1D',
    ink: '#F8FAFC',
    inkMuted: '#CBD5E1',
    border: '#253559',
    warm: '#EAB308',
  },
  obsidian: {
    id: 'obsidian',
    label: 'Obsidian Atelier',
    subtitle: 'Charcoal gallery & champagne gold',
    isDark: true,
    heroDark: true,
    bg: '#0D0E11',
    surface: '#16181D',
    surfaceAlt: '#1E2128',
    sidebarBg: '#090A0D',
    ink: '#F4F4F5',
    inkMuted: '#A1A1AA',
    border: '#2B2F3A',
    warm: '#D4A853',
  },
};

export const ACCENT_SWATCHES: { hex: string; name: string }[] = [
  { hex: '#059669', name: 'Luminaries Emerald' },
  { hex: '#D97706', name: 'Luminous Gold' },
  { hex: '#1E3A8A', name: 'Academic Navy' },
  { hex: '#0F766E', name: 'Verdigris Teal' },
  { hex: '#7C2D12', name: 'Oxblood Heritage' },
  { hex: '#312E81', name: 'Royal Indigo' },
];

export const CORNER_RADIUS_MAP: Record<CornerStyleOption, { base: string; lg: string; label: string }> = {
  sharp: { base: '4px', lg: '6px', label: 'Architectural' },
  refined: { base: '10px', lg: '14px', label: 'Refined' },
  soft: { base: '16px', lg: '22px', label: 'Soft Editorial' },
};

export const TYPE_SCALE_MAP: Record<TypeScaleOption, { ratio: string; label: string }> = {
  compact: { ratio: '0.94', label: 'Compact' },
  standard: { ratio: '1', label: 'Balanced' },
  editorial: { ratio: '1.08', label: 'Editorial' },
};

export const THREE_D_MODEL_OPTIONS: {
  id: ThreeDModelStyleOption;
  label: string;
  subtitle: string;
}[] = [
  {
    id: 'gear_crest',
    label: 'Luminaries Gear Crest',
    subtitle: 'Gilded cogwheel ring, emerald seal & torch',
  },
  {
    id: 'torch_crest',
    label: 'Torch & Laurel Crest',
    subtitle: 'Ceremonial flame, fluted column & laurel wreath',
  },
  {
    id: 'astrolabe',
    label: 'Celestial Astrolabe',
    subtitle: 'Rotating armillary rings & crystal core',
  },
  {
    id: 'monument',
    label: 'Founders Monument',
    subtitle: 'Colonnade obelisk & floating gilded seal',
  },
];

export const THREE_D_FINISH_OPTIONS: {
  id: ThreeDMetalFinishOption;
  label: string;
  primaryHex: string;
  secondaryHex: string;
  metalness: number;
  roughness: number;
}[] = [
  {
    id: 'antique_brass',
    label: 'Antique Brass',
    primaryHex: '#C89B3C',
    secondaryHex: '#273B69',
    metalness: 0.88,
    roughness: 0.28,
  },
  {
    id: 'brushed_gold',
    label: 'Brushed Gold',
    primaryHex: '#E5B94E',
    secondaryHex: '#182235',
    metalness: 0.94,
    roughness: 0.18,
  },
  {
    id: 'platinum',
    label: 'Platinum Silver',
    primaryHex: '#D9DFE8',
    secondaryHex: '#1E3A8A',
    metalness: 0.92,
    roughness: 0.16,
  },
  {
    id: 'oxford_bronze',
    label: 'Oxford Bronze',
    primaryHex: '#9C6644',
    secondaryHex: '#0F172A',
    metalness: 0.84,
    roughness: 0.34,
  },
];

export const LOCAL_THEME_STORAGE_KEY = 'luminaries_theme_preview_v1';

export function extractThemeFromSettings(settings: ThemeCustomization): ThemeCustomization {
  return {
    displayFont: settings.displayFont,
    bodyFont: settings.bodyFont,
    themePreset: settings.themePreset,
    accentColor: settings.accentColor,
    cornerStyle: settings.cornerStyle,
    typeScale: settings.typeScale,
    enable3DShowcase: settings.enable3DShowcase,
    threeDModelStyle: settings.threeDModelStyle,
    threeDMetalFinish: settings.threeDMetalFinish,
    threeDModelUrl: settings.threeDModelUrl,
    enableCard3DTilt: settings.enableCard3DTilt,
    showShowcaseSection: settings.showShowcaseSection,
    showDirectorySection: settings.showDirectorySection,
    showAnnouncementsSection: settings.showAnnouncementsSection,
    showStoriesSection: settings.showStoriesSection,
    showDocumentsSection: settings.showDocumentsSection,
    showFinancialHighlightsSection: settings.showFinancialHighlightsSection,
  };
}

export function applyThemeToDocument(theme: ThemeCustomization): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const palette = THEME_PRESETS[theme.themePreset] || THEME_PRESETS.emerald;
  const displayDef =
    DISPLAY_FONT_OPTIONS.find((f) => f.id === theme.displayFont) || DISPLAY_FONT_OPTIONS[0];
  const bodyDef =
    BODY_FONT_OPTIONS.find((f) => f.id === theme.bodyFont) || BODY_FONT_OPTIONS[0];
  const radiusDef = CORNER_RADIUS_MAP[theme.cornerStyle] || CORNER_RADIUS_MAP.refined;
  const scaleDef = TYPE_SCALE_MAP[theme.typeScale] || TYPE_SCALE_MAP.standard;

  root.style.setProperty('--font-serif', displayDef.cssFamily);
  root.style.setProperty('--font-sans', bodyDef.cssFamily);
  root.style.setProperty('--lum-bg', palette.bg);
  root.style.setProperty('--lum-surface', palette.surface);
  root.style.setProperty('--lum-surface-alt', palette.surfaceAlt);
  root.style.setProperty('--lum-ink', palette.ink);
  root.style.setProperty('--lum-ink-muted', palette.inkMuted);
  root.style.setProperty('--lum-border', palette.border);
  root.style.setProperty('--lum-warm', palette.warm);
  root.style.setProperty('--lum-accent', /^#[0-9a-fA-F]{6}$/.test(theme.accentColor) ? theme.accentColor : '#059669');
  root.style.setProperty('--lum-radius', radiusDef.base);
  root.style.setProperty('--lum-radius-lg', radiusDef.lg);
  root.style.setProperty('--lum-scale', scaleDef.ratio);

  if (palette.isDark) {
    root.classList.add('lum-dark');
    root.style.colorScheme = 'dark';
  } else {
    root.classList.remove('lum-dark');
    root.style.colorScheme = 'light';
  }
}
