"""Quote arithmetic. Decimal throughout, rounded half-up to paise, so totals always match what is printed."""

from decimal import ROUND_HALF_UP, Decimal

MAX_TOTAL = Decimal("1000000000")  # the same ceiling as a recorded sale


def money(value: Decimal) -> Decimal:
    return value.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def line_amount(quantity: Decimal, unit_price: Decimal) -> Decimal:
    return money(quantity * unit_price)


def totals(items: list[tuple[Decimal, Decimal]], tax_percent: Decimal) -> tuple[Decimal, Decimal, Decimal]:
    """(subtotal, tax, total). Each line is rounded first: the printed lines add up to the printed subtotal."""
    subtotal = sum((line_amount(q, p) for q, p in items), Decimal("0.00"))
    tax = money(subtotal * tax_percent / 100)
    total = subtotal + tax
    if subtotal <= 0:
        raise ValueError("The total must be more than zero.")
    if total > MAX_TOTAL:
        raise ValueError(f"The total can be at most {MAX_TOTAL:,}.")
    return subtotal, tax, total
