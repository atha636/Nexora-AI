"""Fills {{placeholders}} from a lead. One pass only: whatever a lead's data contains (even text that looks like
{{my_name}}) is inserted as plain text and never expanded again."""

from app.db.models import Lead
from app.schemas.template import PLACEHOLDER_RE

FALLBACKS = {"company": "your company", "city": "your city"}


def values_for(lead: Lead, *, my_name: str, org_name: str) -> tuple[dict[str, str], list[str]]:
    first = (lead.name or "").strip().split(" ")[0] if lead.name else ""
    values = {
        "first_name": first or "there",
        "lead_name": lead.name or "there",
        "company": (lead.company or "").strip(),
        "city": (lead.city or "").strip(),
        "my_name": my_name,
        "org_name": org_name,
    }
    missing = [k for k in FALLBACKS if not values[k]]
    for k in missing:
        values[k] = FALLBACKS[k]
    return values, missing


def render(text: str, values: dict[str, str]) -> tuple[str, set[str]]:
    used: set[str] = set()

    def sub(m):
        used.add(m.group(1))
        return values.get(m.group(1), m.group(0))

    return PLACEHOLDER_RE.sub(sub, text), used