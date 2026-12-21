#!/usr/bin/env python3
"""Merge docs/webui-pages/*.json into src/renderer/src/assets/webui-config-pages.json.

Run from the repository root: python3 scripts/merge-webui-pages.py
This is a maintainer script, not part of the application build. It validates
every scope against the bundled PAN-OS schema and applies the decisions that
were made after the raw WebUI menu mapping (see docs/webui-pages/README.md).
"""
import glob
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TREE_PATH = os.path.join(ROOT, 'src/renderer/src/assets/webui-config-tree.json')
SCHEMA_PATH = os.path.join(ROOT, 'src/renderer/src/assets/panos-schema.json')
SCOPE_LABELS_PATH = os.path.join(ROOT, 'docs/webui-pages/scope-labels-zh.json')
OUT_PATH = os.path.join(ROOT, 'src/renderer/src/assets/webui-config-pages.json')

# Raw mappings kept the existing polished page for any route that looked
# similar. These pages had field-level gaps, so the final build converts them
# to schema-generated dedicated pages. Four object pages remain "existing".
FORCE_CONFIG = {
    'policies/security-rulebase',
    'policies/nat-rulebase',
    'objects/applications',
    'objects/services',
    'objects/tags',
    'objects/dynamic-block-lists',
    'network/zones',
    'network/virtual-routers',
}
ROUTES = {
    'dashboard', 'acc', 'policies', 'nat', 'addresses', 'addressGroups',
    'services', 'serviceGroups', 'tags', 'applications', 'applicationGroups',
    'externalLists', 'zones', 'ethernetInterfaces', 'loopbackInterfaces',
    'tunnelInterfaces', 'virtualRouters', 'staticRoutes', 'deviceSettings',
    'logs', 'commit', 'activity', 'api', 'apiTools', 'ssh', 'settings',
}

tree = json.load(open(TREE_PATH))
schema = json.load(open(SCHEMA_PATH))
scope_zh = json.load(open(SCOPE_LABELS_PATH))
leaves = {}


def walk(nodes, path, pathzh):
    for node in nodes:
        p = path + [node['title']]
        pz = pathzh + [node['titleZh']]
        if not node['children']:
            leaves[node['id']] = {
                'title': node['title'], 'titleZh': node['titleZh'],
                'path': ' > '.join(p), 'pathZh': ' > '.join(pz),
            }
        else:
            walk(node['children'], p, pz)


walk(tree, [], [])
issues = []
allpages = {}
for filename in sorted(glob.glob(os.path.join(ROOT, 'docs/webui-pages/*.json'))):
    try:
        data = json.load(open(filename))
    except Exception as error:
        issues.append(f'bad json {filename}: {error}')
        continue
    for page in data.get('pages', []):
        pid = page.get('id')
        if not pid:
            issues.append(f'{filename}: page missing id')
            continue
        if pid in allpages:
            issues.append(f'duplicate page id {pid} in {filename}')
        allpages[pid] = page
for missing in sorted(set(leaves) - set(allpages)):
    issues.append(f'MISSING page {missing}')
for extra in sorted(set(allpages) - set(leaves)):
    issues.append(f'EXTRA page {extra}')


def resolve_schema(path):
    current = schema
    for token in path.split('.'):
        if not isinstance(current, dict) or token not in current:
            return None
        current = current[token]
    return current if isinstance(current, dict) else None


def steps_ok(path):
    toks = [t for t in path.split('.') if t]
    if len(toks) >= 2 and toks[0] == 'devices' and toks[1] == 'entry':
        index = 2
    elif toks and toks[0] in ('shared', 'mgt-config'):
        index = 1
    else:
        return False, f'root must be devices.entry/shared/mgt-config: {path}'
    for j in range(index, len(toks)):
        if toks[j] == 'entry':
            if not (toks[j - 1] == 'vsys' and j == index + 1):
                return False, f'nested entry not addressable: {path}'
    return True, ''


out = []
missing_label = set()
existing = []
configs = []
excluded = []
order = []


