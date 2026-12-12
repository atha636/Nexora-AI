"""What people may do, as a list of named permissions.

Built-in roles (owner, admin, manager, employee) have fixed permission sets that match what the old rank checks
allowed, so nothing changes for existing teams. A company can also make CUSTOM roles: a name plus a chosen set of
permissions. Every check in the API asks "does this person hold permission X?", never "what is their role?".

Fail-closed by design: a permission that isn't in the catalogue is never granted, and anyone whose role can't be
resolved holds nothing.

Everyone signed in can already view the company's data (leads, dashboard, documents, ...). Permissions are the
extra things: deleting, importing, exporting, deciding approvals, managing people.
"""

from dataclasses import dataclass


@dataclass(frozen=True)
class Permission:
    key: str
    label: str
    description: str
    group: str
    sensitive: bool = False  # only the owner may hand these to a custom role


CATALOG: tuple[Permission, ...] = (
    Permission("leads.delete", "Delete leads", "Delete leads one by one or in bulk.", "Leads"),
    Permission("leads.import", "Import leads", "Upload CSV or Excel files of leads.", "Leads"),
    Permission("teams.manage", "Manage teams", "Create teams, choose who is in them and set auto-assignment rules (needs full lead access).", "Leads"),
    Permission("forms.manage", "Manage lead forms", "Create, change and delete public lead-capture forms.", "Leads"),
    Permission("reports.export", "Export data", "Download leads and sales as CSV files.", "Leads"),
    Permission("goals.manage", "Manage sales goals", "Set, change and delete monthly sales goals.", "Sales"),
    Permission("documents.manage", "Manage documents", "Upload, re-index and delete knowledge documents.", "Knowledge"),
    Permission("workflows.run", "Run workflows", "Start, retry and cancel workflow runs.", "Automation"),
    Permission("workflows.manage", "Build workflows", "Create, edit and delete workflows and use templates.", "Automation"),
    Permission("approvals.decide", "Decide approvals", "Approve or reject requests such as emails waiting to be sent.", "Approvals"),
    Permission("team.view_work", "See teammates' work", "See other people's email drafts, notes, tasks, approvals and AI runs.", "Team"),
    Permission("observability.view", "View AI monitoring", "See AI run history, errors, costs and answer quality.", "Insights"),
    Permission("audit.export", "Export the audit log", "Download who did what and when.", "Security", sensitive=True),
    Permission("team.manage", "Manage people", "Invite, change and remove teammates.", "Administration", sensitive=True),
    Permission("roles.manage", "Manage roles", "Create custom roles and change their permissions.", "Administration", sensitive=True),
    Permission("settings.manage", "Company settings", "Change the company name, logo and colour.", "Administration", sensitive=True),
)

ALL: frozenset[str] = frozenset(p.key for p in CATALOG)
SENSITIVE: frozenset[str] = frozenset(p.key for p in CATALOG if p.sensitive)

BUILTIN_ROLES = ("owner", "admin", "manager", "employee")

_MANAGER = frozenset(
    {
        "leads.delete",
        "leads.import",
        "teams.manage",
        "forms.manage",
        "reports.export",
        "goals.manage",
        "documents.manage",
        "workflows.run",
        "approvals.decide",
        "team.view_work",
        "observability.view",
    }
)

DEFAULTS: dict[str, frozenset[str]] = {
    "employee": frozenset(),
    "manager": _MANAGER,
    "admin": ALL,
    "owner": ALL,
}

ROLE_LABELS = {"owner": "Owner", "admin": "Admin", "manager": "Manager", "employee": "Employee"}
ROLE_SUMMARY = {
    "owner": "Everything, including the company itself. One per company.",
    "admin": "Everything except changing the owner.",
    "manager": "Runs the team's day-to-day work and decides approvals.",
    "employee": "Works with leads, documents and the AI assistant.",
}


def clean(keys) -> frozenset[str]:
    """Only permissions that exist; unknown names are dropped (fail-closed)."""
    return frozenset(k for k in keys if k in ALL)


def builtin(role: str) -> frozenset[str]:
    return DEFAULTS.get(role, frozenset())