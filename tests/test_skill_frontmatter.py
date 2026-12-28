from pathlib import Path
import re
import unittest


REPO_ROOT = Path(__file__).resolve().parents[1]
SKILLS_DIR = REPO_ROOT / 'skills'
README_PATH = REPO_ROOT / 'README.md'
INSTALL_SH_PATH = REPO_ROOT / 'scripts' / 'install.sh'


def parse_frontmatter(path: Path) -> dict[str, str]:
    text = path.read_text(encoding='utf-8')
    match = re.match(r'^---\n(.*?)\n---\n', text, re.DOTALL)
    if not match:
        raise AssertionError(f'Missing YAML frontmatter in {path}')

    fields: dict[str, str] = {}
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

        key_match = re.match(r'^([A-Za-z0-9_-]+):\s*(.*)$', line)
        if not key_match:
            raise AssertionError(f'Invalid frontmatter line in {path}: {line!r}')
        key, raw_value = key_match.groups()
        if raw_value in ('>-', '>', '|-', '|'):
            current_key = key
            block_lines = []
        else:
            value = raw_value.strip()
            if len(value) >= 2 and value[0] == value[-1] and value[0] in ('"', "'"):
                value = value[1:-1]
            fields[key] = value

    flush_block()
    return fields


class SkillFrontmatterTests(unittest.TestCase):
    def skill_dirs(self) -> list[Path]:
        return sorted(p for p in SKILLS_DIR.iterdir() if p.is_dir())

    def test_all_skills_have_valid_frontmatter(self):
        skills = self.skill_dirs()
        self.assertTrue(skills, 'Expected at least one skill under skills/')
        for skill_dir in skills:
            skill_md = skill_dir / 'SKILL.md'
            with self.subTest(skill=skill_dir.name):
                self.assertTrue(skill_md.is_file(), f'Missing {skill_md}')
                meta = parse_frontmatter(skill_md)
                self.assertEqual(meta.get('name'), skill_dir.name)
                self.assertTrue(meta.get('description'), f'Empty description in {skill_md}')

    def test_user_invoked_skills_disable_model_invocation(self):
        for name in ('ai-x', 'grill-me', 'handoff', 'say-x'):
            with self.subTest(skill=name):
                meta = parse_frontmatter(SKILLS_DIR / name / 'SKILL.md')
                self.assertEqual(meta.get('hide'), 'true')
                self.assertEqual(meta.get('disable-model-invocation'), 'true')
                openai_yaml = SKILLS_DIR / name / 'agents' / 'openai.yaml'
                self.assertTrue(openai_yaml.is_file(), f'Missing {openai_yaml}')
                self.assertIn('allow_implicit_invocation: false', openai_yaml.read_text(encoding='utf-8'))

    def test_discoverable_skills_remain_model_invocable(self):
        for name in ('crew-x', 'zero-x'):
            with self.subTest(skill=name):
                meta = parse_frontmatter(SKILLS_DIR / name / 'SKILL.md')
                self.assertNotEqual(meta.get('hide'), 'true')
                self.assertNotEqual(meta.get('disable-model-invocation'), 'true')

    def test_readme_lists_every_skill(self):
        readme = README_PATH.read_text(encoding='utf-8')
        listed = set(re.findall(r'^\|\s*`([a-z][a-z0-9-]*)`\s*\|', readme, re.MULTILINE))
        actual = {p.name for p in self.skill_dirs()}
        self.assertEqual(listed, actual)

    def test_install_script_allows_every_skill(self):
        script = INSTALL_SH_PATH.read_text(encoding='utf-8')
        managed = re.search(r'const managedBySync = \[([^\]]+)\]', script)
        allowed = re.search(r'const allowed = \[\.\.\.managedBySync,\s*([^\]]+)\]', script)
        self.assertIsNotNone(managed)
        self.assertIsNotNone(allowed)
        names = set(re.findall(r"'([a-z][a-z0-9-]*)'", managed.group(1) + ',' + allowed.group(1)))
        actual = {p.name for p in self.skill_dirs()}
        self.assertEqual(names, actual)


if __name__ == '__main__':
    unittest.main()
