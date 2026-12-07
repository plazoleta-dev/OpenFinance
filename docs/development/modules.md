# Modules: contract v1

OpenFinance has **official modules**: parts of the product that live behind a versioned contract and that a household can switch off. There are two, written from code that already existed and was tested ([ADR-0028](../adr/0028-modulos-y-extensiones.md)):

| Module | What it does | Extension points | Permissions |
| --- | --- | --- | --- |
| `categorization` (`openfinance.modules.categorization`) | Decides category, kind, tags, note and merchant of the rows of an import (rules with conditions, then the learned rule), and suggests the category of an uncategorized expense | `categorizer`, `category_suggester` | `categories.read`, `transactions.read`, `merchants.read` |
| `budgeting` (`openfinance.modules.budgeting`) | Computes what each budget has spent in a month (limits and envelopes with carry-over, fixed charges) and gives the «budget exceeded» alert | `budget_source`, `alert_source` | `categories.read`, `transactions.read`, `budgets.read`, `alerts.publish` |

This page is the contract those modules implement, **contract `1`**. It is also the starting point of a public SDK. **Third-party code does not run in OpenFinance yet**: [ADR-0029](../adr/0029-extensiones-de-terceros-aisladas.md) proposes how it would run, isolated.

## The rules

- A module is a package `openfinance.modules.<id>`. It imports **only** `openfinance.modules.sdk` and `openfinance.domain` (types and pure functions, no I/O). It never imports `openfinance.application`, `openfinance.infrastructure`, `openfinance.api` or another module, and the Core never imports a module. `import-linter` enforces all of this (`make lint`), and `tests/unit/test_modules_imports.py` checks that the contracts fail for a module that breaks them.
- Only `openfinance.modules.registry` imports the modules. `openfinance.main` (the API) and `openfinance.cli` call `registry.install(core_version)` at start-up: it validates every module and installs them as the Core's `ExtensionHost`. If a module is invalid, the application does not start, and the message names the module and the reason.
- A module never gets a `UnitOfWork`, a session or SQL. It gets a `ModuleContext` for one call: the person it acts for (`Actor`) and the **facades** of the permissions it declared. The facades call the Core use cases with that `Actor`, so personal accounts ([ADR-0013](../adr/0013-cuentas-personales-privadas.md)), roles ([ADR-0026](../adr/0026-hogar-ampliado.md)) and the change log ([ADR-0017](../adr/0017-registro-de-cambios.md)) apply exactly as in the web app. A module never sees more than its person.

## The manifest

`ModuleManifest` (`openfinance.domain.modules`, re-exported by the SDK) is frozen data:

| Field | Meaning |
| --- | --- |
| `id` | Stable identifier and package name: lowercase letters, digits and `_`, 2 to 32 characters. Never changes. |
| `name`, `description` | For people, in Spanish: they appear in **Ajustes › Módulos**. |
| `version` | The module's version, semver (`1.0.0`). |
| `contract` | The contract version it implements: `"1"`. |
| `core` | Core versions it works with: conditions separated by commas with `>=`, `>`, `<=`, `<` or `==` (`">=0.1,<2"`). A development version counts as its release. |
| `permissions` | What it may see and do, from the closed catalogue below. Ask for the least: both official modules only read. |
| `extension_points` | The points it implements. Must match exactly what the `Module` implements. |
| `events` | The events it receives. If it receives any, it must have a handler, and the other way round. |
| `tools` | Tool Gateway tools that belong to it ([ADR-0027](../adr/0027-plataforma-api-mcp-asistente.md)): they disappear from MCP and the assistant when the module is disabled. |
| `router` | Its own API router, `openfinance.modules.<id>.<module>:<name>`. Reserved: no official module has one, see «Routes» below. |
| `web_routes` | Web screens that are its own (`presupuestos`, `reglas`…): the web hides them when the module is disabled. |
| `migrations` | Package with its migrations, if it has its own tables. Reserved: the official modules use the tables they had. |
| `lifecycle` | Hooks `install`, `enable`, `disable`. Reserved: not called yet, since no official module needs them. |

