import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { doc, getDoc, serverTimestamp, setDoc } from '../lib/dataApi';
import {
  getAuthSession,
  type SessionUser,
} from '../lib/auth';
import {
  db,
  handleDataApiError,
  OperationType,
} from '../lib/dataApi';
import { DEFAULT_ORG_SETTINGS } from '../lib/seedData';
import {
  applyThemeToDocument,
  extractThemeFromSettings,
  LOCAL_THEME_STORAGE_KEY,
} from '../lib/theme';
import {
  MembershipStatus,
  hasWebsiteManagementPermission,
  type OrganizationSettings,
  type ThemeCustomization,
  type UserProfile,
  UserRole,
} from '../types';

interface AuthContextValue {
  authReady: boolean;
  currentUser: SessionUser | null;
  profile: UserProfile | null;
  orgSettings: OrganizationSettings;
  effectiveTheme: ThemeCustomization;
  hasLocalThemeOverride: boolean;
  needsApplication: boolean;
  loadingProfile: boolean;
  refreshProfile: () => Promise<void>;
  refreshOrgSettings: () => Promise<void>;
  updateLocalTheme: (patch: Partial<ThemeCustomization>) => void;
  resetLocalTheme: () => void;
  saveThemeAsOrgDefault: (themeToSave?: ThemeCustomization) => Promise<void>;
  submitMembershipApplication: (input: {
    displayName: string;
    department: string;
    yearLevel: string;
    phone: string;
    bio: string;
  }) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function readStoredThemeOverride(): Partial<ThemeCustomization> | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(LOCAL_THEME_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ThemeCustomization>;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [currentUser, setCurrentUser] = useState<SessionUser | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [orgSettings, setOrgSettings] = useState<OrganizationSettings>(DEFAULT_ORG_SETTINGS);
  const [localThemeOverride, setLocalThemeOverride] = useState<Partial<ThemeCustomization> | null>(
    () => readStoredThemeOverride(),
  );
  const [needsApplication, setNeedsApplication] = useState(false);
  const [loadingProfile, setLoadingProfile] = useState(false);
  const canManageWebsite = hasWebsiteManagementPermission(profile);

  const effectiveTheme = useMemo<ThemeCustomization>(
    () => ({
      ...extractThemeFromSettings(orgSettings),
      ...(canManageWebsite ? localThemeOverride || {} : {}),
    }),
    [orgSettings, localThemeOverride, canManageWebsite],
  );

  const hasLocalThemeOverride = Boolean(
    canManageWebsite && localThemeOverride && Object.keys(localThemeOverride).length > 0,
  );

  useEffect(() => {
    applyThemeToDocument(effectiveTheme);
  }, [effectiveTheme]);

  const updateLocalTheme = useCallback((patch: Partial<ThemeCustomization>) => {
    if (!canManageWebsite) return;
    setLocalThemeOverride((prev) => {
      const next = { ...(prev || {}), ...patch };
      try {
        window.localStorage.setItem(LOCAL_THEME_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore quota errors
      }
      return next;
    });
  }, [canManageWebsite]);

  const resetLocalTheme = useCallback(() => {
    if (!canManageWebsite) return;
    setLocalThemeOverride(null);
    try {
      window.localStorage.removeItem(LOCAL_THEME_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }, [canManageWebsite]);

  const refreshOrgSettings = useCallback(async () => {
    try {
      const snap = await getDoc(doc(db, 'settings', 'organization'));
      if (snap.exists()) {
        const settings = {
          ...DEFAULT_ORG_SETTINGS,
          ...(snap.data() as Partial<OrganizationSettings>),
        };
        if (
          settings.displayFont === 'Plus Jakarta Sans' &&
          settings.bodyFont === 'Plus Jakarta Sans'
        ) {
          settings.displayFont = 'Crimson Pro';
          settings.bodyFont = 'Atkinson Hyperlegible';
        }
        setOrgSettings(settings);
      }
    } catch (err) {
      console.warn('Using default organization settings:', err);
    }
  }, []);

  const saveThemeAsOrgDefault = useCallback(
    async (themeToSave?: ThemeCustomization) => {
      void themeToSave;
      if (!canManageWebsite) throw new Error('You do not have Website Management permission.');
      throw new Error('Save website appearance as a draft in Website Management, then publish it.');
    },
    [canManageWebsite],
  );

  const refreshProfile = useCallback(async () => {
    setLoadingProfile(true);
    try {
      const session = await getAuthSession();
      setCurrentUser(session.user);
      setProfile(session.profile as UserProfile | null);
      setNeedsApplication(Boolean(session.user && !session.profile));
    } catch (error) {
      setCurrentUser(null);
      setProfile(null);
      setNeedsApplication(false);
      throw error;
    } finally {
      setLoadingProfile(false);
    }
  }, []);

  const submitMembershipApplication = useCallback(
    async (input: {
      displayName: string;
      department: string;
      yearLevel: string;
      phone: string;
      bio: string;
    }) => {
      const user = currentUser;
      if (!user) throw new Error('Please sign in before submitting an application.');

      const payload: UserProfile = {
        uid: user.uid,
        username: user.username,
        authVersion: user.authVersion,
        displayName: input.displayName.trim().slice(0, 120) || user.displayName || 'Applicant',
        role: UserRole.PENDING,
        membershipStatus: MembershipStatus.PENDING,
        officerPosition: '',
        officerPermissions: [],
        department: input.department.trim().slice(0, 120),
        yearLevel: input.yearLevel.trim().slice(0, 60),
        phone: input.phone.trim().slice(0, 40),
        bio: input.bio.trim().slice(0, 1000),
      };

      try {
        await setDoc(doc(db, 'users', user.uid), {
          ...payload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setProfile(payload);
        setNeedsApplication(false);
      } catch (error) {
        handleDataApiError(error, OperationType.CREATE, `users/${user.uid}`);
      }
    },
    [currentUser],
  );

  useEffect(() => {
    void refreshOrgSettings();
    void refreshProfile()
      .catch((error) => console.error('Unable to load the username-authenticated session:', error))
      .finally(() => setAuthReady(true));
    const handleSessionChange = () => {
      void refreshProfile().catch((error) => {
        console.error('Unable to refresh the username-authenticated session:', error);
      });
    };
    window.addEventListener('luminaries-session-change', handleSessionChange);
    return () => window.removeEventListener('luminaries-session-change', handleSessionChange);
  }, [refreshOrgSettings, refreshProfile]);

  return (
    <AuthContext.Provider
      value={{
        authReady,
        currentUser,
        profile,
        orgSettings,
        effectiveTheme,
        hasLocalThemeOverride,
        needsApplication,
        loadingProfile,
        refreshProfile,
        refreshOrgSettings,
        updateLocalTheme,
        resetLocalTheme,
        saveThemeAsOrgDefault,
        submitMembershipApplication,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
