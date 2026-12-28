from pathlib import Path
import re
import subprocess
import unittest


REPO_ROOT = Path(__file__).resolve().parents[1]
SKILLS_DIR = REPO_ROOT / 'skills'
README_PATH = REPO_ROOT / 'README.md'
INSTALL_SH_PATH = REPO_ROOT / 'scripts' / 'install.sh'


def strip_yaml_comment(raw: str) -> str:
    in_single = False
    in_double = False
    for idx, ch in enumerate(raw):
        if ch == "'" and not in_double:
            in_single = not in_single
        elif ch == '"' and not in_single and (idx == 0 or raw[idx - 1] != '\\'):
            in_double = not in_double
        elif ch == '#' and not in_single and not in_double:
            if idx == 0 or raw[idx - 1].isspace():
                return raw[:idx].rstrip()
    return raw.rstrip()


def parse_yaml_scalar(raw_value: str):
    value = strip_yaml_comment(raw_value).strip()
    if len(value) >= 2 and value[0] == value[-1] and value[0] in ('"', "'"):
        return value[1:-1]
    if value == 'true':
        return True
    if value == 'false':
        return False
    return value


def parse_frontmatter(path: Path) -> dict[str, object]:
    text = path.read_text(encoding='utf-8')
    match = re.match(r'^---\n(.*?)\n---\n', text, re.DOTALL)
    if not match:
        raise AssertionError(f'Missing YAML frontmatter in {path}')

    fields: dict[str, object] = {}
    current_key: str | None = None
    block_lines: list[str] = []

    def flush_block() -> None:
        nonlocal current_key, block_lines
        if current_key is not None:
            fields[current_key] = ' '.join(line.strip() for line in block_lines if line.strip())
            current_key = None
            block_lines = []

    for line in match.group(1).splitlines():
        if current_key is not None:
            if line.startswith('  ') or not line.strip():
                block_lines.append(line)
                continue
            flush_block()

        cleaned = strip_yaml_comment(line)
        if not cleaned.strip():
            continue
        key_match = re.match(r'^([A-Za-z0-9_-]+):\s*(.*)$', cleaned)
        if not key_match:
            raise AssertionError(f'Invalid frontmatter line in {path}: {line!r}')
        key, raw_value = key_match.groups()
        if raw_value.strip() in ('>-', '>', '|-', '|'):
            current_key = key
            block_lines = []
        else:
            fields[key] = parse_yaml_scalar(raw_value)

    flush_block()
    return fields


def parse_openai_policy(path: Path) -> dict[str, object]:
    """Parse the top-level `policy:` mapping from agents/openai.yaml without external deps."""
    policy: dict[str, object] = {}
    in_policy = False
    policy_indent = 0
    for raw_line in path.read_text(encoding='utf-8').splitlines():
        cleaned = strip_yaml_comment(raw_line)
        if not cleaned.strip():
            continue
        indent = len(cleaned) - len(cleaned.lstrip(' '))
        stripped = cleaned.strip()
        if indent == 0:
            in_policy = stripped == 'policy:'
            policy_indent = 0
            continue
        if in_policy:
            if policy_indent == 0:
                policy_indent = indent
            if indent == policy_indent:
                kv = re.match(r'^([A-Za-z0-9_-]+):\s*(.*)$', stripped)
                if kv:
                    policy[kv.group(1)] = parse_yaml_scalar(kv.group(2))
    return policy


def public_skill_dirs(repo_root: Path = REPO_ROOT) -> list[Path]:
    """Return tracked or non-gitignored public skill directories under skills/."""
    out = subprocess.check_output(
        ['git', '-C', str(repo_root), 'ls-files', '--cached', '--others', '--exclude-standard', '--', 'skills/'],
        text=True,
    )
    names = sorted({Path(line).parts[1] for line in out.splitlines() if len(Path(line).parts) >= 2})
    return [repo_root / 'skills' / name for name in names if (repo_root / 'skills' / name).is_dir()]


