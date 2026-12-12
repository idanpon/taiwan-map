#!/usr/bin/python3
"""Pull only known encrypted backups over SSH, verify locally, restore to a fresh directory."""
import argparse, ctypes as C, datetime as dt, hashlib, json, os, re, secrets
from pathlib import Path, PurePosixPath
import shutil, sqlite3, subprocess, tarfile, tempfile

ROOT = Path.home() / 'Library/Application Support/Taiwan Map'
VAULT = ROOT / 'Backups'
KEY = ROOT / 'recovery.pem'
CERT = ROOT / 'recipient.crt'
SSL = '/opt/homebrew/bin/openssl'
KEY_ID = b'taiwan-map.recovery.v1'
ACCOUNT = b'backup'
FILE = re.compile(r'(prod|test)-(\d{8}T\d{6}Z)-([0-9a-f]{12})\.cms')
CODE = re.compile(r'source-(prod|test)-([0-9a-f]{40})\.cms')
GIT = re.compile(r'git-([0-9]{8}T[0-9]{12}Z)-([a-f0-9]{64})\.cms')
SSH = ['/usr/bin/ssh', '-oBatchMode=yes', '-oIdentitiesOnly=yes', '-oUseKeychain=yes',
       '-oForwardAgent=no', '-oStrictHostKeyChecking=yes', '-oConnectTimeout=12',
       '-oServerAliveInterval=20', '-oServerAliveCountMax=3', '-i', str(Path.home()/'.ssh/id_ed25519_taiwan')]
REMOTE = '/var/backups/taiwan-map-encrypted'

def require(ok, message):
    if not ok:
        raise ValueError(message)

def sha(path):
    h = hashlib.sha256()
    with path.open('rb') as src:
        for chunk in iter(lambda: src.read(1048576), b''):
            h.update(chunk)
    return h.hexdigest()

def password(create=False):
    lib = C.CDLL('/System/Library/Frameworks/Security.framework/Security')
    lib.SecKeychainSetUserInteractionAllowed(False)
    args = (None, len(KEY_ID), KEY_ID, len(ACCOUNT), ACCOUNT)
    n, ptr = C.c_uint32(), C.c_void_p()
    status = lib.SecKeychainFindGenericPassword(*args, C.byref(n), C.byref(ptr), None)
    if status == -25300 and create:
        value = secrets.token_hex(32).encode()
        status = lib.SecKeychainAddGenericPassword(*args, len(value), value, None)
        require(not status, 'Keychain save failed: ' + str(status))
        return value
    require(not status, 'Unlock the login Keychain: ' + str(status))
    try:
        return C.string_at(ptr, n.value)
    finally:
        lib.SecKeychainItemFreeContent(None, ptr)

def init():
    require(not KEY.exists() and not CERT.exists(), 'Refusing to overwrite existing keys')
    with tempfile.TemporaryDirectory(dir=ROOT) as wd:
        p = Path(wd)
        subprocess.run([SSL,'req','-x509','-newkey','rsa:3072','-days','3650','-subj','/CN=Taiwan Map Backup',
                        '-passout','stdin','-keyout',str(p/'k'),'-out',str(p/'c')],input=password(True)+b'\n',
                       check=True, stderr=subprocess.DEVNULL)
        (p/'k').rename(KEY)
        (p/'c').rename(CERT)
    print('Public certificate SHA-256',sha(CERT))

