# Console setup checklist (#171, #222, #225, #14)

The repo side of environments, Sentry and monitoring is code. These steps create accounts,
projects, secrets and alert channels, so they are done by hand by the project owner. Never commit
a key or token; every secret below goes into GitHub repository secrets.

## 0-2. Projects, keyless deploys and the production approval gate (#171, #338)

Superseded by #338: DEV is `client-david-website-agent` and PROD is `notedude-mcp`, each hosting
the web app and the MCP service, and CI deploys to both without a stored key. Follow
"Deployment, One-time setup" in the README. The `notedude2` and `notedude2-staging` projects
and the `FIREBASE_SERVICE_ACCOUNT_*` secrets are no longer used.

## 3. Sentry (#222)

- [ ] sentry.io, create a **new** organization with Data Storage Location **EU (Frankfurt)**.
      The location is fixed when the organization is created and can't be changed later, so
      don't reuse an existing US organization. User accounts, org settings and project metadata
      stay in the US whatever you pick; events, releases and source maps stay in the EU.
- [ ] Create project, platform **Next.js**, alert frequency "Alert me on every new issue".
- [ ] Organization Settings, Security & Privacy: keep Data Scrubber on; turn on **Prevent
      Storing of IP Addresses**; add an Advanced Data Scrubbing rule that removes
      `$user.geo.**` (geo data derived from the IP). The app already tells Sentry never to
      infer the IP (#332); these are the server-side backstop.
- [ ] Organization Settings: turn off **Show Generative AI Features** (AI issue summaries and
      Autofix send issue data to Sentry's AI). Keep Session Replay off.
- [ ] Project settings, Client Keys (DSN): copy the DSN.
- [ ] Settings, Developer settings / Auth tokens, create an **organization token** (or a
      personal token with scopes `project:releases` and `org:read`).
- [ ] GitHub variables: `NEXT_PUBLIC_SENTRY_DSN` = the DSN, `SENTRY_ORG` = org slug,
      `SENTRY_PROJECT` = project slug.
- [ ] GitHub secret: `SENTRY_AUTH_TOKEN` = the token.
- [ ] After the next deploy, the run page's "Monitoring" summary should say Sentry on and source
      maps uploaded. Trigger an error in production and confirm in Sentry: release = commit SHA,
      environment `production`, readable stack, no user or note data, no IP address or
      location, and a page URL with no query string (open it from a URL like `/?q=test`).
- [ ] Sentry, Alerts: keep "new issue, email"; add a filter `environment:production` so DEV
      errors don't email.

## 4. Uptime and alerts (#225)

Run from any machine with gcloud signed in as an owner of the project:

```bash
gcloud components install beta
ops/monitoring/setup.sh --project notedude-mcp --host app.notedude.app --email <your email> --dry-run
ops/monitoring/setup.sh --project notedude-mcp --host app.notedude.app --email <your email>
# later, for DEV:
ops/monitoring/setup.sh --project client-david-website-agent --env staging --host <dev site>.web.app --email <your email>
```

- [ ] Click the verification link Google emails for the alert channel.
- [ ] Test: Monitoring, Alerting, the "site down" policy shows "No incidents". Optionally create
      a throwaway uptime check on a 404 path and confirm the email arrives.

Cloud Monitoring's uptime checks and alerting are within its free allotment for this volume, but
Google may ask for a billing account on the project before enabling the API. If it does, this
step waits on the same Blaze upgrade.

## 5. Security settings from the review (#14)

- [ ] Google Cloud console, `notedude-mcp`, APIs & Services, Credentials, the Browser key: Application
      restrictions = HTTP referrers `https://app.notedude.app/*`, `https://<web app site>.web.app/*`,
      `https://notedude-mcp.firebaseapp.com/*`; API restrictions = Identity Toolkit API, Token
      Service API, Cloud Firestore API, Cloud Storage for Firebase API, Firebase Installations API.
- [ ] Firebase console, `notedude-mcp`, Authentication, Authorized domains: remove `localhost` and
      `127.0.0.1` (DEV keeps them).
- [ ] Firebase console, App Check: register the web app with reCAPTCHA Enterprise (code change
      to follow, then enforce after a week of metrics).
- [ ] Rotate any Admin SDK JSON key that has lived on a laptop (MCP setup).
