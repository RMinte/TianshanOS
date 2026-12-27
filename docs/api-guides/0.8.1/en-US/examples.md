# Run the examples

[Guide](README.md) · [API index](reference/README.md) · [Troubleshooting](troubleshooting.md)

The examples [rm01.py](../examples/rm01.py) and [subscribe.js](../examples/subscribe.js) require only Python 3.9+ with no third-party dependencies. From the examples directory, set your device address and run:

```sh
export TS_BASE='http://10.10.99.97'
python3 rm01.py status "$TS_BASE"
```

## 1. Read a single device

After prompting for your `admin` password, the script prints version, temperature, and fan state, then signs out (inspect `temp.status` if temperature is `null`). For HTTPS with a private CA, pass your verified PEM file via `--ca`:

```sh
python3 rm01.py --ca device-ca.pem status https://controller.example.com
```

## 2. Inventory a fleet

```sh
python3 rm01.py fleet "$TS_BASE" http://192.0.2.10
```

Queries public `system.info` on each host, printing address, version, and uptime in milliseconds. Individual failures do not halt the scan, and the script exits nonzero if any device failed.

## 3. Watch live fan data in the browser

Load [subscribe.js](../examples/subscribe.js) as a classic script from a page on the same origin as your management endpoint (`location.origin` selects WS or WSS automatically; default firmware enforces browser `Origin` checks, so opening a local HTML file or calling cross-origin will be rejected):

```js
const stopWatching = watchRM01(location.origin, event => {
  if (event.type === "data") console.table(event.data.fans)
  else console.log(event.type)
})
```

Call `stopWatching()` before leaving the page. Disconnects trigger exponential backoff between 1 and 30 seconds. Pass a third argument (an async function returning a valid token) to watch service changes instead—refresh `automation.services.list` on `refresh_services`, and sign back in on `login_required`.

## 4. Inspect a rule and follow its run

```sh
python3 rm01.py rule "$TS_BASE" example-rule
```

By default this only reads the active configuration version and run history. Once you have reviewed the rule’s actions, append `--trigger CURRENT_VERSION` to execute it, then drop the flag to inspect the resulting run (see [Start a model and confirm readiness](automation.md)).

## 5. Upload and verify a file

> **Note**: This example writes a small test file under `/sdcard/examples/` on the SD card, verifies its bytes via download, and leaves it in place for inspection.

```sh
python3 rm01.py upload "$TS_BASE" example.png
```

## 6. Preflight an update

Supply the official SHA-256 digests from the release notes. The script reads partition and lock status and checks local file sizes and digests **without uploading images or rebooting the device**. Proceed with the [update workflow](transfers.md) once preflight passes.

```sh
python3 rm01.py check "$TS_BASE" TianshanOS.bin www.bin \
  PUBLISHER_APP_SHA256 PUBLISHER_WWW_SHA256
```

For long-running deployments, see [Keep an integration running](operations.md).
