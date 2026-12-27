"""Resolve the frozen reviewer's absolute paths in the current checkout."""
import json
from pathlib import Path


def reference_files():
    reference = Path('docs/design/macos27/reference')
    manifest = json.loads((reference / 'manifest.json').read_text())
    for original, digest in manifest.items():
        path = Path(original)
        folder = reference if path.parent.name == 'reference' else Path('output') / path.parent.name
        yield folder / path.name, digest
