import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { createCanvas } from "@napi-rs/canvas";
import { newTrip } from "../src/lib/trip";
import { extractionSchema, type Trip, type Workspace } from "../src/lib/types";

const configured = process.env.GATELEAF_DEPLOYMENT_URL;
if (!configured || process.env.GATELEAF_VERIFY_DEPLOYMENT !== "1")
  throw new Error(
    "Set GATELEAF_DEPLOYMENT_URL and GATELEAF_VERIFY_DEPLOYMENT=1.",
  );
const origin = new URL(configured).origin;
if (!origin.startsWith("https://"))
  throw new Error("Use the production HTTPS origin.");
const report: Record<string, boolean> = {};
type Account = { username: string; password: string; cookie: string };
const accounts: Account[] = [];
const cleanupDirectory = mkdtempSync(
  join(tmpdir(), "gateleaf-release-cleanup-"),
);
const cleanupFile = join(cleanupDirectory, "accounts.json");
const userAgent = { "User-Agent": "Googlebot" };
const notes =
  "Synthetic travel test. Arrival in Japan: 2 June 2028. Departure from Japan: 3 June 2028. " +
  "Accommodation: Nara Test Stay. Check-in: 2 June 2028. Check-out: 3 June 2028. " +
  "Accommodation contact: stay@example.org.";

async function request(path: string, init: RequestInit = {}) {
  return fetch(origin + path, {
    ...init,
    redirect: "manual",
    signal: AbortSignal.timeout(125_000),
    headers: { Origin: origin, ...init.headers },
  });
}
async function action(body: object, account?: Account) {
  return request("/api/workspace", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(account
        ? {
            Cookie: account.cookie,
            "X-Gateleaf-User": encodeURIComponent(account.username),
          }
        : {}),
    },
    body: JSON.stringify(body),
  });
}
function cookie(response: Response) {
  return response.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
}
async function workspace(account?: Account): Promise<Workspace> {
  const response = await request("/api/workspace", {
    headers: account ? { Cookie: account.cookie } : {},
  });
  assert.equal(response.status, 200, "Workspace request failed");
  return response.json();
}
async function createAccount() {
  const account = {
    username: "release_" + randomUUID().slice(0, 12),
    password: randomBytes(24).toString("hex"),
    cookie: "",
  };
  const response = await action({
    action: "register",
    username: account.username,
    password: account.password,
  });
  assert.equal(response.status, 200, "Synthetic registration failed");
  account.cookie = cookie(response);
  accounts.push(account);
  writeFileSync(cleanupFile, JSON.stringify({ origin, accounts }), {
    mode: 0o600,
  });
  assert.ok(account.cookie, "Session cookie missing");
  assert.ok(
    response.headers.getSetCookie().some((value) => /Secure/i.test(value)),
  );
  assert.equal((await response.json()).user.username, account.username);
  return account;
}
async function analyze(account: Account, form: FormData, label: string) {
  const response = await request("/api/analyze", {
    method: "POST",
    headers: {
      Cookie: account.cookie,
      "X-Gateleaf-User": encodeURIComponent(account.username),
    },
    body: form,
  });
  assert.equal(response.status, 200, label + " analysis failed");
  const result = await response.json();
  assert.ok(
    result && typeof result === "object" && !result.error,
    label + " returned no extraction",
  );
  const extraction = extractionSchema.parse(result);
  for (const [key, value] of [
    ["hotel", "Nara Test Stay"],
    ["checkIn", "2028-06-02"],
    ["checkOut", "2028-06-03"],
  ]) {
    assert.ok(
      extraction.fields.some(
        (field) => field.key === key && field.value === value && field.evidence,
      ),
      `${label} did not extract the synthetic ${key} with evidence`,
    );
  }
  if (label === "pdfReader") assert.deepEqual(result.textPages, [1]);
  report[label] = true;
}