def order_walk(nodes):
    for node in nodes:
        if not node['children']:
            order.append(node['id'])
        else:
            order_walk(node['children'])


order_walk(tree)
for pid in order:
    page = allpages.get(pid)
    if not page:
        continue
    info = leaves[pid]
    handling = 'config' if pid in FORCE_CONFIG else page.get('handling')
    entry = {
        'id': pid, 'title': info['title'], 'titleZh': info['titleZh'],
        'path': info['path'], 'pathZh': info['pathZh'], 'handling': handling,
    }
    if handling not in ('existing', 'config', 'exclude'):
        issues.append(f'{pid}: invalid handling {handling}')
    if handling == 'existing':
        route = page.get('route')
        if route not in ROUTES:
            issues.append(f'{pid}: invalid existing route {route}')
        elif route:
            entry['route'] = route
        existing.append(pid)
    elif handling == 'config':
        configs.append(pid)
    else:
        excluded.append(pid)
        if page.get('reason'):
            entry['reason'] = page['reason'].strip()
        else:
            issues.append(f'{pid}: exclude without reason')
    scopes = page.get('scopes') or []
    if handling == 'config' and not scopes:
        issues.append(f'{pid}: config page has no scopes')
    if handling == 'exclude' and scopes:
        issues.append(f'{pid}: excluded page has scopes')
    if scopes:
        grouped = []
        by_schema = {}
        for scope in scopes:
            label = scope.get('label', '').strip()
            sp = scope.get('schema', '').strip()
            if not label or not sp:
                issues.append(f'{pid}: scope missing label/schema {scope}')
                continue
            # Rule pages show their rules directly; Log Settings show match-list entries.
            if sp.startswith('devices.entry.vsys.entry.rulebase.') and not sp.endswith('.rules'):
                sp += '.rules'
            if pid == 'device/log-settings' and sp.startswith('shared.log-settings.') and not sp.endswith('.match-list'):
                sp += '.match-list'
            node = resolve_schema(sp)
            if node is None:
                issues.append(f'{pid}: schema not found: {sp}')
                continue
            attr = node.get('@attr', {}) if isinstance(node, dict) else {}
            if attr.get('hidden') == 'yes' or attr.get('internal') == 'yes':
                issues.append(f'{pid}: schema hidden/internal: {sp}')
            ok, message = steps_ok(sp)
            if not ok:
                issues.append(f'{pid}: {message}')
            if not (isinstance(node, dict) and attr.get('node-type') in ('sequence', 'array', 'element', 'choice', 'union', 'attr-req')):
                issues.append(f'{pid}: unexpected scope type {sp}')
            labzh = scope_zh.get(label)
            if labzh is None:
                missing_label.add(label)
                labzh = label
            if sp in by_schema:
                group = by_schema[sp]
                if label not in group['labels']:
                    group['labels'].append(label)
                    group['labelsZh'].append(labzh)
            else:
                group = {'schema': sp, 'labels': [label], 'labelsZh': [labzh]}
                by_schema[sp] = group
                grouped.append(group)
        outsc = []
        for group in grouped:
            outsc.append({
                'label': ' / '.join(group['labels']),
                'labelZh': ' / '.join(group['labelsZh']),
                'schema': group['schema'],
            })
        if outsc:
            entry['scopes'] = outsc
    if page.get('notes'):
        entry['notes'] = page['notes'].strip()
    out.append(entry)

print('tree leaves', len(leaves), 'raw pages', len(allpages), 'output', len(out))
print('existing', len(existing), 'config', len(configs), 'exclude', len(excluded))
print('missing scope label zh', len(missing_label), sorted(missing_label))
print('ISSUES', len(issues))
for issue in issues[:100]:
    print(issue)
if issues:
    sys.exit(1)
asset = {'schemaVersion': '11.1.4', 'pages': out}
with open(OUT_PATH, 'w') as handle:
    handle.write(json.dumps(asset, ensure_ascii=False, indent=1))
print('WROTE', OUT_PATH, len(json.dumps(asset, ensure_ascii=False)))
