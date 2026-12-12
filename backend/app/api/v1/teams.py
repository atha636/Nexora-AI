"""Teams and auto-assignment rules.

Reading is open to everyone signed in (so people can see who is on which team). Changing needs the teams.manage
permission AND being able to see every lead: someone limited to "their team's leads" must not be able to put
themselves into other teams and widen their own view.
"""

import uuid

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import delete, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.deps import AuthContext, get_auth_context, log_activity, require_permission
from app.db.models import AssignmentRule, Lead, OrganizationMember, Profile, Team, TeamMember
from app.db.session import get_db
from app.schemas.team import (
    ApplyBody,
    ApplyPerRule,
    ApplyResult,
    RuleCreate,
    RuleOrder,
    RuleOut,
    RuleUpdate,
    TeamCreate,
    TeamMemberRef,
    TeamMembersSet,
    TeamOut,
    TeamUpdate,
)
from app.services.assignment import Assigner

router = APIRouter(prefix="/teams", tags=["teams"])
rules_router = APIRouter(prefix="/assignment-rules", tags=["teams"])

MAX_TEAMS = 50
MAX_RULES = 50
APPLY_BATCH = 1000


def team_manager(ctx: AuthContext = Depends(require_permission("teams.manage"))) -> AuthContext:
    if ctx.lead_scope != "all":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "To manage teams you need to be able to see all leads")
    return ctx


# ------------------------------------------------------------------------------------------------ teams
def _get_team(db: Session, ctx: AuthContext, team_id: uuid.UUID) -> Team:
    team = db.scalar(select(Team).where(Team.id == team_id, Team.organization_id == ctx.organization_id))
    if team is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Team not found")
    return team


def _members(db: Session, org: uuid.UUID, team_ids: list[uuid.UUID]) -> dict[uuid.UUID, list[TeamMemberRef]]:
    rows = db.execute(
        select(TeamMember.team_id, Profile.id, Profile.full_name)
        .join(Profile, Profile.id == TeamMember.profile_id)
        .join(
            OrganizationMember,
            (OrganizationMember.profile_id == TeamMember.profile_id) & (OrganizationMember.organization_id == org),
        )
        .where(TeamMember.organization_id == org, TeamMember.team_id.in_(team_ids))
        .order_by(Profile.full_name)
    ).all()
    out: dict[uuid.UUID, list[TeamMemberRef]] = {t: [] for t in team_ids}
    for tid, pid, name in rows:
        out[tid].append(TeamMemberRef(id=pid, full_name=name))
    return out


def _out_many(db: Session, org: uuid.UUID, teams: list[Team]) -> list[TeamOut]:
    ids = [t.id for t in teams]
    members = _members(db, org, ids) if ids else {}
    counts = dict(
        db.execute(
            select(Lead.team_id, func.count()).where(Lead.organization_id == org, Lead.team_id.in_(ids)).group_by(Lead.team_id)
        ).all()
    ) if ids else {}
    return [
        TeamOut(
            id=t.id, name=t.name, description=t.description, members=members.get(t.id, []),
            lead_count=counts.get(t.id, 0), created_at=t.created_at,
        )
        for t in teams
    ]


def _check_people(db: Session, ctx: AuthContext, ids: list[uuid.UUID]) -> list[uuid.UUID]:
    unique = list(dict.fromkeys(ids))
    if not unique:
        return []
    found = set(
        db.scalars(
            select(OrganizationMember.profile_id).where(
                OrganizationMember.organization_id == ctx.organization_id, OrganizationMember.profile_id.in_(unique)
            )
        )
    )
    if found != set(unique):
        raise HTTPException(422, "Everyone on a team must be a member of your company")
    return unique


def _set_members(db: Session, ctx: AuthContext, team: Team, ids: list[uuid.UUID]) -> None:
    db.execute(delete(TeamMember).where(TeamMember.team_id == team.id, TeamMember.organization_id == ctx.organization_id))
    for pid in ids:
        db.add(TeamMember(organization_id=ctx.organization_id, team_id=team.id, profile_id=pid))


@router.get("", response_model=list[TeamOut])
def list_teams(ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)) -> list[TeamOut]:
    teams = list(db.scalars(select(Team).where(Team.organization_id == ctx.organization_id).order_by(Team.name)))
    return _out_many(db, ctx.organization_id, teams)


