"""Package only the offline MOSS entry, storage adapter and generated bindings."""
from pathlib import Path
from subprocess import run
from zipfile import ZipFile, ZIP_DEFLATED
import os

root = Path(__file__).resolve().parents[2]
output = root / 'target' / 'moss'
run(['cargo', 'build', '--locked', '--release', '--target', 'wasm32-unknown-unknown',
     '--features', 'moss'], cwd=root, check=True)
run([os.environ.get('WASM_BINDGEN', 'wasm-bindgen'), '--target', 'web', '--no-typescript',
     '--out-dir', output, root / 'target/wasm32-unknown-unknown/release/nea_web.wasm'], check=True)
package = root / 'dist' / 'VoxWeb-MOSS.zip'
package.parent.mkdir(exist_ok=True)
with ZipFile(package, 'w', ZIP_DEFLATED) as archive:
    for path in (root / 'tools/moss/index.html', root / 'tools/moss/storage.js', root / 'tools/moss/controls.js',
                 output / 'nea_web.js', output / 'nea_web_bg.wasm'):
        if path.name == 'nea_web.js':
            # MOSS loads wasm through package fetch, not a module-relative URL.
            source = path.read_text(encoding='utf8')
            fallback = "module_or_path = new URL('nea_web_bg.wasm', import.meta.url);"
            if source.count(fallback) != 1:
                raise RuntimeError('Review wasm-bindgen initialization before packaging')
            archive.writestr(path.name, source.replace(fallback, "throw Error('Missing WASM bytes');"))
        else:
            archive.write(path, path.name)
print(package)
