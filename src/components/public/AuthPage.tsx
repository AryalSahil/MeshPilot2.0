import React from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, Loader2, LogIn } from 'lucide-react';
import type { User } from 'firebase/auth';
import { usePageSeo } from '../../lib/usePageSeo.ts';
import type { PublicRoute } from './publicTypes.ts';

interface AuthPageProps {
  mode: 'login' | 'register';
  user: User | null;
  authLoading: boolean;
  authError: string | null;
  registrationEnabled?: boolean;
  onGoogleSignIn: () => void;
  onNavigate: (route: PublicRoute) => void;
}

export function AuthPage({
  mode,
  user,
  authLoading,
  authError,
  registrationEnabled = true,
  onGoogleSignIn,
  onNavigate,
}: AuthPageProps) {
  usePageSeo({
    title: mode === 'login' ? 'Login – MeshPilot' : 'Get Started – MeshPilot',
    description:
      'Sign in with Google to access the MeshPilot Security Operations Console and run live network and website diagnostics.',
  });

  const isRegister = mode === 'register';
  const registrationPaused = isRegister && !registrationEnabled;

  return (
    <div className="bg-[#090E1A] text-slate-100 py-16 lg:py-24 px-4 sm:px-6">
      <div className="max-w-md mx-auto rounded-2xl bg-[#111827] border border-slate-800/90 p-7 sm:p-8 space-y-6">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-black border border-slate-700/80 overflow-hidden shrink-0">
              <img
                src="/assets/aistudio/logo-128_8b9eedd3.png"
                alt="MeshPilot logo"
                className="w-full h-full object-cover"
              />
            </div>
            <div>
              <div className="text-sm font-semibold text-slate-100">MeshPilot</div>
              <div className="text-[11px] font-mono text-emerald-400">
                Monitor. Secure. Optimize.
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-slate-200 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Home</span>
          </button>
        </div>

        <div className="space-y-2">
          <h1 className="text-2xl font-bold text-slate-50">
            {isRegister ? 'Create Your MeshPilot Workspace' : 'Sign In to MeshPilot'}
          </h1>
          <p className="text-sm text-slate-400 leading-relaxed">
            {isRegister
              ? 'Authenticate with Google to provision your private workspace, run live Geekflare diagnostics, and track scan history.'
              : 'Sign in with your Google account to open your security dashboard and saved scan records.'}
          </p>
        </div>

        {authLoading ? (
          <div className="py-6 flex items-center justify-center gap-2 text-xs text-slate-400">
            <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
            <span>Checking session...</span>
          </div>
        ) : user ? (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-emerald-950/25 border border-emerald-500/30 flex items-start gap-3 text-xs">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold text-emerald-300">Authenticated Session Active</div>
                <div className="text-slate-300 mt-0.5">{user.email}</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/dashboard')}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-colors"
            >
              <span>Continue to Dashboard</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        ) : registrationPaused ? (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-amber-950/25 border border-amber-500/40 text-xs text-amber-200 leading-relaxed">
              New workspace registrations are currently paused by the platform administrator.
              Existing users may sign in below or reach out via our Contact page.
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                onClick={() => onNavigate('/login')}
                className="flex-1 px-4 py-2.5 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-colors"
              >
                Existing User Sign In
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/contact')}
                className="flex-1 px-4 py-2.5 text-xs font-medium rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors"
              >
                Contact Support
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {authError && (
              <div className="p-3.5 rounded-lg bg-red-950/30 border border-red-900/50 text-xs text-red-300">
                {authError}
              </div>
            )}

            <button
              type="button"
              onClick={onGoogleSignIn}
              className="w-full inline-flex items-center justify-center gap-2.5 px-5 py-3 text-sm font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-colors"
            >
              <LogIn className="w-4 h-4" />
              <span>{isRegister ? 'Get Started with Google' : 'Sign in with Google'}</span>
            </button>

            <div className="pt-2 border-t border-slate-800/80 text-center text-xs text-slate-400">
              {isRegister ? (
                <>
                  Already have a workspace?{' '}
                  <button
                    type="button"
                    onClick={() => onNavigate('/login')}
                    className="text-emerald-400 hover:text-emerald-300 font-medium"
                  >
                    Sign in here
                  </button>
                </>
              ) : (
                <>
                  New to MeshPilot?{' '}
                  <button
                    type="button"
                    onClick={() => onNavigate('/register')}
                    className="text-emerald-400 hover:text-emerald-300 font-medium"
                  >
                    Get Started Free
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
