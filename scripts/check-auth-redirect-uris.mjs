#!/usr/bin/env node
// Fails when Google or Firebase would refuse sign-in on one of the build's same-origin auth
// hosts, so a deploy never ships a build whose sign-in is broken (#364). See
// src/lib/authRedirectCheck.ts for what counts as a refusal.
//
// Production (no environment): the hosts and API key built into src/lib/firebaseConfig.ts.
// Another project: SAME_ORIGIN_AUTH_HOSTS (comma-separated) and FIREBASE_API_KEY.
//
//   node scripts/check-auth-redirect-uris.mjs

import { handlerUri, refusal } from "../src/lib/authRedirectCheck.ts";
import { PRODUCTION_FIREBASE, PRODUCTION_SAME_ORIGIN_AUTH_HOSTS } from "../src/lib/firebaseConfig.ts";

const listed = (process.env.SAME_ORIGIN_AUTH_HOSTS ?? "")
  .split(",")
  .map((h) => h.trim().toLowerCase())
  .filter(Boolean);
const fromEnv = process.env.SAME_ORIGIN_AUTH_HOSTS !== undefined;
const hosts = fromEnv ? listed : PRODUCTION_SAME_ORIGIN_AUTH_HOSTS;
const apiKey = fromEnv ? process.env.FIREBASE_API_KEY : PRODUCTION_FIREBASE.apiKey;

if (hosts.length === 0) {
  console.log("No same-origin auth hosts, so sign-in uses <project>.firebaseapp.com: nothing to check.");
  process.exit(0);
}
if (!apiKey) {
  console.error("::error::FIREBASE_API_KEY is needed to check the sign-in addresses of: " + hosts.join(", "));
  process.exit(1);
}

async function check(host) {
  let res;
  try {
    res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:createAuthUri?key=${apiKey}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ providerId: "google.com", continueUri: handlerUri(host) }),
    });
  } catch (e) {
    return { createAuthUriError: String(e) };
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.authUri) return { createAuthUriError: body };
  try {
    const google = await fetch(body.authUri, { redirect: "manual" });
    return { location: google.headers.get("location") };
  } catch (e) {
    return { location: null, note: String(e) };
  }
}

let refused = 0;
for (const host of hosts) {
  const result = await check(host);
  const reason = refusal(host, result);
  if (reason) {
    refused++;
    console.error(`::error::${reason}`);
  } else if (result.createAuthUriError || result.note) {
    console.log(`::warning::Couldn't check ${host} (${JSON.stringify(result.createAuthUriError ?? result.note)}); not blocking.`);
  } else {
    console.log(`Google accepts ${handlerUri(host)}`);
  }
}
process.exit(refused ? 1 : 0);
