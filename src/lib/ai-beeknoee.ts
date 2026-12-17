import "server-only";
import OpenAI from "openai";
import type { ChatCompletionCreateParamsNonStreaming } from "openai/resources/chat/completions";

const BASE_URL = "https://platform.beeknoee.com/api/v1";
const DEFAULT_MODEL = "bee/gemini-3.8-flash";

type BeeknoeeRequestOptions = {
  timeoutMs?: number;
  lowThinking?: boolean;
};

export function isBeeknoeeConfigured(): boolean {
  return Boolean(process.env.BEEKNOEE_API_KEY?.trim());
}

export function getBeeknoeeErrorDetails(error: unknown) {
  return error instanceof OpenAI.APIError
    ? {
      status: error.status,
      code: error instanceof OpenAI.APIConnectionTimeoutError ? "request_timeout" : error.code || error.name,
      requestId: error.requestID,
    }
    : { status: undefined, code: error instanceof Error ? error.name : undefined };
}

export async function createBeeknoeeChatCompletion(
  params: Omit<ChatCompletionCreateParamsNonStreaming, "model">,
  { timeoutMs = 45_000, lowThinking = false }: BeeknoeeRequestOptions = {},
) {
  const apiKey = process.env.BEEKNOEE_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("BEEKNOEE_API_KEY chưa được cấu hình");
  }

  const model = process.env.BEEKNOEE_MODEL?.trim() || DEFAULT_MODEL;
  const geminiMajor = model.match(/(?:^|\/)gemini-(\d+)/i)?.[1];
  const client = new OpenAI({
    apiKey,
    baseURL: BASE_URL,
    organization: null,
    project: null,
    timeout: timeoutMs,
    maxRetries: 0,
  });

  return client.chat.completions.create({
    ...params,
    model,
    ...(lowThinking && Number(geminiMajor) >= 3 ? { thinking_level: "LOW" } : {}),
  });
}

export async function generateBeeknoeeText(
  prompt: string,
  { json = false, maxTokens, temperature, ...requestOptions }: BeeknoeeRequestOptions & {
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
  }, requestOptions);
  const choice = result.choices[0];
  const text = choice?.message.content?.trim();
  if (!text || choice.finish_reason === "length" || choice.finish_reason === "content_filter") {
    throw new Error("Beeknoee trả về nội dung trống hoặc chưa hoàn chỉnh");
  }

  return text;
}
