# Troubleshooting

Each entry starts with the message the page shows under the inputs.

### `Events loaded. Add the coverage map (.sorocov.json) to see lines.`

Events alone only say which probes ran. Add the `<contract>.wasm.sorocov.json` that `sorocov instrument` wrote next to the WASM.

### `No counter events for module <id>. Add events.jsonl (from sorocov test) or test snapshots.`

The map is loaded but no events for its module are. Add `target/sorocov/events.jsonl` or the `test_snapshots` files. If you did, the events came from a different build: instrument, build the tests and run them again, then load the new map and events together.

### `not a sorocov coverage map (expected the .sorocov.json file next to the instrumented WASM)`

The file looked like a map but has no `sorocov` version or `probes`. Check that you picked the `.sorocov.json`, not the contract's spec or a snapshot.

### `coverage map version <n> is newer than this page understands`

The map comes from a newer sorocov. The footer shows the map versions this page reads; use a newer page.

### `events line <n> is not JSON`

`events.jsonl` was cut off or edited. Run `sorocov test` again.

### `no SF: records found; is this an lcov file?`

The file isn't lcov. `cargo llvm-cov` writes lcov with `--lcov --output-path lcov.info`.

### `Nothing in the drop looked like coverage or Rust source.`

Dropped files are sorted by name: `.rs` and `.toml` go to the source view; `.sorocov.json`, `events.jsonl`, `.info`, `.lcov` and `test_snapshots` files to coverage. `target`, `node_modules` and `.git` folders are skipped, so drop the map and events files themselves rather than the workspace.

## No source next to the lines

The page shows line numbers until it has the source. Pick the contract's folder in "Source folder" (or drop it). Paths are matched by their ending, so the folder can be anywhere on your machine.

## Dropping folders doesn't work

Folder drops use `webkitGetAsEntry`, which current Chrome, Edge, Firefox and Safari support. In other browsers, use the pickers.
