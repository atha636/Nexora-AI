"""Auto-assignment: "Delhi leads go to the Delhi team".

Rules are checked top to bottom and the first active match wins. A rule can only file the lead under a team
("team") or also hand it to the team member with the fewest open leads ("balanced"). Rules never overwrite a lead
that already has a team or an owner, so a person's own choice is always respected.
"""

import uuid
from collections import defaultdict

from sqlalchemy import case, func, select
from sqlalchemy.orm import Session

from app.db.models import AssignmentRule, Lead, OrganizationMember, TeamMember


def _norm(value: str | None) -> str:
    return (value or "").strip().lower()


def rule_matches(rule: AssignmentRule, lead: Lead) -> bool:
    if rule.city and _norm(rule.city) != _norm(lead.city):
        return False
    if rule.source and _norm(rule.source) not in _norm(lead.source):  # "Web form" matches "Web form: Pricing"
        return False
    if rule.priority and rule.priority != lead.priority:
        return False
    return True


class Assigner:
    """Loads the rules once, so importing 500 leads costs two queries, not 500."""

    def __init__(self, db: Session, organization_id: uuid.UUID):
        self.db = db
        self.org = organization_id
        self.rules = list(
            db.scalars(
                select(AssignmentRule)
                .where(AssignmentRule.organization_id == organization_id, AssignmentRule.is_active.is_(True))
                .order_by(AssignmentRule.position, AssignmentRule.created_at)
            )
        )
        self._members: dict[uuid.UUID, list[uuid.UUID]] = {}
        self._load: dict[uuid.UUID, int] = defaultdict(int)  # open leads per person
        self._last: dict[uuid.UUID, int] = {}  # who was given a lead longest ago has the lowest number
        self._tick = 0
        self._loaded_load = False

    def _team_members(self, team_id: uuid.UUID) -> list[uuid.UUID]:
        if team_id not in self._members:
            self._members[team_id] = sorted(
                self.db.scalars(
                    select(TeamMember.profile_id)
                    .join(
                        OrganizationMember,
                        (OrganizationMember.profile_id == TeamMember.profile_id)
                        & (OrganizationMember.organization_id == TeamMember.organization_id),
                    )
                    .where(TeamMember.team_id == team_id, TeamMember.organization_id == self.org)
                ),
                key=str,
            )
        return self._members[team_id]

    def _open_leads(self) -> None:
        if self._loaded_load:
            return
        open_now = case((Lead.status.notin_(("won", "lost")), 1), else_=0)
        rows = self.db.execute(
            select(Lead.assigned_to, func.sum(open_now), func.max(Lead.created_at))
            .where(Lead.organization_id == self.org, Lead.assigned_to.is_not(None))
            .group_by(Lead.assigned_to)
        ).all()
        # Ties on workload go to whoever was handed a lead longest ago, so people really do take turns.
        for rank, (pid, n, _last) in enumerate(sorted(rows, key=lambda r: (r[2] is not None, r[2]))):
            self._load[pid] = int(n or 0)
            self._last[pid] = rank
        self._tick = len(rows)
        self._loaded_load = True

    def match(self, lead: Lead) -> AssignmentRule | None:
        return next((r for r in self.rules if rule_matches(r, lead)), None)

    def assign(self, lead: Lead) -> AssignmentRule | None:
        """File the lead under a team (and maybe a person) if a rule matches. Returns the rule, or None."""
        if lead.team_id is not None or lead.assigned_to is not None:
            return None
        rule = self.match(lead)
        if rule is None:
            return None
        lead.team_id = rule.team_id
        if rule.mode == "balanced":
            members = self._team_members(rule.team_id)
            if members:
                self._open_leads()
                person = min(members, key=lambda m: (self._load[m], self._last.get(m, -1), str(m)))
                lead.assigned_to = person
                self._tick += 1
                self._last[person] = self._tick
                if lead.status not in ("won", "lost"):
                    self._load[person] += 1
        return rule


def finish_new_lead(db: Session, ctx, lead: Lead, assigner: Assigner) -> None:
    """Run the rules, then make sure someone with a limited view can still see the lead they just created."""
    assigner.assign(lead)
    if lead.assigned_to is None and ctx.lead_scope != "all":
        lead.assigned_to = ctx.user.id