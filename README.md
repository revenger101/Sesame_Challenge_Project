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
| `npm run e2e`                        | Browser tests: the real app on the emulators (see below)          |
| `npm run guides`                     | PDF user guides with screenshots, into `guides-pdf/` (see below)  |
| `npm run build`                      | Production build into `www/`, with the service worker             |
| `npm run admin -- add <email>`       | Grants backoffice access; also `list` and `remove <email>`        |
| `npm run seed:beta`                  | Fills a live site with invented data (see Beta demo data)         |
| `npm run notify`                     | Runs the notification job once (`DRY_RUN=1` logs without sending) |
| `npm run backup -- save <file>`      | Encrypted backup; also `check` and `restore` (see Backups)        |
| `npm run icons`                      | Redraws all icons (web, Android) from the SESAME symbol           |
| `npm run android:brand`              | Installs the icons and splash screen in the Android project       |
| `npm run android:key`                | Creates the release key of the Android app (once)                 |
| `npm run deploy:dev` / `deploy:prod` | Build, then deploy Hosting + rules + indexes                      |

### Browser tests

`npm run e2e` builds the app with the emulator settings (`dist/e2e`), starts the Auth and
Firestore emulators, fills them with the sample edition and runs Playwright (`e2e/`):

- **desktop** (Chromium): sign-in, privacy and install pages, every role's screens and the
  screens it may not open, booking an expert slot, grading and validating a jury evaluation;
