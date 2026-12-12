# Contributing

## Workflow

1. Create a branch from `main` (`feat/…`, `fix/…`, `docs/…`).
2. Make the change, with tests. Run `pnpm check` until it passes.
3. Open a PR. The title must follow [Conventional Commits](https://www.conventionalcommits.org/) (for example `feat(agent): idle shutdown`). Fill in the template.
4. CI must pass before merging: lint, format, typecheck, tests (80% coverage), build, legacy build, Semgrep security scan, workflow lint, PR title.
5. Squash-merge. The PR title becomes the commit message, and release-please uses it for the changelog.

## Releases

release-please keeps a **release PR** open with the next version and changelog. Merging it creates the `vX.Y.Z` tag and GitHub release. `feat:` bumps the minor version, `fix:` bumps the patch version, and `feat!:` or `BREAKING CHANGE:` marks a breaking change (a minor bump while we're below 1.0).

## GitHub settings (repo owner)

Branch protection on a **private** repo needs GitHub Pro (free with the GitHub Student Developer Pack).

1. **Settings → General → Pull Requests:** allow squash merging only, with the default message set to "Pull request title". Turn on "Automatically delete head branches".
2. **Settings → Actions → General → Workflow permissions:** check "Allow GitHub Actions to create and approve pull requests". release-please needs this.
3. **Settings → Rules → Rulesets → New branch ruleset** named `protect main`, set to Active, targeting the default branch:
   - **Bypass list:** Repository admin, "For pull requests only". This is needed to merge release-please PRs, whose checks don't run.
   - **Restrict deletions** and **Block force pushes**.
   - **Require linear history**.
   - **Require a pull request before merging**, with 0 approvals and squash as the only merge method.
   - **Require status checks to pass**, up to date with the base branch: **Lint, typecheck, test, build**, **Legacy (class project) still builds**, **Security scan (Semgrep)**, **Lint GitHub workflows**, **Conventional Commits title**.

## Design docs

- [Architecture](docs/architecture.md): components, data model, flows, milestones
- [Slash commands](docs/commands.md)
- [Agent protocol](docs/protocol.md)
- [Runbooks](docs/runbooks): step-by-step operational guides
- [ADRs](docs/adr): add one for each significant decision (copy the format of an existing one)
