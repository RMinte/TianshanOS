"""Bounded policy and emitted-resource regressions; no GitHub writes or devices."""
import gzip
import importlib.util
import json
import os
import re
from pathlib import Path
import subprocess
import tempfile
import unittest

import yaml

ROOT = Path(__file__).resolve().parents[2]

def load(name):
    spec = importlib.util.spec_from_file_location(name, ROOT / 'tools/ci' / (name + '.py'))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

profile, gate, web, release = [load(name) for name in ('check_profile', 'check_gate', 'check_web_artifacts', 'check_release_state')]

class PolicyTests(unittest.TestCase):
    def test_workflow_gates_each_browser_group(self):
        workflow = yaml.safe_load((ROOT / '.github/workflows/build.yml').read_text())
        self.assertEqual(workflow['concurrency']['cancel-in-progress'], "${{ github.event_name == 'pull_request' }}")
        jobs = workflow['jobs']
        self.assertEqual(set(jobs['ci-gate']['needs']), {'changes', *gate.REQUIRED})
        self.assertTrue({'web-tests', 'build', 'runtime-tests', 'web-artifacts'} <= set(gate.REQUIRED))
        for group in ('core', 'operations', 'automation'):
            name = 'web-' + group
            self.assertIn(name, gate.REQUIRED)
            steps = jobs[name]['steps']
            self.assertEqual([step['with']['group'] for step in steps
                              if step.get('uses') == './.github/actions/web-browser'], [group])

    def test_runtime_inputs_are_prepared_on_a_fresh_runner(self):
        jobs = yaml.safe_load((ROOT / '.github/workflows/build.yml').read_text())['jobs']
        runtime = jobs['runtime-tests']
        self.assertEqual(set(runtime['needs']), {'changes', 'build', 'web-tests'})
        commands = '\n'.join(step.get('run', '') for step in runtime['steps'])
        sparse = commands.split('sparse-checkout set ', 1)[1].splitlines()[0].split()
        referenced=set()
        for fixture in (ROOT/'tests/runtime').glob('*.py'):
            referenced.update(re.findall(r'components/([A-Za-z0-9_-]+)/',fixture.read_text()))
        sdk={name for name in referenced if not name.startswith(('ts_','ch405','espressif__'))}
        self.assertNotIn('$IDF_PATH/components/json', commands)
        self.assertNotIn('json', sdk)
        self.assertTrue(sdk <= {path.split('/')[1] for path in sparse},'Missing SDK runtime sources: '+str(sorted(sdk-{path.split('/')[1] for path in sparse})))

        def artifact(job, action):
            return next(step['with'] for step in jobs[job]['steps']
                        if step.get('uses', '').startswith('actions/' + action + '-artifact@')
                        and step['with']['name'] == 'runtime-dependencies-${{ github.sha }}')
        self.assertEqual(artifact('runtime-tests', 'download')['path'], 'managed_components')
        upload = artifact('build', 'upload')
        self.assertIn('managed_components/espressif__esp_websocket_client/', upload['path'])
        self.assertIn('managed_components/espressif__cjson/cJSON/', upload['path'])
        self.assertIs(upload['include-hidden-files'], True)
        self.assertEqual(upload['if-no-files-found'], 'error')

    def test_events_keep_main_release_and_force_full(self):
        cases = [
            ('RMinte/TianshanOS','push','refs/heads/main',{},True),
            ('RMinte/TianshanOS','push','refs/heads/develop',{},False),
            ('massif-01/TianshanOS','push','refs/heads/main',{},False),
            ('RMinte-AI/TianshanOS','push','refs/heads/main',{},False),
            ('RMinte/TianshanOS','push','refs/tags/v0.6.1',{},True),
            ('RMinte/TianshanOS','release','refs/tags/v0.6.1',{'action':'published'},True),
            ('RMinte/TianshanOS','workflow_dispatch','refs/heads/main',{},False),
        ]
        for repo,event,ref,payload,publish in cases:
            with self.subTest(repo=repo,event=event):
                self.assertEqual(profile.classify(repo,event,ref,payload,['main/main.c']),{'run_full':True,'publish_release':publish})

    def test_main_publishes_only_when_firmware_changes(self):
        non_firmware = [
            'README.md', 'README_EN.md', '.github/copilot-instructions.md', '.github/workflows/build.yml',
            'docs/guides/image.png', 'docs/tools/build.mjs', 'help/security-guide.mdx',
            'assets/banner.png', 'tests/ci/test_policy.py', 'tools/ci/check_profile.py',
        ]
        for paths, publish in [([], False), (non_firmware, False), (['version.txt'], True),
                               (non_firmware + ['components/ts_webui/web/css/style.css'], True)]:
            with self.subTest(paths=paths):
                result = profile.classify(profile.UPSTREAM, 'push', 'refs/heads/main', {}, paths)
                self.assertEqual(result, {'run_full': True, 'publish_release': publish})

    def test_only_known_document_pr_is_light(self):
        for paths,full in [(['README.md','docs/ci/plan.md'],False),([],True),
                           (['README.md','app.c'],True),(['docs/vendor.json'],True),
                           (['.github/workflows/build.yml'],True),(['app.c','docs/app.md'],True)]:
            with self.subTest(paths=paths):
                self.assertEqual(profile.classify(profile.UPSTREAM,'pull_request','refs/pull/1/merge',{},paths),{'run_full':full,'publish_release':False})
        with self.assertRaises(ValueError):
            profile.classify(profile.UPSTREAM,'pull_request','refs/pull/1/merge',{})

    def test_git_diff_keeps_both_rename_paths_and_deletions(self):
        with tempfile.TemporaryDirectory() as folder:
            def git(*args):
                return subprocess.check_output(['git','-C',folder,*args],text=True).strip()
            git('init','-q');git('config','user.email','fixture@example.invalid');git('config','user.name','Fixture')
            root=Path(folder);(root/'code.c').write_text('int existing;\n');(root/'gone.c').write_text('int removed;\n')
            git('add','.');git('commit','-qm','before');base=git('rev-parse','HEAD')
            (root/'docs').mkdir();git('mv','code.c','docs/code.md');git('rm','gone.c');git('commit','-qm','after')
            from unittest.mock import patch
            original=subprocess.check_output;head=git('rev-parse','HEAD')
            with patch.object(profile.subprocess,'check_output',side_effect=lambda args:original(args,cwd=folder)):
                paths=profile.changed_paths(base,head)
            self.assertEqual(set(paths),{'code.c','docs/code.md','gone.c'})

    def test_document_pr_ignores_changes_only_on_advanced_main(self):
        with tempfile.TemporaryDirectory() as folder:
            def git(*args):
                return subprocess.check_output(['git','-C',folder,*args],text=True).strip()
            git('init','-q','-b','main');git('config','user.email','fixture@example.invalid');git('config','user.name','Fixture')
            root=Path(folder);(root/'README.md').write_text('Original documentation\n');(root/'main.c').write_text('int original;\n')
            git('add','.');git('commit','-qm','A: common start');start=git('rev-parse','HEAD')
            (root/'main.c').write_text('int main_only;\n')
            git('commit','-qam','B: main code change');base=git('rev-parse','HEAD')
            git('checkout','-qb','docs',start)
            (root/'README.md').write_text('Updated documentation\n')
            git('commit','-qam','C: documentation change');head=git('rev-parse','HEAD')
            previous=Path.cwd()
            try:
                os.chdir(folder)
                paths=profile.changed_paths(base,head)
                pushed = profile.changed_paths(base, head, merge_base=False)
            finally:
                os.chdir(previous)
            self.assertEqual(paths,['README.md'])
            self.assertEqual(set(pushed), {'README.md', 'main.c'})
            self.assertEqual(profile.classify(profile.UPSTREAM,'pull_request','refs/pull/1/merge',{},paths),
                             {'run_full':False,'publish_release':False})

    def needs(self,full=True):
        return {'changes':{'result':'success','outputs':{'run_full':str(full).lower(),'publish_release':'false'}},
                **{job:{'result':'success' if full else 'skipped'} for job in gate.REQUIRED}}

    def test_gate_requires_selected_success_and_current_run_not_cancelled(self):
        for full in (True,False):
            gate.check_gate(self.needs(full),False)
        for job in gate.REQUIRED:
            for result in ('failure', 'cancelled', 'skipped'):
                needs = self.needs()
                needs[job]['result'] = result
                with self.subTest(job=job, result=result), self.assertRaises(ValueError):
                    gate.check_gate(needs, False)
        with self.assertRaises(ValueError):gate.check_gate(self.needs(),True)
        n=self.needs();n['changes']['result']='failure'
        with self.assertRaises(ValueError):gate.check_gate(n,False)
        for missing in (None,'yes'):
            n=self.needs();n['changes']['outputs']['run_full']=missing
            with self.assertRaises(ValueError):gate.check_gate(n,False)
        n=self.needs(False);n['changes']['outputs']['publish_release']='true'
        with self.assertRaises(ValueError):gate.check_gate(n,False)
        n=self.needs(False);n['build']['result']='success'
        with self.assertRaises(ValueError):gate.check_gate(n,False)

    def test_same_version_release_only_advances_on_main_to_descendant(self):
        for status in ('ahead','behind','diverged','identical',None):
            def get(path):
                if '/releases/' in path:return {'tag_name':'v0.6.3'}
                if '/compare/' in path:return {'status':status} if status else None
                return {'object':{'type':'commit','sha':'old'}}
            if status=='ahead':
                state=release.prepare_release(profile.UPSTREAM,'main','v0.6.3','new',get)
                self.assertTrue(state[0]);self.assertTrue(state[2])
            else:
                with self.assertRaises(ValueError):release.prepare_release(profile.UPSTREAM,'main','v0.6.3','new',get)
            for mode in ('tag','published'):
                with self.assertRaises(ValueError):release.prepare_release(profile.UPSTREAM,mode,'v0.6.3','new',get)

    def test_tag_write_disallows_force(self):
        from unittest.mock import patch,MagicMock
        response=MagicMock();response.__enter__.return_value.read.return_value=json.dumps({'object':{'sha':'new'}}).encode()
        with patch.dict('os.environ',{'GH_TOKEN':'fixture'}),patch.object(release.urllib.request,'urlopen',return_value=response) as call:
            release.advance_tag(profile.UPSTREAM,'v0.6.3','new')
            request=call.call_args.args[0]
            self.assertEqual(request.method,'PATCH');self.assertEqual(json.loads(request.data),{'sha':'new','force':False})

    def test_preflight_outputs_existing_release_for_the_upload_route(self):
        from unittest.mock import patch
        version = (ROOT / 'version.txt').read_text().strip()
        tag = f'v{version}'
        for existing in (True,False):
            with self.subTest(existing=existing),tempfile.TemporaryDirectory() as folder:
                output=Path(folder)/'outputs'
                env={'GITHUB_EVENT_NAME':'push','GITHUB_REF':'refs/heads/main',
                     'BUILD_VERSION':f'{version}+fixture','BUILD_COMMIT':'new',
                     'GITHUB_REPOSITORY':profile.UPSTREAM,'GITHUB_OUTPUT':str(output)}
                with patch.dict(os.environ,env),patch.object(release,'validate_security_artifacts',return_value={'version':env['BUILD_VERSION']}),patch.object(release.subprocess,'check_output',return_value='new\n'),patch.object(release,'prepare_release',return_value=(existing,'fixture',existing)),patch.object(release,'advance_tag') as advance:
                    release.main()
                self.assertEqual(output.read_text(),f'tag={tag}\nexisting_release={str(existing).lower()}\n')
                if existing:advance.assert_called_once_with(profile.UPSTREAM,tag,'new')
                else:advance.assert_not_called()

    def test_main_new_release_allows_absent_tag_but_refuses_wrong_commit(self):
        state=release.prepare_release(profile.UPSTREAM,'main','v0.6.1','new',lambda path:None)
        self.assertFalse(state[0]);self.assertFalse(state[2])
        for commit in ('new','old'):
            def get(path):return None if '/releases/' in path else {'object':{'type':'commit','sha':commit}}
            if commit=='new':self.assertFalse(release.prepare_release(profile.UPSTREAM,'main','v0.6.1','new',get)[0])
            else:
                with self.assertRaises(ValueError):release.prepare_release(profile.UPSTREAM,'main','v0.6.1','new',get)

    def test_published_upload_and_query_errors(self):
        def get(path):return {'tag_name':'v0.6.1'} if '/releases/' in path else {'object':{'type':'commit','sha':'new'}}
        for mode in ('published','tag'):
            self.assertFalse(release.prepare_release(profile.UPSTREAM,mode,'v0.6.1','new',get)[0])
        def broken(path):raise RuntimeError('GitHub query failed')
        with self.assertRaises(RuntimeError):release.prepare_release(profile.UPSTREAM,'main','v0.6.1','new',broken)
        from unittest.mock import patch
        import urllib.error
        for status in (404,403,500):
            with patch.dict('os.environ',{'GH_TOKEN':'fixture'}),patch.object(release.urllib.request,'urlopen',side_effect=urllib.error.HTTPError('https://api.github.com/fixture',status,'fixture',{},None)):
                if status==404:self.assertIsNone(release.query('fixture'))
                else:
                    with self.assertRaises(RuntimeError):release.query('fixture')

