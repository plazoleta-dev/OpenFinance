# Internal security review before the external audit (December 2026)

- Date: 6 December 2026
- Version reviewed: branch `feat/fase-17-plataforma` (phase 17: OF-1701 to OF-1704), before `v0.1.0`
- Who: internal review with two independent read-only reviewers, one per area. This is **not** the external audit that [ADR-0027](../adr/0027-plataforma-api-mcp-asistente.md) requires; it prepares it.
- References: [OWASP ASVS 4.0.3](https://owasp.org/www-project-application-security-verification-standard/) level 2 for the API, and the [OWASP Top 10 for LLM Applications 2025](https://genai.owasp.org/llm-top-10/) for the assistant.

## Summary

No critical or high findings. Authorization is consistent: every load by id in `application/` filters by household, and every by-id load of a transaction is followed by a `visible_accounts` check. The model cannot see or do more than the person who asks.

There were 5 medium findings. All five were fixed, each with a test. Of the 10 low findings, 8 were fixed and 2 are recorded as accepted risks or roadmap items. The informational notes are listed at the end.

## Findings

Paths are relative to `services/api/openfinance` unless they start with `apps/`.

### Medium

| # | Finding | Status |
|---|---|---|
| M1 | **Approvers saw a one-line summary, not the change.** A bank description could get the model to propose a rule with an innocent name ("Supermercado a comida") whose condition and action did something else, for example marking salaries as transfers in every account, including personal ones. LLM01 and LLM06. | ✅ Fixed. Each pending proposal returns `details`: every transaction (date, description, amount, account), every condition and action of a rule, and every field of a scheduled payment. The «Asistente» screen shows them before Aprobar. The schedule summary now states its real interval ("cada 12 meses"). Tests: `test_the_approver_sees_everything_the_proposal_will_do`, `test_a_schedule_summary_says_its_real_interval`, and the web test for the assistant. |
| M2 | **The daily limit of 50 runs could be bypassed by deleting runs**, which allowed unlimited spending on the provider's key. LLM10. | ✅ Fixed. Deleting a run removes its messages and title at once, but an empty row stays until the 90-day purge and still counts towards the daily limit (`agent_runs.deleted_at`). Test: `test_fifty_runs_per_person_per_day`. |
| M3 | **A run holds an HTTP request and a database connection while the model thinks** (up to about 11 calls of 120 s each), with no concurrency limit. About 15 parallel questions would exhaust the connection pool for the whole household. LLM10 and availability. | ✅ Mitigated. One question in progress per person (409) and at most 3 in the whole installation (429), in `api/v1/assistant.py`. The API runs a single process, so the limit is in memory. Test: `test_one_question_at_a_time_per_person_and_a_few_in_total`. Releasing the connection during model calls is on the roadmap (see "Accepted and pending"). |
| M4 | **An owner who was demoted or removed could regain owner with an invitation they had created earlier.** A pending owner invitation remained valid for 7 days. | ✅ Fixed. Demoting or removing someone revokes the pending invitations they created. In addition, an invitation is only accepted while its creator is still an owner. Test: `test_an_owner_who_is_demoted_cannot_come_back_with_an_old_invitation`. |
| M5 | **The history of a joint transaction showed the description of another person's personal transaction.** Linking a transfer stored both descriptions in the operation summary (`transfer.link` / `transfer.unlink`), and the history of the joint side returned it to everyone. This broke [ADR-0013](../adr/0013-cuentas-personales-privadas.md). | ✅ Fixed at read time, so it also covers operations already stored. Someone who cannot see both sides reads "Traspaso enlazado con otra cuenta". Test: `test_the_partner_sees_no_trace_of_a_link_to_a_personal_account`. |

### Low

| # | Finding | Status |
|---|---|---|
| L1 | Approving, rejecting and withdrawing the same proposal at the same time could overwrite each other: an executed change could end up marked as withdrawn. | ✅ Fixed. The proposal row is locked (`SELECT … FOR UPDATE`) until the decision is committed. |
| L2 | The reviewed fingerprint was optional when approving or rejecting, contrary to ADR-0027. | ✅ Fixed. It is required (422 without it). Test: `test_an_approval_is_only_for_the_fingerprint_that_was_reviewed`. |
| L3 | `_local()` treated any IPv6 address as being on the home network, so the screen could say «nada sale de casa» while data went to the internet. | ✅ Fixed. An IP address decides by itself, IPv6 included. Test: `test_a_local_model_keeps_data_at_home`. |
| L4 | The provider key could travel over plain `http` to a remote host, and urllib follows redirects with the key in the headers. | ✅ Fixed. A model outside the home network is accepted only over `https`, and redirects are not followed. Tests: `test_a_remote_model_only_over_https`, `test_redirects_are_not_followed`. |
| L5 | Background bank sync acted as `owner` whatever the current role of the person who gave consent, so someone demoted to viewer, or removed, kept importing. | ✅ Fixed. The current role is read on each sync; without a write role nothing is imported. Test: `test_a_background_sync_uses_the_consenting_persons_current_role`. |
| L6 | Two simultaneous acceptances of the same invitation link could create two accounts. | ✅ Fixed. The invitation row is locked while it is accepted. |
| L7 | A deeply nested JSON body to `/mcp` gave a 500 (`RecursionError`). It needs a valid read token. | ✅ Fixed. It now returns JSON-RPC `-32700`. Test: `test_malformed_messages`. |
| L8 | Tool errors reached the model outside the untrusted block, and they can quote text written by the household (a category name). | ✅ Fixed. They go inside `<tool_data untrusted="true">` like any other result. Test: `test_invalid_proposals_come_back_to_the_model_as_errors`. |
| L9 | Anyone who knows a member's email can lock their sign-in by failing 5 times every 15 minutes from different IPs. The counter is per email and global. | Accepted risk for a household installation: it protects the password against guessing, and the person can still use an open session. Revisit if the external review rates it higher. |
| L10 | Sessions last 30 days with no idle timeout. There is no second factor and no breached-password check, and the cookie does not use the `__Host-` prefix. ASVS 3.3.2 and 2.1.7 at level 2. | Pending: for the external reviewer to rate. An idle timeout is the cheapest improvement and goes to the roadmap. |

### Informational

- A proposal's list of runs (`run_proposals`) now also filters by what the person can see, like the rest of proposals.
- Requests with a token and sign-in attempts share the same per-IP counter. A script stuck retrying an expired token can cause 429 for logins from the same IP.
- The API's own body-size limit only reads `Content-Length`. In the supported deployment, nginx limits the body to 6 MB.
- `/mcp` does not check `Host`. It is not exploitable because, in production, any browser `Origin` is rejected, `null` included.
- The access log includes the path, and `DELETE /me/patterns/{direction}/{pattern}` can put a card suffix (`*1234`) in it.
- Outside Docker Compose, `Settings` defaults to `development` (API docs on, cookie without `Secure`). Compose overrides it, but the image itself sets no production default.
- `Actor.role` defaults to `owner`. The API always sets the real role; the default is a fail-open trap for new code.
- Assistant runs are purged lazily, when the person opens the assistant, and retention counts from the last message. Proposals, approvals and executions have no retention.
- With Anthropic's server-side fallback, a refused request can be answered by another Anthropic model. The data stays with the provider the screen names.

## Accepted and pending

These go to the external reviewer and, unless they rate them higher, to the roadmap after 1.0:

- Release the database connection while the model thinks, and set a wall-clock deadline per run (M3, second part).
- Daily token limit per household and per installation, in addition to the per-run and per-person limits.
- Scheduled purge of runs and a retention period for proposals.
- Idle session timeout (L10).
- Remove the `owner` default from `Actor`.
- Keep card suffixes out of the access log.

## Control mapping

### ASVS 4.0.3, level 2 (authentication, authorization, tokens and MCP)

| Area | Control in the code | Test |
|---|---|---|
| V2.4 password storage | Argon2, with concurrency capped and a dummy verify for unknown emails (`infrastructure/security.py`, `api/v1/auth.py`) | `test_auth_api.py::test_wrong_password_and_unknown_email_look_the_same` |
| V2.2.1 brute force | Atomic per-email and per-IP throttle (`infrastructure/throttle.py`), plus nginx `limit_req` on login | `test_security_hardening.py` |
| V2.1 / V2.5 password change | Requires the current password; revokes other sessions and every token (`application/identity.py`) | `test_tokens_api.py::test_changing_the_password_revokes_every_token` |
| V3.2 session tokens | 256 random bits, only the SHA-256 is stored, and login replaces the previous session (`application/identity.py`) | `test_security_hardening.py::test_login_replaces_the_previous_session` |
| V3.4 cookie | `HttpOnly`, `Secure` in production, `SameSite=Lax` (`api/v1/auth.py`, `infrastructure/config.py`) | `test_auth_api.py::test_login_sets_http_only_session_cookie` |
| V3.3.1 logout | The session is deleted on the server | `test_auth_api.py::test_logout_invalidates_session` |
| V3.3.4 role changes | The role is read on every request, for sessions and tokens | `test_members_api.py::test_changing_a_role_takes_effect_at_once`, `test_tokens_api.py::test_the_role_is_read_on_every_request` |
| V3.5 / V13.2 API tokens | `of_` + 256 bits, only the hash is stored, shown once, always expires, at most 10 active (`application/tokens.py`) | `test_tokens_api.py` |
| V13.2 / V4.1 scopes | `read` and `write`; session-only routes listed in one place (`api/deps.py`) | `test_tokens_api.py` (walks every write route with a `read` token) |
| V4.2.2 CSRF | `X-Requested-With` for cookie requests, CORS with no wildcard, cookie + token rejected (`main.py`) | `test_tokens_api.py`, `test_security_hardening.py::test_wildcard_cors_is_rejected` |
| V4.1 roles | Viewer writes blocked in one dependency; owner-only actions; the household always keeps an owner | `test_members_api.py::test_every_write_route_refuses_a_viewer`, `test_the_household_always_keeps_an_owner` |
| V4.2.1 IDOR and personal accounts | Repositories filter by household; `visible_accounts` gates every by-id load (`application/ledger.py`) | `test_members_api.py`, `test_tokens_api.py`, `test_tools.py`, `test_links_api.py` |
| Invitations | Hash at rest, single use, one error for every failure, throttled, the link travels in the URL fragment; only valid while its creator is an owner | `test_members_api.py` |
| MCP | `read` tokens only, `Origin` checked, 60 calls/min per token, off by default, no tool writes (`api/mcp.py`) | `test_mcp.py` (includes the official MCP client) |
| Tool Gateway | Unknown arguments rejected, tool scope enforced, log of calls without results, validation errors do not echo input (`application/tools/gateway.py`) | `test_tools.py` |
| V7 errors and logs | Validation errors do not echo input; the access log has no query string or headers (`main.py`) | `test_security_hardening.py::test_validation_errors_do_not_echo_input` |
| V12 attachments | Server-side names, sniffed content type, `nosniff` and `attachment` on download | `test_attachments_api.py` |
| V12.6 SSRF | Push endpoints limited to known push services over https (`domain/notifications.py`); LLM base URL set by the administrator only, https outside the home network, no redirects | `test_notifications_api.py`, `test_llm.py` |
| V14 configuration | Docs hidden in production, security headers and CSP in nginx, no published DB or API ports, read-only containers (`deploy/docker/`, `compose.yaml`) | `test_security_hardening.py`; nginx and Compose are checked by `compose-e2e` in CI |

### OWASP Top 10 for LLM Applications 2025 (assistant)

| Risk | Control in the code | Test |
|---|---|---|
| LLM01 Prompt injection | Every tool result, errors included, goes inside `<tool_data untrusted="true">` with `<` escaped (`application/assistant.py`). The real defence does not depend on the model: tools run with the asker's `Actor`, and the model can only propose. The approver sees every detail of the change. | `test_a_malicious_description_gets_the_model_nothing_more`, `test_the_system_prompt_marks_tool_data_as_untrusted`, `test_the_approver_sees_everything_the_proposal_will_do` |
| LLM02 Sensitive information disclosure | Visibility comes from `visible_accounts`; runs are private to each person; the screen says whether data leaves the installation, IPv6 included | `test_runs_are_private`, `test_a_personal_account_proposal_is_only_for_its_owner`, `test_a_local_model_keeps_data_at_home` |
| LLM03 Supply chain | No SDK: only the standard library's `urllib`. The model is fixed by configuration. | — |
| LLM04 Data and model poisoning | No training or fine-tuning. Imported text is handled as in LLM01; anything approved can be undone from the change log. | `test_every_kind_runs_through_its_use_case_and_undoes` |
| LLM05 Improper output handling | Model output is never executed. Proposal arguments go through strict pydantic models (`extra="forbid"`, bounded lengths) and then the same use cases as the web. The web renders the text as plain text, with no HTML or Markdown. Rules match by substring, never by regex. | `test_invalid_proposals_come_back_to_the_model_as_errors` |
| LLM06 Excessive agency | Read tools plus a single tool that proposes. Human approval with a required fingerprint, 24-hour expiry, revalidation, row lock and an idempotency key. Viewers cannot decide, and a personal proposal can only be decided by its owner. | `test_the_model_only_proposes_and_a_person_approves`, `test_approving_twice_does_not_repeat_anything`, `test_an_approval_is_only_for_the_fingerprint_that_was_reviewed`, `test_a_proposal_whose_resource_changed_fails_without_writing`, `test_a_proposal_expires_after_24_hours`, `test_a_viewer_asks_and_sees_but_does_not_decide` |
| LLM07 System prompt leakage | The system prompt holds no secrets and no authorization logic, so leaking it reveals nothing. | — |
| LLM08 Vector and embedding weaknesses | Not applicable: there is no RAG or vector store. | — |
| LLM09 Misinformation | The prompt requires figures from tools, citing period and source; amounts are exact strings; the screen lists the tools consulted. Nothing checks automatically that a cited figure matches a tool result. | `test_a_run_answers_with_figures_from_the_tools` |
| LLM10 Unbounded consumption | 10 tool calls and a token budget per run; 50 runs per person per day, which deleting does not reset; one question in progress per person and 3 per installation; questions of up to 2,000 characters; 120 s timeout per call | `test_at_most_ten_tool_calls_per_run`, `test_the_token_budget_stops_a_run`, `test_fifty_runs_per_person_per_day`, `test_one_question_at_a_time_per_person_and_a_few_in_total` |
