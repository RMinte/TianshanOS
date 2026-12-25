"""Synthetic event sequences only. No measurements or device calls."""
import unittest
from connection_trace import classify


def trace(decision=None):
    connect = [31, 32, 33, 34]
    first = [53] if decision == 65 else [40, *connect]
    checks = [41, 42, 43, 44]
    codes = [*connect, 25, 26] + ([decision] if decision else [])
    codes += [45, *first, *checks, 46, 48, 45, 53, *checks, 67, 47, 56, 55]
    codes += [60, *connect, 61]
    return list(enumerate(codes))


class TraceTest(unittest.TestCase):
    def test_normal_and_fallback(self):
        for decision, total in ((None, 2), (65, 1), (66, 2)):
            r = classify("B" if decision else "A", trace(decision))
            self.assertEqual(r["connections"], total)
            self.assertEqual(r["monitor_connections"], total - 1)
            self.assertEqual(r["fallback"], int(decision == 66))
            self.assertEqual(r["ssh_stages"], [total] * 4)

    def test_missing_or_duplicate_event(self):
        for decision in (65, 66):
            rows = trace(decision)
            for i, (_, code) in enumerate(rows):
                if code == 56:
                    break
                if code == 48:
                    continue
                for change in ([], [rows[i]] * 2):
                    with self.assertRaises((AssertionError, ValueError)):
                        classify("B", rows[:i] + change + rows[i+1:])

    def test_overflow_reports_gap_without_fabricating_auth(self):
        rows = trace(None)
        rows[3] = (3, 24)
        with self.assertRaises(AssertionError):
            classify("A", rows)
        result = classify("A", rows, overflow=True)
        self.assertTrue(result["launch_auth_inferred"])
        self.assertEqual(result["ssh_stages"], [2, 2, 2, 1])
        self.assertEqual(result["connections"], 2)
        with self.assertRaises(AssertionError):
            classify("A", rows[:3] + rows[4:], overflow=True)

    def test_missing_dispatch_requires_bracketing(self):
        rows = trace(65)
        rows[4] = (4, 23)
        rows.insert(6, (5, 27))
        with self.assertRaises(AssertionError):
            classify("B", rows)
        self.assertEqual(classify("B", rows, overflow=True)["connections"], 1)

    def test_unexpected_connection(self):
        rows = trace(65)
        with self.assertRaises(AssertionError):
            classify("B", rows[:8] + [(7, k) for k in (31, 32, 33, 34)] + rows[8:])


if __name__ == "__main__":
    unittest.main()
