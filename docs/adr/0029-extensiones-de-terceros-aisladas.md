# ADR-0029: Third-party extensions run out of process, through the API and the Tool Gateway

- Status: Proposed
- Date: 2026-12-07

## Context

[ADR-0006](0006-modulos-oficiales-primero.md) says that no third-party code runs in the main process and that third-party extensions, when they arrive, will be isolated in a separate process or in a runtime with limited capabilities. [ADR-0028](0028-modulos-y-extensiones.md) left the choice to this ADR, once the contract had been written up from two real modules ([contract v1](../development/modules.md)).

What the two official modules taught:

- **What a module needs is reading.** Both official modules only ask for read permissions (`*.read`, plus `alerts.publish`). Every write stayed a Core use case, with the change log and undo ([ADR-0017](0017-registro-de-cambios.md)).
- **Synchronous extension points are on hot paths.** `categorizer` runs on every import preview, and `budget_source` on Resumen, alerts and «Hoy podéis gastar». They need an answer in milliseconds, and a failure there degrades screens people use every day.
- **Events already tolerate a slow or failing receiver.** The outbox, at-least-once delivery, retries and stuck deliveries visible to owners (OF-1903).
- **The platform already has an isolated client.** API tokens with `read`/`write` scope, the Tool Gateway with typed tools, the MCP server and proposals with human approval ([ADR-0027](0027-plataforma-api-mcp-asistente.md)) are a full boundary for code we do not trust. That code acts as a person, sees what that person sees, and is logged.

What must not change for any third party:

- Personal accounts are visible only to their owner ([ADR-0013](0013-cuentas-personales-privadas.md)).
- Roles limit who writes ([ADR-0026](0026-hogar-ampliado.md)).
- Every correction is undoable.
- Nothing is sent outside the installation without the household knowing ([ADR-0007](0007-local-first-self-hosted.md)).

## Options

1. **Separate process with its own token**: the extension is a program the household runs next to OpenFinance (a container, a cron job, a script). It talks to OpenFinance only over HTTP: through the Tool Gateway (read tools), and through proposals for anything that changes data.
2. **In-process runtime with limited capabilities**: WebAssembly (e.g. Wasmtime with WASI) or a restricted Python interpreter, with the SDK facades as host functions. It could implement the synchronous extension points.
3. **Separate process implementing the extension points remotely**: the Core calls the extension over HTTP or gRPC on each import preview or budget read, with timeouts and fallback to the neutral answer.

## Decision (proposed)

**Option 1.** When third-party extensions arrive, they run **outside the OpenFinance process** and use only the public platform:

- **Identity.** An extension gets a **scoped token** issued by an owner from **Ajustes › Módulos**. The token is bound to one person (the extension acts as that person, as tokens do today) and has a name. It carries the extension's declared permissions from the same closed catalogue as contract v1. The Tool Gateway checks those permissions in addition to the token scope.
- **Reading.** It reads through the Tool Gateway tools, the same ones MCP exposes. Any new tool an extension needs is a Core tool first, with its row limits and privacy tests.
- **Writing.** It never writes directly. It creates **proposals** (ADR-0027) that a person approves, so every change goes through the change log and can be undone. Writes without approval are out of scope.
- **Events.** It receives events through a **webhook**, signed with HMAC and delivered from the same outbox, with the same retries and stuck-delivery handling. The payloads are those of contract v1. An extension never receives the content of a transaction it could not read with its token.
- **Synchronous extension points stay official-only.** The categorizer, suggester, budget source and alert source run in process and are always official modules. A third party that wants to improve categorization proposes rules (option 1) instead of answering every import preview.

## Consequences

- No third-party code ever shares memory, a database session or credentials with OpenFinance. A broken or malicious extension can only do what its person can do through the public API, and anything that changes data needs approval.
- Future work (not in this phase):
  - permission-scoped tokens and their screen in Ajustes › Módulos;
  - signed webhooks from the outbox;
  - an extension manifest equivalent to `ModuleManifest`, without extension points;
  - documentation of the public tools as SDK v1.
- The Tool Gateway becomes the stable public surface: removing or changing a tool is a breaking change for extensions, versioned like contract v1.
- Rejected for now:
  - **Option 2 (in-process runtime)**: it puts untrusted code in the main process for a gain only the synchronous points need. Its isolation would depend on the runtime and on host functions we would have to audit as an attack surface.
  - **Option 3 (remote extension points)**: it puts a network call and a third party's availability on the hottest paths of the product.

  Either can be revisited with a new ADR if a real extension needs a synchronous answer.
- Out of scope, as in ADR-0028:
  - a marketplace or remote installation;
  - extensions running without the household's explicit installation;
  - payments or transfers.
