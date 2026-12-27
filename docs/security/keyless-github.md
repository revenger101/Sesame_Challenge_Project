# Keyless sign-in from GitHub Actions to Google Cloud

Today each GitHub environment holds a `FIREBASE_SERVICE_ACCOUNT` secret: a JSON key that never
expires. Anyone who obtains it (a leaked log, a compromised package in a job, a copy left on a
computer) can read and rewrite all the data until someone notices and deletes the key.

With Workload Identity Federation, GitHub gives each job a signed token that says which
repository, branch and environment it runs for. Google Cloud exchanges it for an access token
that lasts one hour, and only for the service account bound to that environment. Nothing to
store, nothing to rotate, nothing to leak. It is free and works on the Spark plan.

The workflows already support both: as soon as an environment has the `WIF_PROVIDER` variable,
they sign in without a key and ignore `FIREBASE_SERVICE_ACCOUNT`. Remove the variable and they
use the key again.

## What is allowed

| GitHub environment | Google Cloud project    | Service account  | Used by                                    |
| ------------------ | ----------------------- | ---------------- | ------------------------------------------ |
| `development`      | `sesame-challenge-dev`  | `github-actions` | deploy to dev, demo data on dev            |
| `production`       | `sesame-challenge-prod` | `github-actions` | deploy to prod, demo data on prod, restore |
| `notifications`    | `sesame-challenge-prod` | `notify-job`     | notification job, nightly backup           |

Each project trusts only this repository (by its id, `1492785145`, which survives a rename and
cannot be reused by someone else's repository), only the `main` branch, and each service
account only from its own environment.

## Setup

In Google Cloud Shell (console.cloud.google.com, the `>_` button), signed in as an owner of the
projects. Do the dev project first, check it, then prod.

### 1. Trust GitHub in the project

```sh
PROJECT=sesame-challenge-dev        # then sesame-challenge-prod
NUM=$(gcloud projects describe $PROJECT --format='value(projectNumber)')

gcloud services enable iamcredentials.googleapis.com sts.googleapis.com --project $PROJECT

gcloud iam workload-identity-pools create github --project $PROJECT \
  --location global --display-name "GitHub Actions"

gcloud iam workload-identity-pools providers create-oidc challenge-repo --project $PROJECT \
  --location global --workload-identity-pool github \
  --display-name "Sesame_Challenge_Project" \
  --issuer-uri https://token.actions.githubusercontent.com \
  --attribute-mapping "google.subject=assertion.sub,attribute.environment=assertion.environment" \
  --attribute-condition "assertion.repository_id == '1492785145' && assertion.ref == 'refs/heads/main'"
```

### 2. Let each environment act as its service account

```sh
POOL=projects/$NUM/locations/global/workloadIdentityPools/github

# dev project
gcloud iam service-accounts add-iam-policy-binding \
  github-actions@sesame-challenge-dev.iam.gserviceaccount.com --project sesame-challenge-dev \
  --role roles/iam.workloadIdentityUser \
  --member "principalSet://iam.googleapis.com/$POOL/attribute.environment/development"

# prod project (two bindings)
gcloud iam service-accounts add-iam-policy-binding \
  github-actions@sesame-challenge-prod.iam.gserviceaccount.com --project sesame-challenge-prod \
  --role roles/iam.workloadIdentityUser \
  --member "principalSet://iam.googleapis.com/$POOL/attribute.environment/production"

gcloud iam service-accounts add-iam-policy-binding \
  notify-job@sesame-challenge-prod.iam.gserviceaccount.com --project sesame-challenge-prod \
  --role roles/iam.workloadIdentityUser \
  --member "principalSet://iam.googleapis.com/$POOL/attribute.environment/notifications"
```

`$POOL` must use the number of the project being configured: run the `PROJECT=` and `NUM=`
lines again before the prod bindings.

### 3. Tell GitHub (on your computer, with `gh`)

```sh
gh variable set WIF_PROVIDER --env development \
  --body "projects/<dev project number>/locations/global/workloadIdentityPools/github/providers/challenge-repo"
gh variable set WIF_SERVICE_ACCOUNT --env development \
  --body "github-actions@sesame-challenge-dev.iam.gserviceaccount.com"
```

These values are not secret (they only name things; GitHub's signed token is what proves who
is asking). For prod, the same two variables in `production` (with `github-actions@sesame-challenge-prod`)
and in `notifications` (with `notify-job@sesame-challenge-prod`), both with the prod project number.

### 4. Check

- dev: Actions › Deploy › Run workflow › dev. The log shows "Sign in to Google Cloud without a
  key" and the deploy succeeds.
- prod: Actions › Notifications › Run workflow with "dry run" ticked, then Backup › backup.
  A prod deploy at the next release.

### 5. Remove the keys

Only once every workflow of the environment has worked without a key:

```sh
gh secret delete FIREBASE_SERVICE_ACCOUNT --env development   # then production, notifications

# the keys created by people (Google's own internal keys are not listed), then delete each one
gcloud iam service-accounts keys list --managed-by user \
  --iam-account github-actions@sesame-challenge-dev.iam.gserviceaccount.com
gcloud iam service-accounts keys delete <KEY_ID> \
  --iam-account github-actions@sesame-challenge-dev.iam.gserviceaccount.com
```

Delete any copy of the JSON files on computers too. From then on, run the data scripts (backup,
restore, demo data) from their workflows. If one must run from a computer (`npm run admin`),
create a key for that moment and delete it right after.

## If something goes wrong

- "Permission 'iam.serviceAccounts.getAccessToken' denied": the binding of step 2 is missing
  or names the wrong environment.
- "The given credential is rejected by the attribute condition": the job did not run from
  `main`, or the repository id differs.
- To go back at once: delete the `WIF_PROVIDER` variable of the environment; the key secret is
  used again (if it has not been deleted yet).
