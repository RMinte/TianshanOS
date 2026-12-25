"""Replay both arms, check pair identities and print measured means."""
import json
import statistics as st
import subprocess
import sys
from pathlib import Path

root = Path(__file__).resolve().parent
assert __debug__, "Enable assertions"


def replay(arm):
    output = subprocess.check_output([sys.executable, root / "replay.py", arm])
    rows = [json.loads(line) for line in output.splitlines()]
    assert len(rows) == 6
    for r in rows:
        r["discovery"] = st.mean(r["poll_est"])
        r["first_ms"] = r["checks_ms"][0]
        r["later_ms"] = st.mean(r["checks_ms"][1:])
        r["wait_ms"] = st.mean(r["gaps"])
        for period in ("fixed", "after", "watch"):
            for key in ("free", "block", "psram", "tasks"):
                for label, value in zip(("min", "median"), r[period][key]):
                    r[f"{period}_{key}_{label}"] = value
    return rows


def summary(rows):
    keys = """fixed_pct click28_pct padded28_pct click_pct duty_after core_ms action_us task_us first_cpu_us later_cpu_us
    initial trigger_latency accepted launch receipt monitor_start prepared first_ms later_ms wait_ms
    checks commands match write user extra discovery dom raf http ws notices queries
    fixed_free_min fixed_free_median fixed_block_min fixed_block_median
    fixed_psram_min fixed_psram_median fixed_tasks_median
    after_free_median after_block_median after_psram_median after_tasks_median""".split()
    result = {}
    for key in keys:
        samples = [r[key] for r in rows if r[key] is not None]
        result[key] = round(st.mean(samples), 3) if samples else None
    for key in ("slow", "errors", "long_frames", "cpu_get_slow", "handoff", "fallback", "release", "launch_auth_inferred", "auth_success_observed", "supplemental_gets", "variables_count"):
        result[key] = sum(r[key] for r in rows)
    for key in ("peak_http", "cpu_get_peak", "variables_peak", "max_frame", "click_error", "err"):
        result[key] = max((r[key] for r in rows if r[key] is not None), default=None)
    result["click_lows"] = {k:min(r["click_"+k+"_min"] for r in rows) for k in ("free","block","psram")}
    result["dispatch_samples"] = sum(r["launch"] is not None for r in rows)
    result["discovery_range"] = [round(st.mean(r["poll_est"][i] for r in rows), 3) for i in (0,1)]
    result["first_samples"] = sum(r["first_cpu_us"] is not None for r in rows)
    result["handshakes"] = sum(r["ssh_stages"][0] for r in rows)
    result["wait_range"] = [op(v for r in rows for v in r["gaps"]) for op in (min,max)]
    result["lowest_sample"] = {k:min(r["fixed"][k][0] for r in rows) for k in ("free","block","psram")}
    result["cpu_get_at_slowest_variables"] = max(rows, key=lambda r:r["variables_peak"])["variables_overlap_cpu_ms"]
    return result


if __name__ == "__main__":
    a, b = map(replay, "AB")
    assert [x["s"] for x in a] == [28.5, 29.8, 30, 30.3, 31.5, 33]
    reference = json.loads((root.parent / "phase33/A/browser.json").read_text())
    assert [(x["s"], x["sha256"]) for x in a] == [(r["s"], r["sha256"]) for r in reference]
    pairs = []
    for x, y in zip(a, b):
        assert (x["s"], x["sha256"]) == (y["s"], y["sha256"])
        pairs.append(dict(s=x["s"], **{
            k: [x[k], y[k], round(y[k]-x[k], 3)]
            for k in ("extra", "discovery", "fixed_pct", "core_ms", "task_us", "checks", "raf")
        }))
    print(json.dumps(dict(A=summary(a), B=summary(b), pairs=pairs), indent=2))
