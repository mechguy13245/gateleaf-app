import Anthropic from "@anthropic-ai/sdk";
import {
  BedrockRuntimeClient,
  ConverseCommand,
  type ContentBlock,
  type ToolInputSchema,
} from "@aws-sdk/client-bedrock-runtime";
import type { Extraction } from "../types";
import {
  ExtractionError,
  prepareDocument,
  type DocumentInput,
  type Prepared,
} from "./media";
import { instructions, tool, validateExtraction } from "./schema";

export { ExtractionError } from "./media";

export function modelInfo() {
  const provider = process.env.AI_PROVIDER?.trim().toLowerCase() || "bedrock";
  if (provider === "anthropic")
    return {
      provider,
      model: process.env.ANTHROPIC_MODEL_ID || "claude-haiku-4-5-20251001",
      configured: !!process.env.ANTHROPIC_API_KEY?.trim(),
    };
  if (provider === "bedrock")
    return {
      provider,
      model:
        process.env.BEDROCK_MODEL_ID ||
        "us.anthropic.claude-haiku-4-5-20251001-v1:0",
      configured: !!(
        process.env.AWS_REGION ||
        process.env.AWS_PROFILE ||
        process.env.AWS_CONFIG_FILE ||
        process.env.AWS_ACCESS_KEY_ID ||
        process.env.AWS_CONTAINER_CREDENTIALS_RELATIVE_URI ||
        process.env.AWS_WEB_IDENTITY_TOKEN_FILE
      ),
    };
  return { provider: "unknown", model: "", configured: false };
}

// The SDK may obtain role credentials at request time, so don't treat a
// missing access key in the environment as a failed Bedrock configuration.
export function readerIssue(info = modelInfo()) {
  if (
    info.provider === "unknown" ||
    (info.provider === "anthropic" && !info.configured)
  )
    return "reader_access";
  if (
    info.provider === "bedrock" &&
    !process.env.AWS_PROFILE &&
    process.env.AWS_ACCESS_KEY_ID &&
    process.env.AWS_SECRET_ACCESS_KEY &&
    Date.parse(process.env.AWS_CREDENTIAL_EXPIRATION ?? "") <= Date.now()
  )
    return "reader_expired";
}

function noAccess(code: "reader_expired" | "reader_access") {
  return new ExtractionError(
    code === "reader_expired"
      ? "Access to the document reader has expired. Enter details manually or retry later."
      : "Document reader access is unavailable. Enter details manually or retry later.",
    503,
    code,
  );
}

const maxTokens = 6500;
const timeout = 90_000;

function prompt(input: Prepared) {
  return input.text
    ? "Read this one-page source, provided as a JSON string:\n" +
        JSON.stringify(input.text)
    : "Read these " +
        input.pages.length +
        " pages in order. Start page numbering at 1.";
}

function invalidResponse() {
  return new ExtractionError(
    "The document reader could not finish. Try fewer pages or paste the relevant details.",
  );
}

// Share the Node SDK's credential resolver across concurrent reads. Separate
// clients can race to refresh the same temporary AWS login file. Document
// content, commands and cancellation signals stay local to each invocation.
let readerClient: BedrockRuntimeClient | undefined;

// The only tool is a response schema. No actions or model-generated function
// calls are executed. Neither provider falls back to a different processor.
async function bedrock(input: Prepared, model: string, signal: AbortSignal) {
  const client = (readerClient ??= new BedrockRuntimeClient({
    region: process.env.AWS_REGION || "us-east-1",
    maxAttempts: 2,
  }));
  const content: ContentBlock[] = input.pages.map((bytes) => ({
    image: { format: "jpeg", source: { bytes } },
  }));
  content.push({ text: prompt(input) });
  const result = await client.send(
    new ConverseCommand({
      modelId: model,
      system: [{ text: instructions }],
      messages: [{ role: "user", content }],
      inferenceConfig: { maxTokens },
      toolConfig: {
        tools: [
          {
            toolSpec: {
              name: tool.name,
              description: tool.description,
              inputSchema: {
                json: tool.schema as unknown as ToolInputSchema.JsonMember["json"],
              },
            },
          },
        ],
        toolChoice: { tool: { name: tool.name } },
      },
    }),
    { abortSignal: signal },
  );
  const calls = result.output?.message?.content?.filter((part) => part.toolUse);
  if (
    result.stopReason !== "tool_use" ||
    calls?.length !== 1 ||
    calls[0].toolUse?.name !== tool.name
  )
    throw invalidResponse();
  return calls[0].toolUse.input;
}

