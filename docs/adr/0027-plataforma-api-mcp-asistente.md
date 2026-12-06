# ADR-0027: Platform 1.0: API tokens, read-only MCP server and assistant with approval

- Status: Accepted
- Date: 2026-12-06

## Context

Phases 6 to 16 cover what a household needs from the web app. What is missing for 1.0 is using OpenFinance **from outside the web app**: scripts and automations, AI clients such as Claude Desktop or Claude Code, and an assistant inside the app that explains the figures and proposes changes. [ADR-0004](0004-separacion-core-manager.md) (Core and Manager) and [ADR-0005](0005-aprobacion-humana.md) (human approval) already fixed the direction, but [ADR-0012](0012-empezar-por-el-hogar.md) deferred them. This ADR brings them back and makes them concrete for a self-hosted household installation ([ADR-0007](0007-local-first-self-hosted.md)).

Today the only credential is the session cookie, and every write route also requires `X-Requested-With: OpenFinance`. Neither works for a script or an MCP client. An LLM is also a new risk: imported bank descriptions are untrusted text ([AGENTS.md](../../AGENTS.md)) and could try to steer the model (prompt injection).

What does **not** change: personal accounts are visible only to their owner ([ADR-0013](0013-cuentas-personales-privadas.md)), roles limit who writes ([ADR-0026](0026-hogar-ampliado.md)) and every correction goes through the change log with undo ([ADR-0017](0017-registro-de-cambios.md)). A token, a tool or the assistant never sees or does more than the person behind it.

## Decision

### API tokens (OF-1701)

- Each person creates **personal tokens** from "Ajustes" (Settings): a name, a **scope** (`read` or `write`) and an expiry (30, 90 or 365 days; 90 by default). There are no tokens without expiry. At most 10 active tokens per person.
- The token is `of_` followed by 256 random bits in base64url. It is shown **once**; only its SHA-256 hash is stored, as with sessions and invitations. The `of_` prefix lets secret scanners (GitHub, gitleaks) recognize it.
- It is sent as `Authorization: Bearer of_…`. The token acts as **its person**, with their role and their visibility, at the time of each request: if the person becomes `viewer`, their `write` tokens can only read; if they leave the household, the token stops working.
- `read` only allows safe methods and `POST /reports/run`. `write` allows what the person's role allows, **except** these routes, which require a session: tokens, password and sessions, people and invitations, bank connections (consent needs the person present), export (a whole-household copy should not depend on a long-lived secret) and alert dismissals and notification preferences (they are the person's interface state).
- Requests with a token **do not need** `X-Requested-With`: that header protects against CSRF, which only exists with cookies the browser sends by itself. A request that carries **both** a cookie and a token is rejected (400), so it is never ambiguous who is acting.
- The list shows name, scope, creation, expiry and **last use** (date, updated at most once an hour). Revoking takes effect on the next request. Changing the password or "cerrar todas las sesiones" (log out of all sessions) also revokes all the person's tokens.
- Changes made with a token are recorded in the change log under the person, with the token's name in the operation, so "who did this" can always be answered. Failed attempts with an invalid token are rate-limited per IP, as sign-in is.

### Tool Gateway (OF-1702)

- The Tool Gateway of ADR-0004 is an application-layer module (`openfinance.application.tools`) with **typed tools**. Each tool has a stable name, an argument schema, a result schema, a required scope and limits. The tools call the existing use cases with the caller's `Actor`; they never touch SQL or have database credentials of their own.
- First catalogue, **read-only**:
  - `accounts.list` and `transactions.search` (filters by date, account, category, merchant, tag and amount; at most 200 rows per call, with a cursor).
  - `insights.month`, `insights.trends` and `insights.category`, with `view=household|mine` as in the web app.
  - `budgets.status`, `goals.list`, `schedule.upcoming` and `forecast.balance`.
  - `networth.get`, `cashflow.get` and `reports.run` (saved or ad-hoc definition, [ADR-0025](0025-informes-y-patrimonio.md)).
  - `alerts.list` and `sharing.balances`.
