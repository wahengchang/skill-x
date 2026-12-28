#!/usr/bin/env python3
"""唯讀資產掃描。結果是啟發式線索，不代表完整引用圖或語意驗證。"""
import argparse
import collections
import json
import os
import re
import sys
from pathlib import Path
from urllib.parse import unquote, urlsplit

SKIP = {'.git', 'node_modules', 'dist', 'build', '.venv', 'venv', '__pycache__', 'vendor', '.next', 'target', 'coverage', '.turbo', '.cache'}
TEXT = {'.md', '.mdx', '.toml', '.yaml', '.yml', '.txt'}
EXT = re.compile(r'\.(?:mdx?|toml|ya?ml|json|txt|py|js|jsx|ts|tsx|sh|css|html|sql|go|rs|java|vue|astro|xml|ini|cfg|env|lock|png|svg|pdf|csv)$', re.I)
LINK = re.compile(r'!?\[[^\]\n]*\]\(\s*(?:<([^>\n]+)>|([^\s)]+))(?:\s+[^)]*)?\)')
INLINE = re.compile(r'`([^`\n]+)`')
# 明確檔案副檔名、相對路徑或結尾斜線；避免將 origin/main、API 名稱當作檔案。
TOKEN = re.compile(r'(?<![\w:/@])(?:\.{1,2}/|/)?[\w.\-]+(?:/[\w.\-]+)*/?(?::\d+(?:-\d+)?)?(?:#[\w.\-]+)?', re.UNICODE)
OWN = Path(__file__).resolve().parent.parent


def inside(path, root):
    try:
        path.relative_to(root)
        return True
    except ValueError:
        return False


def walk(root, include_self):
    for parent, dirs, names in os.walk(root, followlinks=False):
        p = Path(parent)
        dirs[:] = sorted(d for d in dirs if d not in SKIP and not (p / d).is_symlink()
                         and (include_self or (p / d).resolve() != OWN))
        if not include_self and inside(p.resolve(), OWN):
            continue
        for name in sorted(names):
            f = p / name
            if not f.is_symlink() and f.is_file():
                yield f


def read(path):
    try:
        return path.read_text(encoding='utf-8')
    except (OSError, UnicodeError) as exc:
        print(f'略過無法讀取的資產：{path}: {exc}', file=sys.stderr)
        return None


def inventory(root, include_self):
    paths = list(walk(root, include_self))
    # 使用實際 SKILL.md 發現任意位置的 Skill，不限特定 runtime。
    skill_roots = {p.parent for p in paths if p.name == 'SKILL.md'}
    records = {}
    for p in paths:
        rel = p.relative_to(root)
        parts = rel.parts
        sroot = next((d for d in p.parents if d in skill_roots), None)
        if p.name in {'AGENTS.md', 'AGENTS.override.md', 'CLAUDE.md', 'GEMINI.md'}:
            kind = 'instructions'
        elif sroot and p.suffix.lower() in TEXT:
            kind = 'skill'
        elif (p.suffix == '.toml' and any(parts[i:i+2] == ('.codex', 'agents') for i in range(len(parts)-1))):
            kind = 'agent'
        elif p.name == 'config.toml' and '.codex' in parts:
            text = read(p)
            if text is None or not re.search(r'^\s*\[\[?agents(?:[.\]])', text, re.M):
                continue
            kind = 'agent-config'
        elif p.suffix.lower() in {'.md', '.mdx'}:
            kind = 'doc'
        else:
            continue
        text = read(p)
        if text is not None:
            records[p] = {'type': kind, 'text': text, 'skill_root': sroot}
    return records


def normalize(raw, link=False):
    raw = raw.strip().strip('"\'').rstrip('，。；、,;')
    if not raw or raw.startswith(('#', '~', '$', '//')) or any(c in raw for c in '<>{}*$'):
        return None
    try:
        url = urlsplit(raw)
    except ValueError:
        return None
    if url.scheme or url.netloc:
        return None
    path = unquote(url.path)
    path = re.sub(r':\d+(?:-\d+)?$', '', path)
    if not path or path in ('.', '..', '/'):
        return None
    if not link and not (EXT.search(path) or path.startswith(('./', '../')) or path.endswith('/')
                         or Path(path).name in {'Makefile', 'Dockerfile', 'README', 'LICENSE', '.gitignore'}):
        return None
    return path


