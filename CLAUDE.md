# Project conventions

## Layout

- pnpm + Turborepo monorepo. Apps in `apps/`, shared code in `packages/`.
- Workspace packages are imported as `@craftctl/<name>`. Tests and typechecks resolve them to `src/` through the `source` export condition (and the alias in `vitest.config.ts`), so no build is needed.

## Commands (run from the repo root)

- `pnpm check` runs the full CI gate: lint, format check, typecheck, coverage, build. Run it before pushing.
- `pnpm test`, `pnpm lint`, `pnpm typecheck`, `pnpm format`.

## Code rules

- Strict TypeScript, ESM with NodeNext: relative imports end in `.js`. Use `import type` for type-only imports.
- Validate everything that crosses a process boundary (WebSocket frames, DB JSON, Discord input) with Zod schemas from `@craftctl/protocol` or `@craftctl/config`.
- Put logic in named modules (`foo.ts`). `src/index.ts` and `src/main.ts` only re-export or wire things together, and are excluded from coverage.
- Code that talks to Docker or Discord directly goes in a thin `*.adapter.ts` behind an interface (see `apps/agent/src/docker/runtime.ts`). Adapters are excluded from coverage, so keep logic out of them.
- Slash command handlers take a `CommandContext`, never a raw discord.js interaction, and enforce permission levels with `core/permissions.ts`.
- Never treat unknown data as a safe default. Example: an unparseable player count is `null` and never `0` (see `apps/agent/src/rcon/list.ts`).

## Tests

- Vitest, with files next to the code as `*.test.ts`. Every new module and every slash command gets tests. Coverage must stay at 80% or above (enforced in CI).
- Use `@craftctl/test-utils` (for example `startFakeRconServer`) instead of real servers in unit and integration tests.

## Git

- Conventional Commits for commit messages and PR titles (`feat:`, `fix:`, `docs:`, `chore:`, `ci:`, `test:`, `refactor:`). release-please builds the changelog from them.
- Architectural decisions get an ADR in `docs/adr/`. Command changes update `docs/commands.md`. Protocol changes update `docs/protocol.md` and follow its versioning rules.
