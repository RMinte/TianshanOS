"""Classify complete ready traces without assuming B achieved the target."""


def classify(arm, events, *, overflow=False):
    if not __debug__:
        raise RuntimeError("Replay requires assertions")
    assert arm in ("A", "B")
    write, = [t for t, code in events if code == 56]
    codes = [code for t, code in events if t <= write]
    assert codes.count(26) == codes.count(47) == 1
    # When the dispatch point rolled out, only bracket it. No invented timestamp.
    dispatch = 25 if 25 in codes else 23
    if dispatch == 23:
        assert overflow and codes.count(34) == 1 and codes.count(27) == 1
        assert codes.index(26) < codes.index(27) < codes.index(45)
    assert codes.count(dispatch) == 1
    assert codes.index(dispatch) < codes.index(26) < codes.index(45) < codes.index(47)
    handoffs = [k for k in codes if k in (65, 66)]
    assert len(handoffs) == int(arm == "B"), "missing or duplicate transfer decision"
    if handoffs:
        assert codes.index(26) < codes.index(handoffs[0]) < codes.index(45)
    transferred = handoffs == [65]
    fresh = codes.count(40)
    assert fresh == int(not transferred), "unexpected monitor connection count"
    assert not any(k in codes for k in (50, 54, 60, 62)), "non-normal run"
    expected = [31, 32, 33, 34, dispatch, 26]
    # Full ring may drop the launch auth-success event. 24/25 are reachable
    # only after a successful connect. Preserve the gap in the raw counts.
    missing = 34 not in codes[:codes.index(dispatch)]
    if missing and overflow and 24 in codes[:codes.index(dispatch)]:
        expected.remove(34)
    if handoffs:
        expected += handoffs
    count = codes.count(45)
    for i in range(count):
        expected.append(45)
        expected += [40, 31, 32, 33, 34] if i == 0 and fresh else [53]
        expected += [41, 42, 43, 44]
        expected += [46] if i < count - 1 else [67, 47]
    relevant = set(expected) | {40, 53, 65, 66}
    assert [k for k in codes if k in relevant] == expected, "incomplete or reordered SSH trace"
    return dict(
        ssh_stages=[codes.count(k) for k in (31, 32, 33, 34)],
        connections=codes.count(32),
        launch_auth_inferred=missing,
        monitor_connections=fresh,
        handoff=codes.count(65),
        fallback=codes.count(66),
        release=codes.count(67),
    )