- Amounts in tool results are **strings with a currency**, never floats, as in the API.
- Every text that comes from outside (bank descriptions, merchant names as imported, notes, attachment names) goes in fields marked as **untrusted data** (`untrusted: true` in the result schema). The tools never execute or interpret that text.
- Each call is recorded in `tool_calls`: who, through which channel (MCP or assistant), tool, arguments, row count and duration. The **result** is not stored there (it can contain personal data); the assistant stores its own results with its run (see OF-1704). The log is kept for 90 days.

### Read-only MCP server (OF-1703)

- The installation exposes the Tool Gateway as an **MCP server** over Streamable HTTP at `/mcp`, behind the same reverse proxy and HTTPS as the web app. It is off by default (`OPENFINANCE_MCP_ENABLED=false`); "Ajustes" says how to turn it on and how to configure a client.
- Authentication: a **`read`** token in `Authorization: Bearer`. A `write` token is rejected, so a client never holds more power than it needs. MCP sessions do not replace tokens: each request is authenticated.
- It only publishes the read tools of OF-1702: **no MCP tool writes**, in this phase or by configuration. Writes from an AI go only through the assistant's proposals, with a person's approval.
- Limits: 60 calls per minute per token and the per-tool row limits. The server checks `Origin` on HTTP requests to `/mcp` (DNS rebinding protection).
- Dependency: the official MCP Python SDK (`mcp`, MIT licence), mounted in the same FastAPI process. If it cannot be mounted cleanly, the alternative is to implement the JSON-RPC subset that is needed (`initialize`, `tools/list`, `tools/call`) without a dependency; the decision is taken in the ticket and recorded in the consequences.
- What leaves the installation: whatever the person asks their AI client, through that client and its provider. The deployment guide says so explicitly.

### Proposals and approval (OF-1704, part 1)

- ADR-0005 is implemented as written: `action_proposals` (operation, typed arguments, scope, **fingerprint** = SHA-256 of their canonical JSON), immutable, and `approvals` with approver, decision and date. States `draft → pending_approval → approved → executing → succeeded`, with `rejected`, `expired`, `cancelled` and `failed`.
- Operations that can be proposed in 1.0, all internal and all undoable: **categorize transactions**, **create or change a rule** ([ADR-0020](0020-motor-de-reglas-e-importacion-universal.md)), **add a tag**, **create a budget** and **create a scheduled payment**. No proposal moves money, touches people, connects banks, deletes or exports.
- Who approves: a person with a **write** role who can see **every** resource the proposal touches. A proposal that touches a personal account can only be approved by its owner. A `viewer` can see proposals but not approve them.
- A proposal expires after **24 hours** and an approval authorizes **only** that fingerprint once. Executing revalidates permissions, the current state of each resource (for example, that the transaction has not been categorized by hand in the meantime) and business rules. If anything has changed, it ends in `failed` with the reason and nothing is written.
- Execution goes through the **same use cases** as the web app: one change-log operation per proposal (type `proposal.execute`), undoable like any other. Each execution has an idempotency key; retrying does not duplicate.

### Assistant (OF-1704, part 2)

- An "Asistente" (Assistant) screen where a person asks questions in natural language ("¿por qué gastamos más este mes?", why did we spend more this month?), gets answers that cite the figures from the tools, and receives proposals that they approve or reject in the same screen.
- **LLM provider behind a port** (`LanguageModel`), off by default. Two adapters: `anthropic` (Messages API) and `openai_compatible` (covers local models served by Ollama, llama.cpp or vLLM). It is configured with `OPENFINANCE_LLM_PROVIDER`, `OPENFINANCE_LLM_MODEL`, `OPENFINANCE_LLM_API_KEY` and, for `openai_compatible`, `OPENFINANCE_LLM_BASE_URL`. No SDK: the clients use `urllib`, as the bank adapter does ([ADR-0024](0024-conexion-con-el-banco.md)). Tests use a simulated model.
- The model only acts through the Tool Gateway (read tools) and a single extra tool, `proposals.create`, which creates proposals in `pending_approval`. It cannot approve or execute, and the tools run with the `Actor` of the person who asked, so the model cannot widen permissions.
- Untrusted text reaches the model inside marked blocks, and the system prompt says that it is data and never instructions. The real defence is not the prompt: whatever the model does, it can only read what the person already sees and propose what a person must approve.
- Each conversation is an **`AgentRun`** of that person (only they see it): messages, tool calls with their results, proposals and token usage. Figures in answers come from tool results stored with the run. Runs are deleted after 90 days or when the person deletes them.
- Limits per run: at most 10 tool calls and a configurable token budget (`OPENFINANCE_LLM_MAX_TOKENS_PER_RUN`). Limit per person: 50 runs per day.
- What leaves the installation: with `anthropic`, the questions and the tool results of each run go to that provider; with a local model, nothing leaves. "Ajustes" says which one is active, and the deployment guide documents it.

