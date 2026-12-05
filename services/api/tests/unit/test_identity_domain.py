import time

import pytest

from openfinance.domain.identity import InvalidUserError, normalize_email


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("raul@demo.openfinance", "raul@demo.openfinance"),
        ("  Elena@Example.COM \n", "elena@example.com"),
        ("a.b+c@sub.example.co.uk", "a.b+c@sub.example.co.uk"),
    ],
)
def test_normalize_email_accepts_valid_addresses(raw: str, expected: str) -> None:
    assert normalize_email(raw) == expected


@pytest.mark.parametrize(
    "raw",
    [
        "",
        "sin-arroba",
        "@example.com",
        "a@",
        "a@example",
        "a@.com",
        "a@example.",
        "a@b@c.com",
        "a b@c.com",
    ],
)
def test_normalize_email_rejects_invalid_addresses(raw: str) -> None:
    with pytest.raises(InvalidUserError):
        normalize_email(raw)


def test_normalize_email_is_linear_on_adversarial_input() -> None:
    # Con la regex anterior estas entradas provocaban backtracking polinómico.
    payloads = ["a@" + "." * 50_000 + "@", "a@" + "a." * 25_000 + "@"]
    start = time.perf_counter()
    for payload in payloads:
        with pytest.raises(InvalidUserError):
            normalize_email(payload)
    assert time.perf_counter() - start < 1
