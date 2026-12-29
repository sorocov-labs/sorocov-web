import { readFileSync } from "node:fs";
import { defineConfig } from "vite";

const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as { version: string };

// The app is static: index.html and one bundle. The example coverage in
// fixtures/example is imported with `?raw`, so it ships inside the bundle.
// `base: "./"` lets the same build work on GitHub Pages under
// /sorocov-web/ and locally.
export default defineConfig({
  root: "web",
  base: "./",
  build: { outDir: "../dist", emptyOutDir: true },
  // Shown in the footer (web/src/version.ts).
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
});