@router.post("", response_model=TeamOut, status_code=status.HTTP_201_CREATED)
def create_team(body: TeamCreate, ctx: AuthContext = Depends(team_manager), db: Session = Depends(get_db)) -> TeamOut:
    existing = list(db.scalars(select(Team).where(Team.organization_id == ctx.organization_id)))
    if len(existing) >= MAX_TEAMS:
        raise HTTPException(status.HTTP_409_CONFLICT, f"A company can have up to {MAX_TEAMS} teams")
    if any(t.name.lower() == body.name.lower() for t in existing):
        raise HTTPException(status.HTTP_409_CONFLICT, "A team with this name already exists")
    people = _check_people(db, ctx, body.member_ids)
    team = Team(organization_id=ctx.organization_id, name=body.name, description=(body.description or "").strip() or None)
    db.add(team)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "A team with this name already exists") from None
    _set_members(db, ctx, team, people)
    log_activity(db, ctx, entity_type="team", entity_id=team.id, action="team.created", details={"name": team.name, "members": len(people)})
    db.commit()
    return _out_many(db, ctx.organization_id, [team])[0]


@router.patch("/{team_id}", response_model=TeamOut)
def update_team(team_id: uuid.UUID, body: TeamUpdate, ctx: AuthContext = Depends(team_manager), db: Session = Depends(get_db)) -> TeamOut:
    team = _get_team(db, ctx, team_id)
    if body.name is not None and body.name != team.name:
        others = db.scalars(select(Team).where(Team.organization_id == ctx.organization_id, Team.id != team.id))
        if any(t.name.lower() == body.name.lower() for t in others):
            raise HTTPException(status.HTTP_409_CONFLICT, "A team with this name already exists")
        team.name = body.name
    if "description" in body.model_fields_set:
        team.description = (body.description or "").strip() or None
    log_activity(db, ctx, entity_type="team", entity_id=team.id, action="team.updated", details={"name": team.name})
    db.commit()
    return _out_many(db, ctx.organization_id, [team])[0]


@router.put("/{team_id}/members", response_model=TeamOut)
def set_team_members(team_id: uuid.UUID, body: TeamMembersSet, ctx: AuthContext = Depends(team_manager), db: Session = Depends(get_db)) -> TeamOut:
    """Replaces the whole member list. Everyone must belong to your company."""
    team = _get_team(db, ctx, team_id)
    people = _check_people(db, ctx, body.member_ids)
    _set_members(db, ctx, team, people)
    log_activity(db, ctx, entity_type="team", entity_id=team.id, action="team.members_changed", details={"name": team.name, "count": len(people)})
    db.commit()
    return _out_many(db, ctx.organization_id, [team])[0]


