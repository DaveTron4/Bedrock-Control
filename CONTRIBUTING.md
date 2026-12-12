# Contributing

## Workflow

1. Create a branch from `main` (`feat/…`, `fix/…`, `docs/…`).
2. Make the change, with tests. Run `pnpm check` until it passes.
3. Open a PR. The title must follow [Conventional Commits](https://www.conventionalcommits.org/) (for example `feat(agent): idle shutdown`). Fill in the template.
4. CI must pass before merging: lint, format, typecheck, tests (80% coverage), build, legacy build, workflow lint, CodeQL.
5. Squash-merge. The PR title becomes the commit message, and release-please uses it for the changelog.

## Releases

release-please keeps a **release PR** open with the next version and changelog. Merging it creates the `vX.Y.Z` tag and GitHub release. `feat:` bumps the minor version, `fix:` bumps the patch version, and `feat!:` or `BREAKING CHANGE:` marks a breaking change (a minor bump while we're below 1.0).

## Recommended GitHub settings (repo owner)

- Branch protection on `main`: require a PR, require the status checks **Lint, typecheck, test, build**, **Legacy (class project) still builds**, **Lint GitHub workflows** and **Conventional Commits title**, and require linear history.
- Merge options: allow squash merge only.
- Turn on Dependabot alerts and secret scanning.

## Design docs

- [Architecture](docs/architecture.md): components, data model, flows, milestones
- [Slash commands](docs/commands.md)
- [Agent protocol](docs/protocol.md)
- [ADRs](docs/adr): add one for each significant decision (copy the format of an existing one)
