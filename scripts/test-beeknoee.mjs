import OpenAI from "openai";

const apiKey = process.env.BEEKNOEE_API_KEY?.trim();
const model = process.env.BEEKNOEE_MODEL?.trim() || "bee/gemini-3.8-flash";

if (!apiKey) {
  console.error("Điền BEEKNOEE_API_KEY trong .env.local rồi chạy lại.");
  process.exit(1);
}

const client = new OpenAI({
  apiKey,
  baseURL: "https://platform.beeknoee.com/api/v1",
  organization: null,
  project: null,
  maxRetries: 0,
  timeout: 45_000,
});

try {
  const completion = await client.chat.completions.create({
    model,
    messages: [{ role: "user", content: "Chỉ trả lời: OK" }],
    max_tokens: 512,
  });

  console.log({
    model: completion.model || model,
    requestId: completion._request_id || completion.id,
    time: new Date().toISOString(),
    reply: completion.choices[0]?.message.content,
    finishReason: completion.choices[0]?.finish_reason,
    inputTokens: completion.usage?.prompt_tokens,
    outputTokens: completion.usage?.completion_tokens,
    totalTokens: completion.usage?.total_tokens,
  });
  console.log("Xem phí thực tế của lượt gọi này trong Beeknoee Dashboard → Usage.");
} catch (error) {
  const details = error instanceof OpenAI.APIError
    ? { status: error.status, code: error.code || error.name, requestId: error.requestID }
    : { code: error instanceof Error ? error.name : "unknown_error" };
  console.error("Lượt thử Beeknoee thất bại", details);
  process.exitCode = 1;
}
