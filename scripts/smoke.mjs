// Runs the page's coverage code on the example fixture and checks it gives
// the same answer as `sorocov report` (fixtures/example/wasm.lcov). Node 22.18+
// strips TypeScript types itself, so this imports the source directly.
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { addMap, compare, detectFormat, gunzip, lineCoverage, parseEvents, parseLcov, parseMap, ranges, totals } from "../web/src/coverage.ts";

const dir = new URL("../fixtures/example/", import.meta.url);
const read = (f) => readFileSync(new URL(f, dir), "utf8");

const map = parseMap(read("counter.wasm.sorocov.json"));
const hits = parseEvents(read("events.jsonl"));
const wasm = lineCoverage(map, hits);
const cli = parseLcov(read("wasm.lcov"));

let failed = false;
const check = (ok, msg) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${msg}`);
  if (!ok) failed = true;
};

const file = wasm.files.find((f) => f.path === "counter/src/lib.rs");
check(file !== undefined, "counter/src/lib.rs is in the report");
const missed = [...file.lines].filter(([, v]) => !v).map(([n]) => n).sort((a, b) => a - b);
check(ranges(missed) === "33, 51-55, 57-58", `not covered: ${ranges(missed)}`);
const t = totals(wasm.files);
check(t.hit === 25 && t.total === 33, `totals ${t.hit}/${t.total}`);

// Renamed files are recognised by their content.
check(detectFormat("x.json", read("counter.wasm.sorocov.json")) === "map", "a map named x.json is a map");
check(detectFormat("cov.txt", read("wasm.lcov")) === "lcov", "lcov named cov.txt is lcov");
check(detectFormat("events.jsonl", read("events.jsonl")) === "events", "events.jsonl is events");

// Loading the same map twice keeps one copy.
const maps = [];
addMap(maps, map);
addMap(maps, parseMap(read("counter.wasm.sorocov.json")));
check(maps.length === 1, `the example map loaded twice gives ${maps.length} map(s)`);

// Gzipped inputs read back to the same text.
const unzipped = await gunzip(gzipSync(read("events.jsonl")));
check(unzipped === read("events.jsonl"), "gzipped events.jsonl reads back unchanged");

// The page and the CLI must agree line for line.
const diff = compare(wasm.files, cli).flatMap((f) => [...f.lines].filter(([, v]) => v === "only-a" || v === "only-b"));
check(diff.length === 0, `page and CLI lcov agree (${diff.length} differing lines)`);

if (failed) process.exit(1);
