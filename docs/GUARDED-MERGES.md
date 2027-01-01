# Guarded merges

For WAEC MOS, keep changes isolated in feature branches and use pull requests
into `main`. The project uses a guarded merge process for low-risk updates.

Tessa-created branches beginning `tessa/` can opt in to the independent QA
process by using the pull request title prefix `Tessa QA:`. Do not use this
prefix for security, authentication, backend/data changes, dependency upgrades,
CI or production configuration, GPS, SOS, or incident-handling changes; those
need manual review. Changes to tests must not weaken existing coverage.

The independent process checks the exact PR commit using `npm ci`, `npm test`,
`npm run build`, and `npm exec -- tsc --noEmit`, without live database credentials,
and waits for a successful Vercel preview. If any check fails or the PR is no
longer current with `main`, it remains unmerged. Repository protections always
apply. Staging and real-device workflow validation are still separate.

When GitHub Actions is available, configure the quality gate as a required
status check on `main` and enable native GitHub auto-merge for approved,
low-risk pull requests. Until then, the independent QA process is not a
repository-wide branch protection rule.
