"""Load order: the order a model's entities must load in, parents first, worked out from the links without AI
(design/workflows/silver-model.md, "Load order"). Entities whose parents have all loaded share a number, so they can
load at the same time. It writes a draft like every change; a person can also edit the order by hand. A link from an
entity to itself is ignored. Entities that link to each other in a loop load as one group, sharing a number after
the group's parents, and are named (Nov 30: each used to get a number of its own, and so did every entity below
them, which numbered a big model one by one). A locked entity keeps its order.
"""

from psycopg.rows import dict_row

from core import change_sets
from core.access import CHANGE, require
from core.models import GOLD, SILVER, Ledger
from core.problems import NotFound


def work_out(ledger):
    """({entity key: order from 1}, entities in a loop): every active entity after all its parents, sharing its number
    with every entity that can load at the same time; the entities of a loop share one."""
    m = ledger.model.m
    active = {k: e for k, e in ledger.entities.items() if e["is_active"]}
    parents = {k: {ledger.model.key(a["link_to"], "parent_") for a in e["attributes"].values()
                   if a["is_active"] and a["link_to"] and a["link_to"].get("is_active", True)} & active.keys() - {k}
               for k, e in active.items()}
    above = {k: _above(k, parents) for k in active}  # every entity k needs loaded first, directly or not
    group = {k: {j for j in above[k] if k in above[j]} | {k} for k in active}  # k's loop, or k alone
    needs = {k: set().union(*(parents[j] for j in group[k])) - group[k] for k in active}
    order, placed, step = {}, set(), 0
    while len(placed) < len(active):
        ready = [k for k in active if k not in placed and needs[k] <= placed]
        step += 1
        order.update({k: step for k in ready})
        placed |= set(ready)
    loop = sorted(k for k in active if len(group[k]) > 1)
    return order, [f"{active[k][f'{m}_entity_schema_name']}.{active[k][f'{m}_entity_name']}" for k in loop]


def _above(key, parents):
    """The entities `key` links up to, directly or through others."""
    seen, todo = set(), list(parents[key])
    while todo:
        k = todo.pop()
        if k not in seen:
            seen.add(k)
            todo += parents[k]
    return seen


def make_draft(conn, principal_id, project_id, model_name, via_mcp=False):
    """A draft with the worked-out load order of the Silver (`operational`) or Gold (`dimensional`) model. Returns
    (change set id or None when nothing changes, entities in a loop)."""
    model = SILVER if model_name == "operational" else GOLD
    m = model.m
    with conn.cursor(row_factory=dict_row) as cur:
        cur.execute("SELECT tenant_id FROM project.project WHERE project_id = %s AND is_active", (project_id,))
        project = cur.fetchone()
        if project is None:
            raise NotFound("ACCESS-001", "Project not found.")
        require(conn, principal_id, project["tenant_id"], CHANGE, project_id=project_id, via_mcp=via_mcp)
        ledger = Ledger(cur, project_id, model)
    order, loop = work_out(ledger)
    records = [{f"{m}_entity_schema_name": e[f"{m}_entity_schema_name"], f"{m}_entity_name": e[f"{m}_entity_name"],
                f"{m}_entity_dependency_order": order[k]}
               for k, e in sorted(ledger.entities.items())
               if k in order and not e["is_locked"] and e.get(f"{m}_entity_dependency_order") != order[k]]
    if not records:
        return None, loop
    title = f"{'Silver' if model is SILVER else 'Gold'} load order"
    return change_sets.make_draft(conn, principal_id, project_id, {f"{m}_entity": records}, title, via_mcp=via_mcp), loop
