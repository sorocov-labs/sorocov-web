# sorocov-web

A browser viewer for [sorocov](https://github.com/sorocov-labs/sorocov) coverage reports: line coverage for Soroban contracts, measured on the compiled WASM your tests actually run.

Open the page, drop in what sorocov wrote (files or a whole folder, anywhere on the page), and see your contract's source with every line marked covered or not. Nothing is uploaded: files are read in your browser.

**Try it:** run it locally (below) and press **Load the example**, which loads the counter contract from sorocov's `examples/`.

## What it shows

- **Per-file coverage:** lines hit / total, a bar, and the uncovered line ranges. Sort by path, coverage or uncovered lines, and filter by path.
- **Annotated source:** add your contract folder and each line is marked ✓ or ✗. Lines with no code of their own are left plain. Jump between uncovered blocks with the buttons or the `n` / `p` keys, and share a line with its `#L<n>` link.
- **Functions:** how many basic blocks of each WASM function ran.
- **Native vs WASM:** load sorocov's coverage together with an `lcov.info` from `cargo llvm-cov` (or any two lcov files), and the page lists the lines only one of them reaches. Code your native tests cover but the deployed WASM never runs in tests, or the other way round, is what this view is for. A gap report at the top lists those line ranges per file, links to them, and copies as Markdown for an issue or PR. Name the two sources to make the labels readable.

## Inputs

| File | Where it comes from |
|---|---|
| `<contract>.wasm.sorocov.json` | `sorocov instrument`, next to the instrumented WASM |
| `events.jsonl` | `sorocov test` (`target/sorocov/events.jsonl`) |
| `test_snapshots/*.json` | Soroban test snapshots (the last call of each test) |
| `lcov.info`, `*.lcov` | `sorocov report --format lcov`, `cargo llvm-cov --lcov`, or any lcov file |
| `*.gz` | Any of the above, gzipped (as CI artifacts often are) |

Files are recognised by their content, so a renamed map or lcov file still loads. A file that can't be read is named in the status line, and the others still load.

The page reads the same public formats the CLI writes (see "Public formats" in sorocov's CONTRIBUTING.md), and CI checks that its numbers match the CLI's on the example, line for line.

## Run it

```sh
npm ci --ignore-scripts
npm run dev        # http://localhost:5173
npm run build      # static site in dist/
npm run smoke      # checks the coverage code against the CLI's output
```

## Docs

- [Input formats](docs/formats.md): the files the page reads, field by field.
- [Troubleshooting](docs/troubleshooting.md): what each status message means.

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) for the module map, and [ISSUES.md](ISSUES.md) for the open work. Security problems go through [SECURITY.md](SECURITY.md).

## License

Apache-2.0