def unpack_data(tar, dest):
    seen = set()
    for item in tar:
        f = PurePosixPath(item.name)
        require(not f.is_absolute() and '..' not in f.parts, 'Unsafe name')
        if item.isdir():
            continue
        require(item.isfile() and f not in seen, 'Unsafe entry')
        seen.add(f)
        # SQLite may create a shared-memory index and an empty log during read-only verification.
        if str(f) in ('state/bundle/database.sqlite-shm', 'state/bundle/database.sqlite-wal'):
            require(str(f).endswith("-shm") or item.size==0,"Uncheckpointed WAL")
            continue
        require(str(f) in {'app.service','site.caddy','service.env','test.access','REVISION','state/bundle/database.sqlite','state/bundle/manifest.json'}
                or re.fullmatch(r'state/bundle/documents/assets/[0-9a-f-]{36}',str(f)), 'Unexpected archive entry')
        target = dest / f
        target.parent.mkdir(parents=True,exist_ok=True)
        with tar.extractfile(item) as src, target.open('xb') as dst:
            shutil.copyfileobj(src,dst)

def validate(dest, name):
    kind, stamp, rev = FILE.fullmatch(name).groups()
    revision = (dest/'REVISION').read_text().strip()
    require(re.fullmatch(r'[0-9a-f]{40}',revision) and revision.startswith(rev), 'Revision mismatch')
    for f in ('service.env','app.service','site.caddy'):
        require((dest/f).stat().st_size>0, 'Missing config')
    require((dest/'test.access').exists()==(kind=='test'), 'Unexpected credential set')
    d = dest/'state/bundle'
    m = json.loads((d/'manifest.json').read_text())
    require(m['schema_version']==1 and sha(d/'database.sqlite')==m['database_sha256'], 'Database digest failed')
    db = sqlite3.connect((d/'database.sqlite').as_uri()+'?immutable=1&mode=ro', uri=True)
    try:
        require(db.execute('PRAGMA integrity_check').fetchall()==[('ok',)] and not db.execute('PRAGMA foreign_key_check').fetchone(),'SQLite integrity failed')
        fixture = bool(db.execute("SELECT 1 FROM app_meta WHERE key='route_acceptance_fixture' AND value='1'").fetchone())
        require(fixture==(kind=='test') and db.execute('SELECT 1 FROM trips WHERE planning_model=3').fetchone(), 'Wrong environment')
        db.row_factory = sqlite3.Row
        rows=[dict(x) for x in db.execute("SELECT id,trip_id,storage_key,sha256,byte_size,detected_mime FROM document_assets WHERE status='ready' ORDER BY id")]
        require(rows==m['assets'], 'Incomplete manifest')
        for a in rows:
            require(re.fullmatch('[a-f0-9-]{36}',a['storage_key']), 'Invalid key')
            path=d/'documents/assets'/a['storage_key']
            require(path.stat().st_size==a['byte_size'] and sha(path)==a['sha256'], 'Damaged asset')
    finally:
        db.close()

def git(repo, *args):
    env = {k:v for k,v in os.environ.items() if not k.startswith('GIT_')}
    env.update(GIT_CONFIG_NOSYSTEM='1', GIT_CONFIG_GLOBAL=os.devnull,
               GIT_NO_REPLACE_OBJECTS='1', GIT_TERMINAL_PROMPT='0')
    return subprocess.check_output(['/usr/bin/git', '-C', str(repo),
        '-c', 'core.hooksPath=/dev/null', *args], env=env, stderr=subprocess.PIPE)

def refs_digest(rows):
    # Same representation for for-each-ref and the advertised bundle refs.
    refs = dict()
    for line in rows.splitlines():
        oid, name = line.split(b' ', 1)
        require(re.fullmatch(rb'[a-f0-9]{40}', oid) and name not in refs and
                name.startswith((b'refs/heads/', b'refs/tags/', b'refs/remotes/')), 'Bad Git ref')
        # Remote HEAD is an alias for the default branch and is omitted by git bundle.
        if name.startswith(b'refs/remotes/') and name.endswith(b'/HEAD'):
            continue
        refs[name] = oid
    require(b'refs/heads/main' in refs, 'Incomplete backup: no local main')
    return hashlib.sha256(b''.join(refs[n]+b' '+n+b'\n' for n in sorted(refs))).hexdigest()

def repo_digest(repo):
    return refs_digest(git(repo, 'for-each-ref', '--format=%(objectname) %(refname)',
                           'refs/heads', 'refs/tags', 'refs/remotes'))

