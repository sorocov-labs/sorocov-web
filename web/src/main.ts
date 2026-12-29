import "./style.css";
import "./version";
import {
  type ContractCoverage,
  type CoverageMap,
  type FileCoverage,
  type Hits,
  compare,
  lineCoverage,
  parseEvents,
  parseLcov,
  parseMap,
  percent,
  totals,
} from "./coverage";
import { compareView, fileTable, findSource, functionTable, sourceView } from "./render";

import exampleMap from "../../fixtures/example/counter.wasm.sorocov.json?raw";
import exampleEvents from "../../fixtures/example/events.jsonl?raw";
import exampleSource from "../../fixtures/example/counter/src/lib.rs?raw";

// Everything runs in the browser. Files are read with FileReader and never
// uploaded anywhere.
const state = {
  maps: [] as CoverageMap[],
  hits: new Map<number, Hits>(),
  lcov: [] as { name: string; files: FileCoverage[] }[],
  sources: new Map<string, string>(),
};

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const out = $<HTMLElement>("output");
const status = $<HTMLElement>("status");

function say(message: string, isError = false) {
  status.textContent = message;
  status.dataset.error = String(isError);
}

async function readAll(input: HTMLInputElement): Promise<{ name: string; text: string }[]> {
  const files = [...(input.files ?? [])];
  return Promise.all(files.map(async (f) => ({ name: f.webkitRelativePath || f.name, text: await f.text() })));
}

function addCoverageFile(name: string, text: string) {
  if (name.endsWith(".sorocov.json")) {
    state.maps.push(parseMap(text));
  } else if (name.endsWith(".lcov") || name.endsWith(".info")) {
    state.lcov.push({ name: name.split("/").pop() ?? name, files: parseLcov(text) });
  } else {
    parseEvents(text, state.hits);
  }
}

$<HTMLInputElement>("coverage-input").addEventListener("change", async (e) => {
  const input = e.target as HTMLInputElement;
  try {
    for (const f of await readAll(input)) addCoverageFile(f.name, f.text);
    render();
  } catch (err) {
    say(String(err instanceof Error ? err.message : err), true);
  }
  input.value = "";
});

$<HTMLInputElement>("source-input").addEventListener("change", async (e) => {
  const input = e.target as HTMLInputElement;
  for (const f of await readAll(input)) {
    if (/\.(rs|toml)$/.test(f.name)) state.sources.set(f.name, f.text);
  }
  input.value = "";
  render();
});

$<HTMLButtonElement>("example").addEventListener("click", () => {
  reset();
  state.maps.push(parseMap(exampleMap));
  parseEvents(exampleEvents, state.hits);
  state.sources.set("counter/src/lib.rs", exampleSource);
  render();
});

$<HTMLButtonElement>("clear").addEventListener("click", () => {
  reset();
  render();
});

// Files dropped anywhere on the page go where the pickers would send
// them: Rust sources and manifests to the source view, everything else to
// coverage.
const SOURCE_FILE = /\.(rs|toml)$/;
const COVERAGE_FILE = /\.(json|jsonl|info|lcov)$/;