def candidates(p, text):
    fence = None
    for n, line in enumerate(text.splitlines(), 1):
        if p.suffix != '.toml':
            m = re.match(r'^\s*(`{3,}|~{3,})', line)
            if m:
                marker = m.group(1)
                if fence is None:
                    fence = marker
                elif marker[0] == fence[0] and len(marker) >= len(fence):
                    fence = None
                continue
            if fence:
                continue
        seen = set()
        for m in LINK.finditer(line):
            raw = m.group(1) or m.group(2)
            tok = normalize(raw, True)
            if tok:
                seen.add(tok)
                yield n, raw, tok, 'link'
        # TOML 的多行指令也按行處理；Markdown 僅分析 inline code。
        chunks = [line] if p.suffix == '.toml' else [m.group(1) for m in INLINE.finditer(line)]
        for chunk in chunks:
            # 排除 URL 與帶佔位符的整個詞，避免抽出其中的殘缺子路徑。
            for word in re.split(r'\s+', chunk):
                if '://' in word or any(c in word for c in '<>{}*$'):
                    continue
                for m in TOKEN.finditer(word):
                    raw = m.group()
                    tok = normalize(raw)
                    if tok and tok not in seen:
                        seen.add(tok)
                        yield n, raw, tok, 'candidate'


def resolve(root, src, token, kind, sroot):
    if token.startswith('/'):
        # Markdown 絕對 URL path 的網站根目錄不一定是 repo 根；只作不確定候選。
        bases = [root]
        token = token.lstrip('/')
        absolute = True
    else:
        absolute = False
        bases = [src.parent] if kind == 'link' else [root, src.parent] + ([sroot] if sroot else [])
    hits = []
    for base in bases:
        try:
            p = (base / token).resolve()
            if inside(p, root) and p.exists() and p not in hits:
                hits.append(p)
        except (OSError, RuntimeError):
            continue
    if len(hits) == 1:
        return hits[0], 'resolved', []
    if hits:
        return None, 'ambiguous', [p.relative_to(root).as_posix() for p in hits]
    return None, 'missing' if kind == 'link' and not absolute else 'uncertain', []


def graph(root, records):
    edges = []
    forward = collections.defaultdict(set)
    for p, rec in sorted(records.items()):
        for line, raw, tok, kind in candidates(p, rec['text']):
            dest, status, alternatives = resolve(root, p, tok, kind, rec['skill_root'])
            edge = {'source': p.relative_to(root).as_posix(), 'line': line, 'raw': raw, 'kind': kind,
                    'status': status, 'target': dest.relative_to(root).as_posix() if dest else None}
            if alternatives:
                edge['alternatives'] = alternatives
            if dest:
                edge['target_type'] = 'directory' if dest.is_dir() else 'file'
                # 目錄引用不代表所有子文件都會載入。
                # 產生的目錄列出所有檔案，不能算成真正的入口引用。
                if dest in records and dest.is_file() and not rec['text'].startswith(INDEX_NOTE):
                    forward[p].add(dest)
            edges.append(edge)
    roots = [p for p, r in records.items() if r['type'] != 'doc']
    visited = set(roots)
    queue = collections.deque(roots)
    while queue:
        for target in forward[queue.popleft()]:
            if target not in visited:
                visited.add(target)
                queue.append(target)
    return edges, visited


INDEX_NAME = 'INDEX.md'
INDEX_NOTE = '<!-- 由 zero-x scan.py catalog 產生，請勿手改 -->'


def summary(path):
    """一行用途：Markdown 取第一個標題，其他取檔頭註解或 docstring；取不到就留空。"""
    if path.suffix.lower() not in TEXT | {'.py', '.sh'}:
        return ''
    text = read(path) or ''
    if path.suffix.lower() in {'.md', '.mdx'}:
        body = re.sub(r'\A---\n.*?\n---\n', '', text, flags=re.S)
        m = re.search(r'^#\s+(.+?)\s*#*$', body, re.M)
        return m.group(1) if m else ''
    for line in text.splitlines()[:5]:
        if line.startswith('#!') or not line.strip():
            continue
        m = re.match(r'\s*(?:#+|"""|\'\'\')\s*(.+?)(?:"""|\'\'\')?\s*$', line)
        return m.group(1) if m else ''
    return ''