@router.delete("/{team_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_team(team_id: uuid.UUID, ctx: AuthContext = Depends(team_manager), db: Session = Depends(get_db)) -> Response:
    """Leads keep their owner but lose the team label; rules that pointed at the team are removed."""
    team = _get_team(db, ctx, team_id)
    db.execute(update(Lead).where(Lead.organization_id == ctx.organization_id, Lead.team_id == team.id).values(team_id=None))
    db.execute(delete(AssignmentRule).where(AssignmentRule.team_id == team.id))
    db.execute(delete(TeamMember).where(TeamMember.team_id == team.id))  # explicit, so SQLite behaves like Postgres
    log_activity(db, ctx, entity_type="team", entity_id=team.id, action="team.deleted", details={"name": team.name})
    db.delete(team)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ------------------------------------------------------------------------------------------------ rules
def _rule_outs(db: Session, org: uuid.UUID) -> list[RuleOut]:
    rows = db.execute(
        select(AssignmentRule, Team.name)
        .join(Team, Team.id == AssignmentRule.team_id)
        .where(AssignmentRule.organization_id == org)
        .order_by(AssignmentRule.position, AssignmentRule.created_at)
    ).all()
    return [
        RuleOut(
            id=r.id, name=r.name, position=r.position, is_active=r.is_active, city=r.city, source=r.source,
            priority=r.priority, team_id=r.team_id, team_name=tname, mode=r.mode,
        )
        for r, tname in rows
    ]


def _get_rule(db: Session, ctx: AuthContext, rule_id: uuid.UUID) -> AssignmentRule:
    rule = db.scalar(select(AssignmentRule).where(AssignmentRule.id == rule_id, AssignmentRule.organization_id == ctx.organization_id))
    if rule is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Rule not found")
    return rule


@rules_router.get("", response_model=list[RuleOut])
def list_rules(ctx: AuthContext = Depends(team_manager), db: Session = Depends(get_db)) -> list[RuleOut]:
    return _rule_outs(db, ctx.organization_id)


@rules_router.post("", response_model=RuleOut, status_code=status.HTTP_201_CREATED)
def create_rule(body: RuleCreate, ctx: AuthContext = Depends(team_manager), db: Session = Depends(get_db)) -> RuleOut:
    _get_team(db, ctx, body.team_id)
    count = db.scalar(select(func.count()).select_from(AssignmentRule).where(AssignmentRule.organization_id == ctx.organization_id)) or 0
    if count >= MAX_RULES:
        raise HTTPException(status.HTTP_409_CONFLICT, f"A company can have up to {MAX_RULES} rules")
    last = db.scalar(select(func.max(AssignmentRule.position)).where(AssignmentRule.organization_id == ctx.organization_id))
    rule = AssignmentRule(
        organization_id=ctx.organization_id, name=body.name, city=body.city, source=body.source, priority=body.priority,
        team_id=body.team_id, mode=body.mode, is_active=body.is_active, position=(last if last is not None else -1) + 1,
    )
    db.add(rule)
    db.flush()
    log_activity(db, ctx, entity_type="assignment_rule", entity_id=rule.id, action="rule.created", details={"name": rule.name})
    db.commit()
    return next(r for r in _rule_outs(db, ctx.organization_id) if r.id == rule.id)


@rules_router.post("/reorder", response_model=list[RuleOut])
def reorder_rules(body: RuleOrder, ctx: AuthContext = Depends(team_manager), db: Session = Depends(get_db)) -> list[RuleOut]:
    """Top of the list is checked first. Send every rule id once."""
    rules = {r.id: r for r in db.scalars(select(AssignmentRule).where(AssignmentRule.organization_id == ctx.organization_id))}
    if len(set(body.ids)) != len(body.ids) or set(body.ids) != set(rules):
        raise HTTPException(422, "Send every rule exactly once")
    for pos, rid in enumerate(body.ids):
        rules[rid].position = pos
    log_activity(db, ctx, entity_type="assignment_rule", action="rule.reordered", details={"count": len(rules)})
    db.commit()
    return _rule_outs(db, ctx.organization_id)


@rules_router.post("/apply", response_model=ApplyResult)
def apply_rules(body: ApplyBody, ctx: AuthContext = Depends(team_manager), db: Session = Depends(get_db)) -> ApplyResult:
    """Runs the rules over leads that have no team and no owner yet. Dry run (the default) only counts."""
    leads = list(
        db.scalars(
            select(Lead)
            .where(Lead.organization_id == ctx.organization_id, Lead.team_id.is_(None), Lead.assigned_to.is_(None))
            .order_by(Lead.created_at)
            .limit(APPLY_BATCH)
        )
    )
    assigner = Assigner(db, ctx.organization_id)
    per_rule: dict[uuid.UUID, int] = {}
    matched = 0
    for lead in leads:
        rule = assigner.match(lead) if body.dry_run else assigner.assign(lead)
        if rule is not None:
            matched += 1
            per_rule[rule.id] = per_rule.get(rule.id, 0) + 1
    if not body.dry_run:
        log_activity(db, ctx, entity_type="assignment_rule", action="rule.applied", details={"count": matched})
        db.commit()
    names = {r.id: r.name for r in assigner.rules}
    return ApplyResult(
        dry_run=body.dry_run, checked=len(leads), matched=matched, unmatched=len(leads) - matched,
        by_rule=[ApplyPerRule(rule_id=rid, name=names[rid], count=n) for rid, n in per_rule.items()],
    )


@rules_router.patch("/{rule_id}", response_model=RuleOut)
def update_rule(rule_id: uuid.UUID, body: RuleUpdate, ctx: AuthContext = Depends(team_manager), db: Session = Depends(get_db)) -> RuleOut:
    rule = _get_rule(db, ctx, rule_id)
    changes = body.model_dump(exclude_unset=True)
    if "team_id" in changes:
        if changes["team_id"] is None:
            raise HTTPException(422, "A rule needs a team")
        _get_team(db, ctx, changes["team_id"])
    for key in ("name", "mode", "is_active"):
        if key in changes and changes[key] is None:
            raise HTTPException(422, f"{key} cannot be empty")
    for key, value in changes.items():
        setattr(rule, key, value)
    log_activity(db, ctx, entity_type="assignment_rule", entity_id=rule.id, action="rule.updated", details={"name": rule.name})
    db.commit()
    return next(r for r in _rule_outs(db, ctx.organization_id) if r.id == rule.id)


@rules_router.delete("/{rule_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_rule(rule_id: uuid.UUID, ctx: AuthContext = Depends(team_manager), db: Session = Depends(get_db)) -> Response:
    rule = _get_rule(db, ctx, rule_id)
    log_activity(db, ctx, entity_type="assignment_rule", entity_id=rule.id, action="rule.deleted", details={"name": rule.name})
    db.delete(rule)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)