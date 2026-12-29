# Input formats

What the page reads, and which parts of each file it uses. The CLI writes these files; its `src/map.rs` and `src/report.rs` are the reference.

## Coverage map (`<contract>.wasm.sorocov.json`)

Written by `sorocov instrument` next to the instrumented WASM.

| Field | Type | Meaning |
|---|---|---|
| `sorocov` | number | Map format version. The page reads the versions shown in its footer and refuses newer ones. |
| `module_id` | number | First 4 bytes of the original WASM's SHA-256, as a big-endian u32. Events carry it to say which contract they came from. |
| `wasm_sha256` | string | SHA-256 of the WASM before instrumentation, hex. |
| `words` | number | Number of 32-bit counter words. |
| `flush` | `"exit"` or `"calls"` | When the contract reports its counters. |
| `files` | string[] | Source file paths from the DWARF line tables. |
| `functions` | string[] | Function names. |
| `probes` | object[] | One per basic block: `{ "function": <index>, "lines": [[<file index>, <line>], ...] }`. |

Probe `i` is bit `i % 32` of counter word `i / 32`. A line is covered when any probe that lists it has its bit set in any event. Lines no probe lists have no code and are left out.
