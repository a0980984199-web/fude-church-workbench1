#!/usr/bin/env bash
# Run only inside CI with a dedicated local fixture database.
set -euo pipefail
[[ "${PGHOST:-}" == "127.0.0.1" && "${PGDATABASE:-}" == "fude_ci_fixture" && "${PGUSER:-}" == "postgres" ]]
psql -X -v ON_ERROR_STOP=1 <<'SQL'
CREATE ROLE fude_ci_authenticator LOGIN NOINHERIT PASSWORD 'synthetic-http-fixture-only';
GRANT anon TO fude_ci_authenticator;
SQL
docker run -d --rm --name fude-ci-postgrest --network host \
 -e PGRST_DB_URI=postgres://fude_ci_authenticator:synthetic-http-fixture-only@127.0.0.1:5432/fude_ci_fixture \
 -e PGRST_DB_SCHEMAS=public -e PGRST_DB_ANON_ROLE=anon \
 -e PGRST_SERVER_HOST=127.0.0.1 -e PGRST_SERVER_PORT=3080 \
 postgrest/postgrest:v12.2.3 >/dev/null
for i in {1..30}; do
 if curl --silent --fail --max-time 2 -X POST -H 'Content-Type: application/json' \
   -d '{"action":"security_status","payload":{}}' http://127.0.0.1:3080/rpc/fude_name_access \
   | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d=={"version":16,"inviteRequired":True}' 2>/dev/null; then
     echo 'PASS: isolated PostgREST HTTP endpoint ready as anonymous database role.'
     exit 0
 fi
 sleep 1
done
docker logs fude-ci-postgrest
exit 1
