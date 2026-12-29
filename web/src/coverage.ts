// Turns sorocov's coverage maps and counter events (or any lcov file) into
// per-line coverage. This mirrors `src/report.rs` in sorocov; the formats
// are documented in sorocov's CONTRIBUTING.md ("Public formats").

/** `<wasm>.sorocov.json`, written by `sorocov instrument`. */
export interface CoverageMap {
  sorocov: number;
  module_id: number;
  wasm_sha256: string;
  words: number;
  flush: "exit" | "calls";
  files: string[];
  functions: string[];
  probes: { function: number; lines: [number, number][] }[];
}

/** Line number -> covered, for one source file. */
export type LineMap = Map<number, boolean>;

export interface FileCoverage {
  path: string;
  lines: LineMap;
}

export interface FunctionCoverage {
  name: string;
  hit: number;
  total: number;
}

export interface ContractCoverage {
  moduleId: number;
  files: FileCoverage[];
  functions: FunctionCoverage[];
  events: number;
  failedEvents: number;
}

/** The map versions this page understands. */
export const MAP_VERSIONS = [1];

export function parseMap(text: string): CoverageMap {
  const map = JSON.parse(text) as CoverageMap;
  if (typeof map.sorocov !== "number" || !Array.isArray(map.probes)) {
    throw new Error("not a sorocov coverage map (expected the .sorocov.json file next to the instrumented WASM)");
  }
  if (!MAP_VERSIONS.includes(map.sorocov)) {
    throw new Error(`coverage map version ${map.sorocov} is newer than this page understands (${MAP_VERSIONS.join(", ")})`);
  }
  return map;
}

/**
 * Decompresses gzip data with the platform's `DecompressionStream`
 * (browsers and Node 18+), so CI artifacts like `lcov.info.gz` load as is.
 */
export async function gunzip(data: Blob | ArrayBuffer | Uint8Array): Promise<string> {
  const blob = data instanceof Blob ? data : new Blob([data as BlobPart]);
  return new Response(blob.stream().pipeThrough(new DecompressionStream("gzip"))).text();
}

/** What a coverage file holds. */
export type InputFormat = "map" | "lcov" | "events";

/**
 * Works out what a coverage file is from its content, with the file name
 * as a fallback, so renamed files still load.
 */
export function detectFormat(name: string, text: string): InputFormat {
  const first = text.trimStart().split("\n", 1)[0] ?? "";
  if (/^(TN|SF):/.test(first)) return "lcov";
  // A map is one object with a numeric `sorocov` version and `probes`.
  // Snapshots mention "sorocov" only as a symbol value, never as a key.
  const head = text.trimStart().slice(0, 4096);
  if (head.startsWith("{") && /"sorocov"\s*:\s*\d/.test(head) && /"probes"\s*:/.test(text)) return "map";
  if (name.endsWith(".sorocov.json")) return "map";
  if (name.endsWith(".lcov") || name.endsWith(".info")) return "lcov";
  return "events";
}

/**
 * Adds `map` to `maps` unless the same map is already there, so loading a
 * file twice doesn't render it twice. Returns a warning when a different
 * build has the same module id.
 */
export function addMap(maps: CoverageMap[], map: CoverageMap): string | undefined {
  const i = maps.findIndex((m) => m.module_id === map.module_id);
  if (i < 0) {
    maps.push(map);
    return undefined;
  }
  if (maps[i].wasm_sha256 === map.wasm_sha256) return undefined;
  // Events only carry the module id, so two builds with one id can't be
  // told apart. Keep the newer map.
  maps[i] = map;
  return `two different builds share module id ${map.module_id.toString(16).padStart(8, "0")}; kept the map loaded last`;
}

/** Counter words for one contract, OR-ed across events. */
export interface Hits {
  words: number[];
  events: number;
  failedEvents: number;
}

function merge(hits: Map<number, Hits>, moduleId: number, words: number[], failed: boolean) {
  let h = hits.get(moduleId);
  if (!h) {
    h = { words: [], events: 0, failedEvents: 0 };
    hits.set(moduleId, h);
  }
  for (let i = 0; i < words.length; i++) {
    h.words[i] = ((h.words[i] ?? 0) | words[i]) >>> 0;
  }
  h.events++;
  if (failed) h.failedEvents++;
}

/**
 * Reads counter events from an `events.jsonl` file written by
 * `sorocov test`, or from a Soroban test snapshot (`test_snapshots/*.json`).
 */
