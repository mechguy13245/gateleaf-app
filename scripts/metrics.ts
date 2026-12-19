import { report } from "../src/lib/server/metrics";
console.table(await report());
