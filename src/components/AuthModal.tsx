import React, { useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  LogOut,
  ShieldCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { logOut, registerWithUsername, signInWithUsername } from '../lib/auth';
import { useAuth } from '../context/AuthContext';
import { MembershipStatus } from '../types';
import { LuminariesCrest } from './LuminariesCrest';

type AuthTab = 'signin' | 'register' | 'reset';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onEnterWorkspace: () => void;
  isAdminPortal?: boolean;
}

export function AuthModal({ open, onClose, onEnterWorkspace, isAdminPortal = false }: AuthModalProps) {
  const {
    currentUser,
    profile,
    needsApplication,
    orgSettings,
    refreshProfile,
    submitMembershipApplication,
  } = useAuth();

  const [tab, setTab] = useState<AuthTab>('signin');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Sign-in / Register fields
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [department, setDepartment] = useState('Computer Science & Engineering');
  const [yearLevel, setYearLevel] = useState('Junior Fellow');
  const [phone, setPhone] = useState('');
  const [bio, setBio] = useState('');

  if (!open) return null;

  const formatAuthError = (err: unknown): string => {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('auth/weak-password')) {
      return 'Password must be at least 10 characters long.';
    }
    return msg;
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await signInWithUsername(username.trim(), password);
      await refreshProfile();
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgSettings.allowPublicRegistration) {
      setError('Public registration is currently closed by the organization administrator.');
      return;
    }
    if (!username.trim() || password.length < 10) {
      setError('Please enter a username and a password of at least 10 characters.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const accountName = username.trim().slice(0, 120) || 'Scholar Applicant';
      setDisplayName(accountName);
      await registerWithUsername(username.trim(), password);
      await refreshProfile();
      setNotice('Account created. Complete your membership application to request approval.');
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleOnboardingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!department.trim() || !yearLevel.trim()) {
      setError('Please provide your academic department and standing.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await submitMembershipApplication({
        displayName: displayName.trim() || currentUser?.displayName || 'Scholar Applicant',
        department: department.trim(),
        yearLevel: yearLevel.trim(),
        phone: phone.trim(),
        bio: bio.trim() || 'Applying for active fellowship with THE LUMINARIES.',
      });
      setNotice('Membership application submitted for administrative review.');
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setBusy(false);
    }
  };
  if (currentUser && needsApplication) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
        <div className="bg-white border border-stone-200 rounded-xl max-w-lg w-full p-7 relative max-h-[90vh] overflow-y-auto">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="absolute top-5 right-5 p-1.5 text-slate-500 hover:text-slate-900 rounded-lg"
          >
            <X className="w-5 h-5" />
          </button>
          <div className="flex items-center gap-3 mb-2">
            <UserPlus className="w-5 h-5 text-amber-700" />
            <h3 className="text-xl font-serif font-semibold text-slate-900">
              Complete Membership Registration
            </h3>
          </div>
          <p className="text-sm text-slate-600 mb-5">
            Signed in as <span className="font-medium text-slate-900">{currentUser.displayName || 'member'}</span>. Submit your academic profile for review by the administrator.
          </p>
          {error && <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3 mb-4">{error}</p>}
          <form onSubmit={handleOnboardingSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
              <input
                type="text"
                required
                value={displayName || currentUser.displayName || ''}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Your full name"
                className="w-full px-3.5 py-2 text-sm border border-stone-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/20 focus:border-[#1E3A8A]"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Department / Program</label>
                <input
                  type="text"
                  required
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-stone-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/20 focus:border-[#1E3A8A]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Year Level / Standing</label>
                <input
                  type="text"
                  required
                  value={yearLevel}
                  onChange={(e) => setYearLevel(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-stone-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/20 focus:border-[#1E3A8A]"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Contact Phone (Private)</label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+1 (555) 000-0000"
                className="w-full px-3.5 py-2 text-sm border border-stone-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/20 focus:border-[#1E3A8A]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Statement of Interest</label>
              <textarea
                rows={3}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="Share your leadership goals, technical skills, or preferred committee..."
                className="w-full px-3.5 py-2 text-sm border border-stone-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/20 focus:border-[#1E3A8A]"
              />
            </div>
            <div className="flex items-center justify-between pt-2 gap-3">
              <button
                type="button"
                onClick={() => void logOut()}
                className="px-4 py-2 text-sm text-slate-600 hover:text-slate-900"
              >
                Sign Out
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-5 py-2.5 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors"
              >
                {busy ? 'Submitting...' : 'Submit Application'}
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  // Signed in & profile loaded
  if (currentUser && profile) {
    const isActive = profile.membershipStatus === MembershipStatus.ACTIVE;
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
        <div className="bg-white border border-stone-200 rounded-xl max-w-md w-full p-7 relative">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="absolute top-5 right-5 p-1.5 text-slate-500 hover:text-slate-900 rounded-lg"
          >
            <X className="w-5 h-5" />
          </button>
          <div className="flex items-center gap-3 mb-4">
            <ShieldCheck className="w-6 h-6 text-[#1E3A8A]" />
            <h3 className="text-xl font-serif font-semibold text-slate-900">
              {isActive ? 'Member Workspace Ready' : 'Application Under Review'}
            </h3>
          </div>
          <div className="bg-[#F8F7F4] border border-stone-200 rounded-lg p-4 mb-5 space-y-1.5 text-sm">
            <p className="font-semibold text-slate-900">{profile.displayName}</p>
            <p className="text-slate-600">@{profile.username}</p>
            <p className="text-xs text-slate-500">
              Role: <span className="font-medium text-slate-800 uppercase">{profile.role.replace('_', ' ')}</span> · Status:{' '}
              <span className="font-medium text-slate-800 uppercase">{profile.membershipStatus}</span>
            </p>
          </div>
          {!isActive && (
            <p className="text-sm text-slate-600 leading-relaxed mb-5">
              Your membership registration is awaiting approval by the School Principal, Adviser, or Organization Administrator.
            </p>
          )}
          <div className="flex items-center gap-3">
            {isActive ? (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onEnterWorkspace();
                }}
                className="flex-1 px-4 py-2.5 text-sm font-medium text-white bg-[#1E3A8A] hover:bg-[#1E40AF] rounded-lg transition-colors"
              >
                Enter Workspace
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void refreshProfile()}
                className="flex-1 px-4 py-2.5 text-sm font-medium text-slate-800 border border-stone-200 hover:bg-stone-50 rounded-lg transition-colors"
              >
                Check Approval Status
              </button>
            )}
            <button
              type="button"
              onClick={() => void logOut()}
              className="px-4 py-2.5 text-sm font-medium text-slate-600 border border-stone-200 hover:bg-stone-50 rounded-lg transition-colors"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
      <div className="bg-white border border-stone-200 rounded-xl max-w-md w-full p-7 relative max-h-[92vh] overflow-y-auto">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close portal"
          className="absolute top-5 right-5 p-1.5 text-slate-500 hover:text-slate-900 rounded-lg"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-3 mb-2">
          <LuminariesCrest className="w-8 h-8 text-slate-900" />
          <div>
            <h3 className="text-xl font-serif font-semibold text-slate-900 leading-tight">
              THE LUMINARIES
            </h3>
            <p className="text-xs text-slate-500">
              {isAdminPortal ? 'Administrator Portal' : 'Organizational Member & Governance Portal'}
            </p>
          </div>
        </div>

        <div className="flex items-center justify-between my-5">
          <h4 className="text-sm font-semibold text-slate-800">
            {tab === 'signin'
              ? isAdminPortal ? 'Administrator Sign In' : 'Sign in'
              : tab === 'register' ? 'Create account' : 'Password help'}
          </h4>
          {tab !== 'signin' && (
            <button
              type="button"
              onClick={() => {
                setTab('signin');
                setError('');
                setNotice('');
              }}
              className="text-xs font-medium text-[#1E3A8A] hover:underline"
            >
              Back to sign in
            </button>
          )}
        </div>

        {error && (
          <div className="text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg p-3 mb-4 leading-relaxed">
            {error}
          </div>
        )}
        {notice && (
          <div className="flex items-start gap-2 text-xs text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg p-3 mb-4 leading-relaxed">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
            <span>{notice}</span>
          </div>
        )}

        {tab === 'signin' && (
          <form onSubmit={handleSignIn} className="space-y-3.5">
            <div>
              <label htmlFor="signin-username" className="block text-xs font-medium text-slate-700 mb-1">
                Username
              </label>
              <input
                id="signin-username"
                type="text"
                required
                autoFocus
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Enter your username"
                className="w-full px-3.5 py-2 text-sm border border-stone-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/20 focus:border-[#1E3A8A]"
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="signin-password" className="block text-xs font-medium text-slate-700">Password</label>
              </div>
              <div className="relative">
                <input
                  id="signin-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  className="w-full px-3.5 py-2 pr-11 text-sm border border-stone-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/20 focus:border-[#1E3A8A]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((visible) => !visible)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-500 hover:text-slate-900"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full px-4 py-2.5 text-sm font-medium text-white bg-[#1E3A8A] hover:bg-[#1E40AF] rounded-lg transition-colors"
            >
              {busy ? 'Signing In...' : 'Sign In'}
            </button>
            <div className="flex items-center justify-between text-xs">
              <button
                type="button"
                onClick={() => {
                  setTab('reset');
                  setError('');
                  setNotice('');
                }}
                className="font-medium text-[#1E3A8A] hover:underline"
              >
                Forgot password?
              </button>
              {orgSettings.allowPublicRegistration && !isAdminPortal && (
                <button
                  type="button"
                  onClick={() => {
                    setTab('register');
                    setError('');
                    setNotice('');
                  }}
                  className="font-medium text-[#1E3A8A] hover:underline"
                >
                  Create account
                </button>
              )}
            </div>
          </form>
        )}

        {tab === 'register' && (
          <div>
            <p className="mb-3 text-xs leading-relaxed text-slate-600">
              Choose a username and password. After signing up, complete the membership application for administrator approval.
            </p>
            <form onSubmit={handleRegister} className="space-y-3">
              <div>
                <label htmlFor="register-username" className="block text-xs font-medium text-slate-700 mb-1">
                  Username
                </label>
                <input
                  id="register-username"
                  type="text"
                  required
                  minLength={3}
                  maxLength={32}
                  pattern="[A-Za-z0-9][A-Za-z0-9._-]{2,31}"
                  title="Use 3–32 letters, numbers, dots, underscores, or hyphens."
                  autoComplete="username"
                  autoCapitalize="none"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Choose a username"
                  className="w-full px-3.5 py-2 text-sm border border-stone-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/20 focus:border-[#1E3A8A]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Password</label>
                <input
                  type="password"
                  required
                  minLength={10}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 10 characters"
                  className="w-full px-3.5 py-2 text-sm border border-stone-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/20 focus:border-[#1E3A8A]"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full px-4 py-2.5 text-sm font-medium text-white bg-[#1E3A8A] hover:bg-[#1E40AF] rounded-lg transition-colors"
              >
                {busy ? 'Creating Account...' : 'Create Account'}
              </button>
            </form>
          </div>
        )}

        {tab === 'reset' && (
          <div className="space-y-4">
            <p className="text-sm leading-relaxed text-slate-600">
              {isAdminPortal
                ? 'Admin credentials are configured privately on the server. The site owner must set a new ADMIN_PASSWORD and restart the server if it is lost.'
                : 'Password resets are handled by the administrator. Ask them to set a temporary password from the Membership workspace.'}
            </p>
            <button
              type="button"
              onClick={() => {
                setTab('signin');
                setError('');
                setNotice('');
              }}
              className="w-full px-4 py-2.5 text-sm font-medium text-white bg-[#1E3A8A] hover:bg-[#1E40AF] rounded-lg transition-colors"
            >
              Back to sign in
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