export function parseEvents(text: string, into: Map<number, Hits> = new Map()): Map<number, Hits> {
  const trimmed = text.trim();
  if (trimmed.startsWith("{") && trimmed.includes('"events"') && !trimmed.includes("\n{")) {
    const snapshot = JSON.parse(trimmed) as { events?: unknown[] };
    for (const e of snapshot.events ?? []) {
      const parsed = parseSnapshotEvent(e);
      if (parsed) merge(into, parsed.moduleId, parsed.words, parsed.failed);
    }
    return into;
  }
  trimmed.split("\n").forEach((line, n) => {
    if (!line.trim()) return;
    let v: { module_id?: unknown; words?: unknown; failed_call?: unknown };
    try {
      v = JSON.parse(line);
    } catch {
      throw new Error(`events line ${n + 1} is not JSON`);
    }
    if (typeof v.module_id !== "number" || !Array.isArray(v.words)) return;
    merge(into, v.module_id, v.words as number[], v.failed_call === true);
  });
  return into;
}

function parseSnapshotEvent(e: unknown): { moduleId: number; words: number[]; failed: boolean } | null {
  const ev = e as {
    failed_call?: boolean;
    event?: { body?: { v0?: { topics?: { symbol?: string; u32?: number }[]; data?: { vec?: { u32?: number }[] } } } };
  };
  const body = ev.event?.body?.v0;
  const topics = body?.topics;
  if (!topics || topics.length !== 2 || topics[0].symbol !== "sorocov" || typeof topics[1].u32 !== "number") {
    return null;
  }
  const words = body?.data?.vec?.map((w) => w.u32);
  if (!words || words.some((w) => typeof w !== "number")) return null;
  return { moduleId: topics[1].u32, words: words as number[], failed: ev.failed_call === true };
}

/** Paths that belong to dependencies or the Rust toolchain. */
export function isDependency(path: string): boolean {
  const p = path.replace(/\\/g, "/");
  return (
    p.includes("/.cargo/registry/") ||
    p.includes("/.cargo/git/") ||
    p.startsWith("/rustc/") ||
    p.includes("/.rustup/") ||
    p.includes("/rustlib/")
  );
}

/** Page-wide settings that change how coverage is computed. */
export const options = {
  /** Include lines from dependencies and the Rust toolchain. */
  allFiles: false,
};

function probeHit(h: Hits | undefined, probe: number): boolean {
  const w = h?.words[Math.floor(probe / 32)] ?? 0;
  return (w & (1 << probe % 32)) !== 0;
}

export function lineCoverage(
  map: CoverageMap,
  hits: Map<number, Hits>,
  allFiles = options.allFiles,
): ContractCoverage {
  const h = hits.get(map.module_id);
  const files = new Map<string, LineMap>();
  const functions = new Map<string, FunctionCoverage>();
  map.probes.forEach((p, i) => {
    const hit = probeHit(h, i);
    let own = false;
    for (const [f, line] of p.lines) {
      const path = map.files[f];
      if (path === undefined || (!allFiles && isDependency(path))) continue;
      own = true;
      let lines = files.get(path);
      if (!lines) {
        lines = new Map();
        files.set(path, lines);
      }
      lines.set(line, (lines.get(line) ?? false) || hit);
    }
    if (own) {
      const name = map.functions[p.function] ?? `func${p.function}`;
      const fc = functions.get(name) ?? { name, hit: 0, total: 0 };
      fc.total++;
      if (hit) fc.hit++;
      functions.set(name, fc);
    }
  });
  return {
    moduleId: map.module_id,
    files: [...files].map(([path, lines]) => ({ path, lines })).sort((a, b) => a.path.localeCompare(b.path)),
    functions: [...functions.values()].sort((a, b) => a.hit / a.total - b.hit / b.total || a.name.localeCompare(b.name)),
    events: h?.events ?? 0,
    failedEvents: h?.failedEvents ?? 0,
  };
}

/** Reads `SF`/`DA` records from an lcov tracefile. */
export function parseLcov(text: string): FileCoverage[] {
  const out: FileCoverage[] = [];
  let current: FileCoverage | null = null;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (line.startsWith("SF:")) {
      current = { path: line.slice(3), lines: new Map() };
      out.push(current);
    } else if (line.startsWith("DA:") && current) {
      const [n, count] = line.slice(3).split(",");
      const num = Number(n);
      if (Number.isInteger(num)) {
        current.lines.set(num, (current.lines.get(num) ?? false) || Number(count) > 0);
      }
    } else if (line === "end_of_record") {
      current = null;
    }
  }
  if (out.length === 0) throw new Error("no SF: records found; is this an lcov file?");
  return out;
}

export function totals(files: FileCoverage[]): { hit: number; total: number } {
  let hit = 0;
  let total = 0;
  for (const f of files) {
    for (const v of f.lines.values()) {
      total++;
      if (v) hit++;
    }
  }
  return { hit, total };
}

