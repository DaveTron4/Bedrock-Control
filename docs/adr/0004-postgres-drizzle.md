# 4. Postgres with Drizzle ORM

- **Status:** Accepted
- **Date:** 2026-12-12

## Context

The control plane needs relational data (guilds, hosts, servers, permissions, audit log), JSON config documents, and migrations that can run anywhere, from a Raspberry Pi to a VM to a managed database.

## Decision

Use Postgres 16 with Drizzle ORM and drizzle-kit migrations. Config documents are stored as `jsonb` and validated with `@craftctl/config` on read and on write. Integration tests run against a real Postgres through Testcontainers.

## Consequences

- One small Postgres runs fine on the Pi in development, and moving to a managed provider later only means changing the connection string.
- Migrations run on start-up in each environment, as part of the deploy.
