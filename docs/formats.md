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

## `events.jsonl`

Written by `sorocov test`, one JSON object per line:

```json
{"module_id": 2864434397, "words": [4294967295, 1048575, 0], "failed_call": false}
```

`words` are the counter words from one flush. `failed_call` is true when the contract call that flushed them failed (a panic or a contract error). The page ORs the words of every line with the same `module_id`.

## Test snapshots (`test_snapshots/**/*.json`)

Soroban writes one per test. The page reads the `events` array and keeps the events whose topics are `[{"symbol": "sorocov"}, {"u32": <module_id>}]`, taking the words from `data.vec[*].u32`:

```json
{
  "event": {
    "body": { "v0": {
      "topics": [{ "symbol": "sorocov" }, { "u32": 2864434397 }],
      "data": { "vec": [{ "u32": 4294967295 }, { "u32": 0 }] }
    } }
  },
  "failed_call": false
}
```

Snapshots only hold each test's last call, so prefer `events.jsonl`, which `sorocov test` writes for every call.

## lcov (`lcov.info`, `*.lcov`)

The page reads:

- `SF:<path>` starts a file;
- `DA:<line>,<count>` marks a line, covered when the count is above zero;
- `end_of_record` ends the file.

Other records (`TN`, `FN`, `FNDA`, `BRDA`, `LF`, `LH`) are ignored for now. Paths are matched to source files and to the other source in a comparison by their longest common suffix, so the absolute prefixes of different machines don't matter.
