"""harden the platform audit log and support sessions

Until now these two tables had no row-level security, and the application's database role could update or delete
rows in them. An audit log has to be append-only, and one company must never be able to read another's support
history even if some future bug let a query run unfiltered. This migration (PostgreSQL only):

  * turns on (and forces) row-level security on both tables;
  * lets a company read ONLY the support sessions aimed at itself (the "who looked at our data" card);
  * lets the platform console (app.platform = 'on') read and write both tables;
  * lets a support session look itself up, and log its own requests, through one narrow GUC
    (app.support_session = that session's id) and nothing else;
  * gives the audit log NO update or delete policy, and revokes UPDATE, DELETE and TRUNCATE from the app role.

Revision ID: 0024
Revises: 0023
"""

from alembic import op

revision = "0024"
down_revision = "0023"
branch_labels = None
depends_on = None

CURRENT_ORG = "nullif(current_setting('app.current_org', true), '')::uuid"
SUPPORT_SESSION = "nullif(current_setting('app.support_session', true), '')::uuid"
PLATFORM_ON = "current_setting('app.platform', true) = 'on'"


def upgrade() -> None:
    if op.get_bind().dialect.name != "postgresql":
        return
    for t in ("support_sessions", "platform_audit_log"):
        op.execute(f"ALTER TABLE {t} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {t} FORCE ROW LEVEL SECURITY")

    # support_sessions
    op.execute(f"CREATE POLICY company_read ON support_sessions FOR SELECT USING (organization_id = {CURRENT_ORG})")
    op.execute(f"CREATE POLICY platform_all ON support_sessions FOR ALL USING ({PLATFORM_ON}) WITH CHECK ({PLATFORM_ON})")
    op.execute(f"CREATE POLICY session_lookup ON support_sessions FOR SELECT USING (id = {SUPPORT_SESSION})")

    # platform_audit_log: read and insert only. No UPDATE or DELETE policy exists, so those touch zero rows.
    op.execute(f"CREATE POLICY platform_read ON platform_audit_log FOR SELECT USING ({PLATFORM_ON})")
    op.execute(f"CREATE POLICY platform_insert ON platform_audit_log FOR INSERT WITH CHECK ({PLATFORM_ON})")
    op.execute(
        f"CREATE POLICY session_log ON platform_audit_log FOR INSERT "
        f"WITH CHECK (session_id = {SUPPORT_SESSION} AND action = 'support.request')"
    )

    op.execute(
        """
        DO $$
        BEGIN
          IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nexora_app') THEN
            REVOKE UPDATE, DELETE, TRUNCATE ON platform_audit_log FROM nexora_app;
          END IF;
        END $$;
        """
    )


def downgrade() -> None:
    if op.get_bind().dialect.name != "postgresql":
        return
    for pol, t in (
        ("company_read", "support_sessions"),
        ("platform_all", "support_sessions"),
        ("session_lookup", "support_sessions"),
        ("platform_read", "platform_audit_log"),
        ("platform_insert", "platform_audit_log"),
        ("session_log", "platform_audit_log"),
    ):
        op.execute(f"DROP POLICY IF EXISTS {pol} ON {t}")
    for t in ("support_sessions", "platform_audit_log"):
        op.execute(f"ALTER TABLE {t} NO FORCE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {t} DISABLE ROW LEVEL SECURITY")
    op.execute(
        """
        DO $$
        BEGIN
          IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nexora_app') THEN
            GRANT UPDATE, DELETE, TRUNCATE ON platform_audit_log TO nexora_app;
          END IF;
        END $$;
        """
    )