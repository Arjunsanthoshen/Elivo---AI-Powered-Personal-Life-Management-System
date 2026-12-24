import unittest

from app.services.rule_intelligence.normalization import normalize_date


class DateNormalizationTests(unittest.TestCase):
    def test_accepts_indian_dd_mm_yyyy_variants(self):
        self.assertEqual(normalize_date("01/02/2000").value, "2000-02-01")
        self.assertEqual(normalize_date("05-03-2026").value, "2026-03-05")
        self.assertEqual(normalize_date("19.11.1990").value, "1990-11-19")
        self.assertEqual(normalize_date("2026-12-23").value, "2026-12-23")
        self.assertEqual(normalize_date("17 December 2026").value, "2026-12-17")

    def test_leap_years_and_invalid_dates(self):
        self.assertEqual(normalize_date("29/02/2024").value, "2024-02-29")
        self.assertEqual(normalize_date("29/02/2000").value, "2000-02-29")
        self.assertIsNone(normalize_date("29/02/2025"))
        self.assertIsNone(normalize_date("29/02/1900"))
        self.assertIsNone(normalize_date("31/02/2026"))
        self.assertIsNone(normalize_date("01/02/25"))

    def test_accepts_weekday_and_abbreviated_month_formats(self):
        self.assertEqual(normalize_date("Wed 30 DEC 2026").value, "2026-12-30")
        self.assertEqual(normalize_date("Wed, 30 Dec 2026").value, "2026-12-30")
        self.assertEqual(normalize_date("Wednesday 30 December 2026").value, "2026-12-30")
        self.assertEqual(normalize_date("Thu. 03 Sept 2026").value, "2026-09-03")
        self.assertEqual(normalize_date("Fri Dec 30 2026").value, "2026-12-30")
        self.assertEqual(normalize_date("Sun 1st Jan 2027").value, "2027-01-01")
        self.assertIsNone(normalize_date("Wed 31 Feb 2026"))

    def test_flags_us_only_numeric_order_as_ambiguous(self):
        result = normalize_date("11/18/2026")
        self.assertIsNotNone(result)
        self.assertIsNone(result.value)
        self.assertEqual(result.note, "Ambiguous numeric date order")


if __name__ == "__main__":
    unittest.main()
