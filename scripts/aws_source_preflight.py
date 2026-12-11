#!/usr/bin/env python3
"""Read-only, offline BuildPulse checkout gate; not deployment authorization."""
import argparse
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import stat
import subprocess
import sys

REQUIRED = (
    'Dockerfile', '.dockerignore', 'package.json', 'package-lock.json',
    'next.config.ts', 'tsconfig.json', 'scripts/check-lockfile.mjs',
    'scripts/check-container-build-env.mjs', 'scripts/check-next-patch.mjs',
    'src/app/layout.tsx',
)


def git(root, *args):
    env = {k: v for k, v in os.environ.items() if not k.startswith('GIT_')}
    env.update(GIT_OPTIONAL_LOCKS='0', GIT_TERMINAL_PROMPT='0')
    return subprocess.run(['git', '--no-replace-objects', '--no-optional-locks', '-c', 'core.fsmonitor=false',
                           '-C', str(root), *args], env=env, check=True,
                          stdout=subprocess.PIPE, stderr=subprocess.PIPE).stdout


def inspect(root, expected):
    root = Path(root).resolve(strict=True)
    if not re.fullmatch(r'[0-9a-f]{40}|[0-9a-f]{64}', expected):
        raise ValueError('expected full lowercase Git commit ID')
    if Path(os.fsdecode(git(root, 'rev-parse', '--show-toplevel').rstrip(b'\n'))).resolve() != root:
        raise ValueError('root must be the repository top level')
    head = git(root, 'rev-parse', '--verify', 'HEAD').decode().strip()
    if head != expected:
        raise ValueError('HEAD does not match expected revision')
    algorithm = git(root, 'rev-parse', '--show-object-format').decode().strip()
    if algorithm not in ('sha1', 'sha256'):
        raise ValueError('unsupported Git object format')
    entries = {}
    errors = []
    if git(root, 'for-each-ref', '--format=%(refname)', 'refs/replace/'):
        errors.append(['replacement_refs_present', ''])
    for record in git(root, 'ls-tree', '-r', '-z', '--full-tree', head).split(b'\0'):
        if not record:
            continue
        meta, raw_path = record.split(b'\t', 1)
        mode, kind, oid = meta.decode('ascii').split()
        path = raw_path.decode('utf-8', errors='strict')
        parts = path.split('/')
        if any(p in ('', '.', '..', '.git') for p in parts) or PurePosixPath(path).is_absolute():
            raise ValueError('unsafe tree path')
        entries[path] = mode
        if mode not in ('100644', '100755') or kind != 'blob':
            errors.append(['unsupported_tracked_entry', path]); continue
        target = root
        try:
            for i, part in enumerate(parts):
                target = target / part
                info = target.lstat()
                if i < len(parts) - 1 and not stat.S_ISDIR(info.st_mode):
                    raise ValueError('non-directory ancestor')
            if not stat.S_ISREG(info.st_mode):
                raise ValueError('not regular')
            if bool(info.st_mode & stat.S_IXUSR) != (mode == '100755'):
                errors.append(['mode_mismatch', path])
            digest = hashlib.new(algorithm)
            digest.update(f'blob {info.st_size}\0'.encode('ascii'))
            with target.open('rb') as stream:
                for chunk in iter(lambda: stream.read(1024 * 1024), b''):
                    digest.update(chunk)
            if digest.hexdigest() != oid:
                errors.append(['blob_mismatch', path])
            if path in REQUIRED and info.st_size == 0:
                errors.append(['empty_required_file', path])
        except (OSError, ValueError):
            errors.append(['missing_or_nonregular', path])
    for path in REQUIRED:
        if path not in entries:
            errors.append(['untracked_required_file', path])
    if not any(path.startswith('public/') for path in entries):
        errors.append(['missing_tracked_public_assets', 'public/'])
    if git(root, 'status', '--porcelain=v1', '-z', '--untracked-files=all', '--ignored=matching'):
        errors.append(['checkout_not_pristine', ''])
    if git(root, 'for-each-ref', '--format=%(refname)', 'refs/replace/') and not any(e[0] == 'replacement_refs_present' for e in errors):
        errors.append(['replacement_refs_present', ''])
    if git(root, 'rev-parse', '--verify', 'HEAD').decode().strip() != head:
        errors.append(['head_changed_during_check', ''])
    return {'revision': head, 'tracked_entries': len(entries), 'errors': errors,
            'source_preflight_passed': not errors, 'release_authorized': False}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', required=True)
    parser.add_argument('--revision', required=True)
    args = parser.parse_args()
    try:
        result = inspect(args.root, args.revision)
    except (OSError, ValueError, subprocess.SubprocessError) as exc:
        result = {'source_preflight_passed': False, 'release_authorized': False,
                  'error_type': type(exc).__name__}
    print(json.dumps(result, sort_keys=True))
    return 0 if result['source_preflight_passed'] else 1


if __name__ == '__main__':
    sys.exit(main())
