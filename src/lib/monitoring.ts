/**
 * Sentry configuration that is decided in pure code, so it can be unit-tested without a
 * browser (#206). The one hard rule: note content never leaves the device. Notes are the
 * product, and they can show up in more places than you would think — a DOM breadcrumb for
 * a click carries the clicked element, a console breadcrumb carries whatever was logged,
 * a URL carries its query string (/share puts the shared note there). All of it is stripped
 * here.
 */

// Type-only: erased at runtime, so the unit tests still run without the SDK.
import type { BrowserOptions } from "@sentry/nextjs";

export interface SentryEnv {
  dsn?: string;
  release?: string;
  environment?: string;
}

type DataCollection = NonNullable<BrowserOptions["dataCollection"]>;

/**
 * SDK v11 removed `sendDefaultPii` and, left unset, collects user info (which makes Sentry
 * infer and store the visitor's IP address), cookies, headers, HTTP bodies and query
 * params. Everything is turned off here, field by field (#332).
 */
export const DATA_COLLECTION = {
  userInfo: false,
  cookies: false,
  httpHeaders: false,
  httpBodies: [],
  urlQueryParams: false,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  stackFrameVariables: false,
} satisfies DataCollection;

/**
 * Typed against the SDK's own options, and returned as an object literal: an option the SDK
 * no longer has (as happened to `sendDefaultPii` in v11) fails the type check instead of
 * being silently ignored.
 */
export type SentryOptions = Required<Pick<BrowserOptions, "dsn" | "environment" | "tracesSampleRate">> &
  Pick<BrowserOptions, "release"> & {
    dataCollection: typeof DATA_COLLECTION;
    integrations: typeof withoutCultureContext;
  };

/**
 * The SDK's default `CultureContext` integration attaches the visitor's time zone, locale and
 * calendar to every event (`contexts.culture`). They hint at where someone is, rarely help fix
 * a bug, and `dataCollection` doesn't cover them, so the integration is left out (#360).
 */
export function withoutCultureContext<T extends { name: string }>(defaults: T[]): T[] {
  return defaults.filter((integration) => integration.name !== "CultureContext");
}

/**
 * `null` when there is no DSN: dev, tests and forks then never initialise Sentry and send
 * nothing. Performance tracing is off (`tracesSampleRate: 0`) — this is for errors.
 */
export function sentryOptions({ dsn, release, environment }: SentryEnv): SentryOptions | null {
  const trimmed = dsn?.trim();
  if (!trimmed) return null;
  return {
    dsn: trimmed,
    release: release || undefined,
    environment: environment || "development",
    tracesSampleRate: 0,
    dataCollection: DATA_COLLECTION,
    integrations: withoutCultureContext,
  };
}

/** Everything from the first `?` or `#` is cut: query strings and fragments can hold note text or tokens. */
export function stripQuery(url: string): string {
  const cut = url.search(/[?#]/);
  return cut === -1 ? url : url.slice(0, cut);
}

interface ScrubbableEvent {
  user?: unknown;
  contexts?: Record<string, unknown>;
  request?: {
    url?: string;
    data?: unknown;
    cookies?: unknown;
    headers?: unknown;
    query_string?: unknown;
  };
}

/**
 * Backstop for `dataCollection`: remove the user and everything on the request except its
 * URL, whatever an integration or a manual `setUser` added. The URL loses its query string
 * and fragment: in SDK 11.4 `dataCollection` does not cover a browser event's page URL.
 * The culture context (time zone, locale) goes too, should anything add it (#360).
 */
export function scrubEvent<T extends ScrubbableEvent>(event: T): T {
  const out = { ...event };
  delete out.user;
  if (out.contexts && "culture" in out.contexts) {
    const { culture: _culture, ...rest } = out.contexts;
    out.contexts = rest;
  }
  if (out.request) {
    const { url } = out.request;
    out.request = url === undefined ? {} : { url: stripQuery(url) };
  }
  return out;
}

interface Crumb {
  category?: string;
  data?: Record<string, unknown>;
}

/** Breadcrumb data fields that hold URLs: network crumbs have `url`, navigation crumbs `from` and `to`. */
const CRUMB_URL_FIELDS = ["url", "from", "to"] as const;

/**
 * DOM (`ui.click`, `ui.input`) and console breadcrumbs can contain note text, so they are
 * dropped. Navigation and network crumbs are kept — they are what makes an error
 * reproducible — but their URLs lose query strings and fragments (shared note text, Storage
 * download tokens). The crumb passed in is never mutated.
 */
export function scrubBreadcrumb<T extends Crumb>(crumb: T): T | null {
  const category = crumb.category ?? "";
  if (category.startsWith("ui.") || category === "console") return null;
  if (!crumb.data) return crumb;
  const data = { ...crumb.data };
  for (const field of CRUMB_URL_FIELDS) {
    const value = data[field];
    if (typeof value === "string") data[field] = stripQuery(value);
  }
  return { ...crumb, data };
}
