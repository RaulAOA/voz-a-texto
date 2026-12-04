// node tests/run-node.mjs
import { runAll } from "./tests.js";

const results = runAll();
for (const r of results) console.log(`${r.ok ? "✓" : "✗"} ${r.name}${r.ok ? "" : `\n    ${r.error}`}`);
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed} correctos, ${failed} fallidos`);
process.exit(failed ? 1 : 0);
