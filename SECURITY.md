# Security

## Reporting a vulnerability

Please report it privately through [GitHub's private vulnerability reporting](https://github.com/rever273/typeguru/security/advisories/new), not in a public issue. Describe what is affected and how to reproduce it.

TypeGuru is maintained by one person, without round-the-clock cover. Reports are handled as soon as possible, the serious ones first, but no response time is promised.

When testing, use your own account or a local copy (see [README](README.md)). Do not read or change other people's data, and do not run load or denial-of-service tests against typeguru.org.

## Supported version

Only the current `main` branch, which is what typeguru.org runs. Fixes are not made for older versions; if you host your own copy, keep it up to date.

## Automatic checks

- Dependabot alerts and security updates for dependencies.
- A weekly `npm audit`.
- CodeQL analysis of the code weekly, on pull requests and on every push to `main`.
- GitHub secret scanning with push protection.
