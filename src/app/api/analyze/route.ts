import { prepareDocument } from "@/lib/ai/media";
import { reserveAI } from "@/lib/server/ai-credit";
import type { Settle } from "@/lib/server/usage-store";
import {
  readPreparedDocument,
  modelInfo,
  readerIssue,
  ExtractionError,
} from "@/lib/ai";
import { sameOrigin, requireUser, StoreError } from "@/lib/store";
import { acquireAnalysis, releaseAnalysis } from "@/lib/server/admission";
import { extractionSchema } from "@/lib/types";
export const runtime = "nodejs";
export const maxDuration = 120;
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
    user = await requireUser(req);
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
  let settle: Settle | undefined;
  let lease: string | undefined;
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
    lease = await acquireAnalysis(user.id);
    const input =
      file instanceof File
        ? {
            file: {
              mime: file.type,
              bytes: new Uint8Array(await file.arrayBuffer()),
            },
          }
        : { text: String(note).trim() };
    const prepared = await prepareDocument(input, req.signal);
    settle = await reserveAI(req, "review", user);
    const { extraction, textPages } = await readPreparedDocument(
      prepared,
      req.signal,
    );
    const response = json({ ...extractionSchema.parse(extraction), textPages });
    req.signal.throwIfAborted();
    await settle(true);
    return response;
  } catch (error) {
    await settle?.(false);
    if (error instanceof StoreError)
      return json({ error: error.message }, error.status);
    if (error instanceof ExtractionError)
      return json({ error: error.message, code: error.code }, error.status);
    // Reaching here is Gateleaf's failure; don't attribute it to the input.
    return json(
      {
        error:
          "Gateleaf couldn’t finish this review just now. Retry, or enter the details manually.",
      },
      503,
    );
  } finally {
    if (lease) await releaseAnalysis(lease).catch(() => {});
  }
}
