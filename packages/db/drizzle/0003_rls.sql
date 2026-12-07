-- RLS por organização: segunda barreira além do filtro da API.
-- A sessão define app.organization_id (withOrg) ou app.bypass_rls = 'on' (withSuperadmin).
-- FORCE faz o RLS valer também para o dono das tabelas (o papel do app).
CREATE OR REPLACE FUNCTION nexo_enable_rls(tbl regclass) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', tbl);
  EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY', tbl);
  IF EXISTS (
    SELECT 1 FROM pg_policy WHERE polrelid = tbl AND polname = 'org_isolation'
  ) THEN
    RETURN;
  END IF;
  EXECUTE format(
    'CREATE POLICY org_isolation ON %s
       USING (organization_id = current_setting(''app.organization_id'', true)
              OR current_setting(''app.bypass_rls'', true) = ''on'')
       WITH CHECK (organization_id = current_setting(''app.organization_id'', true)
              OR current_setting(''app.bypass_rls'', true) = ''on'')',
    tbl);
END;
$$;
--> statement-breakpoint
SELECT nexo_enable_rls('contacts');
