#!/bin/sh
set -eu

psql -X --set ON_ERROR_STOP=1 --set "password=$COMMONS_SYNAPSE_DB_PASSWORD" <<'SQL'
SELECT format('CREATE ROLE synapse LOGIN PASSWORD %L', :'password')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'synapse') \gexec
ALTER ROLE synapse PASSWORD :'password';
SELECT 'CREATE DATABASE synapse OWNER synapse TEMPLATE template0 LC_COLLATE ''C'' LC_CTYPE ''C'''
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'synapse') \gexec
SQL