- **iphone** (WebKit, Safari's engine): the tests tagged `@mobile`.

Every test also fails on any error in the browser console. The emulators must not be running
already (`npm run e2e:run` skips the build). On Windows, WebKit cannot reach the emulators
once signed in, so the signed-in iPhone tests (`@signed-in`) run in CI only. In CI, a failed
run keeps screenshots and traces as the `browser-tests` artifact for 7 days.
First time on a computer: `npx playwright install chromium webkit`.

### User guides

The guides live in `src/app/features/help/guides.ts`: one per audience (first steps,
students, supervisors, evaluators, TSP experts, coordination, frequent questions). The app
shows them at `/aide` (menu « Aide », and a link under the sign-in screens); `/aide?guide=etudiant`
opens a given one. **Change the text whenever a screen changes**: it quotes buttons and menus
exactly.

`npm run guides` turns the same text into PDFs with screenshots: it builds the emulator version
of the app, seeds the sample edition (registration phase, then challenge week), signs in as each
demo account, captures the screens (`e2e/guides/`) and writes one PDF per guide into
`guides-pdf/` (ignored by Git). Run it again after a change of screen or text, then send the
new PDFs. Screens whose production version differs (push notifications, Android download) are
left out of the PDFs.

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
2. **Authentication → Sign-in method → Add new provider → Google**: enable it, with a public name
   (`Challenge d'Entreprendre`) and a support e-mail. Until then the Google button answers that this
   way of signing in is not enabled yet. SESAME addresses are Google accounts, so most people need
   neither a password nor a confirmation e-mail. Anybody can pass this step, like with a password:
   the roster decides who enters. The Android app uses the Google accounts of the phone, because
   Google refuses its web page inside an app; it needs the fingerprint of step 2 under _Android_.
3. **Authentication → Templates**: open any template (pencil) → **Customize action URL** →
   `https://<project id>.web.app/auth/action`. The links of the password and verification e-mails then
   open the app's own page (`features/auth/action.page.ts`) instead of the default Firebase one. The
   address applies to every template of the project. Deploy the app before changing it.
   Firebase currently refuses this on some projects (`EMAIL_TEMPLATE_UPDATE_NOT_ALLOWED` behind a
   vague message): the default page then stays in use. The text and look of these two e-mails belong
   to Firebase; those of the notification job are ours (`scripts/lib/mail.ts`).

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
  tokens and marks each notification as sent. Notifications older than a day are not announced, so
  switching the job on does not send old news.
- **E-mail**: the same job e-mails every notification, once the SMTP secrets below exist. It only
  writes to active people of the edition and to admins, whatever the queue contains.
- **Reminders** (24 h and 1 h before by default, configurable per edition): workshops, meetings,
  evaluations, and the two deadlines (registration: students without a team or in an incomplete one;
  project sheet: teams whose sheet is incomplete). Android schedules those of the activities locally;
  the job pushes the rest, once each (`reminderLog`). The earliest reminder is also e-mailed.

The push key never ships in the app. It lives in the GitHub secret `FIREBASE_SERVICE_ACCOUNT` of
the `notifications` environment: the key of `notify-job@sesame-challenge-prod`, which can read and
write data and send messages but cannot deploy. For e-mails, add `SMTP_HOST`,
`SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` and `SMTP_FROM` to the same environment. A workshop for
everyone is about 150 messages: check the daily limit of the mail account. Two optional repository
variables reduce the volume: `EMAIL_KINDS` (for example `broadcast,workshop`) and `EMAIL_REMINDERS`
(`first`, `all` or `none`). Keep
`FIREBASE_VERSION` in `src/firebase-messaging-sw.js` equal to the `firebase` version in
`package.json`.

## Installing the web app

`/installer` is a public page with the steps for iPhone, Android and computers; its address can go on
a poster. The home page suggests it until the app is installed or the card is dismissed. iPhones
deliver push notifications only to the installed app. On Android, the page also offers the
Android app (production site only, `androidApkUrl` in the environment).

## Error reports

Uncaught errors, and unexpected ones shown to the person, are written to `errorReports` and listed in
**Administration → Erreurs signalées** (admins only, grouped by problem, deleted after 30 days by the
notification job). Each report holds the message, the page, the device, the version and the person's
address. Errors before sign-in are not collected. `version` is the commit the site was built from; it
is also shown at the bottom of the profile page.

## Backups

`.github/workflows/backup.yml` saves the production data every night and keeps each file 90 days.
The repository is public, and so are the files of its workflows: they are encrypted with
`BACKUP_PASSWORD`, without which a backup **cannot be opened by anyone**. Keep a copy of it in a
password manager.

1. Create the secret `BACKUP_PASSWORD` (12 characters or more) with the same value in the
   `notifications` and `production` environments.
2. Run **Actions → Backup → Run workflow** once with `backup`.
3. Set the repository variable `BACKUP_ENABLED` to `true` for the nightly run.

To restore: open the backup run you want, copy the number at the end of its address, then run the
workflow with `restore` and that number. It waits for the production approval, saves the present state
first, and puts the saved documents back. What was created since is kept, unless `exact` is ticked.
Sign-in accounts are not included (passwords cannot be copied), and nobody loses anything with them:
people are known by their e-mail address. `npm run test:scripts` (also run by CI) saves
and restores invented data on the emulators.

## Android

The native project is in `android/`. It shows the same screens as the web app and adds push
notifications, reminders that work offline, Google sign-in with the accounts of the phone, and
sharing for the exports. There is one package, connected to the **prod** Firebase project.

### First setup

1. **Firebase configuration.** Prod project → Project settings → _Your apps_ → Add app → Android,
   package `tn.sesame.challenge`. Download `google-services.json` into `android/app/` and commit it:
   like the web config, it is public by design. A release build refuses to start without it.
2. **Release key.** `npm run android:key` creates it outside the repository and prints its
   fingerprints. Add the SHA-1 and the SHA-256 to the Android app in Firebase (Google sign-in fails
   without them), then download `google-services.json` again. Keep the key and its password in a
   safe place: phones only accept an update signed with the same key.
3. **GitHub secrets**, environment `production`: `ANDROID_KEYSTORE_BASE64` and
   `ANDROID_KEYSTORE_PASSWORD`.

To try Google sign-in with a debug build, also register the SHA-1 of your own computer
(`cd android && ./gradlew signingReport`). If the app goes to Google Play, register the fingerprints
of Play's own key too (Play Console → App integrity).

### Publishing a version

Raise `version` in `package.json`, push, then run **Actions → Android**. After the approval, the run
page offers `challenge-sesame.apk` (to install on a phone) and `challenge-sesame.aab` (for Google
Play). The run number is the Android version code, so each package can replace the previous one.

With **publish** ticked (the default), the APK also becomes the newest
[GitHub release](../../releases), which the _Télécharger pour Android_ button of `/installer` always
downloads. Untick it to build a version for testing only. Installed apps do not update themselves:
when opened (at most every 6 hours), the app asks GitHub for the newest release and, if its version
code is higher, offers to download it. It installs over the old one and keeps the session.

### On your computer

```bash
npx ng build --configuration development   # or `npx ng build` for the prod project
npx cap sync android
npx cap open android                       # run it from Android Studio
adb reverse tcp:9099 tcp:9099 && adb reverse tcp:8080 tcp:8080   # phone → Firebase emulators
```

On the command line, use the Java of Android Studio (`JAVA_HOME` = its `jbr` folder). Only debug
builds may talk to `127.0.0.1` without HTTPS (`android/app/src/debug`).

After `npm run icons`, run `npm run android:brand`: it installs the launcher icon, the splash screen
and the notification icon from `design/android/res`.

### Reminders

Phones schedule the reminders of their own activities, so they work without network, but a change
of time only reaches a phone when the app is opened. Android may deliver an ordinary reminder up to
an hour late: those due less than a day before are aimed 30 minutes earlier. The profile page
offers exact times, which need a permission that Android keeps on a separate settings page.

## CI/CD (GitHub Actions)

| Workflow      | When                                                                       | What                                                                                                                                      |
| ------------- | -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `ci.yml`      | push to `main`, pull requests                                              | typecheck, lint, domain + rules + scripts tests, build, package audit and signatures, browser; then deploys to dev (if `AUTO_DEPLOY_DEV`) |
| `deploy.yml`  | called by CI once every check passed → dev; manual → dev or prod           | refuses `REPLACE_ME`, builds, deploys Hosting + rules + indexes                                                                           |
| `codeql.yml`  | push to `main`, pull requests, Mondays                                     | static security analysis of the code and the workflows                                                                                    |
| `android.yml` | push to `main` touching `android/`; manual → signed package                | compiles; manual: signed APK and AAB (approval)                                                                                           |
| `notify.yml`  | every 10 min, 07:00–22:50 Tunis (if `NOTIFY_ENABLED`); manual, dry run too | notification job                                                                                                                          |
| `backup.yml`  | every night (if `BACKUP_ENABLED`); manual backup or restore                | encrypted copy of the production data                                                                                                     |

Repository variables (Settings → Secrets and variables → Actions → Variables) switch the
automation on; without them the automatic deploy and the scheduled job are skipped:

| Variable          | Value                                   | Effect                                             |
| ----------------- | --------------------------------------- | -------------------------------------------------- |
| `AUTO_DEPLOY_DEV` | `true`                                  | every push to `main` that passes CI deploys to dev |
| `NOTIFY_ENABLED`  | `true`                                  | the notification job runs on its schedule          |
| `BACKUP_ENABLED`  | `true`                                  | the nightly backup runs                            |
| `APP_URL`         | `https://sesame-challenge-prod.web.app` | absolute links in web push notifications           |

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
and the old key. Better: replace the keys by keyless sign-in, see
[docs/security/keyless-github.md](docs/security/keyless-github.md); the workflows switch to it
as soon as an environment has the `WIF_PROVIDER` and `WIF_SERVICE_ACCOUNT` variables.

Workflow actions are pinned to a commit and every secret reaches only the step that uses it.
Dependabot (`.github/dependabot.yml`) proposes updates weekly, 7 days after a release; the
notification job installs from its own lockfile in `scripts/job/` (keep its versions equal to
the app's, CI checks it). The repository settings that complete this are listed in
[docs/security/github-settings.md](docs/security/github-settings.md).

The repository is public, so Actions minutes are free and everything committed is visible:
keys only ever go in secrets. GitHub pauses scheduled workflows after 60 days without commits;
re-enable `notify.yml` from the Actions tab if that happens.

## Security notes

- Never commit a service account key, `.env` files or emulator exports; `.gitignore` covers them.
- The web app config in `environment.*.ts` is public by design. Access is protected by the
  security rules and verified e-mails, not by hiding the config.
- Any change to `firestore.rules` should come with a test in `tests/rules/`; abuse attempts go in
  `tests/rules/abuse.test.ts`.
- Vulnerability reports: see [SECURITY.md](SECURITY.md).
