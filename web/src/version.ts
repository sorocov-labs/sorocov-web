// Shows the page's version and the coverage map versions it reads in the
// footer, so a mismatch with the sorocov CLI is easy to spot.
import { MAP_VERSIONS } from "./coverage";

declare const __APP_VERSION__: string;

const target = document.getElementById("version");
if (target) target.textContent = `v${__APP_VERSION__} · maps v${MAP_VERSIONS.join(", v")}`;
