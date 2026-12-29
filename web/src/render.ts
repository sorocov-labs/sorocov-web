// DOM rendering for the coverage views. Everything here builds elements
// with textContent: file contents and paths come from user files and are
// never inserted as HTML.

import {
  type Comparison,
  type FileCoverage,
  type FunctionCoverage,
  type Gap,
  gaps,
  gapsMarkdown,
  percent,
  ranges,
  sameFile,
} from "./coverage";

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function bar(pct: number): HTMLElement {
  const outer = el("span", "bar");
  const inner = el("span", "bar-fill");
  inner.style.width = `${pct.toFixed(1)}%`;
  inner.dataset.level = pct >= 80 ? "good" : pct >= 50 ? "ok" : "low";
  outer.append(inner);
  return outer;
}

/** The file table. `onOpen` is called with a file's index. */
export function fileTable(files: FileCoverage[], onOpen: (i: number) => void): HTMLElement {
  const table = el("table", "files");
  const head = el("tr");
  for (const h of ["File", "Lines", "", "Not covered"]) head.append(el("th", undefined, h));
  table.append(el("thead"));
  table.tHead!.append(head);
  const body = el("tbody");
  files.forEach((f, i) => {
    const hit = [...f.lines.values()].filter(Boolean).length;
    const total = f.lines.size;
    const pct = percent(hit, total);
    const missed = [...f.lines].filter(([, v]) => !v).map(([n]) => n).sort((a, b) => a - b);
    const tr = el("tr");
    const name = el("td");
    const button = el("button", "link", f.path);
    button.type = "button";
    button.addEventListener("click", () => onOpen(i));
    name.append(button);
    tr.append(name, el("td", "num", `${hit}/${total} (${pct.toFixed(1)}%)`));
    const b = el("td");
    b.append(bar(pct));
    tr.append(b, el("td", "missed", missed.length ? ranges(missed) : "—"));
    body.append(tr);
  });
  table.append(body);
  return table;
}

export function functionTable(functions: FunctionCoverage[]): HTMLElement {
  const table = el("table", "functions");
  const head = el("tr");
  for (const h of ["Function", "Blocks run", ""]) head.append(el("th", undefined, h));
  table.append(el("thead"));
  table.tHead!.append(head);
  const body = el("tbody");
  for (const f of functions) {
    const tr = el("tr");
    const pct = percent(f.hit, f.total);
    tr.append(el("td", "mono", f.name), el("td", "num", `${f.hit}/${f.total}`));
    const b = el("td");
    b.append(bar(pct));
    tr.append(b);
    body.append(tr);
  }
  table.append(body);
  return table;
}

/** Finds the source text for a coverage path among the files the user added. */
export function findSource(path: string, sources: Map<string, string>): string | undefined {
  if (sources.has(path)) return sources.get(path);
  for (const [p, text] of sources) {
    if (sameFile(p, path)) return text;
  }
  return undefined;
}

/**
 * Source with each line marked covered, not covered or not instrumented.
 * Without the source, lists the instrumented line numbers instead.
 */
export function sourceView(file: FileCoverage, source: string | undefined): HTMLElement {
  const wrap = el("div", "source");
  if (source === undefined) {
    wrap.append(
      el("p", "hint", "Add the source files (\"Source folder\" above) to see the code. Instrumented lines in this file:"),
    );
    const list = el("pre", "lines");
    list.textContent = [...file.lines]
      .sort(([a], [b]) => a - b)
      .map(([n, v]) => `${String(n).padStart(5)}  ${v ? "covered" : "NOT covered"}`)
      .join("\n");
    wrap.append(list);
    return wrap;
  }
  const table = el("table", "code");
  source.split("\n").forEach((text, i) => {
    const n = i + 1;
    const state = file.lines.get(n);
    const tr = el("tr");
    tr.dataset.state = state === undefined ? "none" : state ? "hit" : "miss";
    tr.id = `L${n}`;
    tr.append(el("td", "ln", String(n)), el("td", "mark", state === undefined ? "" : state ? "✓" : "✗"));
    const code = el("td", "text");
    code.textContent = text || " ";
    tr.append(code);
    table.append(tr);
  });
  wrap.append(table);
  return wrap;
}

