import "server-only";
import OpenAI from "openai";
import type { ChatCompletionCreateParamsNonStreaming } from "openai/resources/chat/completions";

const BASE_URL = "https://platform.beeknoee.com/api/v1";
const DEFAULT_MODEL = "bee/gemini-3.8-flash";

export function isBeeknoeeConfigured(): boolean {
  return Boolean(process.env.BEEKNOEE_API_KEY?.trim());
}

export function getBeeknoeeErrorDetails(error: unknown) {
  return error instanceof OpenAI.APIError
    ? { status: error.status, code: error.code || error.name, requestId: error.requestID }
    : { status: undefined, code: error instanceof Error ? error.name : undefined };
}

export async function createBeeknoeeChatCompletion(
  params: Omit<ChatCompletionCreateParamsNonStreaming, "model">
) {
  const apiKey = process.env.BEEKNOEE_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("BEEKNOEE_API_KEY chưa được cấu hình");
  }

  const client = new OpenAI({
    apiKey,
    baseURL: BASE_URL,
    organization: null,
    project: null,
    timeout: 45_000,
    maxRetries: 0,
  });

  return client.chat.completions.create({
    ...params,
    model: process.env.BEEKNOEE_MODEL?.trim() || DEFAULT_MODEL,
  });
}

export async function generateBeeknoeeText(
  prompt: string,
  { json = false, maxTokens, temperature }: {
    json?: boolean;
    maxTokens?: number;
    temperature?: number;
  } = {},
): Promise<string> {
  const result = await createBeeknoeeChatCompletion({
    messages: [{ role: "user", content: prompt }],
    ...(json ? { response_format: { type: "json_object" } } : {}),
    max_tokens: maxTokens,
    temperature,
  });
  const choice = result.choices[0];
  const text = choice?.message.content?.trim();
  if (!text || choice.finish_reason === "length" || choice.finish_reason === "content_filter") {
    throw new Error("Beeknoee trả về nội dung trống hoặc chưa hoàn chỉnh");
  }

  return text;
}
