"""Manual retrieval must work without a timer or access to actual user data."""
import contextlib
import hashlib
import importlib.util
import io
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('backup', Path(__file__).with_name('mac-backups.py'))
backup = importlib.util.module_from_spec(spec)
spec.loader.exec_module(backup)


class ManualPullTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.payload = b'fixture'
        self.digest = hashlib.sha256(self.payload).hexdigest()
        self.prod = 'prod-20200101T010000Z-123456abcdef.cms'
        self.test = 'test-20200101T010000Z-123456abcdef.cms'

    def pull(self, *files):
        listing = ''.join(self.digest + '  ' + name + '\n' for name in files)

        def download(cmd, stdout, **kwargs):
            self.assertTrue(cmd[-1].startswith('cat ' + backup.REMOTE + '/'))
            stdout.write(self.payload)

        with patch.object(backup, 'ROOT', self.root), patch.object(backup, 'VAULT', self.root), \
                patch.object(backup.subprocess, 'check_output', return_value=listing) as remote, \
                patch.object(backup.subprocess, 'run', side_effect=download), \
                patch.object(backup, 'verify', side_effect=backup.sha) as verify, \
                contextlib.redirect_stdout(io.StringIO()) as log:
            backup.pull('192.0.2.1')
            remote.assert_called_once()
            self.assertNotIn('systemctl', remote.call_args.args[0][-1])
            self.assertIn('hours', log.getvalue())
            return {call.args[0].name for call in verify.call_args_list}

    def test_existing_and_downloaded_archives_without_timers(self):
        (self.root/'active-streams').write_text('prod test\n')
        (self.root/self.prod).write_bytes(self.payload)
        self.assertEqual(self.pull(self.prod, self.test), {self.prod, self.test})
        self.assertEqual((self.root/self.test).read_bytes(), self.payload)

    def test_missing_environment(self):
        with self.assertRaisesRegex(ValueError, 'prod missing'):
            self.pull(self.test)

    def test_existing_copy_never_overwritten(self):
        local = self.root/self.test
        local.write_bytes(b'other')
        with self.assertRaisesRegex(ValueError, 'Archive changed'):
            self.pull(self.prod, self.test)
        self.assertEqual(local.read_bytes(), b'other')

    def test_future_timestamp_rejected(self):
        with self.assertRaisesRegex(ValueError, 'Future backup'):
            self.pull(self.prod, self.test.replace('2020', '2099'))

    def test_duplicate_manifest_rejected(self):
        with self.assertRaisesRegex(ValueError, 'Duplicate'):
            self.pull(self.prod, self.test, self.test)


if __name__ == '__main__':
    unittest.main()
