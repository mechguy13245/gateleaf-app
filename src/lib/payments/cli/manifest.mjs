// Checks or writes MANIFEST.sha256, the fingerprint of this shared folder.
// The folder must be identical in VidLash, Gateleaf and Siftwake.
//
//   node lib/payments/cli/manifest.mjs           check (exit 1 on drift)
//   node lib/payments/cli/manifest.mjs --write   update after a deliberate change

import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const target = join(root, "MANIFEST.sha256");

function files(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return files(path);
    return entry.name === "MANIFEST.sha256" || entry.name === ".DS_Store" ? [] : [path];
  });
}

const lines = files(root)
  .map((path) => {
    const name = relative(root, path).split(sep).join("/");
    const hash = createHash("sha256").update(readFileSync(path)).digest("hex");
    return `${hash}  ${name}`;
  })
  .sort((a, b) => a.slice(66).localeCompare(b.slice(66)));
const text = lines.join("\n") + "\n";

if (process.argv.includes("--write")) {
  writeFileSync(target, text);
  console.log(`Wrote ${lines.length} entries to MANIFEST.sha256`);
} else {
  let current = "";
  try {
    current = readFileSync(target, "utf8");
  } catch {
    // Reported below as drift.
  }
  if (current !== text) {
    console.error(
      "lib/payments differs from MANIFEST.sha256. Sync the folder across all three apps.",
    );
    process.exit(1);
  }
  console.log(`Shared payments folder matches its manifest (${lines.length} files).`);
}
