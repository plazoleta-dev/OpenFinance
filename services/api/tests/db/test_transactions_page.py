"""OF-803: movimientos paginados por cursor, con el total del filtro."""

from datetime import datetime
from uuid import uuid4

import pytest

from openfinance.domain.ledger import Transaction, TransactionKind
from openfinance.domain.shared import Money
from openfinance.domain.shared.ids import TransactionId
from openfinance.infrastructure.db.repositories import SqlUnitOfWork


def eur(amount: str) -> dict[str, str]:
    return {"amount": amount, "currency": "EUR"}


@pytest.fixture
def many(session_factory, seed):
    """23 gastos de 1 € en la conjunta, varios con la misma hora (empates en el orden)."""
    with session_factory() as s:
        uow = SqlUnitOfWork(s)
        for i in range(23):
            when = datetime(2026, 8, 1 + i // 3, 12)  # noqa: DTZ001 - tres por día
            uow.transactions.add(
                Transaction(
                    id=TransactionId(uuid4()),
                    household_id=seed.joint.household_id,
                    account_id=seed.joint.id,
                    booked_at=when,
                    value_date=when.date(),
                    description=f"Compra {i:02d}",
                    amount=Money.of("-1.00", "EUR"),
                    kind=TransactionKind.EXPENSE,
                )
            )
        uow.commit()


def walk(client, **params):
    pages, cursor = [], None
    while True:
        q = {**params, **({"cursor": cursor} if cursor else {})}
        r = client.get("/api/v1/transactions/page", params=q)
        assert r.status_code == 200, r.text
        pages.append(r.json())
        cursor = pages[-1]["next_cursor"]
        if not cursor:
            return pages


class TestPaging:
    def test_walking_the_cursor_returns_every_movement_once_in_order(self, as_raul, many) -> None:
        full = as_raul.get("/api/v1/transactions", params={"month": "2026-08"}).json()
        pages = walk(as_raul, month="2026-08", limit=5)
        assert [len(p["items"]) for p in pages] == [5, 5, 5, 5, 3]
        assert [t["id"] for p in pages for t in p["items"]] == [t["id"] for t in full]

    def test_total_is_for_the_whole_filter_on_every_page(self, as_raul, many) -> None:
        pages = walk(as_raul, month="2026-08", limit=10)
        assert {(p["count"], p["total"]["amount"]) for p in pages} == {(23, "-23.00")}

    def test_filters_apply_to_the_total(self, as_raul, many) -> None:
        r = as_raul.get("/api/v1/transactions/page", params={"q": "Compra 1", "limit": 3}).json()
        assert r["count"] == 10  # Compra 10 … Compra 19
        assert len(r["items"]) == 3
        assert r["next_cursor"]

    def test_last_page_has_no_cursor(self, as_raul, many) -> None:
        r = as_raul.get("/api/v1/transactions/page", params={"month": "2026-08", "limit": 23})
        assert r.json()["next_cursor"] is None

    def test_empty_filter(self, as_raul) -> None:
        r = as_raul.get("/api/v1/transactions/page", params={"q": "no existe"}).json()
        assert r == {
            "items": [],
            "next_cursor": None,
            "count": 0,
            "total": eur("0.00"),
            "other_currencies": [],
            "inflow": eur("0.00"),
            "outflow": eur("0.00"),
            "days": [],
        }

    def test_invalid_cursor_and_limit(self, as_raul) -> None:
        assert as_raul.get("/api/v1/transactions/page", params={"cursor": "zzz"}).status_code == 422
        assert as_raul.get("/api/v1/transactions/page", params={"limit": 0}).status_code == 422
        assert as_raul.get("/api/v1/transactions/page", params={"limit": 201}).status_code == 422

    def test_a_voided_movement_leaves_the_total(self, as_raul, many, session_factory) -> None:
        first = as_raul.get("/api/v1/transactions/page", params={"month": "2026-08"}).json()
        gone = first["items"][0]
        # Se anula con la operación normal: un movimiento manual se puede borrar.
        created = as_raul.post(
            "/api/v1/transactions",
            json={
                "booked_on": "2026-08-30",
                "description": "Efectivo",
                "amount": "10.00",
                "kind": "expense",
                "account_id": gone["account_id"],
            },
        )
        assert created.status_code == 201, created.text
        tid = created.json()["transaction"]["id"]
        with_manual = as_raul.get("/api/v1/transactions/page", params={"month": "2026-08"}).json()
        assert with_manual["count"] == 24
        assert with_manual["total"] == eur("-33.00")
        as_raul.delete(f"/api/v1/transactions/{tid}")
        after = as_raul.get("/api/v1/transactions/page", params={"month": "2026-08"}).json()
        assert (after["count"], after["total"]) == (23, eur("-23.00"))


MIXED = [
    # día, importe, tipo, cuenta («joint» o «raul»)
    (2, "-50.00", TransactionKind.EXPENSE, "joint"),
    (2, "8.00", TransactionKind.EXPENSE, "joint"),  # devolución
    (3, "1600.00", TransactionKind.CONTRIBUTION, "joint"),
    (3, "4.25", TransactionKind.INCOME, "joint"),
    (4, "-300.00", TransactionKind.SAVINGS_TRANSFER, "joint"),
    (4, "-20.00", TransactionKind.INTERNAL_TRANSFER, "raul"),
    (5, "-12.50", TransactionKind.EXPENSE, "raul"),
]


@pytest.fixture
def mixed(session_factory, seed):
    """Un mes (marzo de 2031, sin nada más) con movimientos de todos los tipos."""
    with session_factory() as s:
        uow = SqlUnitOfWork(s)
        for day, amount, kind, account in MIXED:
            when = datetime(2031, 3, day, 10)  # noqa: DTZ001
            uow.transactions.add(
                Transaction(
                    id=TransactionId(uuid4()),
                    household_id=seed.joint.household_id,
                    account_id=(seed.joint if account == "joint" else seed.raul_personal).id,
                    booked_at=when,
                    value_date=when.date(),
                    description=f"{kind.value} {amount}",
                    amount=Money.of(amount, "EUR"),
                    kind=kind,
                    member_id=seed.raul.id if kind is TransactionKind.CONTRIBUTION else None,
                )
            )
        uow.commit()


def page(client, **params):
    r = client.get("/api/v1/transactions/page", params={"month": "2031-03", **params})
    assert r.status_code == 200, r.text
    return r.json()


class TestKindAndTotals:
    """OF-1808: pestañas por tipo y totales de entradas, salidas y de cada día."""

    def test_kind_groups_movements(self, as_raul, mixed) -> None:
        def kinds(kind: str) -> set[str]:
            return {t["kind"] for t in page(as_raul, kind=kind)["items"]}

        assert kinds("expense") == {"expense"}
        assert kinds("income") == {"contribution", "income"}
        assert kinds("transfer") == {"savings_transfer", "internal_transfer"}
        assert page(as_raul)["count"] == len(MIXED)

    def test_unknown_kind_is_rejected(self, as_raul) -> None:
        r = as_raul.get("/api/v1/transactions/page", params={"kind": "contribution"})
        assert r.status_code == 422

    def test_inflow_and_outflow_add_up_to_the_total(self, as_raul, mixed) -> None:
        r = page(as_raul)
        assert r["inflow"] == eur("1612.25")
        assert r["outflow"] == eur("-382.50")
        assert r["total"] == eur("1229.75")

    def test_totals_follow_the_kind(self, as_raul, mixed) -> None:
        r = page(as_raul, kind="expense")
        # Una devolución es una entrada aunque sea un gasto.
        assert (r["count"], r["inflow"], r["outflow"]) == (3, eur("8.00"), eur("-62.50"))
        assert page(as_raul, kind="transfer")["total"] == eur("-320.00")

    def test_days_sum_the_total_when_the_filter_fits_in_one_page(self, as_raul, mixed) -> None:
        r = page(as_raul)
        assert r["next_cursor"] is None
        assert r["days"] == [
            {"date": "2031-03-05", "total": eur("-12.50")},
            {"date": "2031-03-04", "total": eur("-320.00")},
            {"date": "2031-03-03", "total": eur("1604.25")},
            {"date": "2031-03-02", "total": eur("-42.00")},
        ]
        assert sum(float(d["total"]["amount"]) for d in r["days"]) == float(r["total"]["amount"])

    def test_a_day_split_across_pages_has_the_same_total_on_both(self, as_raul, many) -> None:
        pages = walk(as_raul, month="2026-08", limit=4)
        # El día 8 tiene dos compras y el resto tres: con páginas de 4, el día 7 cae entre la
        # primera y la segunda.
        first, second = pages[0]["days"], pages[1]["days"]
        assert first[-1]["date"] == second[0]["date"]
        assert first[-1]["total"] == second[0]["total"] == eur("-3.00")
        seen = {d["date"]: d["total"] for p in pages for d in p["days"]}
        assert len(seen) == 8
        assert sum(float(t["amount"]) for t in seen.values()) == -23

    def test_days_only_list_the_days_of_the_page(self, as_raul, many) -> None:
        r = as_raul.get("/api/v1/transactions/page", params={"month": "2026-08", "limit": 3}).json()
        assert r["days"] == [
            {"date": "2026-08-08", "total": eur("-2.00")},
            {"date": "2026-08-07", "total": eur("-3.00")},
        ]


class TestPrivacy:
    def test_the_partner_personal_account_is_in_no_total(self, as_raul, as_elena, mixed) -> None:
        # Lo de la cuenta personal de Raúl no entra en ningún total de Elena.
        hers = page(as_elena)
        assert hers["count"] == 5
        assert hers["outflow"] == eur("-350.00")
        assert [d["date"] for d in hers["days"]] == ["2031-03-04", "2031-03-03", "2031-03-02"]
        assert hers["days"][0]["total"] == eur("-300.00")
        assert page(as_elena, kind="transfer")["total"] == eur("-300.00")

    def test_the_partner_personal_account_is_never_in_pages_or_totals(
        self, as_raul, as_elena, seed
    ) -> None:
        mine = as_raul.get("/api/v1/transactions/page", params={"q": "Peluquería"}).json()
        assert (mine["count"], mine["items"]) == (0, [])
        hers = as_elena.get("/api/v1/transactions/page", params={"q": "Peluquería"}).json()
        assert hers["count"] == 1
        assert hers["total"] == eur("-42.00")

    def test_a_cursor_does_not_open_other_accounts(self, as_raul, as_elena, many) -> None:
        cursor = as_elena.get("/api/v1/transactions/page", params={"limit": 1}).json()[
            "next_cursor"
        ]
        r = as_raul.get("/api/v1/transactions/page", params={"cursor": cursor, "limit": 200}).json()
        assert all("Peluquer" not in t["description"] for t in r["items"])

    def test_the_partner_personal_account_cannot_be_asked_for(self, as_raul, seed) -> None:
        r = as_raul.get(
            "/api/v1/transactions/page", params={"account_id": str(seed.elena_personal.id)}
        )
        assert r.status_code == 404

    def test_other_households_are_invisible(self, as_ana, as_raul, many) -> None:
        r = as_ana.get("/api/v1/transactions/page", params={"limit": 200}).json()
        assert r["count"] == 1  # solo su «Mercadona vecinos»
        assert all("Compra" not in t["description"] for t in r["items"])
        assert (
            as_ana.get("/api/v1/transactions/page", params={"account_id": str(uuid4())}).status_code
            == 404
        )

    def test_anonymous_gets_401(self, client) -> None:
        assert client.get("/api/v1/transactions/page").status_code == 401