class SkillFrontmatterTests(unittest.TestCase):
    def test_all_skills_have_valid_frontmatter(self):
        skills = public_skill_dirs()
        self.assertTrue(skills, 'Expected at least one public skill under skills/')
        for skill_dir in skills:
            skill_md = skill_dir / 'SKILL.md'
            with self.subTest(skill=skill_dir.name):
                self.assertTrue(skill_md.is_file(), f'Missing {skill_md}')
                meta = parse_frontmatter(skill_md)
                self.assertEqual(meta.get('name'), skill_dir.name)
                self.assertTrue(isinstance(meta.get('description'), str) and meta['description'],
                                f'Empty description in {skill_md}')

    def test_user_invoked_skills_disable_model_invocation(self):
        for name in ('ai-x', 'grill-me', 'say-x'):
            with self.subTest(skill=name):
                meta = parse_frontmatter(SKILLS_DIR / name / 'SKILL.md')
                self.assertIs(meta.get('hide'), True)
                self.assertIs(meta.get('disable-model-invocation'), True)
                openai_yaml = SKILLS_DIR / name / 'agents' / 'openai.yaml'
                self.assertTrue(openai_yaml.is_file(), f'Missing {openai_yaml}')
                policy = parse_openai_policy(openai_yaml)
                self.assertIs(policy.get('allow_implicit_invocation'), False)

    def test_frozen_score_x_retains_codex_explicit_only_policy(self):
        openai_yaml = SKILLS_DIR / 'score-x' / 'agents' / 'openai.yaml'
        self.assertTrue(openai_yaml.is_file(), f'Missing {openai_yaml}')
        policy = parse_openai_policy(openai_yaml)
        self.assertIs(policy.get('allow_implicit_invocation'), False)

    def test_discoverable_skills_remain_model_invocable(self):
        for name in ('crew-x', 'zero-x'):
            with self.subTest(skill=name):
                meta = parse_frontmatter(SKILLS_DIR / name / 'SKILL.md')
                self.assertNotIn('hide', meta)
                self.assertNotIn('disable-model-invocation', meta)
                openai_yaml = SKILLS_DIR / name / 'agents' / 'openai.yaml'
                if openai_yaml.is_file():
                    policy = parse_openai_policy(openai_yaml)
                    self.assertIsNot(policy.get('allow_implicit_invocation'), False)

    def test_parser_distinguishes_booleans_strings_and_comments(self):
        self.assertIs(parse_yaml_scalar('true'), True)
        self.assertIs(parse_yaml_scalar('false # inline comment'), False)
        self.assertEqual(parse_yaml_scalar('"true"'), 'true')
        self.assertIsNot(parse_yaml_scalar('"true"'), True)

    def test_private_gitignored_skill_paths_are_excluded(self):
        ignored = subprocess.run(
            ['git', '-C', str(REPO_ROOT), 'check-ignore', 'skills/orca-local/SKILL.md', 'skills/orchestration/SKILL.md'],
            capture_output=True,
            text=True,
        )
        self.assertEqual(ignored.returncode, 0)
        names = {p.name for p in public_skill_dirs()}
        self.assertNotIn('orca-local', names)
        self.assertNotIn('orchestration', names)

    def test_readme_lists_every_public_skill(self):
        readme = README_PATH.read_text(encoding='utf-8')
        listed = set(re.findall(r'^\|\s*`([a-z][a-z0-9-]*)`\s*\|', readme, re.MULTILINE))
        actual = {p.name for p in public_skill_dirs()}
        self.assertEqual(listed, actual)

    def test_install_script_allows_every_public_skill(self):
        script = INSTALL_SH_PATH.read_text(encoding='utf-8')
        managed = re.search(r'const managedBySync = \[([^\]]+)\]', script)
        allowed = re.search(r'const allowed = \[\.\.\.managedBySync,\s*([^\]]+)\]', script)
        self.assertIsNotNone(managed)
        self.assertIsNotNone(allowed)
        names = set(re.findall(r"'([a-z][a-z0-9-]*)'", managed.group(1) + ',' + allowed.group(1)))
        actual = {p.name for p in public_skill_dirs()}
        self.assertEqual(names, actual)


if __name__ == '__main__':
    unittest.main()
