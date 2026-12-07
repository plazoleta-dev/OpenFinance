"""OF-1814: la vista previa dice banco, periodo y cuántas filas entran clasificadas."""

from .test_changes_api import category, patch, tx_id
from .test_imports_api import FIXTURE, NEW_ROW, commit, upload


def counts(p: dict) -> tuple[int, int, int, int]:
    return (p["new_count"], p["categorized_count"], p["uncategorized_count"], p["duplicate_count"])


class TestReview:
    def test_reports_bank_and_period(self, as_raul, seed) -> None:
        p = upload(as_raul, seed.joint.id).json()
        assert p["institution"] == "revolut"
        # Las filas pendientes o revertidas no cuentan: el periodo es el de las que entran.
        assert (p["period_start"], p["period_end"]) == ("2026-10-01", "2026-10-10")

    def test_counts_add_up_to_the_new_rows(self, as_raul, seed) -> None:
        p = upload(as_raul, seed.joint.id).json()
        new, categorized, uncategorized, _ = counts(p)
        assert categorized + uncategorized == new == 10
        # Sin reglas: los gastos (Mercadona, dos cafés, cajero, la devolución de Amazon, que es un
        # gasto en positivo, e Iberdrola) quedan sin categoría y el resto entra con su tipo.
        assert uncategorized == sum(
            1 for r in p["rows"] if r["kind"] == "expense" and r["category_id"] is None
        )
        assert uncategorized == 6
        assert not any(r["rule_applied"] for r in p["rows"])

    def test_a_learned_rule_categorizes_and_marks_the_row(self, as_raul, seed) -> None:
        super_id = category(as_raul, "super")
        patch(as_raul, tx_id(as_raul, "Mercadona"), category_id=super_id)
        p = upload(as_raul, seed.joint.id).json()
        row = next(r for r in p["rows"] if r["description"] == "Mercadona")
        assert (row["category_id"], row["rule_applied"]) == (super_id, True)
        assert [r["description"] for r in p["rows"] if r["rule_applied"]] == ["Mercadona"]
        assert counts(p)[:3] == (10, 5, 5)

    def test_a_duplicate_never_counts_as_categorized(self, as_raul, seed) -> None:
        patch(as_raul, tx_id(as_raul, "Mercadona"), category_id=category(as_raul, "super"))
        assert commit(as_raul, upload(as_raul, seed.joint.id).json()["id"]).status_code == 200
        p = upload(as_raul, seed.joint.id, FIXTURE + NEW_ROW).json()
        # Mercadona sigue llevando la regla, pero ya está importado: no suma en ningún contador.
        mercadona = next(r for r in p["rows"] if r["description"] == "Mercadona")
        assert (mercadona["duplicate"], mercadona["rule_applied"]) == (True, True)
        assert counts(p) == (1, 0, 1, 10)
        assert p["period_end"] == "2026-10-12"

    def test_empty_statement_has_no_period(self, as_raul, seed) -> None:
        header = FIXTURE.split(b"\n", 1)[0] + b"\n"
        p = upload(as_raul, seed.joint.id, header).json()
        assert (p["period_start"], p["period_end"]) == (None, None)
        assert counts(p) == (0, 0, 0, 0)
