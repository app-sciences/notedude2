import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { PRODUCTION_PROJECT_ID } from "./firebaseConfig.ts";

// Keep-sync checks for the deploy setup (#338): DEV and PROD are Firebase projects that also
// host the MCP service on their default Hosting site, and CI deploys without a stored key.
// Text checks only, so this runs before `npm ci` like the other unit tests.

const root = new URL("../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");
const readIfThere = (path: string) => (existsSync(new URL(path, root)) ? read(path) : "");
const workflow = read(".github/workflows/firebase-hosting.yml");
// Production changes only through a manual release of a commit DEV already has (#338).
const release = readIfThere(".github/workflows/release.yml");
const DEV_PROJECT = "client-david-website-agent";

/** The text of one top-level job, from its `  name:` line to the next job. */
function job(name: string, text = workflow): string {
  const start = text.search(new RegExp(`^  ${name}:\\n`, "m"));
  assert.notEqual(start, -1, `job ${name} is missing`);
  const rest = text.slice(start + 1);
  const next = rest.search(/^  [a-z][\w-]*:\n/m);
  return next === -1 ? rest : rest.slice(0, next);
}

/** Each deploy job: its workflow text, its name and its GitHub environment. */
const deployJobs: [string, string, string][] = [
  [workflow, "deploy-dev", "dev"],
  [workflow, "preview", "preview"],
  [release, "production", "production"],
];

test("no job reads a service account key or uses the key-only hosting action", () => {
  for (const text of [workflow, release]) {
    assert.doesNotMatch(
      text,
      /FIREBASE_SERVICE_ACCOUNT|firebaseServiceAccount|action-hosting-deploy|credentials_json|GOOGLE_APPLICATION_CREDENTIALS|FIREBASE_TOKEN/
    );
  }
});

test("each deploy job signs in keylessly, in its own GitHub environment", () => {
  for (const [source, name, environment] of deployJobs) {
    const text = job(name, source);
    assert.match(text, /id-token: write/, `${name}: id-token: write`);
    assert.match(text, /uses: google-github-actions\/auth@v3\b/, `${name}: auth@v3`);
    assert.match(text, /workload_identity_provider: \$\{\{ vars\.GCP_WIF_PROVIDER \}\}/, name);
    assert.match(
      text,
      /service_account: github-deploy@\$\{\{ vars\.FIREBASE_PROJECT_ID \}\}\.iam\.gserviceaccount\.com/,
      name
    );
    assert.match(text, new RegExp(`environment:\\n\\s+name: ${environment}\\n`), `${name}: environment ${environment}`);
  }
});

test("deploys only ever touch the web app's own Hosting site, never the MCP service's", () => {
  for (const [source, name] of deployJobs) {
    const text = job(name, source);
    assert.match(text, /target:apply hosting app "\$FIREBASE_HOSTING_SITE"/, `${name}: maps the app target`);
    assert.doesNotMatch(text, /--only hosting(?!:app)/, `${name}: bare hosting deploy`);
  }
  assert.match(job("preview"), /hosting:channel:deploy "pr\$\{?PR_NUMBER\}?" --only app/);
  assert.doesNotMatch(job("preview"), /channelId: live|--only hosting:app,/);
});

test("CI verifies and deploys to DEV, but never deploys to production", () => {
  assert.doesNotMatch(workflow, /^  build-and-deploy:\n/m);
  assert.doesNotMatch(workflow, /name: production\b/);
  assert.doesNotMatch(workflow, /PRODUCTION_PROJECT_ID/);
});

test("a release is started by hand on main, and only for a commit DEV deployed successfully", () => {
  assert.match(release, /^on:\n  workflow_dispatch:\n/m, "manual only");
  assert.doesNotMatch(release, /^  (push|pull_request|schedule|workflow_run):/m);
  assert.match(release, /^      redeploy:\n/m, "rollback input");
  const plan = job("plan", release);
  assert.match(plan, /refs\/heads\/main/, "refuses other branches");
  assert.match(plan, /deployments\?sha=\$\{sha\}&environment=dev/, "checks DEV deployed this commit");
  assert.match(plan, /"success"/);
  assert.match(plan, /scripts\/next-release-tag\.sh/);
});

