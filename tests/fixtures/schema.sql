-- Synthetic minimal schema required by the reviewed v15 migration. NEVER install on a production DB.
CREATE SCHEMA auth;
CREATE SCHEMA fude_private;
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
GRANT USAGE ON SCHEMA fude_private TO anon,authenticated;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
CREATE TABLE auth.users(id uuid PRIMARY KEY,email_confirmed_at timestamptz);
CREATE TABLE fude_private.access(user_id uuid PRIMARY KEY,display_name text NOT NULL,status text NOT NULL,role text NOT NULL);
CREATE TABLE fude_private.workspace(
 id boolean PRIMARY KEY DEFAULT true CHECK(id),data jsonb NOT NULL,version integer NOT NULL,updated_at timestamptz NOT NULL DEFAULT now(),share_key text
);
INSERT INTO auth.users VALUES
 ('00000000-0000-4000-8000-000000000001',now()),
 ('00000000-0000-4000-8000-000000000002',NULL),
 ('00000000-0000-4000-8000-000000000003',now());
INSERT INTO fude_private.access VALUES
 ('00000000-0000-4000-8000-000000000001','Fixture Admin','approved','admin'),
 ('00000000-0000-4000-8000-000000000002','Fixture Unconfirmed','approved','admin'),
 ('00000000-0000-4000-8000-000000000003','Fixture Member','approved','member');
INSERT INTO fude_private.workspace(data,version,share_key)
VALUES ('{"roles":[{"id":"r1","name":"招待","active":true,"count":1},{"id":"r9","name":"證道","active":true,"count":1}],"people":[{"id":"p1","name":"測試甲","active":true,"roles":["r1","r9"],"birthday":"01-01"},{"id":"p2","name":"測試乙","active":true,"roles":["r1"],"birthday":"02-02"},{"id":"p3","name":"測試丙","active":true,"roles":["r9"],"birthday":""},{"id":"p4","name":"測試丁","active":true,"roles":["r1"],"birthday":""}],"weeks":{},"bulletins":{},"tasks":[],"meetings":[],"duties":[],"absences":[],"hasDutyTemplates":true,"groups":["測試小組"],"monthThemes":{},"worshipPlans":{},"calendarEvents":{},"departmentOwners":{}}',1,'fixture-only-link');
