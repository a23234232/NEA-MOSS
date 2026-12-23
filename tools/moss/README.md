# MOSS offline build

Run from the repository root with Python 3, Rust with the wasm32-unknown-unknown
target, and wasm-bindgen-cli matching Cargo.lock (0.2.120). Set WASM_BINDGEN
to the binary path if it is not on PATH. The MOSS CLI used for verification
was 0.19.3 with sandbox runtime 0.18.0.

    node --test tools/moss/storage.test.mjs
    cargo check --workspace --features moss --target wasm32-unknown-unknown
    python tools/moss/package.py
    moss check dist/VoxWeb-MOSS.zip --permissions=wasm,pointerLock --json
    moss dev dist/VoxWeb-MOSS.zip --permissions=wasm,pointerLock

The package contains only the MOSS page, input and storage adapters, and the
generated WebAssembly and JS bindings. It runs the existing single-player
mode. The separate session backend, room signaling and local asset overrides
are outside this build. The default Trunk build keeps its original storage.

The MOSS host supplies the local asynchronous save API. Settings and binary
world files share a 5 MiB limit including base64 overhead. Existing settings
in the same sandbox can migrate once. A standalone browser origin's OPFS
worlds are not accessible in the sandbox. Wait for writes before reloading.
Use the lobby to remove unneeded worlds if the quota is exhausted.

For a manual smoke test, enter a world, look down, break a block, open Pause
and save. Reload and select the dated world. Check that the edited chunk
and settings return. On a touchscreen, drag the left stick while looking
around with another finger. Tap materials and use Break, Place, Jump and
Down. Rotate the device and verify Pause and Resume. Double-tap Jump to
toggle flight. Short menus and narrow material bars can scroll.