def catalog(entry):
    scope = entry.parent
    index = scope / INDEX_NAME
    include_self = inside(scope, OWN)
    records = inventory(scope, include_self)
    records.pop(index, None)
    edges, _ = graph(scope, records)
    children = collections.defaultdict(list)
    for e in edges:
        if e.get('target_type') == 'file' and e['target'] not in children[e['source']]:
            children[e['source']].append(e['target'])
    first = entry.relative_to(scope).as_posix()
    # 廣度優先決定深度；多處引用時列在最淺的上層，同深度則優先列在同名目錄的上層。
    depth_of, parents, queue = {first: 0}, collections.defaultdict(list), collections.deque([first])
    while queue:
        node = queue.popleft()
        for child in children[node]:
            if child == INDEX_NAME:
                continue
            if child not in depth_of:
                depth_of[child] = depth_of[node] + 1
                queue.append(child)
            if depth_of[child] == depth_of[node] + 1:
                parents[child].append(node)
    tree = collections.defaultdict(list)
    for child, options in parents.items():
        folder = Path(child).parent
        tree[next((o for o in options if Path(o).with_suffix('') == folder), options[0])].append(child)
    placed = set(depth_of) | {INDEX_NAME}

    def item(rel, depth):
        note = summary(scope / rel)
        return '  ' * depth + f'- [{rel}](<{rel}>)' + (f'：{note}' if note else '')

    lines = [INDEX_NOTE, '', '# 檔案目錄', '', '縮排表示從屬關係。找不到路、重構或檢查時才讀；規則以各檔案為準。', '']
    stack = [(first, 0)]
    while stack:
        rel, depth = stack.pop()
        lines.append(item(rel, depth))
        stack.extend((c, depth + 1) for c in reversed(tree[rel]))
    loose = [f.relative_to(scope).as_posix() for f in walk(scope, include_self)]
    loose = [rel for rel in loose if rel not in placed]
    if loose:
        lines += ['', '## 未由入口指向', ''] + [item(rel, 0) for rel in loose]
    return index, '\n'.join(lines) + '\n'


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('command', choices=['inventory', 'references', 'check-paths', 'impact', 'catalog'])
    parser.add_argument('--root', default='.', help='目標 repo 根目錄')
    parser.add_argument('--keyword', action='append', default=[], help='impact：可重複指定舊名稱或其他關鍵字（字面比對）')
    parser.add_argument('--json', action='store_true', help='輸出 JSON')
    parser.add_argument('--include-self', action='store_true', help='包含掃描器所屬 Skill')
    parser.add_argument('--entry', help='catalog：入口檔案，例如 SKILL.md 或 docs/README.md')
    parser.add_argument('--check', action='store_true', help='catalog：比對入口旁的 INDEX.md，不一致時回傳 1')
    args = parser.parse_args(argv)
    if args.command == 'catalog':
        entry = Path(args.entry).expanduser().resolve() if args.entry else None
        if entry is None or not entry.is_file():
            parser.error('catalog 需要 --entry 指向現有入口檔案')
        index, text = catalog(entry)
        if not args.check:
            print(text, end='')
            return 0
        fresh = index.is_file() and read(index) == text
        print('目錄是最新的。' if fresh else f'目錄不存在或已過期：{index}')
        return int(not fresh)
    root = Path(args.root).expanduser().resolve()
    if not root.is_dir():
        parser.error('--root 必須是現有目錄')
    if args.command == 'impact' and not any(k.strip() for k in args.keyword):
        parser.error('impact 需要至少一個非空 --keyword')
    records = inventory(root, args.include_self)
    if args.command == 'impact':
        data = []
        for p, rec in sorted(records.items()):
            for n, line in enumerate(rec['text'].splitlines(), 1):
                hits = [k for k in args.keyword if k.strip() and k in line]
                if hits:
                    data.append({'source': p.relative_to(root).as_posix(), 'line': n, 'keywords': hits})
    else:
        edges, visited = graph(root, records)
        if args.command == 'inventory':
            data = [{'path': p.relative_to(root).as_posix(), 'type': r['type'], 'lines': len(r['text'].splitlines()),
                     'referenced_from_agent_assets': p in visited if r['type'] == 'doc' else None}
                    for p, r in sorted(records.items())]
        elif args.command == 'references':
            data = edges
        else:
            data = [e for e in edges if e['status'] != 'resolved']
    if args.json:
        print(json.dumps(data, ensure_ascii=False, indent=2))
    else:
        for item in data:
            if args.command == 'inventory':
                suffix = ' [有可辨識的 Agent 資產引用]' if item['referenced_from_agent_assets'] else ''
                print(f"{item['type']:14} {item['lines']:5}  {item['path']}{suffix}")
            elif args.command == 'impact':
                print(f"{item['source']}:{item['line']}  {', '.join(item['keywords'])}")
            else:
                print(f"{item['source']}:{item['line']}  {item['status']:10}  {item['raw']} → {item['target'] or ', '.join(item.get('alternatives', [])) or '?'}")
        if not data:
            print('未找到符合條件的結果（不代表完整驗證）。')
    return int(args.command == 'check-paths' and any(e['status'] == 'missing' for e in data))


if __name__ == '__main__':
    sys.exit(main())
