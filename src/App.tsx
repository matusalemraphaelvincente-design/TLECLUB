import React, { useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PublicWebsite } from './components/PublicWebsite';
import { AuthModal } from './components/AuthModal';
import { WorkspaceShell } from './components/WorkspaceShell';
import { logOut } from './lib/auth';
import { hasWebsiteManagementPermission, isApprovedMemberProfile } from './types';

function LuminariesApp() {
  const { authReady, profile, needsApplication, currentUser, loadingProfile } = useAuth();
  const [viewMode, setViewMode] = useState<'public' | 'workspace'>('public');
  const isAdminPortal = window.location.pathname.replace(/\/+$/, '') === '/admin';
  const [authModalOpen, setAuthModalOpen] = useState(isAdminPortal);

  const canEnterWorkspace = isApprovedMemberProfile(profile);
  const canEnterAdminPortal = canEnterWorkspace && hasWebsiteManagementPermission(profile);

  // Keep the application modal available until a new member completes onboarding.
  const effectiveModalOpen =
    authModalOpen || Boolean(currentUser && needsApplication);

  if (!authReady || (isAdminPortal && currentUser && loadingProfile)) {
    return (
      <div className="min-h-screen bg-[#F8F7F4] flex items-center justify-center">
        <div className="text-center space-y-2">
          <p className="font-serif text-xl font-semibold text-slate-900">THE LUMINARIES</p>
          <p className="text-xs text-slate-500">Driven by Skill. Defined by Leadership.</p>
        </div>
      </div>
    );
  }

  if (isAdminPortal && canEnterAdminPortal) {
    return (
      <WorkspaceShell
        onViewPublicSite={() => {
          window.history.replaceState(null, '', '/');
          setViewMode('public');
        }}
      />
    );
  }

  if (isAdminPortal && currentUser && profile) {
    return (
      <main className="min-h-screen bg-[#F8F7F4] flex items-center justify-center p-6">
        <section
          aria-labelledby="admin-denied-title"
          className="w-full max-w-md rounded-xl border border-stone-200 bg-white p-8 text-center shadow-sm"
        >
          <h1 id="admin-denied-title" className="font-serif text-2xl font-semibold text-slate-900">
            Admin access only
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-slate-600">
            Website management is restricted to the principal, organization administrator, and advisers explicitly granted website permission.
          </p>
          <button
            type="button"
            onClick={() => void logOut()}
            className="mt-6 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800"
          >
            Sign Out
          </button>
          <a href="/" className="ml-4 text-sm font-medium text-[#1E3A8A] hover:underline">
            Public site
          </a>
        </section>
      </main>
    );
  }

  if (isAdminPortal) {
    const leaveAdminPortal = () => {
      window.history.replaceState(null, '', '/');
      setAuthModalOpen(false);
    };

    return (
      <>
        <main className="min-h-screen bg-[#F8F7F4] flex items-center justify-center p-6">
          <section
            aria-labelledby="admin-access-title"
            className="w-full max-w-md rounded-xl border border-stone-200 bg-white p-8 text-center shadow-sm"
          >
            <h1 id="admin-access-title" className="font-serif text-2xl font-semibold text-slate-900">
              Administration Portal
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              Sign in with an authorized website administrator account. Account creation is disabled here.
            </p>
            <a href="/" className="mt-6 inline-block text-sm font-medium text-[#1E3A8A] hover:underline">
              Return to the public site
            </a>
          </section>
        </main>
        <AuthModal
          open={effectiveModalOpen}
          onClose={leaveAdminPortal}
          isAdminPortal
          onEnterWorkspace={() => {
            setAuthModalOpen(false);
            setViewMode('workspace');
          }}
        />
      </>
    );
  }

  if (viewMode === 'workspace' && canEnterWorkspace) {
    return <WorkspaceShell onViewPublicSite={() => setViewMode('public')} />;
  }

  return (
    <>
      <PublicWebsite
        onOpenAuth={() => setAuthModalOpen(true)}
        onEnterWorkspace={() => {
          if (canEnterWorkspace) {
            setViewMode('workspace');
          } else {
            setAuthModalOpen(true);
          }
        }}
      />
      <AuthModal
        open={effectiveModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onEnterWorkspace={() => {
          setAuthModalOpen(false);
          setViewMode('workspace');
        }}
      />
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <LuminariesApp />
      </AuthProvider>
    </ErrorBoundary>
  );
}
