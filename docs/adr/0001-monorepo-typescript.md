# 1. One TypeScript monorepo (pnpm + Turborepo)

- **Status:** Accepted
- **Date:** 2026-12-12

## Context

The product has a control plane, an agent and shared contracts (protocol messages and the config schema). The original project was already TypeScript, and there is one developer.

## Decision

Use a single repository with pnpm workspaces and Turborepo, written entirely in strict TypeScript on Node 22. The apps live in `apps/` and the shared code in `packages/`. Packages export their TypeScript source under a `source` condition, so typechecks and tests never need a build first.

## Consequences

- Changes to a shared contract (protocol or config) are typechecked against both apps in the same PR.
- There is one toolchain for lint, test and release.
- The agent runs as a container, so a single-binary language like Go isn't needed to support many platforms.
