"""The prompt builder: the one place in core/ that puts a prompt together (design/shared/notes-and-prompt-builder.md).

A prompt version has two texts, sent as they are: the system message is its `system_prompt`, and the user message
its `instruction_prompt` with each `{{ name }}` placeholder replaced by that input, then the person's extra
instructions, if any. The prompt text wraps each input in a tag of its name and explains it (Nov 29, Maaz): nothing
is added that a person cannot read on the Prompts page.

Saving a prompt writes a new version directly, not through a change set: prompts are app settings, not project data.
A Developer or Tenant Admin copies a prompt into the tenant and saves versions of it (`CHANGE`, with the tenant lock);
a Tenant Admin makes one the tenant's default for its step and kind of Run (`MANAGE_TENANT`). A global prompt, for
every tenant, is changed the same way by a Super Admin only (PROMPT-002, Nov 29, Maaz).
"""

import re

import psycopg
from psycopg.rows import dict_row

from core.access import CHANGE, MANAGE_TENANT, READ, require
from core.blocks import NONE
from core.problems import NotFound, Refused

PLACEHOLDER = re.compile(r"\{\{\s*([a-z_]+)\s*\}\}")

# Which Note types each step reads (Nov 28, Maaz). Notes of the agent type never go into a Run.
NOTE_TYPES = {
    "object_enrichment": ("source_information", "enrichment_requirement"),
    "attribute_enrichment": ("source_information", "enrichment_requirement"),
    "analysis": ("source_information", "analysis_requirement"),
    "subject_area": ("source_information", "subject_area_requirement"),
    "operational": ("operational_model_requirement", "kpi_requirement", "source_information"),
    "dimensional": ("dimensional_model_requirement", "kpi_requirement", "reporting_requirement"),
    "operational_mapping": ("mapping_requirement",),
    "dimensional_mapping": ("mapping_requirement",),
    "operational_code": ("code_requirement",),
    "dimensional_code": ("code_requirement",),
    "operational_validation": ("validation_requirement", "mapping_requirement"),
    "dimensional_validation": ("validation_requirement", "mapping_requirement"),
}

def default_version(cur, tenant_id, workflow, mode):
    """The latest version of the tenant's default prompt for the step, or else of the global default."""
    cur.execute(
        """SELECT v.prompt_version_id, p.project_workflow, v.system_prompt, v.instruction_prompt
             FROM application.prompt AS p JOIN application.prompt_version AS v USING (prompt_id)
            WHERE p.project_workflow = %s AND p.workflow_execution_mode = %s AND p.is_default AND p.is_active
              AND (p.tenant_id = %s OR p.tenant_id IS NULL)
            ORDER BY p.tenant_id IS NULL, v.prompt_version_number DESC LIMIT 1""",
        (workflow, mode, tenant_id),
    )
    return cur.fetchone()


def version(cur, prompt_version_id):
    cur.execute(
        """SELECT v.prompt_version_id, p.project_workflow, v.system_prompt, v.instruction_prompt
             FROM application.prompt_version AS v JOIN application.prompt AS p USING (prompt_id)
            WHERE v.prompt_version_id = %s""",
        (prompt_version_id,),
    )
    return cur.fetchone()


def prompt_001(text, inputs):
    """PROMPT-001: each placeholder in a prompt is one of its step's inputs, used once."""
    found = PLACEHOLDER.findall(text)
    for name in found:
        if name not in inputs:
            raise Refused("PROMPT-001", f"{{{{ {name} }}}} is not an input of this step. Its inputs: {', '.join(inputs)}.")
        if found.count(name) > 1:
            raise Refused("PROMPT-001", f"{{{{ {name} }}}} is used more than once.")


def context_records(cur, project_id, workflow, system_codes):
    """The Notes a step reads, grouped by type and group, numbered and kept exactly as written. A group written for
    one system goes in only when the Run involves that system."""
    cur.execute(
        """SELECT t.context_type_code, g.context_group_name, s.system_code, r.context_record_number,
                  r.context_record_text
             FROM project.context_record AS r JOIN project.context_group AS g USING (context_group_id)
             JOIN reference.context_type AS t USING (context_type_id)
             LEFT JOIN core.system AS s ON s.system_id = g.system_id
            WHERE g.project_id = %s AND g.is_active AND r.is_active AND t.context_type_code = ANY(%s)
              AND (s.system_code IS NULL OR s.system_code = ANY(%s))
            ORDER BY t.context_type_code, lower(g.context_group_name), r.context_record_number""",
        (project_id, list(NOTE_TYPES[workflow]), sorted(set(system_codes))),
    )
    groups = {}
    for r in cur.fetchall():
        key = (r["context_type_code"], r["context_group_name"], r["system_code"])
        groups.setdefault(key, []).append(f"{r['context_record_number']}. {r['context_record_text']}")
    if not groups:
        return NONE
    return "\n".join(
        f'<group type="{t}" name="{name}"' + (f' system_code="{system}"' if system else "") + ">\n"
        + "\n".join(lines) + "\n</group>"
        for (t, name, system), lines in groups.items()
    )


