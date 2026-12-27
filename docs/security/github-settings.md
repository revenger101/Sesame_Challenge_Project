# GitHub settings that protect the repository

The workflow files cannot switch these on themselves. Checked state on 27 December 2026.

| Setting (Settings › …)                                                       | Should be                                                       | Was        |
| ---------------------------------------------------------------------------- | --------------------------------------------------------------- | ---------- |
| Advanced Security › Dependabot alerts                                        | On                                                              | Off        |
| Advanced Security › Dependabot security updates                              | On                                                              | Off        |
| Advanced Security › Private vulnerability reporting                          | On (SECURITY.md points to it)                                   | Off        |
| Advanced Security › Secret scanning, Push protection                         | On                                                              | On         |
| Advanced Security › Code scanning                                            | "Advanced" (`codeql.yml`). Do not also turn on "Default setup". | Off        |
| Actions › General › Actions permissions                                      | GitHub's own actions, plus `google-github-actions/auth@*`       | All        |
| Actions › General › Require actions to be pinned to a full-length commit SHA | On                                                              | Off        |
| Actions › General › Fork pull request workflows                              | Require approval for all external contributors                  | First-time |
| Actions › General › Workflow permissions                                     | Read repository contents; cannot approve pull requests          | As wanted  |
| Rules › Rulesets › Protect main                                              | Block deletion and force pushes                                 | As wanted  |
| Environments › production                                                    | Required reviewer (the owner); deployment branch `main` only    | As wanted  |
| Environments › development, notifications                                    | Deployment branch `main` only                                   | As wanted  |
| Your GitHub account                                                          | Two-factor authentication with a passkey or an app, not SMS     | To check   |

## The same with `gh` (run by the repository owner)

```sh
R=revenger101/Sesame_Challenge_Project
gh api -X PUT repos/$R/vulnerability-alerts
gh api -X PUT repos/$R/automated-security-fixes
gh api -X PUT repos/$R/private-vulnerability-reporting
gh api -X PUT repos/$R/actions/permissions -F enabled=true -f allowed_actions=selected -F sha_pinning_required=true
gh api -X PUT repos/$R/actions/permissions/selected-actions \
  -F github_owned_allowed=true -F verified_allowed=false -f 'patterns_allowed[]=google-github-actions/auth@*'
gh api -X PUT repos/$R/actions/permissions/fork-pr-contributor-approval -f approval_policy=all_external_contributors
```

## Later, when someone else works on the code

Add "Require a pull request before merging" and "Require status checks to pass" (CI: `check`,
`dependencies`, `browser`; CodeQL) to the `Protect main` ruleset, and "Prevent self-review" on
the `production` environment with a second reviewer. Alone on the project they would only
block your own pushes, without anybody to review them.