def restore_git(bundle, bare, expected):
    bare.mkdir(mode=0o700)
    git(bare, 'init', '--bare', '--initial-branch=main')
    git(bare, 'bundle', 'verify', str(bundle))
    require(refs_digest(git(bare, 'bundle', 'list-heads', str(bundle))) == expected,
            'Git bundle ref mismatch')
    git(bare, '-c', 'protocol.allow=never', '-c', 'protocol.file.allow=always',
        'fetch', '--no-tags', '--no-write-fetch-head', str(bundle), 'refs/*:refs/*')
    git(bare, 'fsck', '--full', '--strict')
    require(repo_digest(bare) == expected, 'Incomplete Git restore')

def git_snapshot(repo):
    import fcntl
    with (ROOT/'git.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        require(git(repo, 'rev-parse', '--is-shallow-repository').strip() == b'false',
                'Full history requires a complete clone')
        digest = repo_digest(repo)
        latest = max((p for p in VAULT.glob('git-*.cms') if GIT.fullmatch(p.name)), default=None,
                     key=lambda p:p.name)
        if latest and GIT.fullmatch(latest.name)[2] == digest:
            print(latest.name, latest.stat().st_size, verify(latest))
            return
        with tempfile.TemporaryDirectory(dir=ROOT) as wd:
            bundle = Path(wd)/'history.bundle'
            git(repo, 'bundle', 'create', str(bundle), '--branches', '--tags', '--remotes')
            require(repo_digest(repo) == digest, 'Git refs changed during snapshot, retry')
            stamp = dt.datetime.utcnow().strftime('%Y%m%dT%H%M%S%fZ')
            seal_file(bundle, 'git-'+stamp+'-'+digest+'.cms')

def verify(path, dest=None):
    data = FILE.fullmatch(path.name)
    code = CODE.fullmatch(path.name)
    history = GIT.fullmatch(path.name)
    require((data or code or history) and not path.is_symlink(),'Unexpected name or link')
    if dest is not None:
        require(not dest.exists() and not dest.is_symlink(),'Destination exists')
    with tempfile.TemporaryDirectory(dir=ROOT if dest is None else dest.parent) as wd:
        tmp = Path(wd)
        raw = tmp/'copy.tar.gz'
        subprocess.run([SSL,'cms','-decrypt','-binary','-inform','DER','-inkey',str(KEY),'-passin','stdin',
                        '-in',str(path),'-out',str(raw)],input=password()+b'\n',check=True,stderr=subprocess.DEVNULL)
        if history:
            repo = tmp/'history.git'
            restore_git(raw, repo, history[2])
            if dest is not None:
                repo.rename(dest)
            return sha(path)
        with tarfile.open(raw,'r:gz') as t:
            if data:
                extracted = tmp/'restore'
                extracted.mkdir()
                unpack_data(t,extracted)
                validate(extracted,path.name)
                if dest is not None:
                    extracted.rename(dest)
            else:
                require(t.pax_headers.get('comment')==code[2] and
                        {'package-lock.json','server/document-backup.mjs','server/index.mjs'}.issubset(t.getnames()),'Release archive failed')
                if dest is not None:
                    dest.mkdir()
                    raw.rename(dest/'release.tar.gz')
    return sha(path)

def seal_file(src, name):
    require(CODE.fullmatch(name) or FILE.fullmatch(name) or GIT.fullmatch(name),'Unexpected archive name')
    target = VAULT/name
    require(not target.exists(), 'Refusing overwrite')
    with tempfile.TemporaryDirectory(dir=ROOT) as wd:
        tmp=Path(wd)/name
        subprocess.run([SSL,'cms','-encrypt','-binary','-outform','DER','-aes-256-gcm','-recip',str(CERT),
                        '-keyopt','rsa_padding_mode:oaep','-keyopt','rsa_oaep_md:sha256','-in',str(src),'-out',str(tmp)],check=True)
        digest=verify(tmp)
        tmp.rename(target)
    print(name,target.stat().st_size,digest)

