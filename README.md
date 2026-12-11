# Challenge d'Entreprendre – SESAME

One mobile-first app for the whole Challenge: students, supervisors, evaluators, TSP experts,
coordination and the backoffice. It ships as a PWA and an Android app (Ionic + Angular + Capacitor).
The backend is Firebase on the free **Spark** plan: Auth, Firestore and Security Rules, with no
Cloud Functions and no Storage. A scheduled GitHub Actions job sends the push notifications.

|               |                                                                                            |
| ------------- | ------------------------------------------------------------------------------------------ |
| Front end     | Angular 22 (standalone, signals, zoneless), Ionic 9, Capacitor 9                           |
| Backend       | Firebase Auth (email + password, verified), Firestore, Security Rules                      |
| Exports       | Excel (SheetJS), PDF (jsPDF) generated on the device                                       |
| Notifications | in-app inbox · FCM push · local reminders on Android · web reminders from the job          |
| Tests         | Vitest: domain logic (`src/app/domain`) and security rules on the emulator (`tests/rules`) |

## Run it locally

You need Node 24 and Java 21 (for the Firestore emulator).

```bash
npm ci
npm run emulators        # terminal 1: Auth + Firestore emulators, UI on http://127.0.0.1:4000
npm run seed             # terminal 2: fills the emulators with a realistic edition
npm start                # http://localhost:4200, pointed at the emulators (src/environments/environment.ts)
```

`npm run seed` shows the challenge mid-week, with past workshops, attendance and validated
evaluations. `npm run seed -- --registration` shows registration still open. Every account's
password is `Challenge2027!`:

| Role                   | Account                                                    |
| ---------------------- | ---------------------------------------------------------- |
| Admin (backoffice)     | admin@sesame.com.tn                                        |
| Coordination           | coordination@sesame.com.tn                                 |
| Supervisor             | encadrant1@sesame.com.tn (encadrant3 is also an evaluator) |
| Evaluator              | jury1@sesame.com.tn                                        |
| TSP expert             | expert1@sesame.com.tn                                      |
| Student in a team      | etudiant.ing4@sesame.com.tn, etudiant.lm3@sesame.com.tn    |
| Student without a team | etudiant.sans.equipe@sesame.com.tn                         |

The Auth emulator sends no real e-mail. To verify a new account, open the link it prints in the
`npm run emulators` terminal.

## Scripts

| Command                              | What it does                                                      |
| ------------------------------------ | ----------------------------------------------------------------- |
| `npm run typecheck`                  | Type-checks the app and the Node scripts                          |
| `npm run lint` / `lint:fix`          | ESLint + Prettier                                                 |
| `npm run test:domain`                | Unit tests of the business rules                                  |
| `npm run test:rules`                 | Security rules tests (starts the Firestore emulator)              |
| `npm run test:scripts`               | Smoke test: seed, admin CLI and notification job on the emulators |
| `npm run build`                      | Production build into `www/`, with the service worker             |
| `npm run admin -- add <email>`       | Grants backoffice access; also `list` and `remove <email>`        |
| `npm run notify`                     | Runs the notification job once (`DRY_RUN=1` logs without sending) |
| `npm run icons`                      | Regenerates the PWA icons in `src/assets/icon`                    |
| `npm run deploy:dev` / `deploy:prod` | Build, then deploy Hosting + rules + indexes                      |

## How the code is organised

```
src/app/domain/      Pure business rules, no Angular or Firebase: team composition, auto-assignment,
                     grading and results, KPIs, overlap checks, settings impact. Tested in *.spec.ts.
src/app/core/        Firebase providers, repositories (data/), session and guards, notifications,
                     Excel/PDF export, French UI strings (i18n/fr.ts).
src/app/shared/      Ionic imports, pipes, formatting, small reusable components.
src/app/features/    Screens by role: student, supervisor, evaluator, expert, calendar, inbox, profile,
                     and admin/ (the backoffice).
firestore.rules      The real backend: who may read or write what, checked on every request.
tests/rules/         Emulator tests for those rules.
scripts/             Seed, admin CLI and notification job (TypeScript, bundled by scripts/run-ts.mjs).
```

The **roster** is the source of truth for identity. A person can register only with an e-mail
that an admin imported (or added) in the active edition. Their roles come from the roster, and the
lowercase e-mail is the document id. The security rules enforce the same constraints as the
screens: team size and program caps, booking limits, locked grades, audit entries written in the
same batch as the change they record.

### Backoffice (Administration)

Everything about an edition can be changed from the app, without touching code:

- **Paramètres**: name, phase, programs, allowed e-mail domains and every date. Also booking
  rules, reminder offsets, team composition rules, grading (weights, criteria, maximum grade,
  absence policies), prizes, finalists count, deposit statuses and the attendance alert threshold.
  Before saving, the impact on existing data is shown (teams that no longer comply, criteria that
  already have scores, published results). Each change is audited with an optional reason.
- **Personnes / Import**: the roster, with Excel import and a preview.
- **Équipes**: teams, members, supervisors and deposit statuses, plus automatic assignment of
  students without a team.
- **Ateliers, Présences, Créneaux, Évaluations**: the calendar, attendance sheets, expert slots and
  bookings, and evaluator assignment.
- **Résultats**: computes results, then publishes them, along with finalists and prizes.
- **Tableau de bord**: KPIs on registration, teams, attendance, meetings, evaluations, results,
  plus alerts.
- **Diffusion, Exports, Journal d'audit, Éditions, Administrateurs.**

## Firebase setup (still to do)