async function anthropic(input: Prepared, model: string, signal: AbortSignal) {
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey)
    throw new ExtractionError(
      "Claude API access is not configured. Enter the details manually.",
      503,
      "reader_access",
    );
  const client = new Anthropic({ apiKey, maxRetries: 1, timeout });
  const content: Anthropic.ContentBlockParam[] = input.pages.map((page) => ({
    type: "image",
    source: {
      type: "base64",
      media_type: "image/jpeg",
      data: Buffer.from(page).toString("base64"),
    },
  }));
  content.push({ type: "text", text: prompt(input) });
  const result = await client.messages.create(
    {
      model,
      system: instructions,
      max_tokens: maxTokens,
      messages: [{ role: "user", content }],
      tools: [
        {
          name: tool.name,
          description: tool.description,
          input_schema: tool.schema,
        },
      ],
      tool_choice: {
        type: "tool",
        name: tool.name,
        disable_parallel_tool_use: true,
      },
    },
    { signal },
  );
  const calls = result.content.filter((part) => part.type === "tool_use");
  if (
    result.stop_reason !== "tool_use" ||
    calls.length !== 1 ||
    calls[0].name !== tool.name
  )
    throw invalidResponse();
  return calls[0].input;
}

export async function extractDocument(
  input: DocumentInput,
): Promise<Extraction> {
  return (await readDocument(input)).extraction;
}

export async function readDocument(input: DocumentInput, signal?: AbortSignal) {
  return readPreparedDocument(await prepareDocument(input, signal), signal);
}

export async function readPreparedDocument(
  prepared: Prepared,
  signal?: AbortSignal,
) {
  const info = modelInfo();
  const { provider, model } = info;
  if (provider === "unknown")
    throw new ExtractionError(
      "Select a supported document reader or enter the details manually.",
      503,
      "reader_access",
    );
  try {
    if (readerIssue(info) === "reader_expired")
      throw noAccess("reader_expired");
    signal?.throwIfAborted();
    const deadline = AbortSignal.timeout(timeout);
    const result = await (provider === "bedrock" ? bedrock : anthropic)(
      prepared,
      model,
      signal ? AbortSignal.any([signal, deadline]) : deadline,
    );
    const extraction = validateExtraction(result, prepared);
    // Attach only page numbers from the local preparation step. The model
    // cannot assert that its excerpt was found in a source or text layer.
    const textPages = prepared.text
      ? [1]
      : (prepared.pageTexts ?? []).flatMap((text, i) =>
          text.trim() ? [i + 1] : [],
        );
    return { extraction, textPages };
  } catch (error) {
    if (error instanceof ExtractionError) throw error;
    const details = error as {
      name?: string;
      status?: number;
      $metadata?: { httpStatusCode?: number };
    };
    const status = details?.status ?? details?.$metadata?.httpStatusCode;
    if (/ExpiredToken|TokenRefreshRequired/.test(details?.name ?? ""))
      throw noAccess("reader_expired");
    if (
      status === 401 ||
      status === 403 ||
      /Credential|InvalidClientTokenId|UnrecognizedClient|AccessDenied/.test(
        details?.name ?? "",
      )
    )
      throw noAccess("reader_access");
    if (status === 429)
      throw new ExtractionError(
        "The document reader is busy. Wait a minute and try again.",
        503,
        "reader_busy",
      );
    throw new ExtractionError(
      "The document reader is unavailable. Try again or enter the details manually.",
      503,
      "reader_busy",
    );
  }
}
