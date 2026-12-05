"""Tests for changing prompts in core/prompts.py (Nov 29, Maaz): a Developer or Tenant Admin copies a prompt into the
tenant and saves versions of it; only a Tenant Admin makes it the tenant's default. Global prompts are the starter
prompts, loaded into the test database. People from the `demo` fixture: Asha (Viewer), Ben (Developer) and Cara
(Tenant Admin) in Contoso.
"""

import pytest
from psycopg.rows import dict_row

from core import prompts
from core.problems import NotFound, Refused

STEP, MODE = "object_enrichment", "one_shot"


def global_default(demo):
    return demo.conn.execute("""SELECT prompt_id FROM application.prompt WHERE tenant_id IS NULL AND is_default
                                   AND project_workflow = %s AND workflow_execution_mode = %s""", (STEP, MODE)).fetchone()[0]


def refused(rule_id, call, kind=Refused):
    with pytest.raises(kind) as info:
        call()
    assert info.value.rule_id == rule_id


@pytest.fixture
def copied(demo):
    demo.lock(demo.contoso, demo.ben)
    return prompts.copy_prompt(demo.conn, demo.ben, demo.contoso, global_default(demo), "Contoso enrichment")


def test_a_copy_is_the_tenants_own_at_version_1_with_the_latest_text_and_not_a_default(demo, copied):
    source = prompts.get_prompt(demo.conn, demo.ben, demo.contoso, global_default(demo))
    copy = prompts.get_prompt(demo.conn, demo.ben, demo.contoso, copied)
    assert (copy["project_workflow"], copy["workflow_execution_mode"], copy["is_default"]) == (STEP, MODE, False)
    assert [v["prompt_version_number"] for v in copy["versions"]] == [1]
    assert copy["versions"][0]["instruction_prompt"] == source["versions"][0]["instruction_prompt"]


def test_copying_needs_the_lock_and_a_developer(demo):
    refused("ACCESS-003", lambda: prompts.copy_prompt(demo.conn, demo.ben, demo.contoso, global_default(demo), "Mine"))
    refused("ACCESS-002", lambda: prompts.copy_prompt(demo.conn, demo.asha, demo.contoso, global_default(demo), "Mine"))


def test_saving_adds_the_next_version_and_keeps_the_one_before(demo, copied):
    v1 = prompts.get_prompt(demo.conn, demo.ben, demo.contoso, copied)["versions"][0]
    assert prompts.save_version(demo.conn, demo.ben, demo.contoso, copied, "Be brief.", v1["instruction_prompt"]) == 2
    versions = prompts.get_prompt(demo.conn, demo.ben, demo.contoso, copied)["versions"]
    assert [(v["prompt_version_number"], v["system_prompt"]) for v in versions] == [(2, "Be brief."), (1, v1["system_prompt"])]
    demo.conn.execute("""UPDATE application.prompt_version SET created_time = created_time - interval '1 day'
                          WHERE prompt_id = %s AND prompt_version_number = 1""", (copied,))  # saved a day before
    listed = next(p for p in prompts.list_prompts(demo.conn, demo.ben, demo.contoso) if p["prompt_id"] == copied)
    assert (listed["latest_version"], listed["updated_time"]) == (2, versions[0]["created_time"])


def test_a_prompt_says_who_saved_each_version_and_which_notes_its_step_reads(demo, copied):
    copy = prompts.get_prompt(demo.conn, demo.ben, demo.contoso, copied)
    starter = prompts.get_prompt(demo.conn, demo.ben, demo.contoso, global_default(demo))
    ben = demo.conn.execute("SELECT principal_display_name FROM security.principal WHERE principal_id = %s", (demo.ben,)).fetchone()[0]
    assert copy["versions"][0]["created_by_name"] == ben
    assert starter["versions"][-1]["created_by_name"] is None  # the install's starter version
    assert copy["note_types"] == ("source_information", "enrichment_requirement")


