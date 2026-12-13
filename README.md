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
| `npm run test:domain`                | Unit tests of the business rules and PDF exports                  |
| `npm run test:rules`                 | Security rules tests (starts the Firestore emulator)              |
| `npm run test:scripts`               | Smoke test: seed, admin CLI and notification job on the emulators |
| `npm run build`                      | Production build into `www/`, with the service worker             |
| `npm run admin -- add <email>`       | Grants backoffice access; also `list` and `remove <email>`        |
| `npm run seed:beta`                  | Fills a live site with invented data (see Beta demo data)         |
| `npm run notify`                     | Runs the notification job once (`DRY_RUN=1` logs without sending) |
| `npm run icons`                      | Redraws all icons (web, Android) from the SESAME symbol           |
| `npm run android:brand`              | Installs the icons and splash screen in the Android project       |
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

PDF exports embed their own fonts (`src/assets/fonts`, Inter + Vazirmatn) because jsPDF's
built-in ones cannot print Arabic. To rebuild them, see `design/fonts/build-pdf-fonts.py`.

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

## Firebase projects

| Alias  | Project id              | Purpose             | URL                                   |
| ------ | ----------------------- | ------------------- | ------------------------------------- |
| `dev`  | `sesame-challenge-dev`  | demos, test deploys | https://sesame-challenge-dev.web.app  |
| `prod` | `sesame-challenge-prod` | the real Challenge  | https://sesame-challenge-prod.web.app |

Both are on the free Spark plan, with Firestore in `europe-west1` and email/password sign-in.
`firebase.json` pins both settings, so a deploy can never create the database elsewhere. Their
web config is in `src/environments/environment.dev.ts` and `environment.prod.ts`. Re-apply the
sign-in providers with `npx firebase deploy --only auth --project <dev|prod>`.

The Firebase CLI is a dev dependency: run it as `npx firebase …` from this folder.

Still to do in the Firebase console, for each project:

1. **Project settings → Cloud Messaging → Web Push certificates** → _Generate key pair_. Put the
   public key in `vapidKey` in the matching environment file. Until then web push is off; the
   in-app inbox and Android notifications work regardless.
2. **Authentication → Templates** (optional): check the sender name and the French wording of
   the verification and password-reset e-mails.

Then create the first admin with a service account key, kept outside the repository:

```bash
GOOGLE_APPLICATION_CREDENTIALS=/path/to/key.json npm run admin -- add prenom.nom@sesame.com.tn
```

Sign in as that admin, then go to **Éditions** (create and activate the edition), then
**Paramètres**, then **Personnes / Import**.

### Beta demo data

From GitHub: add a `BETA_PASSWORD` secret to the environment, then **Actions → Demo data → Run
workflow**. `prod` waits for the production approval, and is refused once a real student has signed
up there. From a terminal, dev only, with `GOOGLE_APPLICATION_CREDENTIALS` set to a key of that
project:

```bash
npm run seed:beta                # mid-challenge, dates around today
npm run seed:beta registration   # registration still open
npm run seed:beta remove         # deletes the demo and reactivates the previous edition
```

It creates the edition "Challenge d'Entreprendre (démo)", makes it active and prints one account
per role, all at `@demo.test`, a domain that cannot receive mail. This repository is public, so the
password is random and only printed (or choose one with `BETA_PASSWORD`). Running it again starts
the demo afresh, including anything testers changed in it. Other editions and accounts stay as they are.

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

The push key never ships in the app. It lives in the GitHub secret `FIREBASE_SERVICE_ACCOUNT` of
the `notifications` environment: the key of `notify-job@sesame-challenge-prod`, which can read and
write data and send messages but cannot deploy. For e-mailed broadcasts, add `SMTP_HOST`,
`SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` and `SMTP_FROM` to the same environment. Keep
`FIREBASE_VERSION` in `src/firebase-messaging-sw.js` equal to the `firebase` version in
`package.json`.

## Android

```bash
npx cap add android            # once
npm run android:brand          # once, and after npm run icons
npm run cap:sync               # after each build
npx cap open android           # build and sign in Android Studio
```

- Put the Android app's `google-services.json` (Firebase console → add an Android app, package
  `tn.sesame.challenge`, see `capacitor.config.ts`) in `android/app/`.
- `npm run android:brand` installs the launcher icon, the splash screen and the notification icon
  (`ic_stat_challenge`) from `design/android/res`.
- The app creates the `challenge` notification channel itself.

## CI/CD (GitHub Actions)

| Workflow     | When                                                                       | What                                                            |
| ------------ | -------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `ci.yml`     | push to `main`, pull requests                                              | typecheck, lint, domain + rules + scripts tests, build          |
| `deploy.yml` | push to `main` → dev (if `AUTO_DEPLOY_DEV`); manual → dev or prod          | refuses `REPLACE_ME`, builds, deploys Hosting + rules + indexes |
| `notify.yml` | every 10 min, 07:00–22:50 Tunis (if `NOTIFY_ENABLED`); manual, dry run too | notification job                                                |

Repository variables (Settings → Secrets and variables → Actions → Variables) switch the
automation on; without them the automatic deploy and the scheduled job are skipped:

| Variable          | Value                                   | Effect                                    |
| ----------------- | --------------------------------------- | ----------------------------------------- |
| `AUTO_DEPLOY_DEV` | `true`                                  | every push to `main` deploys to dev       |
| `NOTIFY_ENABLED`  | `true`                                  | the notification job runs on its schedule |
| `APP_URL`         | `https://sesame-challenge-prod.web.app` | absolute links in web push notifications  |

Each GitHub environment holds its own `FIREBASE_SERVICE_ACCOUNT` secret, and only `main` can use
them:

| Environment     | Key of                                 | Roles                                  | Used by          |
| --------------- | -------------------------------------- | -------------------------------------- | ---------------- |
| `development`   | `github-actions@sesame-challenge-dev`  | Firebase Admin, Service Usage Consumer | deploy to dev    |
| `production`    | `github-actions@sesame-challenge-prod` | Firebase Admin, Service Usage Consumer | deploy to prod   |
| `notifications` | `notify-job@sesame-challenge-prod`     | Cloud Datastore User, FCM Admin        | notification job |

A prod deploy waits for an approval from the repository owner (`production` environment
reviewers). To replace a key, create a new one for the same service account (Google Cloud
console → IAM → Service accounts → Keys) and store it with
`gh secret set FIREBASE_SERVICE_ACCOUNT --env <environment> < key.json`, then delete the file
and the old key.

The repository is public, so Actions minutes are free and everything committed is visible:
keys only ever go in secrets. GitHub pauses scheduled workflows after 60 days without commits;
re-enable `notify.yml` from the Actions tab if that happens.

## Security notes

- Never commit a service account key, `.env` files or emulator exports; `.gitignore` covers them.
- The web app config in `environment.*.ts` is public by design. Access is protected by the
  security rules and verified e-mails, not by hiding the config.
- Any change to `firestore.rules` should come with a test in `tests/rules/`.
