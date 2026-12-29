"""CSS compression must preserve calculation and selector syntax."""
import importlib.util
import unittest
import tempfile
import gzip
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location('minify_web', ROOT / 'tools/minify_web.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class CssMinifyTests(unittest.TestCase):
    def test_quoted_css_values_are_literal(self):
        selector = '.modal:not([style*="display:none"]):not([style*="display: none"])'
        content = r'"a \" /* literal */  : b"'
        icon = "url('data:image/svg+xml,<svg viewBox=\"0  0 1 1\"> </svg>')"
        css = f'/* "comment" */ {selector} {{ content: {content}; background: {icon}; }}'
        self.assertEqual(module.minify_css(css), f'{selector}{{content:{content};background:{icon}}}')

    def test_calculation_operators_keep_required_spaces(self):
        result = module.minify_css('.slider { width: calc(100% + 2px); left: calc(50% - 1px); }')
        self.assertIn('calc(100% + 2px)', result)
        self.assertIn('calc(50% - 1px)', result)

    def test_pseudo_class_and_media_negation_remain_distinct(self):
        result = module.minify_css('@media not (hover: hover) { .btn:not(.disabled) { color: red; } }')
        self.assertIn('@media not (hover:hover)', result)
        self.assertIn('.btn:not(.disabled)', result)
        self.assertNotIn(':not (', result)
        self.assertEqual(module.minify_css('@supports not (display: grid) { .a + .b { color: red; } }'),
                         '@supports not (display:grid){.a + .b{color:red}}')


class SpiffsTests(unittest.TestCase):
    def test_precompressed_sibling_and_unpaired_assets(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary) / 'optimized'
            staged = root.parent / 'staged'
            (root / 'lang').mkdir(parents=True)
            raw = root / 'lang/en.json'
            raw.write_bytes(b'{}')
            packed = root / 'lang/en.json.gz'
            packed.write_bytes(gzip.compress(raw.read_bytes()))
            (root / 'font.woff').write_bytes(b'font')
            module.stage_spiffs(root, staged)
            self.assertEqual(raw.read_bytes(), b'{}')
            self.assertFalse((staged / 'lang/en.json').exists())
            self.assertEqual((staged / 'lang/en.json.gz').read_bytes(), packed.read_bytes())
            self.assertEqual((staged / 'font.woff').read_bytes(), b'font')
            packed.write_bytes(gzip.compress(b'stale'))
            with self.assertRaisesRegex(ValueError, 'Gzip differs'):
                module.stage_spiffs(root, root.parent / 'stale')


class AssetVersionTests(unittest.TestCase):
    def test_new_content_changes_all_entry_urls_and_dynamic_loader_together(self):
        with tempfile.TemporaryDirectory(prefix='tianshan-assets-') as temporary:
            root = Path(temporary)
            (root / 'index.html').write_text((ROOT / 'components/ts_webui/frontend/index.html').read_text())
            (root / 'js/lang').mkdir(parents=True)
            (root / 'css').mkdir()
            (root / 'js/api.js').write_text('const value = 1;')
            (root / 'js/lang/en-US.js').write_text('const label = "before";')
            (root / 'css/style.css').write_text('.btn { color: red; }')
            first = module.stamp_assets(temporary)
            html = (root / 'index.html').read_text()
            self.assertEqual(set(re.findall(r'\?v=([^"\']+)', html)), {first})
            self.assertIn("window.TS_ASSET_VERSION = '" + first + "'", html)
            self.assertEqual(module.stamp_assets(temporary), first)
            (root / 'js/lang/en-US.js').write_text('const label = "after";')
            second = module.stamp_assets(temporary)
            self.assertNotEqual(second, first)
            (root / 'css/style.css').write_text('.btn { color: blue; }')
            third = module.stamp_assets(temporary)
            self.assertNotEqual(third, second)
            module.gzip_directory(temporary)
            self.assertEqual(gzip.decompress((root / 'index.html.gz').read_bytes()),
                             (root / 'index.html').read_bytes())


if __name__ == '__main__':
    unittest.main()
