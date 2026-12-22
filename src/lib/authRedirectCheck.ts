/**
 * Does Google accept each host's sign-in address (#364)?
 *
 * A build signs in through each of its same-origin auth hosts (authStrategy.ts). Google refuses
 * a host whose `https://<host>/__/auth/handler` isn't an authorized redirect URI on the project's
 * web OAuth client, and Firebase refuses one that isn't in its Authorized domains; either way
 * every sign-in on that host fails. Both are console settings, so a deploy checks them first:
 * scripts/check-auth-redirect-uris.mjs asks Firebase for the host's Google sign-in address
 * (`accounts:createAuthUri`), follows it one step, and hands what came back to `refusal`.
 *
 * Only an answer recognised as a refusal fails. Anything else, including a network error or a
 * page Google introduces later, passes, so the check can never block a release on its own.
 */

export const handlerUri = (host: string) => `https://${host}/__/auth/handler`;

export interface CheckResult {
  /** The `Location` Google answered the sign-in address with, if Firebase gave one. */
  location?: string | null;
  /** What `accounts:createAuthUri` failed with, if it did: its JSON body or an error message. */
  createAuthUriError?: unknown;
}

/** Google's error page carries the reason in `authError`, a base64url protobuf. */
function googleErrorReason(location: string): string {
  let url: URL;
  try {
    url = new URL(location);
  } catch {
    return "";
  }
  if (url.hostname !== "accounts.google.com" || !url.pathname.startsWith("/signin/oauth/error")) return "";
  const raw = url.searchParams.get("authError") ?? "";
  try {
    return Buffer.from(raw, "base64url").toString("latin1");
  } catch {
    return "";
  }
}

/** Why the host can't sign in, or null when nothing recognisable says it can't. */
export function refusal(host: string, result: CheckResult): string | null {
  const err = result.createAuthUriError as { error?: { message?: string } } | undefined;
  const message = typeof err?.error?.message === "string" ? err.error.message : "";
  if (/INVALID_CONTINUE_URI|UNAUTHORIZED_DOMAIN/.test(message)) {
    return (
      `Firebase refuses sign-in on ${host} (${message.split(" ")[0]}): add ${host} under ` +
      "Firebase console → Authentication → Settings → Authorized domains."
    );
  }

  if (result.location && googleErrorReason(result.location).includes("redirect_uri_mismatch")) {
    return (
      `Google refuses sign-in on ${host} (redirect_uri_mismatch): add ${handlerUri(host)} as an ` +
      'Authorized redirect URI on the project\'s "Web client (auto created by Google Service)" ' +
      "(Google Auth Platform → Clients), with its domain under Branding → Authorized domains."
    );
  }

  return null;
}
