# Security policy

This repository holds the app of the SESAME « Challenge d'Entreprendre ». It handles the
personal data of students and staff, so security reports are welcome and handled privately.

## Reporting a vulnerability

Please do **not** open a public issue. Use **Security › Report a vulnerability** on this
repository's GitHub page (private vulnerability reporting). Describe what you found, how to
reproduce it, and what it gives access to. Do not access, change or delete data that is not
yours, and do not test against the production site beyond what is needed to show the problem.

You will get an answer within 5 working days. Once fixed, you can be credited if you wish.

## Scope

- The web app and the Android app built from this repository
- `firestore.rules` (the security rules are the whole backend)
- The GitHub Actions workflows and the scripts they run

Out of scope: denial of service by volume, social engineering, and the Firebase and Google
services themselves (report those to Google).
