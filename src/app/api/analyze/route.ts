import {
  readDocument,
  modelInfo,
  readerIssue,
  ExtractionError,
} from "@/lib/ai";
import { sameOrigin, requireUser } from "@/lib/store";
import { extractionSchema } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 120;
const windowMs = 60 * 60 * 1000;
const counters = new Map<string, { start: number; n: number }>();
const active = new Set<string>();
function json(body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}
export async function GET() {
  const info = modelInfo();
  return json({ ...info, issue: readerIssue(info) });
}

export async function POST(req: Request) {
  if (!sameOrigin(req))
    return json({ error: "Open Gateleaf in its own tab and try again." }, 403);
  let user;
  try {
    user = requireUser(req);
  } catch {
    return json({ error: "Sign in again to analyze documents." }, 401);
  }
  if (req.headers.get("X-Gateleaf-User") !== encodeURIComponent(user.username))
    return json({ error: "Your account changed. Reload to continue." }, 409);
  const size = Number(req.headers.get("content-length"));
  if (!(size > 0 && size <= 4 * 1024 * 1024 + 65536))
    return json(
      { error: "Choose a file under 4 MiB or paste a shorter note." },
      413,
    );
  const now = Date.now();
  for (const [id, v] of counters)
    if (now - v.start > windowMs) counters.delete(id);
  const usage = counters.get(user.id) ?? { start: now, n: 0 };
  if (usage.n >= 40 || active.has(user.id) || active.size >= 5)
    return json(
      {
        error:
          "Analysis is busy or you reached the hourly limit. Try later or enter the details manually.",
      },
      429,
    );
  active.add(user.id);
  try {
    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      return json({ error: "Choose a supported file or paste a note." }, 400);
    }
    const file = form.get("file"),
      note = form.get("text");
    if (file instanceof File === (typeof note === "string" && !!note.trim()))
      return json({ error: "Send one document or note at a time." }, 400);
    if (
      file instanceof File &&
      (!["image/png", "image/jpeg", "application/pdf"].includes(file.type) ||
        !file.size ||
        file.size > (file.type === "application/pdf" ? 4 : 3.5) * 1024 * 1024)
    )
      return json(
        { error: "Choose a PDF up to 4 MiB or a JPG or PNG up to 3.5 MiB." },
        400,
      );
    if (typeof note === "string" && note.length > 16000)
      return json({ error: "Use a note under 16,000 characters." }, 400);
    usage.n++;
    counters.set(user.id, usage);
    const input =
      file instanceof File
        ? {
            file: {
              mime: file.type,
              bytes: new Uint8Array(await file.arrayBuffer()),
            },
          }
        : { text: String(note).trim() };
    const { extraction, textPages } = await readDocument(input, req.signal);
    return json({ ...extractionSchema.parse(extraction), textPages });
  } catch (error) {
    if (error instanceof ExtractionError)
      return json({ error: error.message, code: error.code }, error.status);
    return json(
      { error: "This document couldn’t be read. Enter the details manually." },
      422,
    );
  } finally {
    active.delete(user.id);
  }
}
