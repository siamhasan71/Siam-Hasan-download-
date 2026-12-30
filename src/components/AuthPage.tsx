import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Clock,
  Download,
  Eye,
  EyeOff,
  Link2,
  Lock,
  Mail,
  RefreshCw,
  Shield,
  User,
} from 'lucide-react';
import { UserAccount } from '../types';
import {
  loginWithFirebase,
  loginWithGoogleFirebase,
  registerWithFirebase,
} from '../services/firebaseAuth';
import vaultArtwork from '../assets/images/login_emerald_vault_1797357673626.jpg';

interface AuthPageProps {
  onAuthSuccess: (user: UserAccount, mode: 'login' | 'register') => void;
  onContinueGuest: () => void;
  canGoBack?: boolean;
  onBack?: () => void;
}

const VAULT_ARTWORK_SRC = vaultArtwork;

export default function AuthPage({
  onAuthSuccess,
  onContinueGuest,
  canGoBack = false,
  onBack,
}: AuthPageProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [artworkError, setArtworkError] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const trimmedEmail = email.trim().toLowerCase();
    const trimmedName = name.trim();

    if (mode === 'register' && trimmedName.length < 2) {
      setErrorMessage('Please enter your full name (at least 2 characters).');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmedEmail)) {
      setErrorMessage('Please enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      setErrorMessage('Password must be at least 6 characters long.');
      return;
    }

    setIsSubmitting(true);
    try {
      const user =
        mode === 'register'
          ? await registerWithFirebase(trimmedName, trimmedEmail, password)
          : await loginWithFirebase(trimmedEmail, password);

      onAuthSuccess(user, mode);
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Authentication failed. Please check your credentials and try again.';
      setErrorMessage(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setErrorMessage(null);
    setIsGoogleLoading(true);
    try {
      const user = await loginWithGoogleFirebase();
      onAuthSuccess(user, 'login');
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Google sign-in failed. Please try again.';
      setErrorMessage(msg);
    } finally {
      setIsGoogleLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#030F0E] text-slate-100 font-sans relative overflow-x-clip flex flex-col justify-center px-4 py-6 sm:px-6 lg:px-10">
      {/* Subtle layered radial backdrop (GPU-composited) */}
      <div
        className="fixed inset-0 pointer-events-none z-0"
        style={{
          contain: 'strict',
          transform: 'translate3d(0, 0, 0)',
          willChange: 'transform',
          background:
            'radial-gradient(circle at 18% 15%, rgba(16, 185, 129, 0.14) 0%, transparent 45%), radial-gradient(circle at 85% 85%, rgba(20, 184, 166, 0.10) 0%, transparent 48%)',
        }}
      />

      <div className="relative z-10 w-full max-w-5xl mx-auto">
        {canGoBack && onBack && (
          <div className="mb-4">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-xl bg-[#071F1B] border border-white/10 text-xs font-semibold text-emerald-300 hover:border-emerald-400/40 hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E6A5]"
            >
              <ArrowLeft size={16} />
              <span>Back to Downloader</span>
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 rounded-3xl overflow-hidden border border-white/10 bg-[#051815] shadow-[0_24px_80px_-20px_rgba(0,0,0,0.85)] items-stretch">
          {/* Left Editorial Showcase Panel */}
          <div className="lg:col-span-6 relative min-h-[240px] lg:min-h-[600px] flex flex-col justify-between overflow-hidden bg-[#031210]">
            {!artworkError ? (
              <img
                src={VAULT_ARTWORK_SRC}
                alt="Architectural emerald glass vault representing saved media history"
                referrerPolicy="no-referrer"
                decoding="async"
                onError={() => setArtworkError(true)}
                className="absolute inset-0 w-full h-full object-cover object-center opacity-85"
              />
            ) : (
              <div
                className="absolute inset-0"
                style={{
                  background:
                    'linear-gradient(145deg, #041E1A 0%, #072F27 50%, #020D0C 100%)',
                }}
              />
            )}

            {/* Measured contrast scrim for WCAG AA legibility */}
            <div className="absolute inset-0 bg-gradient-to-t from-[#030F0E] via-[#030F0E]/70 to-[#030F0E]/45" />

            {/* Top Brand Lockup */}
            <div className="relative z-10 p-6 sm:p-8 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#00E6A5] text-[#020D0C] flex items-center justify-center shadow-lg shadow-emerald-500/25 shrink-0">
                  <Download className="stroke-[2.5]" size={20} />
                </div>
                <div>
                  <span className="block font-extrabold text-base tracking-tight text-white whitespace-nowrap">
                    Siam Downloader
                  </span>
                  <span className="block text-[11px] text-slate-300/80 whitespace-nowrap">
                    TikTok · Instagram · Facebook · YouTube
                  </span>
                </div>
              </div>
            </div>

            {/* Bottom Headline & Clean Capability List */}
            <div className="relative z-10 p-6 sm:p-8 pt-10 space-y-5">
              <div className="space-y-2.5">
                <h1 className="text-2xl sm:text-3xl font-extrabold text-white leading-[1.18] tracking-tight [text-wrap:balance]">
                  Every Pasted Link, Saved in Your Personal Vault
                </h1>
                <p className="text-sm text-slate-300/90 leading-relaxed max-w-md">
                  Sign in once to keep a permanent cloud archive of every video link you search and download—synced across days and devices.
                </p>
              </div>

              <div className="hidden sm:grid grid-cols-1 gap-3 pt-4 border-t border-white/15">
                <div className="flex items-center gap-3 text-xs text-slate-200">
                  <Link2 size={15} className="text-[#00E6A5] shrink-0" />
                  <span>Instant history saved every time you paste and search a link</span>
                </div>
                <div className="flex items-center gap-3 text-xs text-slate-200">
                  <Clock size={15} className="text-[#00E6A5] shrink-0" />
                  <span>One-tap copy link or re-download in HD MP4 and MP3</span>
                </div>
                <div className="flex items-center gap-3 text-xs text-slate-200">
                  <Shield size={15} className="text-[#00E6A5] shrink-0" />
                  <span>Persistent cloud sign-in that stays active whenever you return</span>
                </div>
              </div>
            </div>
          </div>

          {/* Right Form Panel */}
          <div className="lg:col-span-6 p-6 sm:p-8 lg:p-10 flex flex-col justify-between bg-[#061B18]">
            <div>
              {/* Segmented Auth Mode Tabs */}
              <div
                role="tablist"
                aria-label="Account authentication mode"
                className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-[#030F0E] border border-white/10 mb-7"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'login'}
                  onClick={() => {
                    setMode('login');
                    setErrorMessage(null);
                  }}
                  className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E6A5] ${
                    mode === 'login'
                      ? 'bg-[#00E6A5] text-[#020D0C] shadow-sm'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Login
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'register'}
                  onClick={() => {
                    setMode('register');
                    setErrorMessage(null);
                  }}
                  className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E6A5] ${
                    mode === 'register'
                      ? 'bg-[#00E6A5] text-[#020D0C] shadow-sm'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Create Account
                </button>
              </div>

              <div className="mb-6">
                <h2 className="text-xl sm:text-2xl font-extrabold text-white tracking-tight">
                  {mode === 'login' ? 'Welcome back' : 'Create your account'}
                </h2>
                <p className="text-xs sm:text-sm text-slate-400 mt-1.5 leading-relaxed">
                  {mode === 'login'
                    ? 'Sign in to access your saved video links and download history.'
                    : 'Set up an account so every link you search stays available anytime.'}
                </p>
              </div>

              {errorMessage && (
                <div
                  role="alert"
                  className="mb-5 p-3.5 rounded-2xl bg-red-500/10 border border-red-500/40 text-red-200 text-xs flex items-start gap-2.5"
                >
                  <AlertCircle size={16} className="text-red-400 shrink-0 mt-0.5" />
                  <span>{errorMessage}</span>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                {mode === 'register' && (
                  <div className="space-y-1.5">
                    <label htmlFor="auth-name" className="block text-xs font-semibold text-slate-200">
                      Full Name
                    </label>
                    <div className="flex items-center bg-[#030F0E] border border-white/15 rounded-2xl px-3.5 focus-within:border-[#00E6A5] focus-within:ring-2 focus-within:ring-[#00E6A5]/20 transition-colors">
                      <User size={17} className="text-slate-400 shrink-0 mr-2.5" />
                      <input
                        id="auth-name"
                        type="text"
                        autoComplete="name"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Your full name"
                        required
                        className="w-full min-h-[48px] bg-transparent text-sm text-white placeholder-slate-500 outline-none"
                      />
                    </div>
                  </div>
                )}

                <div className="space-y-1.5">
                  <label htmlFor="auth-email" className="block text-xs font-semibold text-slate-200">
                    Email Address
                  </label>
                  <div className="flex items-center bg-[#030F0E] border border-white/15 rounded-2xl px-3.5 focus-within:border-[#00E6A5] focus-within:ring-2 focus-within:ring-[#00E6A5]/20 transition-colors">
                    <Mail size={17} className="text-slate-400 shrink-0 mr-2.5" />
                    <input
                      id="auth-email"
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@example.com"
                      required
                      className="w-full min-h-[48px] bg-transparent text-sm text-white placeholder-slate-500 outline-none"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="auth-password" className="block text-xs font-semibold text-slate-200">
                    Password
                  </label>
                  <div className="flex items-center bg-[#030F0E] border border-white/15 rounded-2xl px-3.5 focus-within:border-[#00E6A5] focus-within:ring-2 focus-within:ring-[#00E6A5]/20 transition-colors">
                    <Lock size={17} className="text-slate-400 shrink-0 mr-2.5" />
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={mode === 'login' ? 'Enter your password' : 'Minimum 6 characters'}
                      required
                      minLength={6}
                      className="w-full min-h-[48px] bg-transparent text-sm text-white placeholder-slate-500 outline-none pr-2"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center text-slate-400 hover:text-white cursor-pointer rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E6A5]"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                    </button>
                  </div>
                </div>

                <div className="pt-1">
                  <button
                    type="submit"
                    disabled={isSubmitting || isGoogleLoading}
                    className="w-full min-h-[48px] py-3 px-6 rounded-2xl bg-gradient-to-r from-[#00E6A5] to-[#2DD4BF] hover:brightness-105 text-[#020D0C] font-extrabold text-sm flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20 active:scale-[0.99] transition-transform disabled:opacity-70 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                  >
                    {isSubmitting ? (
                      <>
                        <RefreshCw size={17} className="animate-spin" />
                        <span>{mode === 'login' ? 'Signing In...' : 'Creating Account...'}</span>
                      </>
                    ) : (
                      <>
                        <span>{mode === 'login' ? 'Sign In' : 'Create Account'}</span>
                        <ArrowRight size={17} className="stroke-[2.5]" />
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>

            <div className="mt-6 pt-5 border-t border-white/10 space-y-3">
              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={isSubmitting || isGoogleLoading}
                className="w-full min-h-[46px] py-2.5 px-4 rounded-xl bg-[#092420] border border-emerald-400/25 text-xs font-bold text-white hover:border-emerald-400/60 hover:bg-[#0D2E29] transition-colors flex items-center justify-center gap-2.5 cursor-pointer whitespace-nowrap disabled:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E6A5]"
              >
                {isGoogleLoading ? (
                  <RefreshCw size={15} className="animate-spin text-[#00E6A5]" />
                ) : (
                  <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                    />
                  </svg>
                )}
                <span>{isGoogleLoading ? 'Connecting Google...' : 'Continue with Google'}</span>
              </button>

              <button
                type="button"
                onClick={onContinueGuest}
                className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-[#030F0E] border border-white/15 text-xs font-semibold text-slate-300 hover:text-white hover:border-emerald-400/40 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E6A5]"
              >
                Continue as Guest
              </button>
              <p className="text-[11px] text-center text-slate-400 leading-relaxed">
                Guest sessions keep history locally on this browser only. Sign in to save links permanently to your account.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