def build(prompt, inputs, extra_instructions=None):
    """(system message, user message) for one AI call: the version's two texts as they are, with each `{{ name }}`
    of the instruction replaced by that input, then the person's extra instructions, if any. The prompt itself puts
    each input in a tag of its name and says what it holds, so what a person reads is what the AI gets."""
    user = PLACEHOLDER.sub(lambda m: inputs.get(m.group(1)) or NONE, prompt["instruction_prompt"])
    if extra_instructions:
        user += f"\n\n<extra_instructions>\n{extra_instructions}\n</extra_instructions>"
    return prompt["system_prompt"].strip(), user


def list_prompts(conn, principal_id, tenant_id, via_mcp=False):
    """The prompts a tenant's Runs can use: the global ones and the tenant's own, each with its latest version, when
    it was saved, and whether the tenant's Runs use it: the tenant's default, else the global one (`default_version`)."""
    require(conn, principal_id, tenant_id, READ, via_mcp=via_mcp)
    with conn.cursor(row_factory=dict_row) as cur:
        cur.execute(
            """SELECT p.prompt_id, p.prompt_name, p.project_workflow, p.workflow_execution_mode, p.is_default,
                      p.tenant_id IS NULL AS is_global, max(v.prompt_version_number) AS latest_version,
                      max(v.created_time) AS updated_time,
                      p.is_default AND row_number() OVER (PARTITION BY p.project_workflow, p.workflow_execution_mode,
                                                          p.is_default ORDER BY p.tenant_id IS NULL) = 1 AS is_used
                 FROM application.prompt AS p LEFT JOIN application.prompt_version AS v USING (prompt_id)
                WHERE p.is_active AND (p.tenant_id IS NULL OR p.tenant_id = %s)
                GROUP BY p.prompt_id ORDER BY p.project_workflow, p.prompt_name""",
            (tenant_id,),
        )
        return cur.fetchall()


def get_prompt(conn, principal_id, tenant_id, prompt_id, via_mcp=False):
    """One prompt with every version's texts and who saved it, newest first, and the Note types its step reads."""
    require(conn, principal_id, tenant_id, READ, via_mcp=via_mcp)
    with conn.cursor(row_factory=dict_row) as cur:
        cur.execute("""SELECT prompt_id, prompt_name, project_workflow, workflow_execution_mode, is_default,
                              tenant_id IS NULL AS is_global
                         FROM application.prompt WHERE prompt_id = %s AND (tenant_id IS NULL OR tenant_id = %s)""",
                    (prompt_id, tenant_id))
        prompt = cur.fetchone()
        if prompt is None:
            raise NotFound("ACCESS-001", "Prompt not found.")
        cur.execute("""SELECT v.prompt_version_id, v.prompt_version_number, v.system_prompt, v.instruction_prompt,
                              v.created_time, s.principal_display_name AS created_by_name
                         FROM application.prompt_version AS v
                         LEFT JOIN security.principal AS s ON s.principal_id = v.created_by_principal_id
                        WHERE v.prompt_id = %s ORDER BY v.prompt_version_number DESC""",
                    (prompt_id,))
        prompt["versions"] = cur.fetchall()
    prompt["note_types"] = NOTE_TYPES[prompt["project_workflow"]]
    return prompt


def _changeable_prompt(cur, principal_id, tenant_id, prompt_id):
    """One of the tenant's own prompts, or a global one when a Super Admin changes it (PROMPT-002)."""
    cur.execute("""SELECT prompt_id, prompt_name, project_workflow, workflow_execution_mode, tenant_id
                     FROM application.prompt
                    WHERE prompt_id = %s AND (tenant_id = %s OR tenant_id IS NULL) AND is_active""", (prompt_id, tenant_id))
    prompt = cur.fetchone()
    if prompt is None:
        raise NotFound("ACCESS-001", "Prompt not found.")
    if prompt["tenant_id"] is None:
        prompt_002(cur, principal_id)
    return prompt