def test_prompt_001_an_unknown_placeholder_is_refused_and_nothing_is_saved(demo, copied):
    refused("PROMPT-001", lambda: prompts.save_version(demo.conn, demo.ben, demo.contoso, copied, "S", "{{ no_such_input }}"))
    assert len(prompts.get_prompt(demo.conn, demo.ben, demo.contoso, copied)["versions"]) == 1


def test_prompt_002_only_a_super_admin_changes_a_global_prompt(demo, copied):
    v1 = prompts.get_prompt(demo.conn, demo.ben, demo.contoso, global_default(demo))["versions"][0]
    refused("PROMPT-002", lambda: prompts.save_version(demo.conn, demo.ben, demo.contoso, global_default(demo), "S",
                                                         v1["instruction_prompt"]))
    refused("PROMPT-002", lambda: prompts.set_default(demo.conn, demo.cara, demo.contoso, global_default(demo), True))
    demo.conn.execute("DELETE FROM security.tenant_lock WHERE tenant_id = %s", (demo.contoso,))  # Ben's lock ends
    demo.lock(demo.contoso, demo.sam)
    number = prompts.save_version(demo.conn, demo.sam, demo.contoso, global_default(demo), "Be brief.", v1["instruction_prompt"])
    assert number == v1["prompt_version_number"] + 1


def test_a_super_admin_moves_the_global_default_and_the_old_one_stops_being_it(demo):
    other = demo.conn.execute("""INSERT INTO application.prompt (project_workflow, workflow_execution_mode, prompt_name)
                                 VALUES (%s, %s, 'Enrichment, short') RETURNING prompt_id""", (STEP, MODE)).fetchone()[0]
    old = global_default(demo)
    prompts.set_default(demo.conn, demo.sam, demo.contoso, other, True)
    assert global_default(demo) == other and old != other
    unknown = demo.conn.execute("SELECT max(prompt_id) + 1 FROM application.prompt").fetchone()[0]
    refused("ACCESS-001", lambda: prompts.set_default(demo.conn, demo.sam, demo.contoso, unknown, True), NotFound)


def test_only_a_tenant_admin_sets_the_default_and_runs_then_use_it_until_it_is_taken_back(demo, copied):
    def used():  # which of the two the list says Contoso's Runs use
        rows = prompts.list_prompts(demo.conn, demo.ben, demo.contoso)
        return {p["prompt_id"]: p["is_used"] for p in rows if p["prompt_id"] in (copied, global_default(demo))}

    refused("ACCESS-002", lambda: prompts.set_default(demo.conn, demo.ben, demo.contoso, copied, True))
    prompts.set_default(demo.conn, demo.cara, demo.contoso, copied, True)
    tenant_v1 = prompts.get_prompt(demo.conn, demo.ben, demo.contoso, copied)["versions"][0]["prompt_version_id"]
    with demo.conn.cursor(row_factory=dict_row) as cur:
        assert prompts.default_version(cur, demo.contoso, STEP, MODE)["prompt_version_id"] == tenant_v1
        assert used() == {copied: True, global_default(demo): False}
        prompts.set_default(demo.conn, demo.cara, demo.contoso, copied, False)
        assert prompts.default_version(cur, demo.contoso, STEP, MODE)["prompt_version_id"] != tenant_v1
        assert used() == {copied: False, global_default(demo): True}


def test_a_new_default_replaces_the_tenants_old_one(demo, copied):
    second = prompts.copy_prompt(demo.conn, demo.ben, demo.contoso, global_default(demo), "Contoso enrichment 2")
    prompts.set_default(demo.conn, demo.cara, demo.contoso, copied, True)
    prompts.set_default(demo.conn, demo.cara, demo.contoso, second, True)
    defaults = demo.conn.execute("SELECT prompt_id FROM application.prompt WHERE tenant_id = %s AND is_default",
                                 (demo.contoso,)).fetchall()
    assert defaults == [(second,)]