/** Every file under a dropped entry, with its path inside the drop. */
function entryFiles(entry: FileSystemEntry): Promise<{ name: string; file: File }[]> {
  if (entry.isFile) {
    return new Promise((resolve, reject) =>
      (entry as FileSystemFileEntry).file((file) => resolve([{ name: entry.fullPath.replace(/^\//, ""), file }]), reject),
    );
  }
  if (["target", "node_modules", ".git"].includes(entry.name)) return Promise.resolve([]);
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  const found: FileSystemEntry[] = [];
  return new Promise((resolve, reject) => {
    // readEntries returns entries in batches until it returns none.
    const next = () =>
      reader.readEntries((batch) => {
        if (batch.length === 0) {
          Promise.all(found.map(entryFiles)).then((lists) => resolve(lists.flat()), reject);
        } else {
          found.push(...batch);
          next();
        }
      }, reject);
    next();
  });
}

document.addEventListener("dragover", (e) => {
  if (!e.dataTransfer?.types.includes("Files")) return;
  e.preventDefault();
  document.body.classList.add("dragging");
});

document.addEventListener("dragleave", (e) => {
  // relatedTarget is null when the pointer leaves the window.
  if (e.relatedTarget === null) document.body.classList.remove("dragging");
});

document.addEventListener("drop", async (e) => {
  document.body.classList.remove("dragging");
  if (!e.dataTransfer?.items.length) return;
  e.preventDefault();
  const entries = [...e.dataTransfer.items]
    .map((item) => item.webkitGetAsEntry())
    .filter((entry): entry is FileSystemEntry => entry !== null);
  const files = (await Promise.all(entries.map(entryFiles))).flat();
  const problems: string[] = [];
  let added = 0;
  for (const { name, file } of files) {
    // A dropped workspace also holds package.json, READMEs and the like.
    const isSource = SOURCE_FILE.test(name);
    const isCoverage = COVERAGE_FILE.test(name) && (!name.endsWith(".json") || /(sorocov\.json|test_snapshots\/)/.test(name) || !name.includes("/"));
    if (!isSource && !isCoverage) continue;
    try {
      const text = await file.text();
      if (isSource) state.sources.set(name, text);
      else addCoverageFile(name, text);
      added++;
    } catch (err) {
      problems.push(`${name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  render();
  if (problems.length) say(problems.join(" · "), true);
  else if (added === 0) say("Nothing in the drop looked like coverage or Rust source.", true);
});

function reset() {
  state.maps = [];
  state.hits = new Map();
  state.lcov = [];
  state.sources = new Map();
}

function section(title: string, ...children: Node[]): HTMLElement {
  const s = document.createElement("section");
  const h = document.createElement("h2");
  h.textContent = title;
  s.append(h, ...children);
  return s;
}

function contractSection(c: ContractCoverage, label: string): HTMLElement {
  const { hit, total } = totals(c.files);
  const p = document.createElement("p");
  p.className = "summary";
  p.textContent =
    `${hit}/${total} lines covered (${percent(hit, total).toFixed(1)}%) from ${c.events} counter events` +
    (c.failedEvents ? `, ${c.failedEvents} of them from failed calls` : "");
  const viewer = document.createElement("div");
  const table = fileTable(c.files, (i) => {
    viewer.replaceChildren(sourceView(c.files[i], findSource(c.files[i].path, state.sources)));
    viewer.scrollIntoView({ behavior: "smooth", block: "start" });
  });
  if (c.files.length > 0) {
    viewer.append(sourceView(c.files[0], findSource(c.files[0].path, state.sources)));
  }
  const fns = document.createElement("details");
  const fs = document.createElement("summary");
  fs.textContent = `Functions (${c.functions.length})`;
  fns.append(fs, functionTable(c.functions));
  return section(label, p, table, fns, viewer);
}

function render() {
  out.replaceChildren();
  const loaded = state.maps.length + state.lcov.length;
  if (loaded === 0) {
    say(state.hits.size ? "Events loaded. Add the coverage map (.sorocov.json) to see lines." : "");
    return;
  }
  for (const map of state.maps) {
    const c = lineCoverage(map, state.hits);
    if (c.events === 0) {
      say(`No counter events for module ${map.module_id}. Add events.jsonl (from sorocov test) or test snapshots.`, true);
    } else {
      say("");
    }
    out.append(contractSection(c, `WASM coverage · module ${map.module_id.toString(16).padStart(8, "0")}`));
  }
  for (const l of state.lcov) {
    out.append(contractSection({ moduleId: 0, files: l.files, functions: [], events: 0, failedEvents: 0 }, `lcov · ${l.name}`));
  }
  // Two sources: show where they disagree, which is the point of
  // measuring WASM coverage next to native coverage.
  const sources: { name: string; files: FileCoverage[] }[] = [
    ...state.maps.map((m) => ({ name: "WASM", files: lineCoverage(m, state.hits).files })),
    ...state.lcov,
  ];
  if (sources.length >= 2) {
    const [a, b] = sources;
    const intro = document.createElement("p");
    intro.className = "hint";
    intro.textContent = `Lines covered by only one source are the interesting ones: code your native tests reach but the deployed WASM never runs in tests, or the other way round.`;
    out.append(section(`Compare: ${a.name} vs ${b.name}`, intro, compareView(compare(a.files, b.files), state.sources, [a.name, b.name])));
  }
}

render();
