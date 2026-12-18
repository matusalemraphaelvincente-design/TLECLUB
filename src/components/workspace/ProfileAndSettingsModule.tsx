import React, { useEffect, useState } from 'react';
import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from '../../lib/dataApi';
import { CheckCircle2, Mail, Palette, RotateCcw, Save, Shield } from 'lucide-react';
import { db, handleDataApiError, OperationType } from '../../lib/dataApi';
import { recordActivityLog } from '../../lib/audit';
import {
  ACCENT_SWATCHES,
  BODY_FONT_OPTIONS,
  CORNER_RADIUS_MAP,
  DISPLAY_FONT_OPTIONS,
  extractThemeFromSettings,
  THEME_PRESETS,
  THREE_D_FINISH_OPTIONS,
  THREE_D_MODEL_OPTIONS,
  TYPE_SCALE_MAP,
} from '../../lib/theme';
import { useAuth } from '../../context/AuthContext';
import {
  type ActivityLogItem,
  type ContactMessageItem,
  type CornerStyleOption,
  formatTimestamp,
  isLeadershipRole,
  OFFICER_PERMISSION_LABELS,
  ROLE_LABELS,
  type ThemePresetOption,
  type TypeScaleOption,
  UserRole,
} from '../../types';
import { Luminaries3DShowcase } from '../three/Luminaries3DShowcase';

