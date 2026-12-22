/**
 * Which Google sign-in flow a client should use, and which `authDomain` it signs in through.
 *
 * Sign-in runs through Firebase's auth handler (`/__/auth/handler`) and a hidden iframe
 * (`/__/auth/iframe`) on the `authDomain`. The default, `<project>.firebaseapp.com`, is a
 * third site next to `app.notedude.app`, and browsers that partition third-party storage
 * (every iOS browser, since all of them are WebKit; Safari and Firefox; Chrome 115+) wall the
 * handler's storage off from the app's, so the credential never comes back. On iPhone that
 * stopped Google's handler page on "missing initial state" (#364), and left the home-screen
 * app on an empty login screen (#260). Firebase Hosting serves both reserved paths on every
 * domain of the project, so a registered host signs in through itself and nothing crosses a
 * partition.
 *
 * `signInWithPopup` stays the flow for desktop and Android, including the installed desktop
 * PWA: sending *any* standalone client to the redirect is what broke the desktop PWA (#132).
 *
 * iOS and iPadOS redirect instead when either:
 * - the page is on a registered host. A popup there opens as a separate tab (and in-app
 *   browsers turn it into a navigation), so its session storage is not the app tab's; the
 *   redirect keeps the round trip in one tab (#364);
 * - the app runs from the home screen, on any host, because a popup there opens in a detached
 *   context that never returns a credential at all (#111).
 * An iOS tab on an unregistered host keeps the popup: a redirect through a cross-origin
 * handler fails outright.
 */
export function prefersRedirect(
  win: Window | undefined = globalThis.window,
  sameOriginHosts: readonly string[] = SAME_ORIGIN_AUTH_HOSTS
): boolean {
  if (!win) return false;

  const nav = win.navigator as Navigator & { standalone?: boolean };
  const ua = nav.userAgent;

  // iPadOS reports a Mac user-agent, so multi-touch is what separates it from a desktop.
  // Chrome, Firefox and Edge for iOS all carry iPhone/iPad in theirs.
  const isIOS = /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && nav.maxTouchPoints > 1);
  if (!isIOS) return false;

  // `navigator.standalone` is the iOS-only spelling of the same thing; it predates
  // `display-mode` and is still the reliable signal on older iOS Safari.
  const isStandalone =
    !!win.matchMedia?.("(display-mode: standalone)").matches || nav.standalone === true;

  return isStandalone || isSameOriginHost(win, sameOriginHosts);
}

/** The domain Firebase hosts its auth handler on by default; the SDK's own choice. */
// Production's (notedude-mcp, #338); firebase.ts always passes the build's own values.
export const DEFAULT_AUTH_DOMAIN = "notedude-mcp.firebaseapp.com";

/**
 * Production hosts that serve `/__/auth/handler` and `/__/auth/iframe` themselves (Firebase
 * Hosting does for every domain of the project) and have `https://<host>/__/auth/handler`
 * registered as an authorized redirect URI on the OAuth client. The redirect URIs are a
 * console step, so this list is what must match the console (#260, #364). Same as
 * `PRODUCTION_SAME_ORIGIN_AUTH_HOSTS`.
 */
export const SAME_ORIGIN_AUTH_HOSTS = ["app.notedude.app", "notedude-app.web.app"];

function isSameOriginHost(win: Window, sameOriginHosts: readonly string[]): boolean {
  const host = win.location?.host;
  return !!host && sameOriginHosts.includes(host);
}

/**
 * The `authDomain` to initialise Firebase with: the page's own host when it is registered,
 * for popup and redirect clients alike, so the handler and its iframe are never a third site
 * (#364). Anywhere else (preview channels, localhost) keeps the default, because a host
 * Google has not been told about would turn every sign-in into `redirect_uri_mismatch`.
 */
export function authDomainFor(
  win: Window | undefined = globalThis.window,
  {
    defaultDomain = DEFAULT_AUTH_DOMAIN,
    sameOriginHosts = SAME_ORIGIN_AUTH_HOSTS,
  }: { defaultDomain?: string; sameOriginHosts?: readonly string[] } = {}
): string {
  // Each environment has its own project and so its own default domain and console list
  // (#171); the defaults are production's.
  if (!win || !isSameOriginHost(win, sameOriginHosts)) return defaultDomain;
  return win.location.host;
}

/** A short, lowercase explanation for the login screen. */
export function describeAuthError(e: unknown): string {
  const code = (e as { code?: string } | null)?.code ?? "";
  switch (code) {
    case "auth/popup-blocked":
      return "your browser blocked the sign-in window — allow popups for this site and try again.";
    case "auth/network-request-failed":
      return "couldn't reach google. check your connection and try again.";
    case "auth/unauthorized-domain":
      return "this domain isn't authorized for sign-in.";
    case "auth/redirect-incomplete":
      return "sign-in didn't finish — the app didn't get your google account back. please try again.";
    default:
      return `sign-in failed${code ? ` (${code})` : ""}. please try again.`;
  }
}
