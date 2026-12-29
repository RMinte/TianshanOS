"""Visual Gate commit statuses for main. Never execute code from the candidate PR."""
import argparse
import json
import os
import subprocess

from check_profile import UPSTREAM, ordinary_document

MESSAGES = {
    'pending': 'Mac GPU verification in progress',
    'success': 'Mac GPU verification passed',
    'failure': 'Mac GPU verification failed',
    'error': 'Mac GPU verification could not finish',
}


def exempt(files, count):
    if not files or len(files) != count:
        return False
    for change in files:
        paths = [change['filename']]
        if change['status'] == 'renamed':
            paths.append(change['previous_filename'])
        for path in paths:
            if ordinary_document(path):
                continue
            if path.startswith('components/ts_hal/') and path.endswith(('.c', '.h')):
                continue
            return False
    return True


def api(path, *, pages=False, payload=None):
    args = ['gh', 'api', '--hostname', 'github.com', f'repos/{UPSTREAM}/{path}']
    if pages:
        args.extend(['--paginate', '--slurp'])
    token = os.environ.get('TS_VISUAL_GATE_TOKEN')
    if payload:
        # Writes must never fall back to the interactive gh account.
        if not token:
            raise ValueError('Set TS_VISUAL_GATE_TOKEN only for the reporting process')
        args.extend(['--method', 'POST', '--input', '-'])
    env = dict(os.environ, GH_TOKEN=token) if token else None
    return json.loads(subprocess.check_output(
        args, input=json.dumps(payload) if payload else None, env=env, text=True))


def run(action, number, sha):
    endpoint = f'pulls/{number}'
    pr = api(endpoint)
    head = pr['head']['sha']
    if pr['base']['ref'] != 'main':
        raise ValueError('Visual Gate applies only to main')
    if action != 'inspect' and (pr['state'] != 'open' or head != sha):
        raise ValueError('PR closed or head changed. No status written.')

    if action in ('inspect', 'auto'):
        pages = api(f'{endpoint}/files?per_page=100', pages=True)
        files = [item for page in pages for item in page]
        allowed = exempt(files, pr['changed_files'])
        print(f'PR #{number} at {head}, files={len(files)}, ' +
              ('visual check exempt' if allowed else 'manual Mac GPU verification required'))
        # Never overwrite an in-flight or completed manual result on a UI change.
        if action == 'inspect' or not allowed:
            return
        # Pagination can span a push. Publish only for the same comparison.
        current = api(endpoint)
        if current['state'] != 'open' or current['base']['ref'] != 'main' or (
                current['head']['sha'], current['base']['sha']) != (head, pr['base']['sha']):
            raise ValueError('PR changed during classification. No status written.')
        state, message = 'success', 'No visual changes (documentation or HAL sources only)'
    else:
        state, message = action, MESSAGES[action]

    result = api(f'statuses/{head}', payload={
        'context': 'Visual Gate', 'state': state, 'description': message,
    })
    print(f"PR #{number} at {head}: {result['context']} = {result['state']}")


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=['inspect', 'auto', *MESSAGES])
    parser.add_argument('pr', type=int)
    parser.add_argument('head_sha', nargs='?')
    args = parser.parse_args()
    if args.action != 'inspect' and not args.head_sha:
        parser.error('Pass the full PR head SHA for this run')
    try:
        run(args.action, args.pr, args.head_sha)
    except (ValueError, subprocess.CalledProcessError) as error:
        raise SystemExit(str(error))