def prompt_002(cur, principal_id):
    """PROMPT-002: a global prompt is changed by a Super Admin only."""
    cur.execute("SELECT is_super_admin FROM security.principal WHERE principal_id = %s", (principal_id,))
    if not cur.fetchone()["is_super_admin"]:
        raise Refused("PROMPT-002", "A global prompt is for every tenant: only a Super Admin changes it. Copy it to "
                                    "this tenant to change it here.")


def _check_texts(workflow, system_prompt, instruction_prompt):
    """Both texts are needed, and the instruction's placeholders follow PROMPT-001."""
    from core.runs import steps  # runs builds prompts, so it is imported here, not at the top

    if not (system_prompt or "").strip() or not (instruction_prompt or "").strip():
        raise ValueError("A prompt version needs a system text and an instruction text.")
    prompt_001(instruction_prompt, steps()[workflow].inputs)


def copy_prompt(conn, principal_id, tenant_id, prompt_id, prompt_name, via_mcp=False):
    """A new prompt of the tenant's own, for the same step and kind of Run as `prompt_id` (global or the tenant's),
    starting at version 1 with the text of its latest version. Not a default. Returns the new prompt's id."""
    require(conn, principal_id, tenant_id, CHANGE, via_mcp=via_mcp, outside_catalog=True)
    source = get_prompt(conn, principal_id, tenant_id, prompt_id, via_mcp=via_mcp)
    name = (prompt_name or "").strip()
    if not name:
        raise ValueError("A prompt needs a name.")
    latest = source["versions"][0]
    try:
        with conn.transaction(), conn.cursor(row_factory=dict_row) as cur:
            cur.execute("""INSERT INTO application.prompt (tenant_id, project_workflow, workflow_execution_mode, prompt_name)
                           VALUES (%s, %s, %s, %s) RETURNING prompt_id""",
                        (tenant_id, source["project_workflow"], source["workflow_execution_mode"], name))
            new_id = cur.fetchone()["prompt_id"]
            cur.execute("""INSERT INTO application.prompt_version (prompt_id, prompt_version_number, system_prompt,
                                  instruction_prompt, created_by_principal_id) VALUES (%s, 1, %s, %s, %s)""",
                        (new_id, latest["system_prompt"], latest["instruction_prompt"], principal_id))
    except psycopg.errors.UniqueViolation:
        raise ValueError(f"This tenant already has a prompt called {name}.") from None
    return new_id


def save_version(conn, principal_id, tenant_id, prompt_id, system_prompt, instruction_prompt, via_mcp=False):
    """Save the texts as the next version of one of the tenant's own prompts; the versions before stay as they are.
    Returns the new version's number."""
    require(conn, principal_id, tenant_id, CHANGE, via_mcp=via_mcp, outside_catalog=True)
    with conn.transaction(), conn.cursor(row_factory=dict_row) as cur:
        prompt = _changeable_prompt(cur, principal_id, tenant_id, prompt_id)
        _check_texts(prompt["project_workflow"], system_prompt, instruction_prompt)
        cur.execute("""INSERT INTO application.prompt_version (prompt_id, prompt_version_number, system_prompt,
                              instruction_prompt, created_by_principal_id)
                       SELECT %s, coalesce(max(prompt_version_number), 0) + 1, %s, %s, %s
                         FROM application.prompt_version WHERE prompt_id = %s RETURNING prompt_version_number""",
                    (prompt_id, system_prompt.strip(), instruction_prompt.strip(), principal_id, prompt_id))
        return cur.fetchone()["prompt_version_number"]


def set_default(conn, principal_id, tenant_id, prompt_id, is_default, via_mcp=False):
    """Make one of the tenant's own prompts its default for the step and kind of Run (the one before stops being
    it), or stop it being the default, so the global default is used again. A Super Admin does the same for a
    global prompt among the global ones (PROMPT-002)."""
    require(conn, principal_id, tenant_id, MANAGE_TENANT, via_mcp=via_mcp)
    with conn.transaction(), conn.cursor(row_factory=dict_row) as cur:
        prompt = _changeable_prompt(cur, principal_id, tenant_id, prompt_id)
        if is_default:
            cur.execute("""UPDATE application.prompt SET is_default = FALSE, updated_time = CURRENT_TIMESTAMP,
                                  updated_by = CURRENT_USER
                            WHERE tenant_id IS NOT DISTINCT FROM %s AND project_workflow = %s
                              AND workflow_execution_mode = %s AND is_default""",
                        (prompt["tenant_id"], prompt["project_workflow"], prompt["workflow_execution_mode"]))
        cur.execute("""UPDATE application.prompt SET is_default = %s, updated_time = CURRENT_TIMESTAMP,
                              updated_by = CURRENT_USER WHERE prompt_id = %s""", (is_default, prompt_id))
