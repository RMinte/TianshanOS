const {readdirSync} = require('node:fs');
const {spawnSync} = require('node:child_process');

const groups = {
    visual: [
        'tests/prompts/glass-controls.browser.test.cjs',
        'tests/prompts/glass-files.browser.test.cjs',
        'tests/prompts/glass-panels.browser.test.cjs',
        'tests/prompts/glass-password.browser.test.cjs',
        'tests/prompts/glass-theme.browser.test.cjs',
        'tests/prompts/glass-workflows.browser.test.cjs',
    ],
    core: [
        'tests/prompts/login-gate.browser.test.cjs',
        'tests/prompts/api-methods.browser.test.cjs',
        'tests/prompts/browser.test.cjs',
        'tests/prompts/ownership.browser.test.cjs',
        'tests/prompts/input-repair.browser.test.cjs',
        'tests/prompts/failure-messages.browser.test.cjs',
        'tests/prompts/flows.browser.test.cjs',
        'tests/macos27/ui-correction.browser.cjs',
        'tests/prompts/device-names.browser.test.cjs',
        'tests/prompts/toast-layout.browser.test.cjs',
        'tests/prompts/origin.browser.test.cjs',
        'tests/prompts/snow-ridge-remediation.browser.test.cjs',
        'tests/prompts/brand-easter-egg.browser.test.cjs',
    ],
    operations: [
        'tests/prompts/security.browser.test.cjs',
        'tests/prompts/ssh-copyid-cache.browser.test.cjs',
        'tests/prompts/ssh-fingerprint.browser.test.cjs',
        'tests/prompts/key-generation.browser.test.cjs',
        'tests/prompts/key-generation-cache.browser.test.cjs',
        'tests/prompts/lpmu-lifecycle.browser.test.cjs',
        'tests/prompts/ota.browser.test.cjs',
        'tests/prompts/sd-preparation.browser.test.cjs',
        'tests/prompts/file-images.browser.test.cjs',
        'tests/prompts/files-v3.browser.test.cjs',
        'tests/prompts/ws-input.browser.test.cjs',
        'tests/prompts/proxy-samples.browser.test.cjs',
    ],
    automation: [
        'tests/prompts/widgets-layout.test.cjs',
        'tests/prompts/condition-editor.browser.test.cjs',
        'tests/prompts/configuration.browser.test.cjs',
        'tests/prompts/configuration-lifecycle.browser.test.cjs',
        'tests/prompts/widget-config.browser.test.cjs',
        'tests/prompts/source-test-lifecycle.browser.test.cjs',
        'tests/prompts/service-runs.browser.test.cjs',
        'tests/prompts/exec-results.browser.test.cjs',
    ],
};

// Packaged tests require an emitted firmware image. xterm has its own offline step.
const all = Object.values(groups).flat();
const expected = readdirSync(__dirname)
    .filter(name => name.endsWith('.browser.test.cjs') && name !== 'packaged.browser.test.cjs')
    .map(name => 'tests/prompts/' + name);
expected.push('tests/prompts/browser.test.cjs', 'tests/prompts/widgets-layout.test.cjs',
              'tests/macos27/ui-correction.browser.cjs');
require('node:assert/strict').deepEqual([...all].sort(), expected.sort(), 'Check browser test group membership');

const group = process.argv[2];
const files = group ? groups[group] : all;
if (!Array.isArray(files) || !files.length) throw new Error('Unknown or empty group: ' + group);
console.log('Browser tests:', group || 'all', files.length, 'files');
const result = spawnSync(process.execPath, ['--test', '--test-concurrency=2', ...files], {stdio: 'inherit'});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
