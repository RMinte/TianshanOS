"""Check the visual status decisions without writing to GitHub."""
import io
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import call, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'tools/ci'))
import visual_gate as gate

HEAD = 'a' * 40
PR = {'state': 'open', 'head': {'sha': HEAD}, 'base': {'ref': 'main', 'sha': 'b' * 40},
      'changed_files': 2}
DOC = {'filename': 'docs/guide.md', 'status': 'modified'}
HAL = {'filename': 'components/ts_hal/src/ts_gpio.c', 'status': 'modified'}
UI = {'filename': 'components/ts_webui/web/index.html', 'status': 'modified'}


class VisualGateTests(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch('sys.stdout', new_callable=io.StringIO))

    @patch.object(gate, 'api')
    def test_complete_exemption_writes_only_the_pr_head(self, api):
        api.side_effect = [PR, [[DOC], [HAL]], PR, {'context': 'Visual Gate', 'state': 'success'}]
        gate.run('auto', 7, HEAD)
        self.assertEqual(api.call_args_list[1], call('pulls/7/files?per_page=100', pages=True))
        self.assertEqual(api.call_args.args, ('statuses/' + HEAD,))
        payload = api.call_args.kwargs['payload']
        self.assertEqual((payload['context'], payload['state']), ('Visual Gate', 'success'))

    def test_ui_incomplete_and_renamed_paths_never_write_automatic_status(self):
        moved = dict(DOC, status='renamed', previous_filename=UI['filename'])
        for files in ([DOC, UI], [DOC], [DOC, moved], [DOC, dict(HAL, filename='tools/minify_web.py')]):
            with self.subTest(files=files), patch.object(gate, 'api', side_effect=[PR, [files]]) as api:
                gate.run('auto', 7, HEAD)
                self.assertEqual(api.call_count, 2)

    def test_changed_head_blocks_manual_and_in_flight_automatic_writes(self):
        updated = dict(PR, head={'sha': 'c' * 40})
        for action, replies in [('success', [updated]), ('auto', [PR, [[DOC, HAL]], updated])]:
            with self.subTest(action=action), patch.object(gate, 'api', side_effect=replies):
                with self.assertRaises(ValueError):
                    gate.run(action, 7, HEAD)

    @patch.object(gate.subprocess, 'check_output')
    def test_manual_status_requires_dedicated_token_and_targets_tested_head(self, gh):
        with patch.dict(gate.os.environ, {'TS_VISUAL_GATE_TOKEN': '', 'GH_TOKEN': 'interactive'}):
            gh.return_value = json.dumps(PR)
            with self.assertRaisesRegex(ValueError, 'TS_VISUAL_GATE_TOKEN'):
                gate.run('success', 7, HEAD)
            self.assertEqual(gh.call_count, 1)  # Read PR metadata only.
        for state in ('pending', 'success', 'failure', 'error'):
            with self.subTest(state=state), patch.dict(gate.os.environ, TS_VISUAL_GATE_TOKEN='fixture'):
                gh.side_effect = [json.dumps(PR), json.dumps({'context': 'Visual Gate', 'state': state})]
                gate.run(state, 7, HEAD)
                command = gh.call_args.args[0]
                self.assertIn('repos/RMinte/TianshanOS/statuses/' + HEAD, command)
                self.assertIn('POST', command)
                self.assertEqual(gh.call_args.kwargs['env']['GH_TOKEN'], 'fixture')
                self.assertEqual(json.loads(gh.call_args.kwargs['input'])['state'], state)
