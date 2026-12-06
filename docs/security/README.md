# Security

Security documentation for OpenFinance: reviews, audit reports and the scope given to external reviewers. The decision behind the 1.0 audit is in [ADR-0027](../adr/0027-plataforma-api-mcp-asistente.md) ("External security audit (OF-1705)").

## Status of OF-1705

| Step | Status |
|---|---|
| Internal pre-audit review (ASVS L2 and OWASP LLM Top 10) | ✅ Done on 6 December 2026: [2026-12-internal-review.md](2026-12-internal-review.md). No critical or high findings; the medium ones were fixed. |
| Scope and threat model for the external reviewer | ✅ [external-audit-scope.md](external-audit-scope.md) |
| External review by an independent person or firm | ⏳ Pending. It cannot be replaced by the internal review. |
| High and critical findings of the external review fixed | ⏳ Pending |
| External report (or its summary) published here | ⏳ Pending |
| Versions at 1.0.0, annotated tag `v1.0.0` and GitHub release | ⏳ After `v0.1.0` (month of real use) and after the external review. Steps in [release.md](../development/release.md#v100). |

## Documents

- [2026-12-internal-review.md](2026-12-internal-review.md): internal review of authentication, authorization, the MCP server and the assistant before the external audit, with each finding and what was done about it.
- [external-audit-scope.md](external-audit-scope.md): what the external reviewer looks at, the threat model, how to set up a test installation and what is expected back.

## Reporting a vulnerability

Do not open a public issue. Use GitHub's private vulnerability reporting in the repository (*Security → Report a vulnerability*). Say what version you tested, how to reproduce it and what an attacker gains.

## How findings are handled

1. Each finding gets a severity: critical, high, medium, low or informational, judged for a household installation behind HTTPS (see the threat model in [external-audit-scope.md](external-audit-scope.md#threat-model)).
2. Critical and high: fixed before `v1.0.0`, each with a test that fails without the fix.
3. Medium and low: fixed when cheap; otherwise they go to the [roadmap](../product/roadmap.md) or are recorded here as an accepted risk, with the reason.
4. The report, or its summary if the reviewer does not allow publishing it, is added to this folder with the date in its name.
