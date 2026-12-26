"""Select required checks and release eligibility from the actual Actions event."""
import json
import os
from pathlib import Path
import re
import subprocess

UPSTREAM = 'RMinte/TianshanOS'
READMES = ('README.md', 'README_EN.md')
TAG = re.compile(r'v\d+\.\d+\.\d+(?:-[A-Za-z0-9.]+)?')


def changed_paths(base, head, *, merge_base=True):
    revisions = ['--merge-base', base, head] if merge_base else [base, head]
    # Count both sides of a move, including moves into a documentation directory.
    raw = subprocess.check_output(['git', 'diff', '--name-only', '--no-renames', '-z', *revisions, '--'])
    return os.fsdecode(raw).split('\0')[:-1]


def ordinary_document(path):
    return path in READMES or (path.startswith('docs/') and path.endswith('.md'))


def affects_firmware(path):
    return path not in READMES and not path.startswith(
        ('.github/', 'assets/', 'docs/', 'help/', 'tests/', 'tools/ci/'))


def classify(repository, event_name, ref, event, paths=None):
    if not repository or not ref:
        raise ValueError('Missing repository or ref')
    if event_name not in ('pull_request', 'push', 'release', 'workflow_dispatch'):
        raise ValueError('Unsupported Actions event')
    if event_name == 'pull_request' and paths is None:
        raise ValueError('PR paths were not obtained')
    light = event_name == 'pull_request' and bool(paths) and all(ordinary_document(p) for p in paths)
    tag_push = event_name == 'push' and ref.startswith('refs/tags/') and TAG.fullmatch(ref.removeprefix('refs/tags/')) is not None
    eligible = repository == UPSTREAM and (
        (event_name == 'push' and ref == 'refs/heads/main' and any(map(affects_firmware, paths))) or
        tag_push or
        (event_name == 'release' and event.get('action') == 'published'))
    return {'run_full': not light, 'publish_release': eligible}


def main():
    event = json.loads(Path(os.environ['GITHUB_EVENT_PATH']).read_text())
    name = os.environ['GITHUB_EVENT_NAME']
    ref = os.environ['GITHUB_REF']
    repo = os.environ['GITHUB_REPOSITORY']
    paths = None
    if name == 'pull_request':
        pr = event['pull_request']
        paths = changed_paths(pr['base']['sha'], pr['head']['sha'])
    elif repo == UPSTREAM and name == 'push' and ref == 'refs/heads/main':
        paths = changed_paths(event['before'], event['after'], merge_base=False)
    result = classify(repo, name, ref, event, paths)
    with open(os.environ['GITHUB_OUTPUT'], 'a') as output:
        for key, value in result.items():
            output.write(f'{key}={str(value).lower()}\n')
    print(json.dumps(result))


if __name__ == '__main__':
    main()
