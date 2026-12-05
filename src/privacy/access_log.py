"""Logging of access to customer-level personal data (names, emails, phones).

Every staff tool that reads `customers` or the raw order JSON for a person to see or export must
call log_access(). The log lives in table data_access_log (sql/043), kept 90 days; admins can read it.
Logging failures stop the caller: personal data is not handed out unless the access was recorded.
"""

import getpass
import os


def current_actor() -> str:
    """Who is running this: CURIOUSAPES_ACTOR (e.g. an email) if set, else the OS user."""
    return os.environ.get("CURIOUSAPES_ACTOR") or getpass.getuser()


def log_access(conn, *, action: str, client_id: str | None, obj: str, row_count: int | None,
               detail: str | None = None, actor: str | None = None, actor_kind: str = "staff") -> None:
    cur = conn.cursor()
    cur.execute(
        "SELECT log_data_access(%s, %s, %s, %s, %s, %s, %s);",
        (actor or current_actor(), actor_kind, action, client_id, obj, row_count, detail),
    )
    conn.commit()
    cur.close()


def purge_old_entries(conn, keep_days: int = 90) -> int:
    cur = conn.cursor()
    cur.execute("SELECT purge_data_access_log(%s);", (keep_days,))
    n = cur.fetchone()[0]
    conn.commit()
    cur.close()
    return n
