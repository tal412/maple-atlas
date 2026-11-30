#!/usr/bin/env python3
"""The game tables Claude reads in Maple Atlas Companion (Ask): plain tab-separated files and a
README, built from this project's own data plus the MapleClassic Wiki's public Cargo tables
(drops, NPC shops, quest rewards; community data, CC BY-NC-SA 4.0, credited in the README).

    python3 scripts/build-kb.py OUT_DIR [--offline]

The wiki tables are fetched politely (one request at a time, a pause between them, a clear
User-Agent) and kept in data/kb-wiki-cache.json for a week; --offline uses that copy only.
Prices are not built here: the app writes prices.tsv itself from the live market snapshot.
"""
import json
import sys
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
WIKI = 'https://mapleclassic.wiki/api.php'
CACHE = ROOT / 'data/kb-wiki-cache.json'
WEEK = 7 * 86400
AGENT = 'MapleAtlas-KB/1.0 (+https://github.com/tal412/maple-atlas)'
TABLES = {
    'monster_drops': 'monster_id,item_id,drop_rate,rate_low,rate_high,min_quantity,max_quantity,quest_flag',
    'shop_items': '_pageName=page,shop_id,item_id,price,currency,purchase_limit',
    'shops': '_pageName=page,name_en,npc,map,town,shop_type,currency',
    'quest_rewards': 'quest_id,item_id,quantity,chance',
}


def cargo(table, fields):
    rows, offset = [], 0
    while offset < 60000:
        q = urllib.parse.urlencode({'action': 'cargoquery', 'tables': table, 'fields': fields, 'limit': 500, 'offset': offset, 'format': 'json'})
        req = urllib.request.Request(WIKI + '?' + q, headers={'User-Agent': AGENT})
        with urllib.request.urlopen(req, timeout=60) as r:
            page = json.load(r).get('cargoquery') or []
        rows += [{k: v for k, v in (p.get('title') or {}).items()} for p in page]
        if len(page) < 500:
            break
        offset += 500
        time.sleep(1.5)
    return rows


def wiki(offline):
    saved = json.loads(CACHE.read_text()) if CACHE.exists() else None
    fresh = saved and time.time() - saved.get('fetched', 0) < WEEK
    if offline or fresh:
        return saved or {'fetched': 0, 'tables': {}}
    try:
        tables = {}
        for name, fields in TABLES.items():
            tables[name] = cargo(name, fields)
            time.sleep(1.5)
        if len(tables['monster_drops']) < 500:
            raise ValueError('too few drop rows')
        data = {'fetched': int(time.time()), 'tables': tables}
        CACHE.write_text(json.dumps(data, separators=(',', ':')) + '\n')
        return data
    except Exception as e:  # keep the last good copy
        print(f'wiki tables not refreshed ({e}); using the saved copy', file=sys.stderr)
        return saved or {'fetched': 0, 'tables': {}}


def cell(v):
    if v is None:
        return ''
    if isinstance(v, float) and v.is_integer():
        v = int(v)
    return ' '.join(str(v).replace('\t', ' ').split())


