"""Exercise the bundle round trip without reading real application data or keys."""
import importlib.util
from pathlib import Path
import tempfile
import unittest

spec = importlib.util.spec_from_file_location('backup', Path(__file__).with_name('mac-backups.py'))
backup = importlib.util.module_from_spec(spec)
spec.loader.exec_module(backup)


class HistoryTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        repo = self.root / 'source'
        repo.mkdir()
        self.repo = repo
        self.bundle = self.root / 'copy.bundle'
        backup.git(repo, 'init', '--initial-branch=main')
        self.commit('base')
        backup.git(repo, 'tag', 'first')
        backup.git(repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD')
        backup.git(repo, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main')
        backup.git(repo, 'switch', '-c', 'staging')
        self.commit('next')
        self.digest = backup.repo_digest(repo)

    def commit(self, title):
        backup.git(self.repo, '-c', 'user.name=Test', '-c', 'user.email=test@example.com',
                   'commit', '--allow-empty', '-m', title)

    def test_self_contained(self):
        backup.git(self.repo, 'bundle', 'create', str(self.bundle), '--branches', '--tags', '--remotes')
        tip = backup.git(self.repo, 'rev-parse', 'staging')
        self.repo.rename(self.root / 'unavailable')
        target = self.root / 'restored.git'
        backup.restore_git(self.bundle, target, self.digest)
        self.assertEqual(backup.git(target, 'rev-parse', 'staging'), tip)
        self.assertEqual(backup.git(target, 'rev-parse', 'first'),
                         backup.git(target, 'rev-parse', 'refs/remotes/origin/main'))
        with self.assertRaises(FileExistsError):
            backup.restore_git(self.bundle, target, self.digest)

    def test_missing_branch(self):
        backup.git(self.repo, 'bundle', 'create', str(self.bundle), 'main', '--tags', '--remotes')
        with self.assertRaisesRegex(ValueError, 'ref mismatch'):
            backup.restore_git(self.bundle, self.root / 'bad.git', self.digest)

    def test_uncommitted_files_do_not_trigger_new_copy(self):
        (self.repo / 'draft').write_text('draft')
        self.assertEqual(self.digest, backup.repo_digest(self.repo))
        self.commit('another change')
        self.assertNotEqual(self.digest, backup.repo_digest(self.repo))


if __name__ == '__main__':
    unittest.main()