def inventory():
    for path in sorted(VAULT.glob('*.cms')):
        if path.is_file() and not path.is_symlink() and (FILE.fullmatch(path.name) or CODE.fullmatch(path.name) or GIT.fullmatch(path.name)):
            print(path.name,path.stat().st_size,sha(path))

def pull(host):
    import ipaddress
    server = SSH+['root@'+str(ipaddress.IPv4Address(host))]
    # A missing stream must not pass simply because the other environment worked.
    status = subprocess.check_output(server+[
        "for k in prod test; do systemctl is-enabled --quiet taiwan-map-backup@$k.timer && echo $k; done; true"
    ],timeout=45,text=True).split()
    if not status:
        require(not (ROOT/'active-streams').exists(), 'All expected backup timers are disabled')
        print('No live streams enabled yet')
        return
    require(set(status) <= {'prod','test'}, 'Unexpected stream')
    known = ROOT/'active-streams'
    expected = set(status)
    if known.exists():
        expected.update(known.read_text().split())
    known.write_text(' '.join(sorted(expected))+'\n')
    listing = subprocess.check_output(server+['cd '+REMOTE+' && for f in */*.cms.sha256; do test ! -f "$f" || cat "$f"; done'],timeout=60,text=True)
    stored={}
    for line in listing.splitlines():
        m = re.fullmatch(r'([a-f0-9]{64})  ([a-z0-9TZ.-]+)',line)
        require(m and FILE.fullmatch(m[2]),'Malformed remote listing')
        stored[m[2]]=m[1]
    require(stored,'No archives')
    for name in sorted(stored,reverse=True):
        target=VAULT/name
        if not target.exists():
            with tempfile.TemporaryDirectory(dir=ROOT) as wd:
                tmp=Path(wd)/name
                with tmp.open('xb') as out:
                    subprocess.run(server+['cat '+REMOTE+'/'+name.split('-')[0]+'/'+name],check=True,stdout=out,timeout=900)
                require(sha(tmp)==stored[name] and verify(tmp)==stored[name],'Remote file failed verification')
                tmp.rename(target)
        require(sha(target)==stored[name],'Archive changed, keeping local file')
    now=dt.datetime.utcnow()
    errors=[]
    for kind in sorted(expected):
        if kind not in status:
            errors.append(kind+' timer disabled')
        names=sorted(n for n in stored if n.startswith(kind+'-'))
        if not names:
            errors.append(kind+' missing backup stream')
            continue
        latest=names[-1]
        age=now-dt.datetime.strptime(FILE.fullmatch(latest)[2],'%Y%m%dT%H%M%SZ')
        print(kind,latest,verify(VAULT/latest),'hours',round(age.total_seconds()/3600,1))
        if not -dt.timedelta(minutes=5)<age<dt.timedelta(hours=9):
            errors.append('Stale backup: '+kind)
    require(not errors, ', '.join(errors))

if __name__=='__main__':
    os.umask(0o077)
    ROOT.mkdir(mode=0o700,parents=True,exist_ok=True)
    VAULT.mkdir(mode=0o700,exist_ok=True)
    p=argparse.ArgumentParser()
    p.add_argument('action',choices=['init','seal','verify','recover','pull','inventory','git'])
    p.add_argument('file',nargs='?')
    p.add_argument('destination',nargs='?')
    a=p.parse_args()
    if a.action=='init': init()
    elif a.action=='inventory': inventory()
    elif a.action=='git': git_snapshot(Path(a.file).resolve(strict=True))
    elif a.action=='pull': pull(a.file)
    elif a.action=='seal': seal_file(Path(a.file),a.destination)
    else: print(verify(Path(a.file),Path(a.destination).resolve() if a.action=='recover' else None))
