"""Tells Postgres which organization the current request belongs to, so Row Level Security (RLS) can
enforce tenant isolation in the database itself, as a second wall behind our own org_id filters.

How it works: every transaction on a bound session starts with
    SELECT set_config('app.current_org', '<org uuid>', true)      -- true = this transaction only
and the RLS policies (migration 0007) compare each row's organization_id with that setting.
A session that never called bind_tenant sees NO tenant rows when connected as the restricted app role.

The organization id comes from the membership row in the database (AuthContext), never from the client.
"""

import uuid

from sqlalchemy import event, text
from sqlalchemy.orm import Session

_KEY = "tenant_org_id"


def bind_tenant(db: Session, organization_id: uuid.UUID) -> None:
    db.info[_KEY] = str(organization_id)
    if db.get_bind().dialect.name == "postgresql" and db.in_transaction():
        _apply(db, db.info[_KEY])  # the transaction that looked up the membership is already open


def _apply(db: Session, org: str) -> None:
    db.execute(text("SELECT set_config('app.current_org', :org, true)"), {"org": org})


@event.listens_for(Session, "after_begin")
def _set_tenant_on_begin(session: Session, transaction, connection) -> None:
    if connection.dialect.name != "postgresql":
        return
    org = session.info.get(_KEY)
    if org:
        connection.execute(text("SELECT set_config('app.current_org', :org, true)"), {"org": org})
    if session.info.get(_PLATFORM):
        connection.execute(text("SELECT set_config('app.platform', 'on', true)"))
    if session.info.get(READ_ONLY):
        connection.execute(text("SET TRANSACTION READ ONLY"))  # the database itself refuses writes (belt and braces)


_PLATFORM = "platform_console"
READ_ONLY = "read_only_session"


def bind_platform(db: Session) -> None:
    """For the platform console only: lets this session COUNT rows across companies (SELECT-only RLS policies
    `platform_read`). Transaction-local, set by one dependency (get_platform_admin) after checking the caller."""
    db.info[_PLATFORM] = True
    if db.get_bind().dialect.name == "postgresql" and db.in_transaction():
        db.execute(text("SELECT set_config('app.platform', 'on', true)"))


class ReadOnlySession(Exception):
    pass


def make_read_only(db: Session) -> None:
    """A support session must not change anything. Enforced three ways: the HTTP method (in deps), this session
    (any insert/update/delete or flush is refused, on any database) and, on Postgres, a READ ONLY transaction."""
    db.info[READ_ONLY] = True
    if db.get_bind().dialect.name == "postgresql" and db.in_transaction():
        db.execute(text("SET TRANSACTION READ ONLY"))


@event.listens_for(Session, "before_flush")
def _refuse_flush_when_read_only(session: Session, flush_context, instances) -> None:
    if session.info.get(READ_ONLY) and (session.new or session.dirty or session.deleted):
        raise ReadOnlySession("This is a read-only support view")


@event.listens_for(Session, "do_orm_execute")
def _refuse_writes_when_read_only(state) -> None:
    if state.session.info.get(READ_ONLY) and (state.is_insert or state.is_update or state.is_delete):
        raise ReadOnlySession("This is a read-only support view")


def bind_public_slug(db: Session, slug: str) -> None:
    """Lets an anonymous visitor read exactly one active public form (RLS policy `public_lookup`).
    Transaction-local: once the form is found we switch to bind_tenant with ITS organization."""
    if db.get_bind().dialect.name == "postgresql":
        db.execute(text("SELECT set_config('app.public_slug', :slug, true)"), {"slug": slug})

def bind_invite_hash(db: Session, token_hash: str) -> None:
    """Lets someone holding an invite link read exactly that one invitation (RLS policy `public_lookup`).
    Transaction-local: once found, switch to bind_tenant with the invitation's organization."""
    if db.get_bind().dialect.name == "postgresql":
        db.execute(text("SELECT set_config('app.invite_hash', :h, true)"), {"h": token_hash})