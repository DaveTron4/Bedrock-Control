# 5. Users bring their own host; the managed tier comes later

- **Status:** Accepted
- **Date:** 2026-12-12

## Context

Hosting every server ourselves would mean paying for all compute up front, carrying abuse and billing risk, and competing on price with existing hosts. The target users are small friend groups who care about cost.

## Decision

In the MVP, servers run in the user's own AWS account (set up with one-click CloudFormation and a cross-account role with an ExternalId) or on any machine they run (self-managed agent). We charge for the software (free and Pro tiers), not for compute. Each `hosts` row has an `owner` field (`user` or `platform`), so a managed tier can later run on our own account with the same code.

## Consequences

- We have no compute costs or compute risk. Users see their real costs and can customise their host fully.
- Creating an AWS account is the main hurdle in onboarding. We need very good setup docs.
- A provider whose stopped VMs are still billed (Hetzner, DigitalOcean) needs a snapshot-and-delete adapter. This is noted for after the MVP.