const COMPARE_LABEL: Record<Comparison, string> = {
  both: "both",
  "only-a": "only A",
  "only-b": "only B",
  neither: "neither",
};

/** Side-by-side comparison of two lcov sources, one row per line. */
export function compareView(
  files: { path: string; lines: Map<number, Comparison> }[],
  sources: Map<string, string>,
  labels: [string, string],
  onlyInB: string[] = [],
): HTMLElement {
  const wrap = el("div", "compare");
  const detailsFor = new Map<string, HTMLDetailsElement>();
  const jump = (path: string, line: number) => {
    const d = detailsFor.get(path);
    if (!d) return;
    d.open = true;
    d.querySelector<HTMLElement>(`tr[data-line="${line}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  };
  wrap.append(gapReport(gaps(files), labels, jump));
  if (onlyInB.length) {
    wrap.append(el("p", "hint", `Only in ${labels[1]} (no matching file in ${labels[0]}): ${onlyInB.join(", ")}`));
  }
  for (const f of files) {
    const counts = { both: 0, "only-a": 0, "only-b": 0, neither: 0 } as Record<Comparison, number>;
    for (const v of f.lines.values()) counts[v]++;
    const details = el("details");
    details.open = counts["only-a"] + counts["only-b"] > 0;
    const summary = el("summary");
    summary.append(
      el("span", "mono", f.path),
      el(
        "span",
        "counts",
        ` ${counts.both} both · ${counts["only-a"]} only ${labels[0]} · ${counts["only-b"]} only ${labels[1]} · ${counts.neither} neither`,
      ),
    );
    details.append(summary);
    detailsFor.set(f.path, details);
    const source = findSource(f.path, sources)?.split("\n");
    const table = el("table", "code");
    for (const [n, state] of f.lines) {
      const tr = el("tr");
      tr.dataset.compare = state;
      tr.dataset.line = String(n);
      tr.append(el("td", "ln", String(n)), el("td", "tag", COMPARE_LABEL[state].replace("A", labels[0]).replace("B", labels[1])));
      tr.append(el("td", "text", source?.[n - 1] ?? ""));
      table.append(tr);
    }
    details.append(table);
    wrap.append(details);
  }
  return wrap;
}

/** The short version of the comparison: per file, the ranges only one source covers. */
function gapReport(list: Gap[], labels: [string, string], jump: (path: string, line: number) => void): HTMLElement {
  const wrap = el("div", "gaps");
  const head = el("div", "gaps-head");
  const copy = el("button", "secondary", "Copy as Markdown");
  copy.type = "button";
  copy.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(gapsMarkdown(list, labels));
      copy.textContent = "Copied";
    } catch (err) {
      copy.textContent = `Copy failed: ${err instanceof Error ? err.message : String(err)}`;
    }
    setTimeout(() => (copy.textContent = "Copy as Markdown"), 2000);
  });
  head.append(el("h3", undefined, "Gaps"), copy);
  wrap.append(head);
  if (list.length === 0) {
    wrap.append(el("p", "hint", `${labels[0]} and ${labels[1]} cover the same lines.`));
    return wrap;
  }
  const ul = el("ul");
  for (const g of list) {
    const li = el("li");
    li.append(el("span", "mono", g.path));
    for (const [label, lines] of [
      [labels[0], g.onlyA],
      [labels[1], g.onlyB],
    ] as [string, number[]][]) {
      if (lines.length === 0) continue;
      li.append(el("span", "gap", ` only ${label}: `));
      runs(lines).forEach(([a, b], i) => {
        if (i > 0) li.append(", ");
        const link = el("button", "link", a === b ? `${a}` : `${a}-${b}`);
        link.type = "button";
        link.addEventListener("click", () => jump(g.path, a));
        li.append(link);
      });
    }
    ul.append(li);
  }
  wrap.append(ul);
  return wrap;
}

/** Sorted line numbers as inclusive `[first, last]` runs. */
function runs(lines: number[]): [number, number][] {
  const out: [number, number][] = [];
  for (const n of lines) {
    const last = out[out.length - 1];
    if (last && n === last[1] + 1) last[1] = n;
    else out.push([n, n]);
  }
  return out;
}
