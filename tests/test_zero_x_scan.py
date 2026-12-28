import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


SCAN = Path(__file__).resolve().parents[1] / 'skills' / 'zero-x' / 'scripts' / 'scan.py'
INDEX_NOTE = '<!-- 由 zero-x scan.py catalog 產生，請勿手改 -->'


class CatalogTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.entry = self.root / 'README.md'
        self.index = self.root / 'INDEX.md'

    def write(self, name, content):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding='utf-8')
        return path

    def scan(self, *args):
        return subprocess.run(
            [sys.executable, str(SCAN), *map(str, args)],
            cwd=self.root, capture_output=True, encoding='utf-8', check=False,
        )

    def catalog(self, *args, entry=None):
        return self.scan('catalog', '--entry', entry or self.entry, *args)

    def test_git_ignored_files_do_not_enter_catalog_or_diagnostics(self):
        subprocess.run(
            ['git', '-c', 'core.hooksPath=' + os.devnull, 'init', '-q'],
            cwd=self.root, check=True,
        )
        self.write('.gitignore', '*.private.md\nhidden/\nprivate.bin\n')
        self.write('branch/.gitignore', 'local notes.md\n!public.private.md\n')
        self.write('README.md', '# Entry\n'
                   '[Implicit](<with space.private.md>)\n'
                   '[Nested](<branch/local notes.md>)\n'
                   '[Public](branch/public.private.md)\n'
                   '[Directory](hidden/draft.md)\n'
                   '[Binary](private.bin)\n')
        for name in ('with space.private.md', 'branch/local notes.md', 'hidden/draft.md',
                     'private.bin', 'unused.private.md'):
            self.write(name, '# Private fixture heading\n')
        self.write('branch/public.private.md', '# Public exception\n')
        (self.root / 'private-alias.md').symlink_to(self.root / 'with space.private.md')
        with self.entry.open('a', encoding='utf-8') as handle:
            handle.write('[Alias](private-alias.md)\n')

        for args in ((), ('--diagnostics',)):
            with self.subTest(args=args):
                result = self.catalog(*args)
                self.assertEqual(result.returncode, 0, result.stderr)
                output = result.stdout + result.stderr
                for private in ('with space', 'local notes', 'hidden/', 'private.bin',
                                'unused.private.md', 'Private fixture heading', 'private-alias'):
                    self.assertNotIn(private, output)
                if not args:
                    self.assertIn('branch/public.private.md', output)

        result = self.catalog(entry=self.root / 'with space.private.md')
        self.assertNotEqual(result.returncode, 0)
        self.assertNotIn('with space', result.stdout + result.stderr)

    def test_refuses_index_entry_and_preserves_handwritten_index(self):
        self.write('README.md', '# Entry\n')
        original = '# Handwritten index\n'
        self.write('INDEX.md', original)
        for entry, args in ((self.entry, ()), (self.entry, ('--check',)),
                            (self.index, ()), (self.index, ('--check',))):
            with self.subTest(entry=entry, args=args):
                result = self.catalog(*args, entry=entry)
                self.assertNotEqual(result.returncode, 0)
                self.assertEqual(result.stdout, '')
                self.assertEqual(self.index.read_text(encoding='utf-8'), original)
        self.write('INDEX.md', f'{INDEX_NOTE}\n# Generated index\n')
        result = self.catalog(entry=self.index)
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(result.stdout, '')

    def test_nested_catalogs_do_not_supply_navigation_edges(self):
        self.write('README.md', '# Entry\n'
                   '[Guide](guide/README.md)\n[Broken](missing.md)\n')
        self.write('guide/README.md', '# Guide\n'
                   '[Cycle](../README.md)\n[Page](<with space.md>)\n'
                   '[Index](INDEX.md)\n[Deeper](nested/INDEX.md)\n')
        self.write('guide/with space.md', '# Page\n')
        self.write('guide/orphan.md', '# Unconfirmed purpose\n')
        self.write('guide/INDEX.md', f'{INDEX_NOTE}\n[Hidden navigation](orphan.md)\n')
        self.write('guide/nested/INDEX.md', f'{INDEX_NOTE}\n[Deeper leaf](another.md)\n')
        self.write('guide/nested/another.md', '# Deeper leaf\n')

        result = self.catalog()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.count('](<README.md>)'), 1)
        self.assertIn('](<guide/with space.md>)', result.stdout)
        for name in ('guide/INDEX.md', 'guide/nested/INDEX.md', 'orphan.md', 'another.md', 'missing.md'):
            self.assertNotIn(name, result.stdout)
        diagnostics = self.catalog('--diagnostics')
        self.assertEqual(diagnostics.returncode, 0, diagnostics.stderr)
        self.assertIn('guide/orphan.md', diagnostics.stdout)
        self.assertIn('guide/nested/another.md', diagnostics.stdout)
        self.assertNotIn('guide/INDEX.md', diagnostics.stdout)
        self.assertNotIn('guide/with space.md', diagnostics.stdout)
        broken = self.scan('check-paths', '--root', self.root)
        self.assertEqual(broken.returncode, 1)
        self.assertIn('missing.md', broken.stdout)

    def test_summary_uses_plain_text_and_check_is_reproducible(self):
        self.write('README.md', '# Entry\n[Child](guide/topic.md)\n')
        topic = self.write('guide/topic.md',
                           '# Use **bold**, `code`, [local help](<with space.md#usage>)'
                           ' and [more](reference(v2).md)\n')
        self.write('guide/with space.md', '# Local help\n')
        self.write('guide/reference(v2).md', '# More help\n')
        result = self.catalog()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn('：Use bold, code, local help and more\n', result.stdout)
        self.assertNotIn('with space.md#usage', result.stdout)
        self.assertEqual(self.catalog('--check').returncode, 1)
        self.assertFalse(self.index.exists())
        self.write('INDEX.md', result.stdout)
        self.assertEqual(self.catalog().stdout, result.stdout)
        self.assertEqual(self.catalog('--check').returncode, 0)
        self.assertEqual(self.scan('check-paths', '--root', self.root).returncode, 0)

        topic.write_text('# A new title\n', encoding='utf-8')
        self.assertEqual(self.catalog('--check').returncode, 1)
        self.assertEqual(self.index.read_text(encoding='utf-8'), result.stdout)
        self.write('INDEX.md', self.catalog().stdout)
        self.assertEqual(self.catalog('--check').returncode, 0)


if __name__ == '__main__':
    unittest.main()