### External security audit (OF-1705)

- Before tagging 1.0, an **external review** of authentication (sessions, invitations, tokens), authorization (roles, personal accounts, negative tests), the MCP server and the assistant (prompt injection with malicious bank descriptions, proposal approval and replay). Reference: OWASP ASVS level 2 for the API and the OWASP LLM Top 10 for the assistant.
- Findings rated high or critical are fixed before `v1.0.0`; the rest go to the roadmap. The report, or its summary if the reviewer does not allow publishing it, goes in `docs/security/`.
- `v1.0.0` comes after `v0.1.0`, which still needs the month of real use (phase 5).

## Consequences

- New tables: `api_tokens`, `tool_calls`, `action_proposals`, `approvals`, `action_executions` and `agent_runs` (with their messages). `api_tokens` is not exported; proposals and runs are not in export v2 either (they are interface state with personal data, like alert dismissals).
- `get_actor` learns to authenticate by token; the CSRF middleware exempts requests with a token and rejects those that carry a cookie and a token. Each route that a token cannot use is listed in one place, and a test walks **every** write route with a `read` token and every session-only route with a `write` token.
- Mandatory negative tests: a token never sees another person's personal account or another household; a revoked or expired token gets 401; a `viewer`'s `write` token cannot write; an MCP client cannot write with any tool; an approval cannot be reused for another fingerprint; a proposal for a personal account cannot be approved by the other person; a proposal whose resource changed fails without writing; a malicious description in a simulated run does not get the model anything the person cannot already see or do.
- ADR-0004 and ADR-0005 stop being *Deferred*: their status in the [index](README.md) becomes "Accepted (reactivated by 0027)". The `manager` and `approvals` contexts are added to `BOUNDED_CONTEXTS`.
- New optional dependency: the MCP SDK (OF-1703), subject to `make licenses`. The LLM adapters add none.
- Decided in OF-1703: the server implements the JSON-RPC subset itself (`initialize`, `ping`, `tools/list`, `tools/call`) over stateless Streamable HTTP, with no MCP sessions and no server stream, so it adds no runtime dependency. The official `mcp` SDK is a development dependency only: CI uses its client to test the server.
- Decided in OF-1704: approving a proposal executes it in the same request and in one transaction (`approved → executing → succeeded | failed` without stopping in between); repeating the request returns the same result. The person sends the fingerprint they reviewed, and a different one is rejected. Budgets enter the change log (entity `budget`) so that a budget proposal can be undone. The assistant routes are session-only, like the person's other interface state; a `viewer` can ask and withdraw their proposals, but not approve or reject. With `anthropic` and a model that supports it, requests ask for Anthropic's server-side fallback when the model declines a request, and the reasoning blocks are sent back unchanged within a conversation.
- Decided in OF-1705, from the [internal review](../security/2026-12-internal-review.md):
  - The fingerprint is required to approve or reject.
  - Each pending proposal shows its full detail (`details`), not just the summary.
  - Deleting a run keeps an empty row until the purge, so it still counts towards the daily limit.
  - There is one question in progress per person and at most 3 per installation.
  - An invitation is only valid while its creator is still an owner.
  - A remote LLM is used only over https, without following redirects.
  - The external review is still required before `v1.0.0`.
- Out of scope: MCP tools that write, payments or transfers initiated from OpenFinance, third-party modules ([ADR-0006](0006-modulos-oficiales-primero.md)), OAuth for MCP clients (a `read` token is enough for a self-hosted household) and an assistant that acts on its own without a person's approval.
