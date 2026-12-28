const {chromium} = require('playwright');

// Only the business suite opts out of WebGL. Preserve caller flags, including TLS pins.
function launchChrome(args = []) {
    return chromium.launch({
        channel: 'chrome',
        headless: true,
        args: process.env.TS_TEST_DISABLE_WEBGL === '1' ? [...args, '--disable-webgl'] : args
    });
}

// Local review images are not inputs to the business assertions.
async function savePreview(target, options) {
    if (!process.env.CI) await target.screenshot(options);
}

async function saveFailure(page) {
    if (!process.env.CI || page.isClosed()) return;
    const path = 'output/browser-failures/' + process.pid + '-' + Date.now() + '.png';
    try {
        await page.screenshot({path, timeout: 3000});
        console.error('Failure screenshot:', path);
    } catch (error) {
        console.error('Screenshot unavailable:', error.message);
    }
}

module.exports = {launchChrome, savePreview, saveFailure};
