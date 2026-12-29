// Checks the comparison code: matching files recorded under different
// path prefixes, and the gap report. Run by `npm run smoke`.
import { bestMatch, compare, gaps, gapsMarkdown, unmatched } from "../web/src/coverage.ts";

let failed = false;
const check = (ok, msg) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${msg}`);
  if (!ok) failed = true;
};
const file = (path, entries) => ({ path, lines: new Map(entries) });

// Two crates with a src/lib.rs each, recorded under different prefixes by
// the two tools.
const native = [
  file("/home/u/ws/counter/src/lib.rs", [[1, true], [2, true]]),
  file("/home/u/ws/token/src/lib.rs", [[1, true], [2, false]]),
];
const wasm = [
  file("/runner/work/ws/counter/src/lib.rs", [[1, true], [2, false]]),
  file("/runner/work/ws/token/src/lib.rs", [[1, false], [2, false]]),
  file("/runner/work/ws/extra/src/util.rs", [[1, true]]),
];
check(bestMatch(native[1].path, wasm) === wasm[1], "token/src/lib.rs matches token, not counter");
check(bestMatch(native[0].path, wasm) === wasm[0], "counter/src/lib.rs matches counter");
const cmp = compare(native, wasm);
check(cmp[1].lines.get(1) === "only-a", "token line 1 is native-only");
check(JSON.stringify(unmatched(native, wasm)) === JSON.stringify(["/runner/work/ws/extra/src/util.rs"]), "extra/src/util.rs is unmatched");

const list = gaps(cmp);
check(list.length === 2, `${list.length} files have gaps`);
const md = gapsMarkdown(list, ["native", "WASM"]);
check(md.includes("- `/home/u/ws/counter/src/lib.rs`: only native: 2"), "Markdown lists counter's native-only line");
check(md.includes("- `/home/u/ws/token/src/lib.rs`: only native: 1"), "Markdown lists token's native-only line");
check(gapsMarkdown([], ["A", "B"]) === "A and B cover the same lines.\n", "agreeing sources say so");

if (failed) process.exit(1);