export function percent(hit: number, total: number): number {
  return total === 0 ? 100 : (hit * 100) / total;
}

/** How one line compares between two coverage sources. */
export type Comparison = "both" | "only-a" | "only-b" | "neither";

/**
 * Line-by-line comparison of two coverage sources (for example native
 * `cargo llvm-cov` and sorocov's WASM coverage). Files are matched by the
 * longest common path suffix, because the two tools often record different
 * absolute prefixes.
 */
export function compare(a: FileCoverage[], b: FileCoverage[]): { path: string; lines: Map<number, Comparison> }[] {
  const out: { path: string; lines: Map<number, Comparison> }[] = [];
  for (const fa of a) {
    const fb = bestMatch(fa.path, b);
    const lines = new Map<number, Comparison>();
    const all = new Set([...fa.lines.keys(), ...(fb?.lines.keys() ?? [])]);
    for (const n of [...all].sort((x, y) => x - y)) {
      const ha = fa.lines.get(n) ?? false;
      const hb = fb?.lines.get(n) ?? false;
      lines.set(n, ha && hb ? "both" : ha ? "only-a" : hb ? "only-b" : "neither");
    }
    out.push({ path: fa.path, lines });
  }
  return out;
}

/**
 * The file in `candidates` that shares the longest path suffix with
 * `path`, so `counter/src/lib.rs` doesn't match `token/src/lib.rs` just
 * because both end in `src/lib.rs`.
 */
export function bestMatch(path: string, candidates: FileCoverage[]): FileCoverage | undefined {
  let best: FileCoverage | undefined;
  let bestLength = 0;
  for (const c of candidates) {
    if (!sameFile(c.path, path)) continue;
    const n = suffixLength(c.path, path);
    if (n > bestLength) {
      best = c;
      bestLength = n;
    }
  }
  return best;
}

/** Paths in `b` that no file in `a` was matched to. */
export function unmatched(a: FileCoverage[], b: FileCoverage[]): string[] {
  const used = new Set(a.map((fa) => bestMatch(fa.path, b)));
  return b.filter((fb) => !used.has(fb)).map((fb) => fb.path);
}

function parts(path: string): string[] {
  return path.replace(/\\/g, "/").split("/").filter(Boolean);
}

/** How many trailing path components two paths share. */
export function suffixLength(x: string, y: string): number {
  const px = parts(x);
  const py = parts(y);
  let n = 0;
  while (n < px.length && n < py.length && px[px.length - 1 - n] === py[py.length - 1 - n]) n++;
  return n;
}

/** True when two paths end in the same file path (at least `dir/file`). */
export function sameFile(x: string, y: string): boolean {
  const n = suffixLength(x, y);
  return n >= Math.min(2, parts(x).length, parts(y).length) && n > 0;
}

/** The lines only one source covers in one file. */
export interface Gap {
  path: string;
  onlyA: number[];
  onlyB: number[];
}

/** Per file, the lines only one source covers. Files where both agree are left out. */
export function gaps(files: { path: string; lines: Map<number, Comparison> }[]): Gap[] {
  return files
    .map((f) => {
      const onlyA: number[] = [];
      const onlyB: number[] = [];
      for (const [n, c] of f.lines) {
        if (c === "only-a") onlyA.push(n);
        else if (c === "only-b") onlyB.push(n);
      }
      return { path: f.path, onlyA, onlyB };
    })
    .filter((g) => g.onlyA.length + g.onlyB.length > 0);
}

/** The gap report as a Markdown list, for issues and pull request comments. */
export function gapsMarkdown(list: Gap[], labels: [string, string]): string {
  if (list.length === 0) return `${labels[0]} and ${labels[1]} cover the same lines.\n`;
  const out = [`Lines only one source covers (${labels[0]} vs ${labels[1]}):`, ""];
  for (const g of list) {
    const parts: string[] = [];
    if (g.onlyA.length) parts.push(`only ${labels[0]}: ${ranges(g.onlyA)}`);
    if (g.onlyB.length) parts.push(`only ${labels[1]}: ${ranges(g.onlyB)}`);
    out.push(`- \`${g.path}\`: ${parts.join("; ")}`);
  }
  return `${out.join("\n")}\n`;
}

/** Turns sorted line numbers into ranges such as `12-14, 20`. */
export function ranges(lines: number[]): string {
  const out: string[] = [];
  let start = -1;
  let prev = -1;
  for (const l of lines) {
    if (start >= 0 && l === prev + 1) {
      prev = l;
      continue;
    }
    if (start >= 0) out.push(start === prev ? `${start}` : `${start}-${prev}`);
    start = prev = l;
  }
  if (start >= 0) out.push(start === prev ? `${start}` : `${start}-${prev}`);
  return out.join(", ");
}
