"use client";

import { useEffect, useState } from "react";
import { AlertCircle } from "lucide-react";
import { signInWithOAuth } from "@/actions/auth-actions";
import { clearClientSubscriptionCache } from "@/hooks/useClientSubscription";

interface OAuthButtonsProps {
  mode: "signin" | "signup";
  callbackUrl?: string;
  referralCode?: string;
  timezone?: string;
  disabled?: boolean;
  onPendingChange?: (pending: boolean) => void;
}

/**
 * Official 4-color Google "G" mark per Google Identity Branding Guidelines.
 */
function GoogleIcon() {
  return (
    <svg
      className="w-[18px] h-[18px] shrink-0"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}

/**
 * Monochrome Apple mark per Apple Human Interface Guidelines (Sign in with Apple).
 */
function AppleIcon() {
  return (
    <svg
      className="w-[18px] h-[18px] shrink-0 fill-current -mt-0.5"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path d="M17.05 20.28c-.98.95-2.05.88-3.08.4-1.09-.5-2.08-.48-3.24 0-1.44.62-2.2.44-3.06-.4C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.54 4.09l.01-.01zM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25z" />
    </svg>
  );
}

export function OAuthButtons({
  mode,
  callbackUrl,
  referralCode,
  timezone,
  disabled = false,
  onPendingChange,
}: OAuthButtonsProps) {
  const [loadingProvider, setLoadingProvider] = useState<"google" | "apple" | null>(
    null
  );
  const [oauthError, setOauthError] = useState<string | null>(null);

  const isLocked = disabled || loadingProvider !== null;

  // Notify parent form so email/password submit and OAuth cannot race
  useEffect(() => {
    onPendingChange?.(loadingProvider !== null);
  }, [loadingProvider, onPendingChange]);

  // Reset spinner if the user navigates back from Google/Apple via browser bfcache
  useEffect(() => {
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        setLoadingProvider(null);
      }
    };
    window.addEventListener("pageshow", handlePageShow);
    return () => window.removeEventListener("pageshow", handlePageShow);
  }, []);

  const handleOAuthClick = async (provider: "google" | "apple") => {
    if (isLocked) return;
    setOauthError(null);
    setLoadingProvider(provider);
    clearClientSubscriptionCache();

    try {
      const result = await signInWithOAuth(provider, {
        callbackUrl,
        referralCode,
        timezone,
      });
      if (result?.error) {
        setOauthError(result.error);
        setLoadingProvider(null);
      }
    } catch (err) {
      if (
        typeof err === "object" &&
        err !== null &&
        "digest" in err &&
        typeof (err as { digest?: unknown }).digest === "string" &&
        (err as { digest: string }).digest.startsWith("NEXT_REDIRECT")
      ) {
        throw err;
      }
      setOauthError(
        `Could not connect to ${provider === "google" ? "Google" : "Apple"}. Please try again.`
      );
      setLoadingProvider(null);
    }
  };

  return (
    <div className="space-y-3">
      {oauthError && (
        <div
          role="alert"
          className="p-3 bg-bear-500/10 border border-bear-500/30 rounded-xl flex items-start gap-2.5 text-xs text-bear-300"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-bear-400" />
          <span>{oauthError}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-2.5">
        {/* Official Google Dark Theme Button (#131314 surface, #8E918F border, #E3E3E3 text) */}
        <button
          type="button"
          id={`oauth-google-${mode}`}
          disabled={isLocked}
          aria-busy={loadingProvider === "google"}
          onClick={() => void handleOAuthClick("google")}
          className="w-full min-h-[44px] py-2.5 px-4 bg-[#131314] hover:bg-[#1e1f22] border border-[#8e918f]/45 hover:border-[#8e918f]/80 text-[#e3e3e3] hover:text-white font-medium text-sm rounded-xl transition-all duration-150 flex items-center justify-center gap-3 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-400/40 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
        >
          {loadingProvider === "google" ? (
            <>
              <span className="w-4 h-4 border-2 border-[#e3e3e3] border-t-transparent rounded-full animate-spin" />
              <span>Continuing with Google...</span>
            </>
          ) : (
            <>
              <GoogleIcon />
              <span>Continue with Google</span>
            </>
          )}
        </button>

        {/* Official Apple Dark-Background Button (Black fill, crisp white outline & mark) */}
        <button
          type="button"
          id={`oauth-apple-${mode}`}
          disabled={isLocked}
          aria-busy={loadingProvider === "apple"}
          onClick={() => void handleOAuthClick("apple")}
          className="w-full min-h-[44px] py-2.5 px-4 bg-black hover:bg-[#121212] border border-white/35 hover:border-white/60 text-white font-medium text-sm rounded-xl transition-all duration-150 flex items-center justify-center gap-3 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-400/40 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
        >
          {loadingProvider === "apple" ? (
            <>
              <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
              <span>Continuing with Apple...</span>
            </>
          ) : (
            <>
              <AppleIcon />
              <span>Continue with Apple</span>
            </>
          )}
        </button>
      </div>

      {/* Clean visual separator */}
      <div className="relative py-2">
        <div className="absolute inset-0 flex items-center" aria-hidden="true">
          <div className="w-full border-t border-white/[0.08]" />
        </div>
        <div className="relative flex justify-center text-[11px] uppercase tracking-wider">
          <span className="bg-ink-900 px-3 text-slate-500">
            or continue with email
          </span>
        </div>
      </div>
    </div>
  );
}
