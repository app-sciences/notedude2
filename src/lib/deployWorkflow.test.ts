import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PRODUCTION_PROJECT_ID } from "./firebaseConfig.ts";

// Keep-sync checks for the deploy setup (#338): DEV and PROD are Firebase projects that also
// host the MCP service on their default Hosting site, and CI deploys without a stored key.
// Text checks only, so this runs before `npm ci` like the other unit tests.

const root = new URL("../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");
const workflow = read(".github/workflows/firebase-hosting.yml");
const DEV_PROJECT = "client-david-website-agent";

/** The text of one top-level job, from its `  name:` line to the next job. */
function job(name: string): string {
  const start = workflow.search(new RegExp(`^  ${name}:\\n`, "m"));
  assert.notEqual(start, -1, `job ${name} is missing`);
  const rest = workflow.slice(start + 1);
  const next = rest.search(/^  [a-z][\w-]*:\n/m);
  return next === -1 ? rest : rest.slice(0, next);
}

const deployJobs = { "deploy-dev": "dev", "build-and-deploy": "production", preview: "preview" };

test("no job reads a service account key or uses the key-only hosting action", () => {
  assert.doesNotMatch(
    workflow,
    /FIREBASE_SERVICE_ACCOUNT|firebaseServiceAccount|action-hosting-deploy|credentials_json|GOOGLE_APPLICATION_CREDENTIALS|FIREBASE_TOKEN/
  );
});

test("each deploy job signs in keylessly, in its own GitHub environment", () => {
  for (const [name, environment] of Object.entries(deployJobs)) {
    const text = job(name);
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
  for (const name of Object.keys(deployJobs)) {
    const text = job(name);
    assert.match(text, /target:apply hosting app "\$FIREBASE_HOSTING_SITE"/, `${name}: maps the app target`);
    assert.doesNotMatch(text, /--only hosting(?!:app)/, `${name}: bare hosting deploy`);
  }
  assert.match(job("preview"), /hosting:channel:deploy "pr\$\{?PR_NUMBER\}?" --only app/);
  assert.doesNotMatch(job("preview"), /channelId: live|--only hosting:app,/);
});

test("production deploys only to the project its build was made for, after DEV succeeded", () => {
  const prod = job("build-and-deploy");
  assert.match(prod, /needs: \[test, deploy-dev\]/);
  assert.match(prod, /needs\.deploy-dev\.result == 'success'/);
  assert.doesNotMatch(prod, /'skipped'/);
  assert.match(prod, /PRODUCTION_PROJECT_ID/, "checks the target against the build's project");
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
