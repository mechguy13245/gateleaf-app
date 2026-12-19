import assert from "node:assert/strict";
import { test } from "node:test";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  unlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  decoderLaunch,
  ExtractionError,
  fileReaderMessage,
  prepareDocument,
} from "../src/lib/ai/media";

const repo = process.cwd();
const samples = [
  ["public/samples/itinerary.pdf", "application/pdf", 2],
  ["public/samples/stay.png", "image/png", 1],
] as const;
const encode = (pages: Uint8Array[]) =>
  pages.map((page) => Buffer.from(page).toString("base64"));

// A served release folder that links back to the checkout, as the local
// supervisor's runtime did when every upload failed. Only links and copies
// inside a fresh temporary folder are created; links are removed first so
// cleanup never touches the checkout's own files.
function release(kind: "copied" | "linked-worker" | "linked-folder" | "bare") {
  const base = realpathSync(
    mkdtempSync(path.join(tmpdir(), "gateleaf-release-")),
  );
  const links: string[] = [];
  mkdirSync(path.join(base, "src/lib/ai"), { recursive: true });
  if (kind !== "bare") {
    symlinkSync(
      path.join(repo, "node_modules"),
      path.join(base, "node_modules"),
      "dir",
    );
    links.push(path.join(base, "node_modules"));
  }
  const worker = path.join(repo, "src/lib/ai/decode.mjs");
  const target = path.join(base, "src/lib/ai/decode.mjs");
  if (kind === "linked-worker") {
    symlinkSync(worker, target);
    links.push(target);
  } else copyFileSync(worker, target);
  copyFileSync(
    path.join(repo, "package.json"),
    path.join(base, "package.json"),
  );
  let root = base;
  if (kind === "linked-folder") {
    root = base + "-link";
    symlinkSync(base, root, "dir");
    links.push(root);
  }
  return {
    root,
    cleanup() {
      for (const link of links) unlinkSync(link);
      rmSync(base, { recursive: true, force: true });
    },
  };
}

async function inside<T>(root: string, run: () => Promise<T>) {
  const start = process.cwd();
  process.chdir(root);
  try {
    return await run();
  } finally {
    process.chdir(start);
  }
}

test("the decoder is allowed to read the real paths behind a linked node_modules", () => {
  const layout = release("copied");
  try {
    const { reads, worker, cwd } = decoderLaunch(layout.root);
    assert.ok(reads.includes(path.join(layout.root, "node_modules")));
    assert.ok(reads.includes(realpathSync(path.join(repo, "node_modules"))));
    assert.equal(worker, realpathSync(worker));
    assert.equal(cwd, realpathSync(layout.root));
    // Nothing outside the worker, packages and manifests is opened up.
    for (const read of reads)
      assert.match(read, /(?:decode\.mjs|node_modules|package\.json)$/);
  } finally {
    layout.cleanup();
  }
});

test("the real decoder reads both shipped samples from linked release layouts", async () => {
  const expected = new Map<
    string,
    Awaited<ReturnType<typeof prepareDocument>>
  >();
  for (const [file, mime] of samples)
    expected.set(
      file,
      await prepareDocument({ file: { bytes: readFileSync(file), mime } }),
    );
  for (const kind of ["copied", "linked-worker", "linked-folder"] as const) {
    const layout = release(kind);
    try {
      await inside(layout.root, async () => {
        for (const [file, mime, count] of samples) {
          const bytes = readFileSync(path.join(repo, file));
          const input = await prepareDocument({ file: { bytes, mime } });
          const want = expected.get(file)!;
          assert.equal(input.pages.length, count, kind + ": " + file);
          // Identical output shows the same codecs and PDF fonts loaded.
          assert.deepEqual(encode(input.pages), encode(want.pages), kind);
          assert.deepEqual(input.pageTexts, want.pageTexts, kind);
        }
      });
    } finally {
      layout.cleanup();
    }
  }
});

test("a decoder that cannot start blames Gateleaf, not the file, and logs no content", async (t) => {
  const logged = t.mock.method(console, "error", () => {});
  const layout = release("bare");
  try {
    for (const [file, mime] of samples)
      await inside(layout.root, () =>
        assert.rejects(
          prepareDocument({
            file: { bytes: readFileSync(path.join(repo, file)), mime },
          }),
          (error: unknown) =>
            error instanceof ExtractionError &&
            error.status === 503 &&
            error.code === "file_reader" &&
            error.message === fileReaderMessage,
        ),
      );
  } finally {
    layout.cleanup();
  }
  assert.ok(logged.mock.callCount() >= 2);
  for (const call of logged.mock.calls)
    assert.deepEqual(call.arguments, [
      "Gateleaf file decoder unavailable: reader",
    ]);
});

test("real file problems keep specific messages", async () => {
  const damaged = await prepareDocument({
    file: {
      mime: "image/jpeg",
      bytes: Buffer.from("ffd8ffe000104a464946000101", "hex"),
    },
  }).catch((error: unknown) => error);
  assert.ok(damaged instanceof ExtractionError);
  assert.match(damaged.message, /damaged or incomplete/);
  assert.notEqual(damaged.code, "file_reader");
  const pdf = Buffer.from("%PDF-1.7\n% fictional and truncated\n");
  const broken = await prepareDocument({
    file: { mime: "application/pdf", bytes: pdf },
  }).catch((error: unknown) => error);
  assert.ok(broken instanceof ExtractionError);
  assert.match(broken.message, /PDF looks damaged or incomplete/);
});