A module is published as a `Module` (SDK): the manifest plus the objects that implement its extension points and its event handler.

```python
from openfinance.modules.sdk import ExtensionPoint, Module, ModuleManifest, Permission

MANIFEST = ModuleManifest(
    id="budgeting",
    name="Presupuestos",
    version="1.0.0",
    description="Calcula lo que lleva gastado cada presupuesto del mes…",
    permissions=frozenset({Permission.BUDGETS_READ.value, ...}),
    extension_points=frozenset({ExtensionPoint.BUDGET_SOURCE.value, ExtensionPoint.ALERT_SOURCE.value}),
    tools=("budgets.status",),
    web_routes=("presupuestos",),
)
MODULE = Module(MANIFEST, budget_source=MonthlyBudgets(), alert_source=OverBudgetAlerts(...))
```

Validation at start-up rejects:

- an invalid id, name, version, contract, Core range, tool name or router;
- an unknown permission, extension point or event;
- a Core outside the module's range;
- two modules with the same id, tool or screen;
- two modules on the same exclusive extension point;
- a declared point that is not implemented, or the other way round;
- events without a handler, or the other way round;
- an `alert_source` without `alerts.publish`.

## Permissions

The catalogue is closed, and its entries are named by what they allow, not by tables. Each facade method checks its permission. Using one that was not declared raises `UndeclaredPermissionError`, a bug in the module. A write by a `viewer` raises `ForbiddenError`, as in the API.

| Permission | Facade methods |
| --- | --- |
| `categories.read` | `categories.list()`, `categories.learned_rules(account)`, `categories.automation_rules(account)` |
| `categories.write` | `categories.create(name, icon, color)` |
| `transactions.read` | `transactions.search(query)`, `transactions.get(id)`, `transactions.is_split(id)`, `transactions.category_counts(merchants, kind, exclude)`, `transactions.shared_history(first, last)` |
| `transactions.categorize` | `transactions.categorize(id, category_id, learn=False)` → operation to undo |
| `merchants.read` | `merchants.list()`, `merchants.named(key)` |
| `merchants.write` | `merchants.rename(key, name)` → operation to undo |
| `budgets.read` | `budgets.definitions()`, `budgets.allocations()` |
| `budgets.write` | `budgets.set(category_id, amount, mode)`, `budgets.delete(category_id)` |
| `alerts.publish` | Being an `alert_source` (checked at start-up and on every call) |
| `changes.record` | `changes.record(action, summary, changes)` → an undoable operation in the person's name |

What each facade returns is limited to what the person sees: `search`, `get` and `category_counts` only cover accounts that person can see, and `shared_history` only covers the joint account and the pots. Rules and accounts are those of the household.

## Extension points

These are what the Core asks a module synchronously, when it needs the answer right away. Each is a protocol in the SDK; the module receives its `ModuleContext`.

| Point | Protocol | The Core asks it… | Without a module (neutral answer) |
| --- | --- | --- | --- |
| `categorizer` | `decide(ctx, account, rows) -> list[Decision]` | before showing an import preview | rows as they came, no rule applied |
| `category_suggester` | `suggest(ctx, transaction_id) -> CategorySuggestion \| None` | in the detail of an uncategorized expense | no suggestion (a transaction the person cannot see is still a 404) |
| `budget_source` | `budgets(ctx, month, today) -> list[BudgetView]` | for `GET /budgets`, Resumen, «Hoy podéis gastar», the alerts and the `budgets.status` tool | no budgets, no envelopes; nothing is deleted |
| `alert_source` | `alerts(ctx, today) -> list[Alert]` | on every alerts query; the Core sorts them and keeps dismissals | no alerts from modules |
| `household_seeder` | `seed(ctx)` | when a household is created, by its founder | nothing |

`categorizer`, `category_suggester` and `budget_source` are **exclusive**: one module per point. `alert_source` and `household_seeder` are **shared**: the Core adds up the answers of every module.

