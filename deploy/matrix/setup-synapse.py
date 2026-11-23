import json
import os
import re
import subprocess
import sys
from pathlib import Path


def write_config(path, data):
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    os.chown(temporary, 991, 991)
    temporary.replace(path)


def main():
    os.umask(0o077)
    root = Path("/data")
    root.mkdir(exist_ok=True)
    os.chown(root, 991, 991)
    server = os.environ["DSH_COMMUNITY_MATRIX_SERVER"]
    namespace = os.environ["DSH_COMMUNITY_MATRIX_NAMESPACE"]
    previous_server = root / "server-name"
    if previous_server.exists() and previous_server.read_text() != server:
        raise ValueError("the Synapse server_name must remain stable for existing data")
    previous_server.write_text(server)
    domain = re.escape(server)

    registration = root / "commons-as.yaml"
    write_config(registration, {
        "id": namespace + "-commons",
        "url": "http://node:8080",
        "as_token": os.environ["DSH_COMMUNITY_MATRIX_AS_TOKEN"],
        "hs_token": os.environ["DSH_COMMUNITY_MATRIX_HS_TOKEN"],
        "sender_localpart": namespace + "_bot",
        "rate_limited": False,
        "namespaces": {
            "users": [{"exclusive": True, "regex": rf"^@{namespace}_(?:bot|[uc]_[0-9a-f]{{32}}):{domain}$"}],
            "aliases": [{"exclusive": True, "regex": rf"^#{namespace}_r_[0-9a-f]{{32}}:{domain}$"}],
            "rooms": [],
        },
    })

    config = root / "homeserver.yaml"
    write_config(root / "logs.yaml", {
        "version": 1,
        "formatters": {"brief": {"format": "%(asctime)s %(levelname)s %(name)s %(message)s"}},
        "handlers": {"console": {"class": "logging.StreamHandler", "formatter": "brief"}},
        "root": {"level": "WARNING", "handlers": ["console"]},
        "disable_existing_loggers": False,
    })
    write_config(config, {
        "server_name": server,
        "pid_file": str(root / "homeserver.pid"),
        "signing_key_path": str(root / "signing.key"),
        "media_store_path": str(root / "media"),
        "log_config": str(root / "logs.yaml"),
        "report_stats": False,
        "enable_registration": False,
        "trusted_key_servers": [],
        "suppress_key_server_warning": True,
        "macaroon_secret_key": os.environ["COMMONS_SYNAPSE_MACAROON_SECRET"],
        "form_secret": os.environ["COMMONS_SYNAPSE_FORM_SECRET"],
        "app_service_config_files": [str(registration)],
        "listeners": [{"port": 8008, "type": "http", "tls": False, "bind_addresses": ["0.0.0.0"],
                       "resources": [{"names": ["client"], "compress": False}]}],
        "database": {"name": "psycopg2", "args": {
            "user": "synapse", "password": os.environ["COMMONS_SYNAPSE_DB_PASSWORD"],
            "database": "synapse", "host": "postgres", "cp_min": 2, "cp_max": 8,
        }},
    })
    command = ["gosu", "991:991", sys.executable, "-m", "synapse.app.homeserver", "-c", str(config)]
    subprocess.run([*command, "--generate-keys"], check=True)
    os.execvp(command[0], command)


if __name__ == "__main__":
    main()