try {
  const home = await request("/", { headers: userAgent });
  assert.equal(home.status, 200);
  assert.match(home.headers.get("X-Robots-Tag") || "", /noindex/);
  assert.equal(
    (await request("/robots.txt", { headers: userAgent })).status,
    200,
  );
  assert.equal((await request("/api/health")).status, 200);
  const anonymous = await workspace();
  assert.equal(anonymous.user, null);
  assert.equal(anonymous.trips.length, 0);
  assert.equal(anonymous.googleSignIn, true);
  report.healthAndPrivateCrawling = true;

  const owner = await createAccount();
  const other = await createAccount();
  const initial = await action(
    { action: "save", trip: newTrip("Synthetic release verification") },
    owner,
  );
  assert.equal(initial.status, 200);
  const saved: Trip = (await initial.json()).trips[0];
  assert.equal(saved.version, 1);
  assert.equal((await workspace(owner)).trips[0].id, saved.id);
  assert.equal((await workspace(other)).trips.length, 0);
  const attempts = await Promise.all(
    ["First synthetic edit", "Second synthetic edit"].map((title) =>
      action({ action: "save", trip: { ...saved, title } }, owner),
    ),
  );
  assert.deepEqual(
    attempts.map((response) => response.status).sort(),
    [200, 409],
  );
  assert.equal((await workspace(owner)).trips[0].version, 2);
  report.persistenceIsolationAndConflicts = true;

  const text = new FormData();
  text.set("text", notes);
  await analyze(owner, text, "textReader");

  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const page = pdf.addPage([620, 400]);
  const lines = [
    "Synthetic travel test",
    "Arrival in Japan: 2 June 2028",
    "Departure from Japan: 3 June 2028",
    "Accommodation: Nara Test Stay",
    "Check-in: 2 June 2028",
    "Check-out: 3 June 2028",
    "Accommodation contact: stay@example.org",
  ];
  lines.forEach((line, index) =>
    page.drawText(line, { x: 30, y: 350 - index * 35, size: 16, font }),
  );
  const pdfForm = new FormData();
  pdfForm.set(
    "file",
    new Blob([new Uint8Array(await pdf.save())], { type: "application/pdf" }),
    "synthetic-test.pdf",
  );
  await analyze(owner, pdfForm, "pdfReader");

  const canvas = createCanvas(1000, 500);
  const context = canvas.getContext("2d");
  context.fillStyle = "white";
  context.fillRect(0, 0, 1000, 500);
  context.fillStyle = "black";
  context.font = "28px sans-serif";
  lines.forEach((line, index) => context.fillText(line, 30, 60 + index * 55));
  const image = new FormData();
  image.set(
    "file",
    new Blob([new Uint8Array(await canvas.encode("png"))], {
      type: "image/png",
    }),
    "synthetic-test.png",
  );
  await analyze(owner, image, "imageReader");

  const previous = owner.cookie;
  assert.equal((await action({ action: "logout" }, owner)).status, 200);
  assert.equal((await workspace(owner)).user, null);
  const login = await action({
    action: "login",
    username: owner.username,
    password: owner.password,
  });
  assert.equal(login.status, 200);
  owner.cookie = cookie(login);
  assert.notEqual(owner.cookie, previous);
  assert.equal((await workspace(owner)).trips[0].version, 2);
  report.loginAndSessionRevocation = true;
} finally {
  const failures: unknown[] = [];
  for (const account of accounts) {
    try {
      const login = await action({
        action: "login",
        username: account.username,
        password: account.password,
      });
      if (login.status === 200) account.cookie = cookie(login);
      const deletion = await action(
        { action: "erase", password: account.password },
        account,
      );
      assert.equal(deletion.status, 200, "Synthetic account cleanup failed");
      assert.equal((await workspace(account)).user, null);
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length)
    throw new AggregateError(
      failures,
      "Cleanup credentials retained privately at " + cleanupFile,
    );
  rmSync(cleanupDirectory, { recursive: true, force: true });
  report.syntheticAccountsRemoved = accounts.length > 0;
}
console.log(JSON.stringify(report, null, 2));