## Events

Events are things that already happened and need no answer:

| Event | Payload |
| --- | --- |
| `transactions.imported` | `{import_id, account_id, count}` |
| `transactions.categorized` | `{transaction_ids, category_id}` |
| `import.undone` | `{import_id, count}` |
| `household.created` | `{}` |

- The Core writes them in the `domain_events` **outbox** in the same transaction as the change, one row per receiving module, and only if some enabled module in that household receives that event.
- They are delivered after the commit of each write request, and with `openfinance events dispatch`. Delivery is at least once, with a stable `event_id`, each in its own transaction. A handler (`handle(ctx | None, event)`) **must tolerate receiving an event twice**. `ctx` is `None` if the author is no longer in the household.
- A failing handler never undoes the change, and never holds back another module. After 5 attempts the delivery is **stuck**, with its last error. An owner sees stuck deliveries in **Ajustes › Módulos** (without their content) and can retry them; so can `openfinance events stuck|retry <id>`. Delivered rows are purged after 30 days.

## Tools and routes

- A module's tools are tools of the Tool Gateway like any other: typed, with the caller's `Actor`, and logged. Declared in `tools`, they leave `tools/list` and `tools/call` in MCP and the assistant when the module is disabled in the household.
- **Routes.** The routes of the official modules stayed where they were, so `openapi.json` did not change. They declare their module with the `requires_module("<id>")` dependency (`openfinance.api.deps`), and answer **404 with `{"code": "module_disabled"}`** when it is disabled. This covers `/budgets*` (budgeting) and `/rules*`, `/automation-rules*`, `/merchants*` and `/transactions/{id}/category-suggestion` (categorization). The same applies to the use cases behind them (budget definitions, rules, merchants): they remain Core use cases that write through the change log, and the module reaches them through its facades. The assistant cannot propose or approve a budget or a rule while its module is off.

## Enabling and disabling

- Every official module is **enabled** in every household until an owner disables it (table `household_modules`: no row means enabled). An update never switches anything off.
- Disabling **keeps all data**. Its routes answer 404 `module_disabled`, its tools disappear, the web hides its screens and sidebar items, the Core uses the neutral answer of its extension points and stops sending it events. Enabling it again restores everything. Both actions are recorded in the change log (entity `module`) and can be undone.
- Only an owner can switch a module, from **Ajustes › Módulos** or with `PUT /api/v1/modules/{id}`. It applies to that household only.

## Stability policy

The **contract version** (`CONTRACT_VERSION`, now `"1"`) changes only when the contract breaks. A Core understands exactly one contract version, and refuses at start-up a module that declares another.

**Breaking changes** need a new contract version:

- removing or renaming a permission, extension point, event, facade method or SDK export;
- changing the signature or meaning of a protocol method;
- making a facade return more than the person sees;
- removing a field from an event payload or changing its type;
- making a neutral answer different.

**Non-breaking changes** keep contract `1`:

- adding a permission, extension point, event, facade method, SDK export or event payload field;
- adding an optional manifest field;
- adding a shared extension point.

A module must ignore event payload fields it does not know.

A module's own **version** (semver) is its business. Its `core` range says which Core versions it was tested with.

## Writing a module (official, for now)

1. Create `openfinance/modules/<id>/__init__.py` with `MANIFEST` and `MODULE`, importing only the SDK and the domain.
2. Implement the protocols of the points you declare. Get data only through `ctx`, and declare the least permissions that work.
3. Add `MODULE` to `OFFICIAL` in `openfinance/modules/registry.py`.
4. Test it like the official ones:
   - it works with exactly its permissions, and each permission is needed (`tests/db/test_categorization_module.py`, `tests/db/test_budgeting_module.py`);
   - it never sees another person's personal account or another household;
   - the Core still works when it is disabled (`tests/db/test_module_toggle.py`);
   - `make check` passes, including the import contracts.
5. If it changes the API, run `make openapi`. The test `test_the_schema_is_the_published_one` fails otherwise.
