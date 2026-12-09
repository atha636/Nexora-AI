"""The workflow templates gallery: a curated, hand-reviewed set of ready-made automations.

Templates are static (no database table) so they can't be edited or deleted by mistake, they need no
migration, and every org sees the same vetted set. Picking one just pre-fills a normal workflow, built
through the same validated schema as one made by hand: a template can't create anything a person
couldn't also build themselves in the workflow editor, and it still respects the human-in-the-loop rule:
any template that drafts an email also ends with an approval step, so nothing is ever sent by itself.

Conditions only use fields with organization-independent values (priority, status, days since contact,
whether there's an email) so every template behaves the same in every organization. City and source
differ per business, so templates don't filter on them.
"""

from app.schemas.workflow import WorkflowCreate

TEMPLATES: list[dict] = [
    {
        "id": "welcome-new-lead",
        "category": "New leads",
        "name": "Welcome a new lead",
        "summary": "As soon as a lead comes in, draft a friendly introduction and ask a manager to approve it.",
        "definition": {
            "name": "Welcome new leads",
            "description": "Drafts a friendly introduction for every new lead and waits for approval before anything is sent.",
            "trigger_type": "lead_created",
            "conditions": [],
            "actions": [
                {"type": "draft_email", "tone": "friendly", "purpose": "introduction"},
                {"type": "request_approval"},
            ],
        },
    },
    {
        "id": "high-priority-follow-up",
        "category": "New leads",
        "name": "Follow up on high-priority leads",
        "summary": "When a high-priority lead is created, draft a prompt follow-up for a manager to approve.",
        "definition": {
            "name": "High-priority lead follow-up",
            "description": "Drafts an urgent-toned follow-up for every new high-priority lead.",
            "trigger_type": "lead_created",
            "conditions": [{"field": "priority", "op": "eq", "value": "high"}],
            "actions": [
                {"type": "draft_email", "tone": "urgent", "purpose": "follow_up"},
                {"type": "request_approval"},
            ],
        },
    },
    {
        "id": "re-engage-cold-leads",
        "category": "Nurture",
        "name": "Re-engage leads gone quiet",
        "summary": "Run this on a lead you haven't contacted in a week or more to draft a re-engagement email.",
        "definition": {
            "name": "Re-engage a cold lead",
            "description": "For a lead that hasn't been contacted in a week or more, drafts a friendly check-in.",
            "trigger_type": "manual",
            "conditions": [{"field": "days_since_contact", "op": "gte", "value": 7}],
            "actions": [
                {"type": "draft_email", "tone": "casual", "purpose": "re_engage"},
                {"type": "request_approval"},
            ],
        },
    },
    {
        "id": "qualified-meeting-request",
        "category": "Nurture",
        "name": "Ask qualified leads for a meeting",
        "summary": "For a lead marked qualified, draft a professional meeting request.",
        "definition": {
            "name": "Meeting request for qualified leads",
            "description": "Drafts a meeting request for a qualified lead and waits for approval.",
            "trigger_type": "manual",
            "conditions": [{"field": "status", "op": "eq", "value": "qualified"}],
            "actions": [
                {"type": "draft_email", "tone": "professional", "purpose": "meeting_request"},
                {"type": "request_approval"},
            ],
        },
    },
    {
        "id": "send-proposal-follow-up",
        "category": "Nurture",
        "name": "Follow up after a proposal",
        "summary": "Draft a polite nudge for a qualified lead who hasn't replied in a few days.",
        "definition": {
            "name": "Proposal follow-up",
            "description": "For a qualified lead gone quiet for three days or more, drafts a follow-up on the proposal.",
            "trigger_type": "manual",
            "conditions": [
                {"field": "status", "op": "eq", "value": "qualified"},
                {"field": "days_since_contact", "op": "gte", "value": 3},
            ],
            "actions": [
                {"type": "draft_email", "tone": "professional", "purpose": "proposal_follow_up"},
                {"type": "request_approval"},
            ],
        },
    },
    {
        "id": "thank-won-deal",
        "category": "Closing",
        "name": "Thank a customer who said yes",
        "summary": "When a deal is marked won, draft a thank-you note for approval.",
        "definition": {
            "name": "Thank-you for a won deal",
            "description": "Drafts a thank-you email whenever a lead is marked won.",
            "trigger_type": "manual",
            "conditions": [{"field": "status", "op": "eq", "value": "won"}],
            "actions": [
                {"type": "draft_email", "tone": "friendly", "purpose": "thank_you"},
                {"type": "request_approval"},
            ],
        },
    },
    {
        "id": "missing-email-flag",
        "category": "Housekeeping",
        "name": "Flag leads with no email",
        "summary": "Automatically mark a new lead with no email address as lower priority, no approval needed.",
        "definition": {
            "name": "Lower priority for leads with no email",
            "description": "A lead can't get an emailed follow-up without an address, so this quietly lowers its priority instead of leaving it stuck as high.",
            "trigger_type": "lead_created",
            "conditions": [{"field": "has_email", "op": "eq", "value": False}],
            "actions": [{"type": "update_lead", "priority": "low"}],
        },
    },
    {
        "id": "stale-lead-demotion",
        "category": "Housekeeping",
        "name": "Demote stale new leads",
        "summary": "A new lead nobody has contacted in a month is quietly lowered in priority. No email, no approval.",
        "definition": {
            "name": "Demote stale new leads",
            "description": "Lowers the priority of a lead that has sat as 'new' for 30 days or more, so attention goes to leads still worth chasing.",
            "trigger_type": "manual",
            "conditions": [
                {"field": "status", "op": "eq", "value": "new"},
                {"field": "days_since_contact", "op": "gte", "value": 30},
            ],
            "actions": [{"type": "update_lead", "priority": "low"}],
        },
    },
]

_BY_ID = {t["id"]: t for t in TEMPLATES}


def get_template(template_id: str) -> dict | None:
    return _BY_ID.get(template_id)


def _validate_all() -> None:
    """Runs at import time: a template that doesn't pass the same validation a hand-built workflow
    would is a bug in this file, not something that should ever reach an organization."""
    seen_ids: set[str] = set()
    for t in TEMPLATES:
        if t["id"] in seen_ids:
            raise AssertionError(f"duplicate template id: {t['id']}")
        seen_ids.add(t["id"])
        WorkflowCreate.model_validate(t["definition"])


_validate_all()