import React, { useEffect, useState } from 'react';
import {
  Box,
  Check,
  Eye,
  Layout,
  Palette,
  RotateCcw,
  Save,
  Sparkles,
  Type,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  ACCENT_SWATCHES,
  BODY_FONT_OPTIONS,
  CORNER_RADIUS_MAP,
  DISPLAY_FONT_OPTIONS,
  THEME_PRESETS,
  THREE_D_FINISH_OPTIONS,
  THREE_D_MODEL_OPTIONS,
  TYPE_SCALE_MAP,
} from '../lib/theme';
import {
  type CornerStyleOption,
  hasWebsiteManagementPermission,
  isLeadershipRole,
  type ThemePresetOption,
  type TypeScaleOption,
} from '../types';

interface ThemeCustomizerDrawerProps {
  open: boolean;
  onClose: () => void;
}

export function ThemeCustomizerDrawer({ open, onClose }: ThemeCustomizerDrawerProps) {
  const {
    profile,
    effectiveTheme,
    hasLocalThemeOverride,
    updateLocalTheme,
    resetLocalTheme,
    saveThemeAsOrgDefault,
  } = useAuth();

  const [sectionTab, setSectionTab] = useState<'typography' | 'atmosphere' | 'spatial' | 'sections'>(
    'typography',
  );
  const [savingOrg, setSavingOrg] = useState(false);
  const [feedback, setFeedback] = useState('');

  if (!open) return null;

  const isCouncil = isLeadershipRole(profile?.role);
  const canManageWebsite = hasWebsiteManagementPermission(profile);
  const activePalette = THEME_PRESETS[effectiveTheme.themePreset] || THEME_PRESETS.alabaster;

  useEffect(() => {
    if (!canManageWebsite && sectionTab === 'spatial') setSectionTab('typography');
  }, [canManageWebsite, sectionTab]);

  const handlePublishDefault = async () => {
    setSavingOrg(true);
    setFeedback('');
    try {
      await saveThemeAsOrgDefault(effectiveTheme);
      setFeedback('Published as organization-wide default.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Unable to save organization theme.');
    } finally {
      setSavingOrg(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="fixed inset-0 bg-slate-950/45 transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />

      <aside
        className="relative z-10 w-full max-w-md h-full flex flex-col border-l shadow-2xl overflow-hidden"
        style={{
          backgroundColor: activePalette.surface,
          color: activePalette.ink,
          borderColor: activePalette.border,
        }}
        aria-label={canManageWebsite ? 'Design, Typography & 3D Studio' : 'Typography and theme settings'}
      >
        {/* Drawer Header */}
        <div
          className="px-6 py-4 border-b flex items-center justify-between gap-3 shrink-0"
          style={{ borderColor: activePalette.border }}
        >
          <div>
            <p
              className="text-[11px] font-semibold uppercase tracking-widest"
              style={{ color: activePalette.warm }}
            >
              Atelier Customizer
            </p>
            <h2 className="font-serif text-lg font-semibold leading-tight">
              {canManageWebsite ? 'Typography, Theme & 3D Studio' : 'Typography & Theme'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close design studio"
            className="p-2 rounded-lg border hover:opacity-80 transition-opacity"
            style={{ borderColor: activePalette.border }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Sub-navigation Tabs */}
        <div
          className="px-5 py-2.5 border-b flex items-center gap-1 overflow-x-auto shrink-0"
          style={{
            borderColor: activePalette.border,
            backgroundColor: activePalette.surfaceAlt,
          }}
        >
          {(
            [
              ['typography', 'Fonts', Type],
              ['atmosphere', 'Palette', Palette],
              ['spatial', '3D & Motion', Box],
              ['sections', 'Layout', Layout],
            ] as const
          ).filter(([id]) => id !== 'spatial' || canManageWebsite).map(([id, label, Icon]) => {
            const active = sectionTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setSectionTab(id)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap"
                style={
                  active
                    ? { backgroundColor: effectiveTheme.accentColor, color: '#FFFFFF' }
                    : { color: activePalette.inkMuted }
                }
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </button>
            );
          })}
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {feedback && (
            <div
              className="p-3 rounded-lg border text-xs flex items-center gap-2"
              style={{
                borderColor: activePalette.border,
                backgroundColor: activePalette.surfaceAlt,
              }}
            >
              <Sparkles className="w-4 h-4 shrink-0" style={{ color: activePalette.warm }} />
              <span>{feedback}</span>
            </div>
          )}

          {sectionTab === 'typography' && (
            <div className="space-y-6">
              {/* Live Specimen Preview */}
              <div
                className="p-4 border rounded-xl"
                style={{
                  borderColor: activePalette.border,
                  backgroundColor: activePalette.bg,
                  borderRadius: CORNER_RADIUS_MAP[effectiveTheme.cornerStyle].lg,
                }}
              >
                <p
                  className="text-[10px] uppercase tracking-widest mb-1.5"
                  style={{ color: activePalette.warm }}
                >
                  Live Specimen
                </p>
                <p className="font-serif text-xl font-semibold leading-snug mb-1">
                  Driven by Skill. Defined by Leadership.
                </p>
                <p className="text-xs leading-relaxed" style={{ color: activePalette.inkMuted }}>
                  {effectiveTheme.displayFont} paired with {effectiveTheme.bodyFont} ·{' '}
                  {TYPE_SCALE_MAP[effectiveTheme.typeScale].label} scale.
                </p>
              </div>

              {/* Display Font Selection */}
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider mb-2.5">
                  Display & Heading Font
                </label>
                <div className="grid grid-cols-1 gap-2">
                  {DISPLAY_FONT_OPTIONS.map((font) => {
                    const selected = effectiveTheme.displayFont === font.id;
                    return (
                      <button
                        key={font.id}
                        type="button"
                        onClick={() => updateLocalTheme({ displayFont: font.id })}
                        className="flex items-center justify-between p-3 text-left border transition-all"
                        style={{
                          borderRadius: CORNER_RADIUS_MAP[effectiveTheme.cornerStyle].base,
                          borderColor: selected ? effectiveTheme.accentColor : activePalette.border,
                          backgroundColor: selected ? activePalette.surfaceAlt : activePalette.surface,
                        }}
                      >
                        <div>
                          <p
                            className="text-base font-semibold leading-tight"
                            style={{ fontFamily: font.cssFamily }}
                          >
                            {font.label}
                          </p>
                          <p className="text-[11px] mt-0.5" style={{ color: activePalette.inkMuted }}>
                            {font.character}
                          </p>
                        </div>
                        {selected && (
                          <Check className="w-4 h-4 shrink-0" style={{ color: effectiveTheme.accentColor }} />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Body Font Selection */}
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider mb-2.5">
                  Body & Interface Font
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {BODY_FONT_OPTIONS.map((font) => {
                    const selected = effectiveTheme.bodyFont === font.id;
                    return (
                      <button
                        key={font.id}
                        type="button"
                        onClick={() => updateLocalTheme({ bodyFont: font.id })}
                        className="p-3 text-left border transition-all"
                        style={{
                          borderRadius: CORNER_RADIUS_MAP[effectiveTheme.cornerStyle].base,
                          borderColor: selected ? effectiveTheme.accentColor : activePalette.border,
                          backgroundColor: selected ? activePalette.surfaceAlt : activePalette.surface,
                        }}
                      >
                        <p className="text-xs font-semibold" style={{ fontFamily: font.cssFamily }}>
                          {font.label}
                        </p>
                        <p className="text-[10px] mt-0.5 truncate" style={{ color: activePalette.inkMuted }}>
                          {font.character}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Type Scale */}
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider mb-2">
                  Typography Scale
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(['compact', 'standard', 'editorial'] as TypeScaleOption[]).map((scale) => {
                    const selected = effectiveTheme.typeScale === scale;
                    return (
                      <button
                        key={scale}
                        type="button"
                        onClick={() => updateLocalTheme({ typeScale: scale })}
                        className="py-2 px-3 text-xs font-medium border transition-colors"
                        style={{
                          borderRadius: CORNER_RADIUS_MAP[effectiveTheme.cornerStyle].base,
                          borderColor: selected ? effectiveTheme.accentColor : activePalette.border,
                          backgroundColor: selected ? effectiveTheme.accentColor : activePalette.surface,
                          color: selected ? '#FFFFFF' : activePalette.ink,
                        }}
                      >
                        {TYPE_SCALE_MAP[scale].label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {sectionTab === 'atmosphere' && (
            <div className="space-y-6">
              {/* Surface Atmosphere */}
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider mb-2.5">
                  Surface Atmosphere
                </label>
                <div className="grid grid-cols-1 gap-2.5">
                  {(Object.keys(THEME_PRESETS) as ThemePresetOption[]).map((key) => {
                    const preset = THEME_PRESETS[key];
                    const selected = effectiveTheme.themePreset === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => updateLocalTheme({ themePreset: key })}
                        className="flex items-center justify-between gap-3 p-3 text-left border transition-all"
                        style={{
                          borderRadius: CORNER_RADIUS_MAP[effectiveTheme.cornerStyle].base,
                          borderColor: selected ? effectiveTheme.accentColor : activePalette.border,
                          backgroundColor: selected ? activePalette.surfaceAlt : activePalette.surface,
                        }}
                      >
                        <div className="flex items-center gap-3">
                          <div
                            className="w-9 h-9 rounded-md border flex items-center justify-center shrink-0"
                            style={{ backgroundColor: preset.bg, borderColor: preset.border }}
                          >
                            <span
                              className="w-3.5 h-3.5 rounded-full"
                              style={{ backgroundColor: preset.warm }}
                            />
                          </div>
                          <div>
                            <p className="text-xs font-semibold">{preset.label}</p>
                            <p className="text-[11px]" style={{ color: activePalette.inkMuted }}>
                              {preset.subtitle}
                            </p>
                          </div>
                        </div>
                        {selected && (
                          <Check className="w-4 h-4 shrink-0" style={{ color: effectiveTheme.accentColor }} />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Accent Color */}
              <div>
                <div className="flex items-center justify-between mb-2.5">
                  <label className="text-xs font-semibold uppercase tracking-wider">
                    Primary Accent Color
                  </label>
                  <span className="font-mono text-[11px]" style={{ color: activePalette.inkMuted }}>
                    {effectiveTheme.accentColor.toUpperCase()}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 mb-3">
                  {ACCENT_SWATCHES.map((sw) => {
                    const selected = effectiveTheme.accentColor.toLowerCase() === sw.hex.toLowerCase();
                    return (
                      <button
                        key={sw.hex}
                        type="button"
                        onClick={() => updateLocalTheme({ accentColor: sw.hex })}
                        className="flex items-center gap-2 p-2 text-left border transition-all"
                        style={{
                          borderRadius: CORNER_RADIUS_MAP[effectiveTheme.cornerStyle].base,
                          borderColor: selected ? sw.hex : activePalette.border,
                        }}
                      >
                        <span
                          className="w-4 h-4 rounded-sm shrink-0"
                          style={{ backgroundColor: sw.hex }}
                        />
                        <span className="text-[11px] font-medium truncate">{sw.name.split(' ')[0]}</span>
                      </button>
                    );
                  })}
                </div>
                <label className="flex items-center justify-between p-2.5 border rounded-lg text-xs cursor-pointer" style={{ borderColor: activePalette.border }}>
                  <span>Custom Hex Color</span>
                  <input
                    type="color"
                    value={effectiveTheme.accentColor}
                    onChange={(e) => updateLocalTheme({ accentColor: e.target.value })}
                    className="w-8 h-6 border-0 bg-transparent cursor-pointer"
                  />
                </label>
              </div>

              {/* Corner Geometry */}
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider mb-2">
                  Corner Geometry
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(['sharp', 'refined', 'soft'] as CornerStyleOption[]).map((c) => {
                    const selected = effectiveTheme.cornerStyle === c;
                    return (
                      <button
                        key={c}
                        type="button"
                        onClick={() => updateLocalTheme({ cornerStyle: c })}
                        className="py-2 px-3 text-xs font-medium border transition-colors"
                        style={{
                          borderRadius: CORNER_RADIUS_MAP[c].base,
                          borderColor: selected ? effectiveTheme.accentColor : activePalette.border,
                          backgroundColor: selected ? effectiveTheme.accentColor : activePalette.surface,
                          color: selected ? '#FFFFFF' : activePalette.ink,
                        }}
                      >
                        {CORNER_RADIUS_MAP[c].label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {sectionTab === 'spatial' && canManageWebsite && (
            <div className="space-y-6">
              <div
                className="p-4 border flex items-center justify-between gap-3"
                style={{
                  borderRadius: CORNER_RADIUS_MAP[effectiveTheme.cornerStyle].base,
                  borderColor: activePalette.border,
                  backgroundColor: activePalette.surfaceAlt,
                }}
              >
                <div>
                  <p className="text-xs font-semibold">Interactive 3D Crest Stage</p>
                  <p className="text-[11px]" style={{ color: activePalette.inkMuted }}>
                    Real-time WebGL emblem & sculpture viewer
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={effectiveTheme.enable3DShowcase}
                  onChange={(e) => updateLocalTheme({ enable3DShowcase: e.target.checked })}
                  className="w-4 h-4 accent-[#1E3A8A]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider mb-2.5">
                  3D Centerpiece Sculpture
                </label>
                <div className="space-y-2">
                  {THREE_D_MODEL_OPTIONS.map((m) => {
                    const selected = effectiveTheme.threeDModelStyle === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => updateLocalTheme({ threeDModelStyle: m.id })}
                        className="w-full p-3 text-left border transition-all flex items-center justify-between gap-3"
                        style={{
                          borderRadius: CORNER_RADIUS_MAP[effectiveTheme.cornerStyle].base,
                          borderColor: selected ? effectiveTheme.accentColor : activePalette.border,
                          backgroundColor: selected ? activePalette.surfaceAlt : activePalette.surface,
                        }}
                      >
                        <div>
                          <p className="text-xs font-semibold">{m.label}</p>
                          <p className="text-[11px]" style={{ color: activePalette.inkMuted }}>
                            {m.subtitle}
                          </p>
                        </div>
                        {selected && (
                          <Check className="w-4 h-4 shrink-0" style={{ color: effectiveTheme.accentColor }} />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider mb-2.5">
                  3D Metallic Finish
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {THREE_D_FINISH_OPTIONS.map((fin) => {
                    const selected = effectiveTheme.threeDMetalFinish === fin.id;
                    return (
                      <button
                        key={fin.id}
                        type="button"
                        onClick={() => updateLocalTheme({ threeDMetalFinish: fin.id })}
                        className="p-2.5 text-left border flex items-center gap-2.5 transition-all"
                        style={{
                          borderRadius: CORNER_RADIUS_MAP[effectiveTheme.cornerStyle].base,
                          borderColor: selected ? effectiveTheme.accentColor : activePalette.border,
                          backgroundColor: selected ? activePalette.surfaceAlt : activePalette.surface,
                        }}
                      >
                        <span
                          className="w-5 h-5 rounded-full border shrink-0"
                          style={{
                            background: `linear-gradient(135deg, ${fin.primaryHex}, ${fin.secondaryHex})`,
                            borderColor: activePalette.border,
                          }}
                        />
                        <span className="text-xs font-medium">{fin.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div
                className="p-4 border flex items-center justify-between gap-3"
                style={{
                  borderRadius: CORNER_RADIUS_MAP[effectiveTheme.cornerStyle].base,
                  borderColor: activePalette.border,
                  backgroundColor: activePalette.surfaceAlt,
                }}
              >
                <div>
                  <p className="text-xs font-semibold">Cursor-Reactive 3D Card Tilt</p>
                  <p className="text-[11px]" style={{ color: activePalette.inkMuted }}>
                    Subtle depth perspective on showcase & roster cards
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={effectiveTheme.enableCard3DTilt}
                  onChange={(e) => updateLocalTheme({ enableCard3DTilt: e.target.checked })}
                  className="w-4 h-4 accent-[#1E3A8A]"
                />
              </div>
            </div>
          )}

          {sectionTab === 'sections' && (
            <div className="space-y-4">
              <p className="text-xs leading-relaxed" style={{ color: activePalette.inkMuted }}>
                Tailor which editorial sections appear on the public organizational showcase.
              </p>

              {(
                [
                  ['showShowcaseSection', '02. Activities & Accomplishments Showcase'],
                  ['showDirectorySection', '03. Officers & Members Directory'],
                  ['showAnnouncementsSection', '04. Public Announcements & Memoranda'],
                ] as const
              ).map(([key, label]) => (
                <label
                  key={key}
                  className="flex items-center justify-between p-3.5 border cursor-pointer"
                  style={{
                    borderRadius: CORNER_RADIUS_MAP[effectiveTheme.cornerStyle].base,
                    borderColor: activePalette.border,
                    backgroundColor: activePalette.surfaceAlt,
                  }}
                >
                  <span className="inline-flex items-center gap-2.5 text-xs font-medium">
                    <Eye className="w-4 h-4" style={{ color: activePalette.warm }} />
                    {label}
                  </span>
                  <input
                    type="checkbox"
                    checked={effectiveTheme[key]}
                    onChange={(e) => updateLocalTheme({ [key]: e.target.checked })}
                    className="w-4 h-4 accent-[#1E3A8A]"
                  />
                </label>
              ))}
            </div>
          )}
        </div>

        {/* Footer Controls */}
        <div
          className="p-4 border-t space-y-2.5 shrink-0"
          style={{
            borderColor: activePalette.border,
            backgroundColor: activePalette.surfaceAlt,
          }}
        >
          {hasLocalThemeOverride && (
            <button
              type="button"
              onClick={() => {
                resetLocalTheme();
                setFeedback('Restored organization default styling.');
              }}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium border rounded-lg transition-colors"
              style={{
                borderColor: activePalette.border,
                backgroundColor: activePalette.surface,
              }}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset to Organization Default
            </button>
          )}

          {isCouncil ? (
            <button
              type="button"
              disabled={savingOrg}
              onClick={() => void handlePublishDefault()}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium text-white rounded-lg transition-opacity disabled:opacity-60"
              style={{ backgroundColor: effectiveTheme.accentColor }}
            >
              <Save className="w-3.5 h-3.5" />
              {savingOrg ? 'Publishing Default...' : 'Save as Organization Default'}
            </button>
          ) : (
            <p className="text-[11px] text-center" style={{ color: activePalette.inkMuted }}>
              Customizations preview live and save automatically to your browser.
            </p>
          )}
        </div>
      </aside>
    </div>
  );
}
