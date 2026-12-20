"""A calendar file (.ics) for one meeting, so it can go into Google, Outlook or Apple Calendar.

Text values are escaped and line breaks are stripped, so a title or agenda can never add extra calendar
fields. Times are written in UTC."""

from datetime import datetime, timedelta, timezone


def _esc(text: str | None) -> str:
    t = (text or "").replace("\r", " ").replace("\n", " ")
    return t.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,")


def _fold(line: str) -> list[str]:
    """Calendar lines are limited to 75 bytes; longer ones continue on the next line after a space."""
    raw = line.encode("utf-8")
    out, start = [], 0
    while len(raw) - start > 75:
        end = start + 75 - (1 if start else 0)
        while end > start and (raw[end] & 0xC0) == 0x80:  # don't cut a character in half
            end -= 1
        out.append(("" if start == 0 else " ") + raw[start:end].decode("utf-8"))
        start = end
    out.append(("" if start == 0 else " ") + raw[start:].decode("utf-8"))
    return out


def _utc(dt: datetime) -> str:
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc).strftime("%Y%m%dT%H%M%SZ")


def build_ics(*, uid: str, title: str, starts_at: datetime, minutes: int, location: str | None, agenda: str | None, with_name: str | None) -> str:
    description = " ".join(x for x in (f"With {with_name}." if with_name else "", agenda or "") if x)
    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//Nexora AI//Meetings//EN",
        "CALSCALE:GREGORIAN",
        "BEGIN:VEVENT",
        f"UID:{uid}@nexora",
        f"DTSTAMP:{_utc(datetime.now(timezone.utc))}",
        f"DTSTART:{_utc(starts_at)}",
        f"DTEND:{_utc(starts_at + timedelta(minutes=minutes))}",
        f"SUMMARY:{_esc(title)}",
    ]
    if location:
        lines.append(f"LOCATION:{_esc(location)}")
    if description:
        lines.append(f"DESCRIPTION:{_esc(description)}")
    lines += ["END:VEVENT", "END:VCALENDAR"]
    return "\r\n".join(part for line in lines for part in _fold(line)) + "\r\n"