test("the release deploys that commit to the project its build was made for, then tags it", () => {
  const prod = job("production", release);
  assert.match(prod, /needs: plan\n/);
  assert.match(prod, /ref: \$\{\{ needs\.plan\.outputs\.sha \}\}/, "deploys the planned commit");
  assert.match(prod, /PRODUCTION_PROJECT_ID/, "checks the target against the build's project");
  assert.match(prod, /NEXT_PUBLIC_APP_ENV: production/);
  assert.match(prod, /--only hosting:app,firestore,storage/);
  const tag = job("tag", release);
  assert.match(tag, /needs: \[plan, production\]/, "tags only after production is up");
  assert.match(tag, /contents: write/);
  assert.match(tag, /gh release create/);
});

test("DEV builds name the DEV project from its environment, and PR previews never build production", () => {
  for (const name of ["deploy-dev", "preview"]) {
    const text = job(name);
    assert.match(text, /NEXT_PUBLIC_APP_ENV: staging/, name);
    assert.match(text, /NEXT_PUBLIC_FIREBASE_PROJECT_ID: \$\{\{ vars\.FIREBASE_PROJECT_ID \}\}/, name);
  }
});

test("firebase.json deploys the web app through the app target, and .firebaserc names both projects", () => {
  const hosting = JSON.parse(read("firebase.json")).hosting;
  assert.equal(hosting.target, "app");
  assert.equal(hosting.site, undefined, "the site comes from the target, per project");
  const projects = JSON.parse(read(".firebaserc")).projects;
  assert.deepEqual(projects, { default: DEV_PROJECT, dev: DEV_PROJECT, production: PRODUCTION_PROJECT_ID });
});

// The Storage rules deploy names each project's bucket, so the Firebase CLI never looks the
// default bucket up: that lookup needs Cloud Storage read access the keyless deploy account
// doesn't have, and it then fails as "Firebase Storage has not been set up" (#348).
test("Storage rules deploy to each project's named default bucket", () => {
  const config = JSON.parse(read("firebase.json")) as { storage?: unknown };
  assert.deepEqual(config.storage, [{ target: "main", rules: "storage.rules" }]);

  const rc = JSON.parse(read(".firebaserc")) as {
    projects: Record<string, string>;
    targets?: Record<string, { storage?: Record<string, string[]> }>;
  };
  for (const alias of ["dev", "production"]) {
    const project = rc.projects[alias];
    assert.ok(project, `.firebaserc has no ${alias} project`);
    assert.deepEqual(
      rc.targets?.[project]?.storage?.main,
      [`${project}.firebasestorage.app`],
      `storage target main for ${project}`
    );
  }
  assert.equal(rc.projects.dev, DEV_PROJECT);
  assert.equal(rc.projects.production, PRODUCTION_PROJECT_ID);
});

test("a deploy checks that Google accepts every sign-in address before it ships (#364)", () => {
  const check = "node scripts/check-auth-redirect-uris.mjs";
  // Production: the hosts built into the release, checked before anything is deployed.
  const prod = job("production", release);
  assert.ok(prod.includes(check), "the release runs the redirect URI check");
  assert.ok(
    prod.indexOf(check) < prod.indexOf("firebase-tools@"),
    "the release checks before it deploys"
  );
  // DEV: the hosts its environment lists, with DEV's own API key.
  const dev = job("deploy-dev");
  assert.ok(dev.includes(check), "the DEV deploy runs the redirect URI check");
  assert.ok(dev.indexOf(check) < dev.indexOf("firebase-tools@"), "DEV checks before it deploys");
  assert.match(dev, /SAME_ORIGIN_AUTH_HOSTS: \$\{\{ vars\.SAME_ORIGIN_AUTH_HOSTS \}\}/);
  assert.match(dev, /FIREBASE_API_KEY: \$\{\{ vars\.FIREBASE_API_KEY \}\}/);
});
