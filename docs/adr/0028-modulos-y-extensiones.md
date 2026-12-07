# ADR-0028: Official modules with a versioned contract; public SDK and third-party extensions later

- Status: Accepted
- Date: 2026-12-07

## Context

[ADR-0006](0006-modulos-oficiales-primero.md) decided that the first modules would be official, live in `openfinance.modules` and implement a versioned internal contract, and that a public SDK would only be designed from at least two real modules. [ADR-0012](0012-empezar-por-el-hogar.md) deferred it, and `openfinance.modules` is still an empty package. It is the last item of «Out of v0.1, to grow later» in the [vision](../product/vision.md).

Meanwhile the two candidates of ADR-0006 have grown inside the Core application layer, coupled to the rest:

- **Categorization**: learned rules (`application/categories.py`), rules with conditions ([ADR-0020](0020-motor-de-reglas-e-importacion-universal.md), `application/automation.py`), merchants (OF-1001) and the category suggestion (OF-1821). Imports call both rule sets directly (`imports.py`), households seed the default categories, and the assistant's proposals create rules.
- **Budgeting**: budgets with limits or envelopes and carry-over ([ADR-0022](0022-presupuestos-con-limites-o-sobres.md), `application/savings.py`). «Hoy podéis gastar» (allowance), the alerts, export v2, the proposals and the Tool Gateway read `savings.list_budgets` directly.

A module boundary drawn now, on code that already exists and is tested, gives the contract real cases. Drawing it on future third-party code would repeat the risk ADR-0006 describes.

What does **not** change: personal accounts are visible only to their owner ([ADR-0013](0013-cuentas-personales-privadas.md)), roles limit who writes ([ADR-0026](0026-hogar-ampliado.md)), every correction goes through the change log with undo ([ADR-0017](0017-registro-de-cambios.md)), and no third-party code runs in the API process.

## Decision

### The contract (OF-1901)

- A module is a Python package under `openfinance.modules.<id>` with a **manifest** (`ModuleManifest`, typed and frozen):
  - identity and version (`id`, name, `version` in semver);
  - the **contract version** it implements (`contract = "1"`) and the Core range it works with;
  - **permissions** it asks for, from a closed catalogue (below);
  - **extension points** it implements and **events** it consumes;
  - the **tools** it adds to the Tool Gateway (ADR-0027), always within its permissions;
  - its API router and its screens in the web app (by route name);
  - its migrations and its lifecycle (`install`, `enable`, `disable`).
- `openfinance.modules.sdk` is the only thing a module imports from OpenFinance, together with `openfinance.domain` (types and value objects, which have no I/O). `import-linter` enforces it: a module does not import `openfinance.application`, `openfinance.infrastructure`, `openfinance.api` or another module, and the Core never imports a module.
- A **registry** lists the official modules and validates each manifest at start-up: unknown permission, extension point or event, an incompatible contract version, or two modules claiming the same thing stop the start with a clear error.

### Permissions and `ModuleContext` (OF-1902)

- A module never gets a `UnitOfWork`. It receives a `ModuleContext` built for one request or one event: the person (`Actor`) and only the **facades** of the permissions it declared. Asking for an undeclared one raises an error, and a test checks it for every module.
- First catalogue, named by what it allows and not by tables: `categories.read`, `categories.write`, `transactions.read`, `transactions.categorize`, `merchants.read`, `merchants.write`, `budgets.read`, `budgets.write`, `alerts.publish`, `changes.record`.
- The facades call the **Core use cases** with the `Actor`: visibility of personal accounts, roles and the change log apply exactly as in the web app. A module cannot see more than the person on whose behalf it acts.

### Extension points and events (OF-1903)

- **Extension points** are protocols the Core defines and calls synchronously, when the answer is needed at that moment: `Categorizer` (categorize the rows of an import before showing the preview, OF-1814), `CategorySuggester` (OF-1821), `BudgetSource` (budgets for the month, for Resumen, allowance, alerts, export and tools) and `HouseholdSeeder` (data for a new household).
- **Events** are what has already happened and does not need an answer: `transactions.imported`, `transactions.categorized`, `import.undone` and `household.created`. The Core writes them in an **outbox** table in the same transaction as the change; a dispatcher delivers them after the commit to the modules that consume them, at least once and with the event id, so a handler must be idempotent. A failing handler never undoes the Core change: it is retried a few times and then left in the outbox with its error, visible to an owner.
- Without an enabled module behind an extension point, the Core keeps working with a neutral answer: an import without a categorizer leaves the rows uncategorized; without a budget source there are no budgets in Resumen.

### Two official modules (OF-1904, OF-1905)

- **`categorization`**: learned rules, rules with conditions, merchants and the suggestion move to `openfinance.modules.categorization`, implementing `Categorizer`, `CategorySuggester` and `HouseholdSeeder`. Permissions: `categories.*`, `transactions.read`, `transactions.categorize`, `merchants.*`, `changes.record`.
- **`budgeting`**: budgets, envelopes and carry-over move to `openfinance.modules.budgeting`, implementing `BudgetSource` and publishing budget alerts. Permissions: `categories.read`, `transactions.read`, `budgets.*`, `alerts.publish`, `changes.record`.
- The move does not change behaviour: same routes, same `openapi.json` (a test compares it before and after), same tables (migrations do not rename them; from then on, new migrations of a module live in the module), same change-log entities and the same Tool Gateway tools. The existing tests keep passing without changes other than imports.

### Enabling and disabling (OF-1906)

- Modules are enabled **per household**; an official module is enabled by default in existing and new households, so updating changes nothing. Only an **owner** enables or disables one, from **Ajustes › Módulos**, which shows for each module its version, what it can see and do (its permissions in plain words) and the events it receives.
- Disabling a module **keeps its data**: its routes answer 404 with `module_disabled`, its tools leave the Tool Gateway and the assistant, its screens and sidebar items disappear, and the Core uses the neutral answer of its extension points. Enabling it again brings everything back as it was. Both actions go to the change log and can be undone.

### Public SDK and third parties (OF-1907)

- With the two modules working, the contract is written up as **contract v1** in `docs/development/modules.md`: manifest, permissions, extension points, events, tools, migrations and lifecycle, with a stability policy (what changes break the contract and how it is versioned).
- **Third-party code does not run in this phase.** OF-1907 only decides, in a follow-up ADR, how it would run isolated (separate process with its own token and the Tool Gateway, or a runtime with limited capabilities), as ADR-0006 requires.

## Consequences

- New package `openfinance.modules.sdk`, new tables `household_modules` (enabled or not, settings) and `domain_events` (outbox), and new `import-linter` contracts. `modules` is added to `BOUNDED_CONTEXTS`.
- Part of `application/categories.py`, `automation.py`, `merchants.py`, `suggestions.py` and `savings.py` moves into the modules; the Core keeps categories and their catalogue (other contexts need them) and the goals of `savings.py`, which are not budgeting.
- Mandatory negative tests: a module cannot use a permission it did not declare; a module acting for a person never sees another person's personal account or another household; a disabled module answers 404 and its tools are not listed; a failing event handler does not undo the change that published the event; an event delivered twice has the same effect as once; disabling and enabling a module loses no data.
- ADR-0006 stops being *Deferred* when this ADR is accepted: its status in the [index](README.md) becomes «Accepted (reactivated by 0028)».
- Out of scope: third-party modules running, a module marketplace or remote installation, modules written in other languages, and per-person (not per-household) modules.
