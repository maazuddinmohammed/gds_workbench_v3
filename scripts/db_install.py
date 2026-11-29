"""Install GDS Workbench into a database you name, for example the new database on Azure Postgres (docs/deploy.md).

Set the variables below, then run it from the repo:

    uv run scripts/db_install.py                                      # everything, in order
    uv run scripts/db_install.py 02_agent_provider_model.sql prompts  # only these, in the order given

Everything is every install file, every seed file and the starter prompts: the same files and order as
scripts/local_db.py, never the demo data. 00_preflight.sql stops it unless the database is empty, and
99_verify_install.sql checks the result. Then it switches off every AI model but Foundry's OpenAI ones: the others in
the seed are for testing on this computer and cannot be called in a deployment (Nov 29, Maaz). A name is a file in database/install/ or database/seed/, or `prompts` for the
starter prompts in database/seed/prompts/. Seed files and prompts are safe to run again; install files make tables, so
they run once.

It stops at the first file that fails; that file leaves nothing behind. It asks for the password, so the password is
never in a file. Connect as the server's admin: the install makes the schemas and the app logins (90_roles.sql). If a
login is new, set its password afterwards (see 90_roles.sql). Users, reference and other data are loaded by your own
process, not here.
"""

import getpass
import sys

import psycopg

import local_db  # scripts/local_db.py, next to this file: the files and their order

HOST = "<server>.postgres.database.azure.com"
PORT = 5432
DATABASE = "<new database>"
USER = "<admin login>"
SSLMODE = "require"  # Azure Postgres takes encrypted connections only

ONLY_FOUNDRY_MODELS = """
UPDATE reference.agent_model SET is_active = false, updated_time = CURRENT_TIMESTAMP, updated_by = CURRENT_USER
 WHERE agent_provider_id <> (SELECT agent_provider_id FROM reference.agent_provider
                              WHERE agent_provider_code = 'foundry_openai')"""


def run(conn, name):
    """One file by its name, or the starter prompts."""
    if name == "prompts":
        local_db.load_starter_prompts(conn)
        return
    path = local_db.INSTALL_DIR / name
    if not path.exists():
        path = local_db.SEED_DIR / name
    print(f"running {path.relative_to(local_db.ROOT)}")
    conn.execute(path.read_text(encoding="utf-8"))


def main(names):
    password = getpass.getpass(f"Password for {USER} on {HOST}: ")
    with psycopg.connect(host=HOST, port=PORT, dbname=DATABASE, user=USER, password=password, sslmode=SSLMODE,
                         autocommit=True) as conn:
        if names:
            for name in names:
                run(conn, name)
        else:
            local_db.run_files(conn, with_demo=False)
            conn.execute(ONLY_FOUNDRY_MODELS)
    print(f"done: database {DATABASE} on {HOST}")


if __name__ == "__main__":
    main(sys.argv[1:])
