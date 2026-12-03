from datetime import date, datetime, timedelta, timezone

PKT_TZ = timezone(timedelta(hours=5))


def pkt_now() -> datetime:
    """Return the current timestamp in Pakistan Standard Time (UTC+5)."""
    return datetime.now(PKT_TZ)


def pkt_today() -> date:
    """Return today's calendar date in Pakistan Standard Time (UTC+5)."""
    return pkt_now().date()


def pkt_day_start_utc(days_ago: int = 0) -> datetime:
    """Return UTC timestamp corresponding to 00:00:00 PKT `days_ago` days back."""
    target_date = pkt_today() - timedelta(days=days_ago)
    pkt_midnight = datetime(target_date.year, target_date.month, target_date.day, tzinfo=PKT_TZ)
    return pkt_midnight.astimezone(timezone.utc)


def to_pkt_date_str(logged_at: str | datetime) -> str:
    """Convert an ISO timestamp string or datetime into a YYYY-MM-DD date in PKT."""
    if isinstance(logged_at, datetime):
        dt = logged_at
    else:
        raw = str(logged_at or "").strip()
        if not raw:
            return ""
        normalized = raw.replace("Z", "+00:00")
        try:
            dt = datetime.fromisoformat(normalized)
        except ValueError:
            return raw[:10]

    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(PKT_TZ).date().isoformat()