The code is ready. The Firebase projects are not configured yet: the environment files hold
`REPLACE_ME` placeholders, and the deploy workflow refuses to run until they are filled in.

1. Create two projects on the Spark plan, matching the aliases in `.firebaserc`: `challenge-dev`
   and `challenge-prod`. Rename them in `.firebaserc` if the ids differ.
2. **Authentication** → Sign-in method → enable _Email/Password_. Add any custom domain to the
   authorised domains.
3. **Firestore** → create the database, choosing a region close to Tunisia (e.g. `europe-west1`).
4. **Project settings → Your apps** → add a _Web_ app. Copy its config into
   `src/environments/environment.dev.ts` and `environment.prod.ts`.
5. **Cloud Messaging → Web Push certificates** → generate a key pair and put the public key in
   `vapidKey`. Without it, web push stays off; the in-app inbox and Android work regardless.
6. Deploy: `npx firebase login`, then `npm run deploy:dev`.
7. Create the first admin with a service account key (Project settings → Service accounts). Keep
   the key outside the repository:
   ```bash
   GOOGLE_APPLICATION_CREDENTIALS=/path/to/key.json npm run admin -- add prenom.nom@sesame.com.tn
   ```
8. Sign in as that admin: **Éditions** → create and activate the edition → **Paramètres** →
   **Personnes / Import**.

Free-tier budget: 50k document reads, 20k writes and 20k deletes a day, 1 GiB stored, and Hosting
at 10 GB stored and 360 MB transferred a day. Screens use bounded queries and live listeners, so a
cohort of a few hundred students fits well within it.

## Notifications

- **Inbox**: every notification is a document in `notificationQueue`, written in the same batch as
  the change it announces. Recipients read it in the app.
- **Push**: `.github/workflows/notify.yml` runs `scripts/notify-job.ts` every 10 minutes during the
  day. It sends the queued notifications through FCM to the recipients' devices, removes dead
  tokens and marks each notification as sent. It can also e-mail broadcasts, if SMTP secrets are set.
- **Reminders** (24 h and 1 h before by default, configurable per edition): Android schedules them
  locally. For the PWA, the same job pushes them, once per activity (`reminderLog`).

The push key never ships in the app. It lives in the job's GitHub secret `FIREBASE_SERVICE_ACCOUNT`
(roles: _Cloud Datastore User_, _Firebase Cloud Messaging Admin_). Also set the `APP_URL`
variable, and optionally `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` and `SMTP_FROM`.
Keep `FIREBASE_VERSION` in `src/firebase-messaging-sw.js` equal to the `firebase` version in
`package.json`.

## Android

```bash
npx cap add android            # once
npm run cap:sync               # after each build
npx cap open android           # build and sign in Android Studio
```

- Put the Android app's `google-services.json` (Firebase console → add an Android app, package
  `tn.sesame.challenge`, see `capacitor.config.ts`) in `android/app/`.
- Add a white, transparent notification icon named `ic_stat_challenge` in
  `android/app/src/main/res/drawable*`. Android Studio → _Image Asset_ → _Notification Icons_
  can make it.
- The app creates the `challenge` notification channel itself.

## CI/CD (GitHub Actions)

| Workflow     | When                                                                       | What                                                            |
| ------------ | -------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `ci.yml`     | push to `main`, pull requests                                              | typecheck, lint, domain + rules + scripts tests, build          |
| `deploy.yml` | push to `main` → dev (if `AUTO_DEPLOY_DEV`); manual → dev or prod          | refuses `REPLACE_ME`, builds, deploys Hosting + rules + indexes |
| `notify.yml` | every 10 min, 07:00–22:50 Tunis (if `NOTIFY_ENABLED`); manual, dry run too | notification job                                                |

Until Firebase is configured, the automatic deploy and the scheduled notification job are
skipped. Turn them on with repository variables (Settings → Secrets and variables → Actions →
Variables), once the matching secrets exist:

| Variable          | Value                            | Effect                                    |
| ----------------- | -------------------------------- | ----------------------------------------- |
| `AUTO_DEPLOY_DEV` | `true`                           | every push to `main` deploys to dev       |
| `NOTIFY_ENABLED`  | `true`                           | the notification job runs on its schedule |
| `APP_URL`         | `https://<prod-project>.web.app` | absolute links in web push notifications  |

| Secret                     | Where                               | Used by                       |
| -------------------------- | ----------------------------------- | ----------------------------- |
| `FIREBASE_SERVICE_ACCOUNT` | environment `development` (dev key) | deploy to dev                 |
| `FIREBASE_SERVICE_ACCOUNT` | environment `production` (prod key) | deploy to prod, notifications |
| `SMTP_*` (optional)        | environment `production`            | e-mailed broadcasts           |

The deploy service account needs _Firebase Hosting Admin_, _Firebase Rules Admin_,
_Cloud Datastore Index Admin_ and _Service Account User_. The notifications one needs
_Cloud Datastore User_ and _Firebase Cloud Messaging Admin_ (one prod key can hold all six roles).
The `production` environment requires an approval before a prod deploy.

The repository is public, so Actions minutes are free and everything committed is visible:
keys only ever go in secrets. GitHub pauses scheduled workflows after 60 days without commits;
re-enable `notify.yml` from the Actions tab if that happens.

## Security notes

- Never commit a service account key, `.env` files or emulator exports; `.gitignore` covers them.
- The web app config in `environment.*.ts` is public by design. Access is protected by the
  security rules and verified e-mails, not by hiding the config.
- Any change to `firestore.rules` should come with a test in `tests/rules/`.
