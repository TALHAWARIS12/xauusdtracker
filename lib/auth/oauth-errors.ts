export type AuthErrorTone = "danger" | "warning" | "info";

export interface ResolvedAuthError {
  tone: AuthErrorTone;
  message: string;
}

function formatProviderName(raw?: string | null): string | null {
  if (!raw) return null;
  const key = raw.trim().toLowerCase();
  if (key === "google") return "Google";
  if (key === "apple") return "Apple";
  return null;
}

/**
 * Maps NextAuth and custom OAuth query error codes to calm, user-friendly copy.
 * Guarantees raw error codes are never exposed in the UI.
 */
export function resolveAuthPageError(
  errorParam: string | null,
  providerParam?: string | null
): ResolvedAuthError | null {
  if (!errorParam) return null;
  const provider = formatProviderName(providerParam);
  const providerPrefix = provider ? `${provider} sign-in` : "Sign-in";

  switch (errorParam) {
    case "suspended":
      return {
        tone: "danger",
        message:
          "Your account has been suspended. Please contact support for assistance.",
      };
    case "session_expired":
      return {
        tone: "warning",
        message:
          "Your session expired or was revoked. Please sign in again.",
      };
    case "OAuthCanceled":
      return {
        tone: "info",
        message: `${providerPrefix} was canceled. You can try again or use another sign-in method below.`,
      };
    case "AccessDenied":
      return {
        tone: "warning",
        message: `${providerPrefix} was canceled or permission was denied. Please try again or use another sign-in method.`,
      };
    case "EmailNotVerified":
      return {
        tone: "danger",
        message:
          "Your sign-in provider did not return a verified email address. Please verify your email or sign in with your password.",
      };
    case "OAuthEmailRequired":
      return {
        tone: "danger",
        message:
          "We could not read your email address from the sign-in provider. Please try again and allow email access.",
      };
    case "OAuthAccountNotLinked":
      return {
        tone: "warning",
        message:
          "An account with this email already exists using a different sign-in method. Please sign in with your original method.",
      };
    case "ProviderUnavailable":
    case "Configuration":
      return {
        tone: "warning",
        message: provider
          ? `${provider} sign-in is temporarily unavailable. Please sign in with email and password or try another provider.`
          : "This social sign-in option is temporarily unavailable. Please sign in with email and password.",
      };
    case "OAuthProviderError":
    case "OAuthSignin":
    case "OAuthCallback":
    case "OAuthCallbackError":
    case "OAuthCreateAccount":
    case "Callback":
      return {
        tone: "danger",
        message: provider
          ? `We couldn't complete ${provider} sign-in right now. Please try again or sign in with email and password.`
          : "We couldn't complete sign-in with your provider. Please try again or use email and password.",
      };
    default:
      return {
        tone: "danger",
        message: "Unable to complete sign-in. Please try again.",
      };
  }
}
