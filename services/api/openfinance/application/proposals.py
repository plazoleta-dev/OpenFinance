"""Propuestas de acción con aprobación humana (ADR-0005, ADR-0027, OF-1704).

El asistente solo **propone**: una operación interna y deshacible con sus argumentos y el estado
que espera encontrar en cada recurso. Una persona con rol de escritura que ve **todo** lo que
toca la aprueba o la rechaza; si toca algo personal, solo su titular.

Aprobar ejecuta en el acto y en una sola transacción: se revalidan permisos, el estado de cada
recurso y las reglas de negocio con los mismos casos de uso que la web, y todo queda en una
única operación ``proposal.execute`` del registro de cambios, deshacible como cualquier otra.
Si algo ha cambiado, la propuesta termina en ``failed`` con el motivo y no se escribe nada.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, replace
from datetime import date, datetime, timedelta
from decimal import Decimal, InvalidOperation
from typing import Annotated, Any, Literal, cast
from uuid import UUID, uuid4

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from openfinance.application import automation, movements, savings
from openfinance.application import modules as modules_app
from openfinance.application import schedule as schedule_app
from openfinance.application.changes import record
from openfinance.application.errors import (
    ApplicationError,
    ConflictError,
    ForbiddenError,
    InvalidRequestError,
    ModuleDisabledError,
    NotFoundError,
)
from openfinance.application.ledger import visible_accounts
from openfinance.application.ports import ChangeRepository, UnitOfWork
from openfinance.application.tags import set_transaction_tags
from openfinance.domain.automation import (
    Phase,
    RuleError,
    clean_name,
    parse_actions,
    parse_conditions,
)
from openfinance.domain.categories import CategoryId
from openfinance.domain.changes import Change, Entity, Operation
from openfinance.domain.ledger import Account, AccountKind, TransactionKind
from openfinance.domain.proposals import (
    EXECUTE_ACTION,
    MAX_REASON,
    PROPOSAL_LIFETIME,
    ActionExecution,
    ActionProposal,
    Approval,
    Decision,
    ExecutionOutcome,
    ProposalError,
    ProposalKind,
    ProposalStatus,
    canonical,
    fingerprint,
    idempotency_key,
)
from openfinance.domain.savings import BudgetMode, budget_definition
from openfinance.domain.schedule import Frequency
from openfinance.domain.shared.ids import AccountId, TransactionId, UserId
from openfinance.domain.tags import TagError, clean_tags, join_tags
from openfinance.domain.workspaces import Actor

MAX_TARGETS = 50
LIST_WINDOW = timedelta(days=30)
LIST_LIMIT = 100


# --- argumentos de cada operación --------------------------------------------------------------


class _Args(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


TransactionIds = Annotated[list[UUID], Field(min_length=1, max_length=MAX_TARGETS)]


class CategorizeArgs(_Args):
    transaction_ids: TransactionIds = Field(description="Gastos a clasificar")
    category_id: UUID = Field(description="Categoría que se les pone")


class TagArgs(_Args):
    transaction_ids: TransactionIds = Field(description="Movimientos a etiquetar")
    tag: str = Field(min_length=1, max_length=40, description="Etiqueta que se añade")


class RuleArgs(_Args):
    name: str = Field(min_length=1, max_length=80)
    personal: bool = Field(default=False, description="Solo para tus cuentas personales")
    conditions: list[dict[str, Any]] = Field(min_length=1, max_length=8)
    actions: list[dict[str, Any]] = Field(min_length=1, max_length=6)


class BudgetArgs(_Args):
    category_id: UUID
    amount: str = Field(pattern=r"^\d{1,9}(\.\d{1,2})?$", description="Tope mensual, p. ej. «250»")


class ScheduleArgs(_Args):
    name: str = Field(min_length=1, max_length=80)
    amount: str = Field(
        pattern=r"^-?\d{1,9}(\.\d{1,2})?$", description="Con signo: negativo si es un pago"
    )
    account_id: UUID
    frequency: Literal["once", "weekly", "monthly", "yearly"]
    first_due: date
    interval: int = Field(default=1, ge=1, le=12)
    category_id: UUID | None = None
    merchant: str = Field(default="", max_length=80)


ARGUMENTS: dict[ProposalKind, type[_Args]] = {
    ProposalKind.CATEGORIZE: CategorizeArgs,
    ProposalKind.TAG: TagArgs,
    ProposalKind.RULE: RuleArgs,
    ProposalKind.BUDGET: BudgetArgs,
    ProposalKind.SCHEDULE: ScheduleArgs,
}


def _validation_message(exc: ValidationError) -> str:
    parts = [
        f"{'.'.join(str(p) for p in e.get('loc', ())) or 'argumentos'}: {e.get('msg', '')}"
        for e in exc.errors()
    ]
    return "Argumentos no válidos: " + "; ".join(parts)


def _parse(kind: ProposalKind, arguments: Mapping[str, Any]) -> _Args:
    try:
        return ARGUMENTS[kind].model_validate(dict(arguments))
    except ValidationError as exc:
        raise InvalidRequestError(_validation_message(exc)) from None


# --- preparar una propuesta --------------------------------------------------------------------


@dataclass(frozen=True, slots=True)
class _Prepared:
    arguments: dict[str, Any]
    summary: str
    accounts: list[Account]
    personal_owner: UserId | None = None


def _visible(uow: UnitOfWork, actor: Actor) -> dict[AccountId, Account]:
    return {a.id: a for a in visible_accounts(uow, actor)}


def _transactions(
    uow: UnitOfWork, actor: Actor, ids: Sequence[UUID], expense_only: bool
) -> tuple[list[TransactionId], list[Account]]:
    visible = _visible(uow, actor)
    unique = list(dict.fromkeys(TransactionId(i) for i in ids))
    touched: dict[AccountId, Account] = {}
    for transaction_id in unique:
        t = uow.transactions.get(actor.household_id, transaction_id)
        if t is None or t.account_id not in visible:
            raise NotFoundError("Movimiento no encontrado")
        if expense_only and t.kind is not TransactionKind.EXPENSE:
            raise InvalidRequestError("Solo los gastos tienen categoría")
        touched[t.account_id] = visible[t.account_id]
    return sorted(unique), list(touched.values())


def _category_name(uow: UnitOfWork, actor: Actor, category_id: UUID) -> str:
    category = uow.categories.get(actor.household_id, CategoryId(category_id))
    if category is None:
        raise NotFoundError("Categoría no encontrada")
    if category.hidden:
        raise InvalidRequestError(f"La categoría «{category.name}» está oculta")
    return category.name


def _count(n: int, one: str, many: str) -> str:
    return f"{n} {one if n == 1 else many}"


_KIND_MODULE = {ProposalKind.BUDGET: "budgeting", ProposalKind.RULE: "categorization"}
"""Lo que propone el asistente y es de un módulo: con el módulo desactivado, ni se propone ni se
aprueba, y la propuesta pendiente sigue esperando (OF-1906)."""


def _module_on(uow: UnitOfWork, actor: Actor, kind: ProposalKind) -> None:
    module_id = _KIND_MODULE.get(kind)
    if module_id is not None and not modules_app.is_enabled(uow, actor.household_id, module_id):
        raise ModuleDisabledError(module_id)


def _prepare(uow: UnitOfWork, actor: Actor, kind: ProposalKind, args: _Args) -> _Prepared:
    _module_on(uow, actor, kind)
    if isinstance(args, CategorizeArgs):
        ids, accounts = _transactions(uow, actor, args.transaction_ids, expense_only=True)
        name = _category_name(uow, actor, args.category_id)
        current = {str(i): _category_of(uow, actor, i) for i in ids}
        return _Prepared(
            {
                "transaction_ids": [str(i) for i in ids],
                "category_id": str(args.category_id),
                "expected": current,
            },
            f"Clasificar {_count(len(ids), 'gasto', 'gastos')} como «{name}»",
            accounts,
        )
    if isinstance(args, TagArgs):
        try:
            [tag] = clean_tags([args.tag])
        except (TagError, ValueError) as exc:
            raise InvalidRequestError("Etiqueta no válida") from exc
        ids, accounts = _transactions(uow, actor, args.transaction_ids, expense_only=False)
        tags = uow.tags.for_transactions(actor.household_id, ids)
        return _Prepared(
            {
                "transaction_ids": [str(i) for i in ids],
                "tag": tag,
                "expected": {str(i): join_tags(tags.get(i, ())) or None for i in ids},
            },
            f"Añadir la etiqueta «{tag}» a {_count(len(ids), 'movimiento', 'movimientos')}",
            accounts,
        )
    if isinstance(args, RuleArgs):
        try:
            conditions = parse_conditions(args.conditions)
            actions = parse_actions(args.actions)
            name = clean_name(args.name)
        except RuleError as exc:
            raise InvalidRequestError(str(exc)) from exc
        visible = _visible(uow, actor)
        accounts = []
        for c in conditions:
            if c.field == "account":
                for account_id in c.value:
                    account = visible.get(AccountId(UUID(str(account_id))))
                    if account is None:
                        raise NotFoundError("Cuenta no encontrada")
                    accounts.append(account)
        for a in actions:
            if a.type == "set_category":
                _category_name(uow, actor, UUID(str(a.value)))
        return _Prepared(
            {
                "name": name,
                "personal": args.personal,
                "conditions": [c.as_json() for c in conditions],
                "actions": [a.as_json() for a in actions],
            },
            f"Crear la regla «{name}»" + (" (personal)" if args.personal else ""),
            accounts,
            actor.user_id if args.personal else None,
        )
    if isinstance(args, BudgetArgs):
        name = _category_name(uow, actor, args.category_id)
        if _budget_of(uow, actor, args.category_id) is not None:
            raise ConflictError(f"«{name}» ya tiene presupuesto")
        return _Prepared(
            {"category_id": str(args.category_id), "amount": args.amount},
            f"Crear un presupuesto de {args.amount} al mes para «{name}»",
            [],
        )
    assert isinstance(args, ScheduleArgs)
    visible = _visible(uow, actor)
    account = visible.get(AccountId(args.account_id))
    if account is None:
        raise NotFoundError("Cuenta no encontrada")
    if args.category_id is not None:
        _category_name(uow, actor, args.category_id)
    data = args.model_dump(mode="json")
    return _Prepared(
        data,
        f"Programar «{' '.join(args.name.split())}»: {args.amount} {account.currency.code}, "
        f"{_every(args.frequency, args.interval)} desde el {args.first_due.isoformat()}",
        [account],
    )


_FREQUENCY = {
    "once": "una vez",
    "weekly": "cada semana",
    "monthly": "cada mes",
    "yearly": "cada año",
}


_EVERY = {"weekly": ("semana", "semanas"), "monthly": ("mes", "meses"), "yearly": ("año", "años")}


def _every(frequency: str, interval: int) -> str:
    if frequency == "once" or interval == 1:
        return _FREQUENCY[frequency]
    return f"cada {interval} {_EVERY[frequency][1]}"


def _category_of(uow: UnitOfWork, actor: Actor, transaction_id: TransactionId) -> str | None:
    t = uow.transactions.get(actor.household_id, transaction_id)
    return str(t.category_id) if t is not None and t.category_id else None


def _budget_of(uow: UnitOfWork, actor: Actor, category_id: UUID) -> object | None:
    return next(
        (b for b in uow.budgets.for_household(actor.household_id) if b.category_id == category_id),
        None,
    )


def create_proposal(
    uow: UnitOfWork,
    actor: Actor,
    kind: ProposalKind,
    arguments: Mapping[str, Any],
    now: datetime,
    run_id: UUID | None = None,
) -> ActionProposal:
    """Crea una propuesta en ``pending_approval``. No escribe nada más."""
    prepared = _prepare(uow, actor, kind, _parse(kind, arguments))
    personal = [a for a in prepared.accounts if a.kind is AccountKind.PERSONAL]
    owners = {a.owner_id for a in personal} | (
        {prepared.personal_owner} if prepared.personal_owner else set()
    )
    if len(owners) > 1:
        raise InvalidRequestError("Una propuesta no puede tocar cuentas personales de dos personas")
    owner = next(iter(owners), None)
    text = canonical(prepared.arguments)
    proposal = ActionProposal(
        id=uuid4(),
        household_id=actor.household_id,
        created_by=actor.user_id,
        run_id=run_id,
        kind=kind,
        arguments=text,
        summary=prepared.summary[:300],
        fingerprint=fingerprint(actor.household_id, kind, text),
        accounts=tuple(sorted({str(a.id) for a in prepared.accounts})),
        owner_id=UserId(owner) if owner else None,
        status=ProposalStatus.PENDING,
        created_at=now,
        expires_at=now + PROPOSAL_LIFETIME,
    )
    uow.proposals.add(proposal)
    uow.commit()
    return proposal


# --- ver ---------------------------------------------------------------------------------------

_KIND_LABEL = {
    "expense": "gasto",
    "income": "ingreso",
    "internal_transfer": "traspaso entre cuentas",
    "savings_transfer": "traspaso a ahorro",
}
_TEXT_OP = {"contains": "contiene", "starts_with": "empieza por", "equals": "es igual a"}


def describe(uow: UnitOfWork, actor: Actor, proposal: ActionProposal) -> list[str]:
    """Todo lo que la propuesta hará, línea a línea, para que quien la aprueba lo revise.

    El resumen cabe en una línea; esto enseña cada movimiento, condición, acción y campo, con los
    datos de ahora. Los textos que vienen del banco salen tal cual: son lo que hay que revisar.
    """
    args = proposal.parsed()
    visible = _visible(uow, actor)
    kind = proposal.kind
    if kind in (ProposalKind.CATEGORIZE, ProposalKind.TAG):
        lines = (
            [f"Categoría: «{_category_label(uow, actor, args['category_id'])}»"]
            if kind is ProposalKind.CATEGORIZE
            else [f"Etiqueta: «{args['tag']}»"]
        )
        for raw in args["transaction_ids"]:
            t = uow.transactions.get(actor.household_id, TransactionId(UUID(raw)))
            if t is None or t.account_id not in visible:
                lines.append("· Un movimiento que ya no está disponible")
                continue
            lines.append(
                f"· {t.value_date.isoformat()} · {' '.join(t.description.split())} · "
                f"{t.amount.amount} {t.amount.currency.code} · {visible[t.account_id].name}"
            )
        return lines
    if kind is ProposalKind.RULE:
        lines = [
            "Solo para tus cuentas personales"
            if args["personal"]
            else "Para todo el hogar, también las cuentas personales de cada persona"
        ]
        lines += [_condition_label(c, visible) for c in args["conditions"]]
        lines += [_action_label(uow, actor, a) for a in args["actions"]]
        return lines
    if kind is ProposalKind.BUDGET:
        return [
            f"Categoría: «{_category_label(uow, actor, args['category_id'])}»",
            f"Tope: {args['amount']} al mes",
        ]
    account = visible.get(AccountId(UUID(args["account_id"])))
    lines = [
        f"Nombre: «{args['name']}»",
        f"Importe: {args['amount']}" + (f" {account.currency.code}" if account else ""),
        f"Cuenta: {account.name if account else 'no disponible'}",
        f"Frecuencia: {_every(args['frequency'], int(args['interval']))}",
        f"Primer vencimiento: {args['first_due']}",
    ]
    if args.get("category_id"):
        lines.append(f"Categoría: «{_category_label(uow, actor, args['category_id'])}»")
    if args.get("merchant"):
        lines.append(f"Comercio: «{args['merchant']}»")
    return lines


def _category_label(uow: UnitOfWork, actor: Actor, raw: str) -> str:
    category = uow.categories.get(actor.household_id, CategoryId(UUID(raw)))
    return category.name if category is not None else "categoría borrada"


def _condition_label(raw: Mapping[str, Any], visible: Mapping[AccountId, Account]) -> str:
    field, op, value = raw["field"], raw["op"], raw["value"]
    if field == "description":
        return f"Si el concepto {_TEXT_OP.get(op, op)} «{value}»"
    if field == "merchant":
        return f"Si el comercio es «{value}»"
    if field == "bank_type":
        return f"Si el tipo del banco es «{value}»"
    if field == "amount":
        return f"Si el importe está entre {value[0]} y {value[1]}"
    if field == "direction":
        return "Si sale dinero" if value == "expense" else "Si entra dinero"
    names = [
        visible[AccountId(UUID(v))].name if AccountId(UUID(v)) in visible else "otra cuenta"
        for v in value
    ]
    return "Si la cuenta es " + ", ".join(names)


def _action_label(uow: UnitOfWork, actor: Actor, raw: Mapping[str, Any]) -> str:
    kind, value = raw["type"], raw["value"]
    if kind == "set_category":
        return f"→ Poner la categoría «{_category_label(uow, actor, value)}»"
    if kind == "set_kind":
        return f"→ Marcarlo como {_KIND_LABEL.get(value, value)}"
    if kind == "add_tags":
        return "→ Añadir las etiquetas " + ", ".join(f"«{t}»" for t in value)
    if kind == "set_note":
        return f"→ Poner la nota «{value}»"
    return f"→ Poner el comercio «{value}»"


def sees(uow: UnitOfWork, actor: Actor, proposal: ActionProposal) -> bool:
    """Ve una propuesta quien ve todo lo que toca; si es personal, solo su titular."""
    if proposal.owner_id is not None and proposal.owner_id != actor.user_id:
        return False
    visible = {str(a.id) for a in visible_accounts(uow, actor)}
    return all(a in visible for a in proposal.accounts)


def effective(proposal: ActionProposal, now: datetime) -> ActionProposal:
    """La propuesta con su estado a esta hora: una pendiente pasada de plazo está caducada."""
    if proposal.status is ProposalStatus.PENDING and proposal.expired(now):
        return replace(proposal, status=ProposalStatus.EXPIRED)
    return proposal


def list_proposals(uow: UnitOfWork, actor: Actor, now: datetime) -> list[ActionProposal]:
    found = uow.proposals.for_household(actor.household_id, now - LIST_WINDOW, LIST_LIMIT)
    return [effective(p, now) for p in found if sees(uow, actor, p)]


def get_proposal(uow: UnitOfWork, actor: Actor, proposal_id: UUID, now: datetime) -> ActionProposal:
    return effective(_visible_proposal(uow, actor, proposal_id), now)


def _visible_proposal(
    uow: UnitOfWork, actor: Actor, proposal_id: UUID, lock: bool = False
) -> ActionProposal:
    proposal = uow.proposals.get(actor.household_id, proposal_id, lock)
    if proposal is None or not sees(uow, actor, proposal):
        raise NotFoundError("Propuesta no encontrada")
    return proposal


def can_decide(uow: UnitOfWork, actor: Actor, proposal: ActionProposal) -> bool:
    return actor.role.can_write and sees(uow, actor, proposal)


# --- decidir -----------------------------------------------------------------------------------


def _decidable(
    uow: UnitOfWork, actor: Actor, proposal_id: UUID, seen: str, now: datetime
) -> ActionProposal:
    # bloqueada hasta confirmar: aprobar, rechazar y retirar a la vez no se pisan
    proposal = _visible_proposal(uow, actor, proposal_id, lock=True)
    if not actor.role.can_write:
        raise ForbiddenError("Tu rol en el hogar solo permite leer: no puedes decidir propuestas")
    if seen != proposal.fingerprint:
        raise ConflictError("La propuesta no es la que has revisado")
    if proposal.status is ProposalStatus.PENDING and proposal.expired(now):
        uow.proposals.save(replace(proposal, status=ProposalStatus.EXPIRED))
        uow.commit()
        raise ConflictError("La propuesta ha caducado: pide otra al asistente")
    return proposal


def reject(
    uow: UnitOfWork, actor: Actor, proposal_id: UUID, now: datetime, seen: str
) -> ActionProposal:
    proposal = _decidable(uow, actor, proposal_id, seen, now)
    if proposal.status is ProposalStatus.REJECTED:
        return proposal
    if proposal.status is not ProposalStatus.PENDING:
        raise ConflictError("Esta propuesta ya está decidida")
    uow.proposals.add_approval(
        Approval(uuid4(), proposal.id, proposal.fingerprint, actor.user_id, Decision.REJECTED, now)
    )
    rejected = replace(
        proposal, status=ProposalStatus.REJECTED, decided_by=actor.user_id, decided_at=now
    )
    uow.proposals.save(rejected)
    uow.commit()
    return rejected


def cancel(uow: UnitOfWork, actor: Actor, proposal_id: UUID, now: datetime) -> ActionProposal:
    """Quien la pidió la retira mientras nadie la ha decidido."""
    proposal = _visible_proposal(uow, actor, proposal_id, lock=True)
    if proposal.created_by != actor.user_id:
        raise ForbiddenError("Solo quien pidió la propuesta puede retirarla")
    if proposal.status is ProposalStatus.CANCELLED:
        return proposal
    if proposal.status is not ProposalStatus.PENDING:
        raise ConflictError("Esta propuesta ya está decidida")
    cancelled = replace(proposal, status=ProposalStatus.CANCELLED, decided_at=now)
    uow.proposals.save(cancelled)
    uow.commit()
    return cancelled


def approve(
    uow: UnitOfWork, actor: Actor, proposal_id: UUID, now: datetime, seen: str
) -> ActionProposal:
    """Aprueba y ejecuta. Repetir la llamada devuelve el mismo resultado sin repetir nada."""
    proposal = _decidable(uow, actor, proposal_id, seen, now)
    key = idempotency_key(proposal.id, proposal.fingerprint)
    if proposal.status in (ProposalStatus.SUCCEEDED, ProposalStatus.FAILED) and (
        uow.proposals.execution(key) is not None
    ):
        return proposal
    if proposal.status is not ProposalStatus.PENDING:
        raise ConflictError("Esta propuesta ya está decidida")
    _module_on(uow, actor, proposal.kind)
    try:
        if not proposal.matches():
            raise ConflictError("La propuesta no coincide con su huella")
        operation = _execute(uow, actor, proposal, now)
    except (ApplicationError, ProposalError) as exc:
        uow.rollback()
        return _finish(uow, actor, proposal, key, now, None, str(exc))
    return _finish(uow, actor, proposal, key, now, operation, None)


def _finish(
    uow: UnitOfWork,
    actor: Actor,
    proposal: ActionProposal,
    key: str,
    now: datetime,
    operation: Operation | None,
    failure: str | None,
) -> ActionProposal:
    operation_id = operation.id if operation else None
    uow.proposals.add_approval(
        Approval(uuid4(), proposal.id, proposal.fingerprint, actor.user_id, Decision.APPROVED, now)
    )
    uow.proposals.add_execution(
        ActionExecution(
            uuid4(),
            proposal.id,
            key,
            now,
            ExecutionOutcome.FAILED if failure else ExecutionOutcome.SUCCEEDED,
            failure[:MAX_REASON] if failure else None,
            operation_id,
        )
    )
    done = replace(
        proposal,
        status=ProposalStatus.FAILED if failure else ProposalStatus.SUCCEEDED,
        decided_by=actor.user_id,
        decided_at=now,
        reason=failure[:MAX_REASON] if failure else None,
        operation_id=operation_id,
    )
    uow.proposals.save(done)
    uow.commit()
    return done


# --- ejecutar ----------------------------------------------------------------------------------


class _Collected:
    """Recoge las operaciones que dejan los casos de uso para guardarlas como una sola."""

    def __init__(self, changes: ChangeRepository) -> None:
        self._changes = changes
        self.operations: list[Operation] = []

    def add(self, operation: Operation) -> None:
        self.operations.append(operation)

    def __getattr__(self, name: str) -> Any:
        return getattr(self._changes, name)


class _OneTransaction:
    """La misma unidad de trabajo, pero sin confirmar a medias: todo o nada."""

    def __init__(self, uow: UnitOfWork) -> None:
        self._uow = uow
        self.changes = _Collected(uow.changes)

    def commit(self) -> None:
        return None

    def __getattr__(self, name: str) -> Any:
        return getattr(self._uow, name)


def _changed(what: str) -> ConflictError:
    return ConflictError(f"{what} ha cambiado desde la propuesta: no se ha tocado nada")


def _execute(
    uow: UnitOfWork, actor: Actor, proposal: ActionProposal, now: datetime
) -> Operation | None:
    args = proposal.parsed()
    inner = _OneTransaction(uow)
    work = cast(UnitOfWork, inner)
    extra: list[Change] = []
    if proposal.kind is ProposalKind.CATEGORIZE:
        ids = [TransactionId(UUID(i)) for i in args["transaction_ids"]]
        for i in ids:
            if _category_of(uow, actor, i) != args["expected"].get(str(i)):
                raise _changed("Algún gasto")
        movements.categorize_many(work, actor, ids, CategoryId(UUID(args["category_id"])), now)
    elif proposal.kind is ProposalKind.TAG:
        ids = [TransactionId(UUID(i)) for i in args["transaction_ids"]]
        tags = uow.tags.for_transactions(actor.household_id, ids)
        for i in ids:
            if (join_tags(tags.get(i, ())) or None) != args["expected"].get(str(i)):
                raise _changed("Las etiquetas de algún movimiento")
        for i in ids:
            set_transaction_tags(work, actor, i, [*tags.get(i, ()), args["tag"]], now)
    elif proposal.kind is ProposalKind.RULE:
        draft = automation.RuleDraft(
            name=args["name"],
            personal=bool(args["personal"]),
            phase=Phase.NORMAL,
            priority=None,
            enabled=True,
            conditions=args["conditions"],
            actions=args["actions"],
        )
        automation.create_rule(work, actor, draft, now)
    elif proposal.kind is ProposalKind.BUDGET:
        category_id = CategoryId(UUID(args["category_id"]))
        if _budget_of(uow, actor, category_id) is not None:
            raise _changed("El presupuesto de esa categoría")
        budget = savings.set_budget(work, actor, category_id, args["amount"], BudgetMode.LIMIT)
        extra.append(
            Change(Entity.BUDGET, str(category_id), "definition", None, budget_definition(budget))
        )
    else:
        try:
            amount = Decimal(args["amount"])
        except InvalidOperation as exc:
            raise InvalidRequestError("Importe no válido") from exc
        draft_payment = schedule_app.PaymentDraft(
            name=args["name"],
            amount=str(amount),
            account_id=UUID(args["account_id"]),
            frequency=Frequency(args["frequency"]),
            first_due=date.fromisoformat(args["first_due"]),
            interval=int(args["interval"]),
            category_id=UUID(args["category_id"]) if args.get("category_id") else None,
            merchant=args.get("merchant") or "",
        )
        schedule_app.create_payment(work, actor, draft_payment, now)
    changes = [c for o in inner.changes.operations for c in o.changes] + extra
    return record(uow, actor, EXECUTE_ACTION, f"Asistente: {proposal.summary}", changes, now)
