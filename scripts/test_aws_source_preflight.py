import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from aws_source_preflight import REQUIRED, inspect


class SourceGateTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.git('init', '-q')
        self.git('config', 'user.email', 'fixture@example.invalid')
        self.git('config', 'user.name', 'Fixture')
        for path in (*REQUIRED, 'public/icon.svg'):
            self.write(path, 'fixture\n')
        self.write('.gitignore', 'ignored.txt\n')
        self.commit()

    def git(self, *args):
        return subprocess.check_output(['git', '-C', str(self.root), *args], stderr=subprocess.PIPE).decode().strip()

    def write(self, name, content):
        p = self.root / name
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(content)

    def commit(self):
        self.git('add', '-A')
        self.git('commit', '-qm', 'fixture')
        self.head = self.git('rev-parse', 'HEAD')

    def codes(self):
        r = inspect(self.root, self.head)
        self.assertFalse(r['source_preflight_passed'])
        self.assertFalse(r['release_authorized'])
        return {e[0] for e in r['errors']}

    def test_clean(self):
        r = inspect(self.root, self.head)
        self.assertTrue(r['source_preflight_passed'])
        self.assertFalse(r['release_authorized'])
        self.assertEqual(r['revision'], self.head)

    def test_replacement_tree_is_rejected(self):
        original = self.head
        self.write('Dockerfile', 'replacement fixture\n')
        self.commit()
        replacement = self.head
        self.git('reset', '--hard', original)
        self.git('replace', original, replacement)
        self.git('reset', '--hard', original)
        self.head = original
        self.assertEqual(self.git('status', '--porcelain=v1'), '')
        self.assertEqual((self.root / 'Dockerfile').read_text(),
                         'replacement fixture\n')
        codes = self.codes()
        self.assertIn('replacement_refs_present', codes)
        self.assertIn('blob_mismatch', codes)

    def test_unused_replacement_ref_is_rejected(self):
        original = self.head
        self.write('Dockerfile', 'second fixture\n')
        self.commit()
        self.git('replace', original, self.head)
        self.assertIn('replacement_refs_present', self.codes())

    def test_short_revision(self):
        with self.assertRaises(ValueError): inspect(self.root, self.head[:7])

    def test_wrong_revision(self):
        with self.assertRaises(ValueError): inspect(self.root, '0' * 40)

    def test_subdirectory(self):
        with self.assertRaises(ValueError): inspect(self.root / 'src', self.head)

    def test_missing_file(self):
        (self.root / 'Dockerfile').unlink()
        self.assertIn('missing_or_nonregular', self.codes())

    def test_changed_blob(self):
        self.write('Dockerfile', 'different\n')
        self.assertIn('blob_mismatch', self.codes())

    def test_assume_unchanged(self):
        self.git('update-index', '--assume-unchanged', 'Dockerfile')
        self.write('Dockerfile', 'different\n')
        self.assertIn('blob_mismatch', self.codes())

    def test_untracked(self):
        self.write('extra.txt', 'x')
        self.assertIn('checkout_not_pristine', self.codes())

    def test_ignored(self):
        self.write('ignored.txt', 'x')
        self.assertIn('checkout_not_pristine', self.codes())

    def test_staged(self):
        self.write('Dockerfile', 'different\n')
        self.git('add', 'Dockerfile')
        self.assertIn('blob_mismatch', self.codes())

    def test_mode(self):
        (self.root / 'Dockerfile').chmod(0o755)
        self.assertIn('mode_mismatch', self.codes())

    def test_replaced_symlink(self):
        p = self.root / 'Dockerfile'; p.unlink(); p.symlink_to('package.json')
        self.assertIn('missing_or_nonregular', self.codes())

    def test_tracked_symlink(self):
        (self.root / 'link').symlink_to('package.json'); self.commit()
        self.assertIn('unsupported_tracked_entry', self.codes())

    def test_required_not_tracked(self):
        self.git('rm', 'Dockerfile'); self.commit()
        self.assertIn('untracked_required_file', self.codes())

    def test_empty_required(self):
        self.write('Dockerfile', ''); self.commit()
        self.assertIn('empty_required_file', self.codes())

    def test_no_public_assets(self):
        self.git('rm', 'public/icon.svg'); self.commit()
        self.assertIn('missing_tracked_public_assets', self.codes())


if __name__ == '__main__':
    unittest.main()