export function ProfileAndSettingsModule() {
  const {
    profile,
    orgSettings,
    effectiveTheme,
    hasLocalThemeOverride,
    updateLocalTheme,
    resetLocalTheme,
    saveThemeAsOrgDefault,
    refreshProfile,
    refreshOrgSettings,
  } = useAuth();
  const isPrincipal = profile?.role === UserRole.PRINCIPAL;
  const isCouncil = isLeadershipRole(profile?.role);

  const [activeTab, setActiveTab] = useState<
    'profile' | 'appearance' | 'organization' | 'governance' | 'inquiries' | 'logs'
  >('profile');

  // Profile fields
  const [displayName, setDisplayName] = useState(profile?.displayName || '');
  const [department, setDepartment] = useState(profile?.department || '');
  const [yearLevel, setYearLevel] = useState(profile?.yearLevel || '');
  const [phone, setPhone] = useState(profile?.phone || '');
  const [bio, setBio] = useState(profile?.bio || '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileSaved, setProfileSaved] = useState('');

  // Organization settings fields
  const [orgName, setOrgName] = useState(orgSettings.organizationName);
  const [institutionSubtitle, setInstitutionSubtitle] = useState(
    orgSettings.institutionSubtitle,
  );
  const [heroGreeting, setHeroGreeting] = useState(orgSettings.heroGreeting);
  const [tagline, setTagline] = useState(orgSettings.tagline);
  const [mission, setMission] = useState(orgSettings.mission);
  const [vision, setVision] = useState(orgSettings.vision);
  const [aboutSummary, setAboutSummary] = useState(orgSettings.aboutSummary);
  const [contactEmail, setContactEmail] = useState(orgSettings.contactEmail);
  const [contactPhone, setContactPhone] = useState(orgSettings.contactPhone);
  const [officeLocation, setOfficeLocation] = useState(orgSettings.officeLocation);
  const [officeHours, setOfficeHours] = useState(orgSettings.officeHours);
  const [academicTerm, setAcademicTerm] = useState(orgSettings.academicTerm);
  const [allowReg, setAllowReg] = useState(orgSettings.allowPublicRegistration);
  const [defaultPollDays, setDefaultPollDays] = useState(String(orgSettings.defaultPollDurationDays));
  const [categoriesCsv, setCategoriesCsv] = useState(orgSettings.announcementCategories.join(', '));
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsSaved, setSettingsSaved] = useState('');

  const [inquiries, setInquiries] = useState<ContactMessageItem[]>([]);
  const [logs, setLogs] = useState<ActivityLogItem[]>([]);

  useEffect(() => {
    if (profile) {
      setDisplayName(profile.displayName);
      setDepartment(profile.department);
      setYearLevel(profile.yearLevel);
      setPhone(profile.phone);
      setBio(profile.bio);
    }
  }, [profile]);

  useEffect(() => {
    setOrgName(orgSettings.organizationName);
    setInstitutionSubtitle(orgSettings.institutionSubtitle);
    setHeroGreeting(orgSettings.heroGreeting);
    setTagline(orgSettings.tagline);
    setMission(orgSettings.mission);
    setVision(orgSettings.vision);
    setAboutSummary(orgSettings.aboutSummary);
    setContactEmail(orgSettings.contactEmail);
    setContactPhone(orgSettings.contactPhone);
    setOfficeLocation(orgSettings.officeLocation);
    setOfficeHours(orgSettings.officeHours);
    setAcademicTerm(orgSettings.academicTerm);
    setAllowReg(orgSettings.allowPublicRegistration);
    setDefaultPollDays(String(orgSettings.defaultPollDurationDays));
    setCategoriesCsv(orgSettings.announcementCategories.join(', '));
  }, [orgSettings]);

  useEffect(() => {
    if (!isCouncil) return;
    async function loadAdminData() {
      try {
        const [inqSnap, logSnap] = await Promise.all([
          getDocs(query(collection(db, 'contactMessages'), orderBy('createdAt', 'desc'), limit(30))),
          getDocs(query(collection(db, 'activityLogs'), orderBy('createdAt', 'desc'), limit(50))),
        ]);
        setInquiries(
          inqSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ContactMessageItem, 'id'>) })),
        );
        setLogs(
          logSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ActivityLogItem, 'id'>) })),
        );
      } catch (err) {
        console.warn('Unable to load admin inquiries/logs:', err);
      }
    }
    void loadAdminData();
  }, [isCouncil]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setSavingProfile(true);
    setProfileSaved('');
    try {
      await updateDoc(doc(db, 'users', profile.uid), {
        displayName: displayName.trim().slice(0, 120),
        department: department.trim().slice(0, 120),
        yearLevel: yearLevel.trim().slice(0, 60),
        phone: phone.trim().slice(0, 40),
        bio: bio.trim().slice(0, 1000),
        updatedAt: serverTimestamp(),
      });
      await refreshProfile();
      setProfileSaved('Personal profile updated.');
    } catch (error) {
      handleDataApiError(error, OperationType.UPDATE, `users/${profile.uid}`);
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !isPrincipal) return;
    setSavingSettings(true);
    setSettingsSaved('');
    try {
      const basePayload = {
        allowPublicRegistration: allowReg,
        defaultPollDurationDays: Math.min(90, Math.max(1, Number(defaultPollDays) || 7)),
        seeded: orgSettings.seeded,
        updatedAt: serverTimestamp(),
        updatedBy: profile.uid,
      };

      await setDoc(doc(db, 'settings', 'organization'), basePayload, { merge: true });

      await recordActivityLog(
        profile,
        'UPDATE_SETTINGS',
        'settings',
        'organization',
        'Updated organizational website & governance settings.',
      );
      await refreshOrgSettings();
      setSettingsSaved('Organization configuration saved.');
    } catch (error) {
      handleDataApiError(error, OperationType.UPDATE, 'settings/organization');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleMarkInquiryReviewed = async (id: string) => {
    try {
      await updateDoc(doc(db, 'contactMessages', id), { status: 'reviewed' });
      setInquiries((prev) => prev.map((i) => (i.id === id ? { ...i, status: 'reviewed' } : i)));
    } catch (error) {
      handleDataApiError(error, OperationType.UPDATE, `contactMessages/${id}`);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-stone-200 rounded-xl p-2 flex flex-wrap gap-1">
        <button
          type="button"
          onClick={() => setActiveTab('profile')}
          className={`px-4 py-2 text-xs font-medium rounded-lg ${
            activeTab === 'profile' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          My Profile & Security
        </button>
        {false && <button
          type="button"
          onClick={() => setActiveTab('appearance')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg ${
            activeTab === 'appearance' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Palette className="w-3.5 h-3.5" />
          Fonts, Theme & 3D Studio
        </button>}
        {isCouncil && (
          <>
            {isPrincipal && <button
              type="button"
              onClick={() => setActiveTab('organization')}
              className={`px-4 py-2 text-xs font-medium rounded-lg ${
                activeTab === 'organization'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Governance Settings
            </button>}
            <button
              type="button"
              onClick={() => setActiveTab('governance')}
              className={`px-4 py-2 text-xs font-medium rounded-lg ${
                activeTab === 'governance'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Roles & Permissions Matrix
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('inquiries')}
              className={`px-4 py-2 text-xs font-medium rounded-lg ${
                activeTab === 'inquiries'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Contact Inquiries ({inquiries.filter((i) => i.status === 'unread').length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('logs')}
              className={`px-4 py-2 text-xs font-medium rounded-lg ${
                activeTab === 'logs' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Activity Audit Logs
            </button>
          </>
        )}
      </div>

      {activeTab === 'profile' && profile && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-white border border-stone-200 rounded-xl p-6">
            <h3 className="text-lg font-serif font-semibold text-slate-900 mb-4">
              Personal Account Profile
            </h3>
            {profileSaved && (
              <div className="flex items-center gap-2 text-xs text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg p-3 mb-4">
                <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                <span>{profileSaved}</span>
              </div>
            )}
            <form onSubmit={handleSaveProfile} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-stone-200 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Department</label>
                  <input
                    type="text"
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-stone-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Year Level / Standing</label>
                  <input
                    type="text"
                    value={yearLevel}
                    onChange={(e) => setYearLevel(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-stone-200 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Phone Number</label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-stone-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Bio / Academic Focus</label>
                <textarea
                  rows={3}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-stone-200 rounded-lg"
                />
              </div>
              <button
                type="submit"
                disabled={savingProfile}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-medium text-white bg-[#1E3A8A] rounded-lg"
              >
                <Save className="w-4 h-4" />
                {savingProfile ? 'Saving...' : 'Save Profile'}
              </button>
            </form>
          </div>

          <div className="lg:col-span-5 bg-white border border-stone-200 rounded-xl p-6 space-y-5">
            <div>
              <h3 className="text-lg font-serif font-semibold text-slate-900 mb-1">
                Role & Account
              </h3>
              <p className="text-xs text-slate-500">Server-verified organizational authority</p>
            </div>
            <div className="p-4 rounded-lg bg-[#F8F7F4] border border-stone-200 space-y-2 text-xs">
              <p>
                <span className="text-slate-500">Username:</span>{' '}
                <strong className="text-slate-900">@{profile.username}</strong>
              </p>
              <p>
                <span className="text-slate-500">Role:</span>{' '}
                <strong className="text-slate-900">{ROLE_LABELS[profile.role]}</strong>
              </p>
              <p>
                <span className="text-slate-500">Position:</span>{' '}
                <strong className="text-slate-900">{profile.officerPosition || 'Fellow'}</strong>
              </p>
            </div>

            {profile.officerPermissions.length > 0 && (
              <div>
                <p className="text-xs font-medium text-slate-700 mb-2">Assigned Permissions</p>
                <ul className="space-y-1 text-xs text-slate-600">
                  {profile.officerPermissions.map((p) => (
                    <li key={p}>· {OFFICER_PERMISSION_LABELS[p]}</li>
                  ))}
                </ul>
              </div>
            )}

            <p className="text-xs leading-relaxed text-slate-600">
              {isPrincipal
                ? 'The administrator password is managed through the server deployment secrets.'
                : 'Ask the administrator to reset your password from the Membership workspace.'}
            </p>
          </div>
        </div>
      )}

      {false && activeTab === 'appearance' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-white border border-stone-200 rounded-xl p-6 space-y-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="text-lg font-serif font-semibold text-slate-900">
                  Typography, Theme & 3D Atelier
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Customize fonts, surface palette, accent colors, card geometry, and 3D sculpture style.
                </p>
              </div>
              {hasLocalThemeOverride && (
                <button
                  type="button"
                  onClick={resetLocalTheme}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-stone-200 rounded-lg text-slate-600 hover:text-slate-900 shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset Preview
                </button>
              )}
            </div>

            {settingsSaved && (
              <div className="flex items-center gap-2 text-xs text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg p-3">
                <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                <span>{settingsSaved}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Display Heading Font</label>
                <select
                  value={effectiveTheme.displayFont}
                  onChange={(e) =>
                    updateLocalTheme({
                      displayFont: e.target.value as (typeof DISPLAY_FONT_OPTIONS)[number]['id'],
                    })
                  }
                  className="w-full px-3 py-2 text-sm border border-stone-200 rounded-lg bg-[#F8F7F4]"
                >
                  {DISPLAY_FONT_OPTIONS.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.label} — {f.character}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Body & UI Font</label>
                <select
                  value={effectiveTheme.bodyFont}
                  onChange={(e) =>
                    updateLocalTheme({
                      bodyFont: e.target.value as (typeof BODY_FONT_OPTIONS)[number]['id'],
                    })
                  }
                  className="w-full px-3 py-2 text-sm border border-stone-200 rounded-lg bg-[#F8F7F4]"
                >
                  {BODY_FONT_OPTIONS.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.label} — {f.character}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-2">Surface Atmosphere</label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {(Object.keys(THEME_PRESETS) as ThemePresetOption[]).map((key) => {
                  const preset = THEME_PRESETS[key];
                  const active = effectiveTheme.themePreset === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => updateLocalTheme({ themePreset: key })}
                      className={`p-3 text-left border rounded-lg transition-all ${
                        active ? 'ring-2 ring-[#1E3A8A]/40 border-[#1E3A8A]' : 'border-stone-200'
                      }`}
                    >
                      <span
                        className="block w-full h-5 rounded mb-2 border border-stone-300/40"
                        style={{ backgroundColor: preset.bg }}
                      />
                      <span className="block text-xs font-semibold text-slate-900">{preset.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Accent Color</label>
                <div className="flex flex-wrap items-center gap-2">
                  {ACCENT_SWATCHES.map((sw) => (
                    <button
                      key={sw.hex}
                      type="button"
                      title={sw.name}
                      onClick={() => updateLocalTheme({ accentColor: sw.hex })}
                      className={`w-6 h-6 rounded-md border ${
                        effectiveTheme.accentColor.toLowerCase() === sw.hex.toLowerCase()
                          ? 'ring-2 ring-offset-1 ring-slate-900'
                          : 'border-stone-300'
                      }`}
                      style={{ backgroundColor: sw.hex }}
                    />
                  ))}
                  <input
                    type="color"
                    value={effectiveTheme.accentColor}
                    onChange={(e) => updateLocalTheme({ accentColor: e.target.value })}
                    className="w-7 h-6 border-0 bg-transparent cursor-pointer"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Corner Geometry</label>
                <select
                  value={effectiveTheme.cornerStyle}
                  onChange={(e) => updateLocalTheme({ cornerStyle: e.target.value as CornerStyleOption })}
                  className="w-full px-3 py-2 text-xs border border-stone-200 rounded-lg bg-[#F8F7F4]"
                >
                  {(['sharp', 'refined', 'soft'] as CornerStyleOption[]).map((c) => (
                    <option key={c} value={c}>
                      {CORNER_RADIUS_MAP[c].label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Type Scale</label>
                <select
                  value={effectiveTheme.typeScale}
                  onChange={(e) => updateLocalTheme({ typeScale: e.target.value as TypeScaleOption })}
                  className="w-full px-3 py-2 text-xs border border-stone-200 rounded-lg bg-[#F8F7F4]"
                >
                  {(['compact', 'standard', 'editorial'] as TypeScaleOption[]).map((s) => (
                    <option key={s} value={s}>
                      {TYPE_SCALE_MAP[s].label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="p-4 rounded-lg bg-[#F8F7F4] border border-stone-200 space-y-3">
              <p className="text-xs font-semibold text-slate-900">3D Emblem & Section Controls</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">3D Sculpture Form</label>
                  <select
                    value={effectiveTheme.threeDModelStyle}
                    onChange={(e) =>
                      updateLocalTheme({
                        threeDModelStyle: e.target.value as (typeof THREE_D_MODEL_OPTIONS)[number]['id'],
                      })
                    }
                    className="w-full px-3 py-1.5 text-xs border border-stone-200 rounded bg-white"
                  >
                    {THREE_D_MODEL_OPTIONS.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">3D Metal Finish</label>
                  <select
                    value={effectiveTheme.threeDMetalFinish}
                    onChange={(e) =>
                      updateLocalTheme({
                        threeDMetalFinish: e.target.value as (typeof THREE_D_FINISH_OPTIONS)[number]['id'],
                      })
                    }
                    className="w-full px-3 py-1.5 text-xs border border-stone-200 rounded bg-white"
                  >
                    {THREE_D_FINISH_OPTIONS.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 text-xs text-slate-700">
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={effectiveTheme.enable3DShowcase}
                    onChange={(e) => updateLocalTheme({ enable3DShowcase: e.target.checked })}
                  />
                  Enable Hero 3D Emblem Stage
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={effectiveTheme.enableCard3DTilt}
                    onChange={(e) => updateLocalTheme({ enableCard3DTilt: e.target.checked })}
                  />
                  Enable 3D Card Perspective Tilt
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={effectiveTheme.showShowcaseSection}
                    onChange={(e) => updateLocalTheme({ showShowcaseSection: e.target.checked })}
                  />
                  Show Activities Showcase
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={effectiveTheme.showDirectorySection}
                    onChange={(e) => updateLocalTheme({ showDirectorySection: e.target.checked })}
                  />
                  Show Directory Section
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={effectiveTheme.showAnnouncementsSection}
                    onChange={(e) => updateLocalTheme({ showAnnouncementsSection: e.target.checked })}
                  />
                  Show Public Memoranda Section
                </label>
              </div>
            </div>

            {isCouncil && (
              <button
                type="button"
                disabled={savingSettings}
                onClick={async () => {
                  setSavingSettings(true);
                  setSettingsSaved('');
                  try {
                    await saveThemeAsOrgDefault(effectiveTheme);
                    setSettingsSaved('Published typography, theme & 3D defaults organization-wide.');
                  } finally {
                    setSavingSettings(false);
                  }
                }}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-medium text-white rounded-lg"
                style={{ backgroundColor: effectiveTheme.accentColor }}
              >
                <Save className="w-4 h-4" />
                {savingSettings ? 'Publishing...' : 'Publish as Organization Default'}
              </button>
            )}
          </div>

          <div className="lg:col-span-5 space-y-4">
            <Luminaries3DShowcase
              modelStyle={effectiveTheme.threeDModelStyle}
              metalFinish={effectiveTheme.threeDMetalFinish}
              themePreset={effectiveTheme.themePreset}
              accentColor={effectiveTheme.accentColor}
              onChangeModelStyle={(style) => updateLocalTheme({ threeDModelStyle: style })}
              onChangeMetalFinish={(finish) => updateLocalTheme({ threeDMetalFinish: finish })}
              heightClassName="h-[420px]"
            />
          </div>
        </div>
      )}

      {false && activeTab === 'organization' && isCouncil && (
        <div className="bg-white border border-stone-200 rounded-xl p-6 max-w-4xl">
          <h3 className="text-lg font-serif font-semibold text-slate-900 mb-4">
            Organization Profile, Website & Voting Configuration
          </h3>
          {settingsSaved && (
            <div className="flex items-center gap-2 text-xs text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg p-3 mb-4">
              <CheckCircle2 className="w-4 h-4 text-emerald-700" />
              <span>{settingsSaved}</span>
            </div>
          )}
          <form onSubmit={handleSaveSettings} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Organization Name</label>
                <input
                  type="text"
                  required
                  value={orgName}
                  onChange={(e) => setOrgName(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-stone-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Official Tagline</label>
                <input
                  type="text"
                  required
                  value={tagline}
                  onChange={(e) => setTagline(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-stone-200 rounded-lg"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Institution / School Subtitle
                </label>
                <input
                  type="text"
                  required
                  value={institutionSubtitle}
                  onChange={(e) => setInstitutionSubtitle(e.target.value)}
                  placeholder="School of Saint Matthias, Inc. — Tumauini, Isabela"
                  className="w-full px-3.5 py-2 text-sm border border-stone-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Public Hero Greeting Headline
                </label>
                <input
                  type="text"
                  required
                  value={heroGreeting}
                  onChange={(e) => setHeroGreeting(e.target.value)}
                  placeholder="Welcome, Matthiasians"
                  className="w-full px-3.5 py-2 text-sm border border-stone-200 rounded-lg"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">About Summary</label>
              <textarea
                rows={3}
                value={aboutSummary}
                onChange={(e) => setAboutSummary(e.target.value)}
                className="w-full px-3.5 py-2 text-sm border border-stone-200 rounded-lg"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Mission Statement</label>
                <textarea
                  rows={3}
                  value={mission}
                  onChange={(e) => setMission(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-stone-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Vision Statement</label>
                <textarea
                  rows={3}
                  value={vision}
                  onChange={(e) => setVision(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-stone-200 rounded-lg"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Contact Email</label>
                <input
                  type="email"
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-stone-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Contact Phone</label>
                <input
                  type="text"
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-stone-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Office Location</label>
                <input
                  type="text"
                  value={officeLocation}
                  onChange={(e) => setOfficeLocation(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-stone-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Office Hours</label>
                <input
                  type="text"
                  value={officeHours}
                  onChange={(e) => setOfficeHours(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-stone-200 rounded-lg"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Academic Term</label>
                <input
                  type="text"
                  value={academicTerm}
                  onChange={(e) => setAcademicTerm(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-stone-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Announcement Categories (comma-separated)
                </label>
                <input
                  type="text"
                  value={categoriesCsv}
                  onChange={(e) => setCategoriesCsv(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-stone-200 rounded-lg"
                />
              </div>
            </div>

            {isPrincipal && (
              <div className="p-4 rounded-lg bg-[#F8F7F4] border border-stone-200 space-y-3">
                <p className="text-xs font-semibold text-slate-900">
                  Principal Security & Voting Controls
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-center">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                    <input
                      type="checkbox"
                      checked={allowReg}
                      onChange={(e) => setAllowReg(e.target.checked)}
                    />
                    Allow Public Registration
                  </label>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Default Poll Days</label>
                    <input
                      type="number"
                      min="1"
                      max="90"
                      value={defaultPollDays}
                      onChange={(e) => setDefaultPollDays(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs font-mono border border-stone-200 rounded bg-white"
                    />
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'organization' && isPrincipal && (
              <div className="max-w-3xl rounded-xl border border-stone-200 bg-white p-6">
                <h3 className="mb-2 font-serif text-lg font-semibold text-slate-900">Governance settings</h3>
                <p className="mb-5 text-xs text-slate-500">Public website content and appearance are managed through Website Management drafts.</p>
                {settingsSaved && <p className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">{settingsSaved}</p>}
                <form onSubmit={handleSaveSettings} className="space-y-5">
                  <label className="flex items-center gap-2 text-sm text-slate-700">
                    <input type="checkbox" checked={allowReg} onChange={(event) => setAllowReg(event.target.checked)} />
                    Allow public registration
                  </label>
                  <div className="max-w-xs">
                    <label className="mb-1 block text-xs font-medium text-slate-700">Default poll duration (days)</label>
                    <input
                      type="number"
                      min="1"
                      max="90"
                      value={defaultPollDays}
                      onChange={(event) => setDefaultPollDays(event.target.value)}
                      className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm"
                    />
                  </div>
                  <button type="submit" disabled={savingSettings} className="rounded-lg bg-slate-900 px-5 py-2.5 text-xs font-medium text-white">
                    {savingSettings ? 'Saving...' : 'Save governance settings'}
                  </button>
                </form>
              </div>
            )}

            <button
              type="submit"
              disabled={savingSettings}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-medium text-white bg-[#1E3A8A] rounded-lg"
            >
              <Save className="w-4 h-4" />
              {savingSettings ? 'Saving...' : 'Save Configuration'}
            </button>
          </form>
        </div>
      )}

      {activeTab === 'governance' && isCouncil && (
        <div className="bg-white border border-stone-200 rounded-xl p-6">
          <div className="flex items-center gap-2 mb-4">
            <Shield className="w-5 h-5 text-[#1E3A8A]" />
            <h3 className="text-lg font-serif font-semibold text-slate-900">
              Organizational Authority & Permission Matrix
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-stone-200 bg-[#F8F7F4] text-slate-500 uppercase">
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4">Scope & Authority</th>
                  <th className="py-3 px-4">Server-Enforced Boundaries</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                <tr>
                  <td className="py-3 px-4 font-semibold text-slate-900">1. School Administrator / Principal</td>
                  <td className="py-3 px-4 text-slate-600">Highest authority across all modules, security rules, and role promotions.</td>
                  <td className="py-3 px-4 text-slate-600">Only role allowed to promote Principals or change registration/voting security locks.</td>
                </tr>
                <tr>
                  <td className="py-3 px-4 font-semibold text-slate-900">2. Organization Adviser</td>
                  <td className="py-3 px-4 text-slate-600">Supervisory oversight over records, approvals, finances, polls, and audit logs.</td>
                  <td className="py-3 px-4 text-slate-600">Cannot modify Principal accounts or override Principal security locks.</td>
                </tr>
                <tr>
                  <td className="py-3 px-4 font-semibold text-slate-900">3. Organization Administrator</td>
                  <td className="py-3 px-4 text-slate-600">Operational governance across directory, announcements, voting, finance, and inventory.</td>
                  <td className="py-3 px-4 text-slate-600">Cannot delete financial audit entries or alter security configuration.</td>
                </tr>
                <tr>
                  <td className="py-3 px-4 font-semibold text-slate-900">4. Executive Officers</td>
                  <td className="py-3 px-4 text-slate-600">Position-scoped administrative access assigned in Membership Management.</td>
                  <td className="py-3 px-4 text-slate-600">Firestore rules verify exact `officerPermissions` tag before permitting writes.</td>
                </tr>
                <tr>
                  <td className="py-3 px-4 font-semibold text-slate-900">5. Active Members</td>
                  <td className="py-3 px-4 text-slate-600">Read announcements/memoranda, vote once in eligible polls, view transparency ledgers.</td>
                  <td className="py-3 px-4 text-slate-600">Strict read-only on administrative modules; self-updates restricted to non-RBAC bio fields.</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'inquiries' && isCouncil && (
        <div className="bg-white border border-stone-200 rounded-xl p-6">
          <h3 className="text-lg font-serif font-semibold text-slate-900 mb-4">
            Public Website Contact Inquiries
          </h3>
          {inquiries.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500">
              <Mail className="w-7 h-7 mx-auto mb-2 text-slate-400" />
              No public contact messages received yet.
            </div>
          ) : (
            <div className="divide-y divide-stone-100">
              {inquiries.map((inq) => (
                <div key={inq.id} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <p className="text-xs text-slate-500">
                      <span className="font-semibold text-slate-900">{inq.senderName}</span> ({inq.senderEmail}) ·{' '}
                      {formatTimestamp(inq.createdAt)}
                    </p>
                    <p className="text-sm font-semibold text-slate-900">{inq.subject}</p>
                    <p className="text-sm text-slate-600">{inq.message}</p>
                  </div>
                  {inq.status === 'unread' ? (
                    <button
                      type="button"
                      onClick={() => void handleMarkInquiryReviewed(inq.id)}
                      className="px-3 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-lg shrink-0"
                    >
                      Mark Reviewed
                    </button>
                  ) : (
                    <span className="text-xs text-emerald-700 font-medium shrink-0">Reviewed</span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'logs' && isCouncil && (
        <div className="bg-white border border-stone-200 rounded-xl p-6">
          <h3 className="text-lg font-serif font-semibold text-slate-900 mb-4">
            Immutable Administrative Activity Audit Trail
          </h3>
          {logs.length === 0 ? (
            <p className="text-sm text-slate-500 py-6">No activity logs recorded yet.</p>
          ) : (
            <div className="divide-y divide-stone-100">
              {logs.map((log) => (
                <div key={log.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <div>
                    <p className="font-medium text-slate-900">{log.summary}</p>
                    <p className="text-slate-500">
                      {log.actorName} ({log.actorRole}) · {log.action} · Module: {log.module}
                    </p>
                  </div>
                  <span className="font-mono text-slate-400 shrink-0">{formatTimestamp(log.createdAt)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
