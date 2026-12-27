# First connection, version and temperature

[Guide](README.md) · [API index](reference/README.md) · [Troubleshooting](troubleshooting.md)

The commands below run a read-only check from a macOS or Linux terminal using `curl` and Python 3. To run the sequence in one step, see [Run the examples](examples.md).

## 1. Choose the address

Use the same base URL you open in your browser (HTTP defaults to port 80; HTTPS uses port 443; standard ports can be omitted):

```sh
export TS_BASE='http://10.10.99.97'
curl -sS --connect-timeout 5 --max-time 15 "$TS_BASE/api/v1/system/info"
```

If HTTPS is enabled, switch `TS_BASE` to `https://` and ensure your host trusts the device certificate. Use HTTP only on a trusted management network, as it sends credentials in clear text. A reachable controller responds with fields like:

```json
{"code":0,"data":{"app":{"version":"0.8.1","idf_version":"v5.5.7"}}}
```

Seeing `data.app.version` confirms connectivity. If HTML comes back instead, verify the path ends with `/api/v1/system/info`.

## 2. Sign in

Built-in accounts are `admin` and `root` (both start with password `rm01`); use `admin` for routine queries. The snippet below prompts interactively so your password stays out of shell history:

```sh
TS_TOKEN="$(python3 -c 'import getpass,json; print(json.dumps({"username":"admin","password":getpass.getpass()}))' \
  | curl -fsS --max-time 15 -H 'Content-Type: application/json' \
      --data-binary @- "$TS_BASE/api/v1/auth/login" \
  | python3 -c 'import json,sys; r=json.load(sys.stdin); print(r["data"]["token"])')"
test -n "$TS_TOKEN" && echo 'OK'
```

`OK` confirms `data.token` is stored in your shell (`data.session_id` is a numeric session ID and cannot authenticate requests). Five consecutive failed logins lock authentication for 300 seconds.

## 3. Read temperature

```sh
curl -sS --max-time 15 -H "Authorization: Bearer $TS_TOKEN" \
  "$TS_BASE/api/v1/temp/read"
```

```json
{"code":0,"data":{"temperature_c":42.5,"temperature_01c":425,"valid":true,"source":"variable"}}
```

Both fields represent 42.5 °C—use the reading only when `valid=true`. If no valid reading is available, inspect `active_source` and `providers` in `temp.status` (see [Common response models](response-models.md)).

## 4. End the session

Later examples reuse `TS_BASE` and `TS_TOKEN` in the same terminal. Sign out when finished to free the session slot:

```sh
curl -sS --max-time 15 -X POST -H "Authorization: Bearer $TS_TOKEN" \
  "$TS_BASE/api/v1/auth/logout"
unset TS_TOKEN
```

Logout returns `{"success":true}`. After switching between HTTP and HTTPS, update `TS_BASE` and sign in again.