def write(out, name, header, rows):
    rows = sorted(rows, key=lambda r: [cell(x).lower() for x in r[:2]])
    with open(out / name, 'w', encoding='utf-8') as f:
        f.write('\t'.join(header) + '\n')
        for r in rows:
            f.write('\t'.join(cell(x) for x in r) + '\n')
    return len(rows)


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    if not args:
        sys.exit(__doc__)
    out = Path(args[0])
    out.mkdir(parents=True, exist_ok=True)
    catalog = json.loads((ROOT / 'data/search-catalog.json').read_text())
    world = json.loads((ROOT / 'data/world.json').read_text())
    spawns = json.loads((ROOT / 'data/spawn-points.json').read_text()).get('maps', {})
    ents = catalog['entities']
    by = {t: {e['id']: e for e in ents if e['type'] == t} for t in ('item', 'monster', 'map', 'npc', 'quest', 'recipe', 'skill')}
    mapname = lambda i: by['map'].get(str(i), {}).get('name') or str(i)
    itemname = lambda i: by['item'].get(str(i).lstrip('0') or '0', {}).get('name') or by['item'].get(str(i), {}).get('name') or str(i)
    monname = lambda i: by['monster'].get(str(i), {}).get('name') or str(i)
    counts = {}

    counts['monsters.tsv'] = write(out, 'monsters.tsv', ['monster', 'id', 'level', 'hp', 'exp', 'maps'],
        [[m['name'], m['id'], m.get('level'), m.get('hp'), m.get('exp'), '; '.join(mapname(x) for x in m.get('maps', []))] for m in by['monster'].values()])

    def stats(s):
        return ', '.join(f'{k} {v}' for k, v in (s or {}).items() if k not in ('reqLevel',) and v not in (None, 0, False))
    counts['items.tsv'] = write(out, 'items.tsv', ['item', 'id', 'category', 'type', 'req level', 'job', 'npc sell price', 'stats', 'description'],
        [[i['name'], i['id'], i.get('category'), i.get('subcategory'), (i.get('stats') or {}).get('reqLevel') or i.get('level'), i.get('job'), i.get('sell'),
          stats(i.get('stats')), (i.get('description') or '')[:240]] for i in by['item'].values() if not i.get('cash')])

    def objective(o):
        return f"{o.get('name')} x{o.get('count')}" + (' (kill)' if o.get('type') == 'mob' else '')
    counts['quests.tsv'] = write(out, 'quests.tsv', ['quest', 'id', 'level', 'region', 'start npc', 'start map', 'objectives', 'rewards', 'exp', 'mesos', 'next quest', 'description'],
        [[q['name'], q['id'], q.get('level'), q.get('region'), q.get('npcName'), '; '.join(mapname(x) for x in q.get('maps', [])),
          '; '.join(objective(o) for o in q.get('objectives', [])),
          '; '.join(f"{r.get('name')} x{r.get('count')}" + ('' if r.get('guaranteed', True) else ' (chance)') for r in q.get('rewards', [])),
          q.get('exp'), q.get('mesos'), by['quest'].get(str(q.get('next')), {}).get('name') if q.get('next') else '', (q.get('description') or '')[:300]]
         for q in by['quest'].values()])

    counts['npcs.tsv'] = write(out, 'npcs.tsv', ['npc', 'id', 'maps'],
        [[n['name'], n['id'], '; '.join(mapname(x) for x in n.get('maps', []))] for n in by['npc'].values()])

    wm = {str(m['id']): m for m in world['maps']}
    rows = []
    for m in by['map'].values():
        w = wm.get(str(m['id']), {})
        exits = sorted({mapname(p['to']) for p in w.get('portals', []) if p.get('to')})
        sp = spawns.get(str(m['id']), {})
        mons = [f'{monname(k)} ({len(v)} spawns)' for k, v in sp.items()] or [monname(x) for x in m.get('monsters', [])]
        rows.append([m['name'], m['id'], m.get('street'), m.get('region'), 'yes' if m.get('town') else '', '; '.join(mons),
                     '; '.join(n.get('name') for n in w.get('npcs', [])) or '; '.join(by['npc'].get(str(x), {}).get('name', '') for x in m.get('npcs', [])),
                     '; '.join(exits)])
    counts['maps.tsv'] = write(out, 'maps.tsv', ['map', 'id', 'street', 'region', 'town', 'monsters', 'npcs', 'exits to'], rows)

    counts['recipes.tsv'] = write(out, 'recipes.tsv', ['makes', 'discipline', 'level', 'count', 'mesos', 'ingredients'],
        [[r['name'], r.get('discipline'), r.get('level'), r.get('count'), r.get('mesos'), '; '.join(f"{g['name']} x{g['count']}" for g in r.get('ingredients', []))] for r in by['recipe'].values()])
    counts['skills.tsv'] = write(out, 'skills.tsv', ['skill', 'job', 'max level', 'description'],
        [[s['name'], s.get('job'), s.get('maxLevel'), (s.get('description') or '')[:300]] for s in by['skill'].values()])

    w = wiki('--offline' in sys.argv)
    t = w.get('tables', {})
    def rate(r):
        v = r.get('drop rate')
        try:
            return f'{float(v):g}%'
        except (TypeError, ValueError):
            return ''
    counts['drops.tsv'] = write(out, 'drops.tsv', ['item', 'monster', 'chance', 'amount', 'quest only'],
        [[r.get('item id'), r.get('monster id'), rate(r), (f"{r.get('min quantity')}-{r.get('max quantity')}" if r.get('max quantity') not in (None, '', '1') else ''),
          'yes' if r.get('quest flag') not in (None, '', '0') else ''] for r in t.get('monster_drops', []) if r.get('item id') and r.get('monster id')])
    shops = {s.get('name en') or s.get('page'): s for s in t.get('shops', [])}
    counts['shops.tsv'] = write(out, 'shops.tsv', ['item', 'shop', 'npc', 'map', 'town', 'price', 'currency'],
        [[r.get('item id'), r.get('shop id'), shops.get(r.get('shop id'), {}).get('npc'), shops.get(r.get('shop id'), {}).get('map'), shops.get(r.get('shop id'), {}).get('town'),
          r.get('price'), r.get('currency') or shops.get(r.get('shop id'), {}).get('currency') or 'Mesos'] for r in t.get('shop_items', []) if r.get('item id')])
    counts['quest-rewards.tsv'] = write(out, 'quest-rewards.tsv', ['item', 'quest', 'amount', 'chance'],
        [[r.get('item id'), r.get('quest id'), r.get('quantity'), r.get('chance')] for r in t.get('quest_rewards', []) if r.get('item id')])

    wiki_date = datetime.fromtimestamp(w.get('fetched', 0), timezone.utc).strftime('%Y-%m-%d') if w.get('fetched') else 'not available'
    lines = '\n'.join(f'- {name}: {n} rows' for name, n in counts.items())
    (out / 'README.md').write_text(f"""# MapleStory Classic World tables

Tab-separated, one row per line, the first line names the columns. Search with Grep (case-insensitive) on a name, then read only the rows you need. Several columns hold lists separated by "; ".

{lines}
- prices.tsv: recorded Free Market sales (median, typical low-high, asking median, number of sales, the date), written by the app from the latest market snapshot.

Which file answers what:
- Where does an item drop, how likely: drops.tsv (by item name), then monsters.tsv for the monster's level and maps.
- What a monster drops: drops.tsv (by monster name).
- Which NPC sells an item and for how much: shops.tsv. NPC sell-back price: items.tsv.
- Quest steps, rewards, who starts it, what comes next: quests.tsv; extra reward items: quest-rewards.tsv.
- A map's monsters, NPCs and exits: maps.tsv. Crafting: recipes.tsv. Skills: skills.tsv.

Sources: the Maple Atlas catalog and world data (snapshot {catalog.get('snapshot', '')}); drops, NPC shops and quest rewards from the MapleClassic Wiki's Cargo tables (mapleclassic.wiki, community data, CC BY-NC-SA 4.0), fetched {wiki_date}. Community drop rates can be incomplete.
""")
    print(f'Wrote {out}: ' + ', '.join(f'{k} {v}' for k, v in counts.items()) + f'; wiki {wiki_date}')


if __name__ == '__main__':
    main()