class ArtifactTests(unittest.TestCase):
    def test_required_gzip_and_emitted_syntax(self):
        with tempfile.TemporaryDirectory() as folder:
            root=Path(folder)
            for name in web.ESSENTIAL:
                p=root/name;p.parent.mkdir(parents=True,exist_ok=True);p.write_text('const fixture = 1;' if p.suffix=='.js' else '<p>fixture</p>' if p.suffix=='.html' else 'p{color:red}')
                Path(str(p)+'.gz').write_bytes(gzip.compress(p.read_bytes()))
            web.check_web(root)
            packed=root/'index.html.gz';correct=packed.read_bytes();packed.unlink()
            with self.assertRaisesRegex(ValueError,'Missing required gzip'):web.check_web(root)
            packed.write_bytes(gzip.compress(b'wrong'))
            with self.assertRaisesRegex(ValueError,'Gzip differs'):web.check_web(root)
            packed.write_bytes(correct);js=root/'js/workbench.js';js.write_text('const = ;');Path(str(js)+'.gz').write_bytes(gzip.compress(js.read_bytes()))
            with self.assertRaises(subprocess.CalledProcessError):web.check_web(root)

    def test_spiffs_contains_only_selected_files_and_checks_inflated_js(self):
        with tempfile.TemporaryDirectory() as folder:
            optimized = Path(folder) / 'web_optimized'
            staged = Path(folder) / 'web_spiffs'
            for name in web.ESSENTIAL:
                for root in (optimized, staged):
                    p = root / name
                    p.parent.mkdir(parents=True, exist_ok=True)
                    Path(str(p) + '.gz').write_bytes(gzip.compress(b'const valid = 1;', mtime=0))
                (optimized / name).write_bytes(b'const valid = 1;')
            for root in (optimized, staged):
                (root / 'favicon.ico').write_bytes(b'icon')
            web.check_web(staged)
            web.check_staging(optimized, staged)
            raw = staged / 'js/workbench.js'
            raw.write_bytes(b'const valid = 1;')
            with self.assertRaisesRegex(ValueError, 'Duplicate'):
                web.check_web(staged)
            with self.assertRaisesRegex(ValueError, 'file set'):
                web.check_staging(optimized, staged)
            raw.unlink()
            (staged / 'favicon.ico').unlink()
            with self.assertRaisesRegex(ValueError, 'file set'):
                web.check_staging(optimized, staged)
            (staged / 'favicon.ico').write_bytes(b'different')
            with self.assertRaisesRegex(ValueError, 'content'):
                web.check_staging(optimized, staged)
            (staged / 'js/workbench.js.gz').write_bytes(gzip.compress(b'const = ;'))
            with self.assertRaises(subprocess.CalledProcessError):
                web.check_web(staged)
            (staged / 'js/workbench.js.gz').unlink()
            with self.assertRaisesRegex(ValueError, 'Missing required gzip'):
                web.check_web(staged)

    def test_www_must_exist_and_be_mapped_in_same_build(self):
        with tempfile.TemporaryDirectory() as folder:
            root=Path(folder);(root/'flasher_args.json').write_text(json.dumps({'flash_files':{'0x6a0000':'www.bin'}}))
            with self.assertRaises(ValueError):web.check_build(root)
            (root/'www.bin').write_bytes(b'fixture');web.check_build(root)
            (root/'flasher_args.json').write_text(json.dumps({'flash_files':{}}))
            with self.assertRaises(ValueError):web.check_build(root)

if __name__=='__main__':unittest.main()
