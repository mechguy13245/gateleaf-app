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

// The only tool is a response schema. No actions or model-generated function
// calls are executed. Neither provider falls back to a different processor.
async function bedrock(input: Prepared, model: string) {
  const client = new BedrockRuntimeClient({
    region: process.env.AWS_REGION || "us-east-1",
    maxAttempts: 2,
  });
  const content: ContentBlock[] = input.pages.map((bytes) => ({
    image: { format: "jpeg", source: { bytes } },
  }));
  content.push({ text: prompt(input) });
  try {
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
      { abortSignal: AbortSignal.timeout(timeout) },
    );
    const calls = result.output?.message?.content?.filter(
      (part) => part.toolUse,
    );
    if (
      result.stopReason !== "tool_use" ||
      calls?.length !== 1 ||
      calls[0].toolUse?.name !== tool.name
    )
      throw invalidResponse();
    return calls[0].toolUse.input;
  } finally {
    client.destroy();
  }
}

async function anthropic(input: Prepared, model: string) {
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey)
    throw new ExtractionError(
      "Claude API access is not configured. Enter the details manually.",
      503,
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
    { signal: AbortSignal.timeout(timeout) },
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
  const { provider, model } = modelInfo();
  if (provider === "unknown")
    throw new ExtractionError(
      "Select a supported document reader or enter the details manually.",
      503,
    );
  try {
    const prepared = await prepareDocument(input);
    const result = await (provider === "bedrock" ? bedrock : anthropic)(
      prepared,
      model,
    );
    return validateExtraction(result, prepared);
  } catch (error) {
    if (error instanceof ExtractionError) throw error;
    const details = error as {
      name?: string;
      status?: number;
      $metadata?: { httpStatusCode?: number };
    };
    const status = details?.status ?? details?.$metadata?.httpStatusCode;
    if (
      status === 401 ||
      status === 403 ||
      /Credential|ExpiredToken|UnrecognizedClient/.test(details?.name ?? "")
    )
      throw new ExtractionError(
        "Reader access is unavailable. Refresh the provider credentials or enter the details manually.",
        503,
      );
    if (status === 429)
      throw new ExtractionError(
        "The document reader is busy. Wait a minute and try again.",
        503,
      );
    throw new ExtractionError(
      "The document reader is unavailable. Try again or enter the details manually.",
      503,
    );
  }
}
