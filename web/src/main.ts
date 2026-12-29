import "./style.css";
import {
  type ContractCoverage,
  type CoverageMap,
  type FileCoverage,
  type Hits,
  addMap,
  compare,
  detectFormat,
  gunzip,
  lineCoverage,
  options,
  parseEvents,
  parseLcov,
  parseMap,
  percent,
  totals,
  unmatched,
} from "./coverage";
import { compareView, fileTable, findSource, functionTable, mapDetails, sourceView } from "./render";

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
  /** Names the user gave to compared sources, by source key. */
  labels: new Map<string, string>(),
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
  return Promise.all(
    files.map(async (f) => {
      const name = f.webkitRelativePath || f.name;
      if (name.endsWith(".gz")) return { name: name.slice(0, -3), text: await gunzip(f) };
      return { name, text: await f.text() };
    }),
  );
}

/** Loads one coverage file. Returns a warning, if there is one. */
function addCoverageFile(name: string, text: string): string | undefined {
  const format = detectFormat(name, text);
  if (format === "map") {
    return addMap(state.maps, parseMap(text));
  } else if (format === "lcov") {
    state.lcov.push({ name: name.split("/").pop() ?? name, files: parseLcov(text) });
  } else {
    parseEvents(text, state.hits);
  }
  return undefined;
}

$<HTMLInputElement>("coverage-input").addEventListener("change", async (e) => {
  const input = e.target as HTMLInputElement;
  const problems: string[] = [];
  for (const f of await readAll(input)) {
    try {
      const warning = addCoverageFile(f.name, f.text);
      if (warning) problems.push(`${f.name}: ${warning}`);
    } catch (err) {
      problems.push(`${f.name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  input.value = "";
  render();
  if (problems.length) say(problems.join(" · "), true);
});

$<HTMLInputElement>("source-input").addEventListener("change", async (e) => {
  const input = e.target as HTMLInputElement;
  for (const f of await readAll(input)) {
    if (/\.(rs|toml)$/.test(f.name)) state.sources.set(f.name, f.text);
  }
  input.value = "";
  render();
});

$<HTMLInputElement>("all-files").addEventListener("change", (e) => {
  options.allFiles = (e.target as HTMLInputElement).checked;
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

function reset() {
  state.maps = [];
  state.hits = new Map();
  state.lcov = [];
  state.sources = new Map();
  state.labels = new Map();
}

function section(title: string, ...children: Node[]): HTMLElement {
  const s = document.createElement("section");
  const h = document.createElement("h2");
  h.textContent = title;
  s.append(h, ...children);
  return s;
}

function contractSection(c: ContractCoverage, label: string, map?: CoverageMap): HTMLElement {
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
  const meta = map ? [mapDetails(map)] : [];
  return section(label, p, ...meta, table, fns, viewer);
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
    out.append(contractSection(c, `WASM coverage · module ${map.module_id.toString(16).padStart(8, "0")}`, map));
  }
  for (const l of state.lcov) {
    out.append(contractSection({ moduleId: 0, files: l.files, functions: [], events: 0, failedEvents: 0 }, `lcov · ${l.name}`));
  }
  // Two sources: show where they disagree, which is the point of
  // measuring WASM coverage next to native coverage.
  const sources: { key: string; name: string; files: FileCoverage[] }[] = [
    ...state.maps.map((m) => ({ key: `wasm:${m.module_id}`, name: "WASM", files: lineCoverage(m, state.hits).files })),
    ...state.lcov.map((l) => ({ key: `lcov:${l.name}`, ...l })),
  ];
  if (sources.length >= 2) {
    const [a, b] = sources.map((s) => ({ ...s, name: state.labels.get(s.key) ?? s.name }));
    const intro = document.createElement("p");
    intro.className = "hint";
    intro.textContent = `Lines covered by only one source are the interesting ones: code your native tests reach but the deployed WASM never runs in tests, or the other way round.`;
    out.append(
      section(
        `Compare: ${a.name} vs ${b.name}`,
        intro,
        labelInputs([a, b]),
        compareView(compare(a.files, b.files), state.sources, [a.name, b.name], unmatched(a.files, b.files)),
      ),
    );
  }
}

render();

/** Text boxes that rename the compared sources (kept until Clear). */
function labelInputs(pair: { key: string; name: string }[]): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "source-names";
  pair.forEach((s, i) => {
    const label = document.createElement("label");
    const input = document.createElement("input");
    input.type = "text";
    input.value = s.name;
    input.addEventListener("change", () => {
      const name = input.value.trim();
      if (name) state.labels.set(s.key, name);
      else state.labels.delete(s.key);
      render();
    });
    label.append(`Source ${i === 0 ? "A" : "B"}`, input);
    wrap.append(label);
  });
  return wrap;
}
