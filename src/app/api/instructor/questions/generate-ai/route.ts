import { connectDB } from "@/lib/db";
import { Topic, Subject } from "@/models";
import { checkApiAuthorization } from "@/lib/auth-guards";
import {
  assertInstructorCanAccessSubjects,
  assertInstructorCanAccessTopic,
} from "@/lib/specialization-guard";
import { NextResponse } from "next/server";
import { GoogleGenerativeAI, GoogleGenerativeAIFetchError } from "@google/generative-ai";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";

const optionLabels = ["A", "B", "C", "D"];
const generatedQuestionSchema = z.object({
  content: z.string().trim().min(1),
  difficulty_level: z.enum(["easy", "medium", "hard"]),
  explanation: z.string().trim().min(1),
  options: z.array(z.object({
    content: z.string().trim().min(1),
    is_correct: z.boolean(),
  })).length(4).refine((options) =>
    options.filter((option) => option.is_correct).length === 1 &&
    new Set(options.map((option) => option.content)).size === 4,
  ),
});

function calculateDifficultyQuotas(count: number, difficulty: string): { easy: number; medium: number; hard: number } {
  if (difficulty === "easy") return { easy: count, medium: 0, hard: 0 };
  if (difficulty === "medium") return { easy: 0, medium: count, hard: 0 };
  if (difficulty === "hard") return { easy: 0, medium: 0, hard: count };

  // difficulty === "mixed" (Phân bổ đều chuẩn ma trận đề thi)
  if (count <= 1) return { easy: 0, medium: 1, hard: 0 };
  if (count === 2) return { easy: 1, medium: 1, hard: 0 };
  if (count === 3) return { easy: 1, medium: 1, hard: 1 };
  if (count === 4) return { easy: 2, medium: 1, hard: 1 };
  if (count === 5) return { easy: 2, medium: 2, hard: 1 };

  // count >= 6
  const hard = Math.max(1, Math.floor(count * 0.25));
  const remaining = count - hard;
  const easy = Math.floor(remaining * 0.5);
  const medium = count - hard - easy;
  return { easy, medium, hard };
}

/**
 * POST /api/instructor/questions/generate-ai
 * Dùng Gemini sinh câu hỏi từ bài học hoặc tài liệu riêng.
 * KHÔNG LƯU TRỰC TIẾP VÀO DB, trả về danh sách để giáo viên xem trước và chỉnh sửa!
 */
export async function POST(request: Request) {
  const { user, errorResponse } = await checkApiAuthorization(["instructor", "admin"]);
  if (errorResponse || !user) return errorResponse;

  try {
    const body = await request.json();
    const {
      promptText = "",
      topicId,
      customTopicName = "",
      subjectId = "",
      grade = "Lớp 12",
      count = 3,
      difficulty = "mixed",
      questionFocus = "comprehensive",
    } = body;

    const requestedCount = Math.min(Math.max(Math.trunc(Number(count)) || 3, 1), 20);
    const validDifficulty = ["easy", "medium", "hard", "mixed"].includes(difficulty) ? difficulty : "mixed";

    await connectDB();

    if (user.role === "instructor") {
      if (topicId) {
        const specError = await assertInstructorCanAccessTopic(
          user,
          String(topicId),
          { mode: "write" },
        );
        if (specError) return specError;
      } else if (subjectId) {
        const specError = await assertInstructorCanAccessSubjects(
          user,
          [String(subjectId)],
          { mode: "write" },
        );
        if (specError) return specError;
      } else {
        return NextResponse.json(
          {
            success: false,
            message: "Vui lòng chọn môn học hoặc chuyên đề thuộc chuyên môn đã được phê duyệt để tạo câu hỏi AI.",
          },
          { status: 403 }
        );
      }
    }
    let topicName = customTopicName.trim() || "Chuyên đề bài học THPT";
    let subjectName = "";

    if (topicId) {
      const topicDoc = await Topic.findById(topicId).populate("subject_id", "subject_name").lean();
      if (topicDoc) {
        topicName = topicDoc.topic_name;
        if (topicDoc.subject_id && typeof topicDoc.subject_id === "object") {
          subjectName = (topicDoc.subject_id as { subject_name?: string }).subject_name || "";
        }
      }
    } else if (subjectId) {
      const subDoc = await Subject.findById(subjectId).lean();
      if (subDoc) {
        subjectName = subDoc.subject_name;
      }
    }

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      return NextResponse.json(
        { success: false, message: "Máy chủ chưa cấu hình khóa Gemini để sinh câu hỏi." },
        { status: 503 },
      );
    }

    const candidateModels = Array.from(
      new Set(
        [
          process.env.GEMINI_QUESTION_MODEL?.trim(),
          "gemini-2.5-flash",
          "gemini-2.5-flash-lite",
        ].filter(Boolean) as string[],
      ),
    );
    const genAI = new GoogleGenerativeAI(apiKey);

    const focusGuides: Record<string, string> = {
      theory: "Tập trung 100% vào định lý, bản chất khái niệm và lý thuyết trọng tâm SGK.",
      exercise: "Tập trung vào các bài toán tính toán, phương pháp giải từng bước có số liệu rõ ràng.",
      trap: "Tập trung vào các câu hỏi bẫy nhận thức, các trường hợp ngoại lệ học sinh hay nhầm lẫn.",
      graph: "Tập trung vào dạng bài tập đồ thị, bảng số liệu hoặc liên hệ hiện tượng thực tế.",
      comprehensive: "Cân đối toàn diện: 40% nhận biết lý thuyết, 40% thông hiểu/vận dụng, 20% câu hỏi phân loại.",
    };
    const focusInstruction = focusGuides[questionFocus] || focusGuides.comprehensive;
    const quotas = calculateDifficultyQuotas(requestedCount, validDifficulty);
    const difficultyDistributionGuide = validDifficulty === "mixed"
      ? `BẮT BUỘC PHÂN BỔ CHÍNH XÁC SỐ LƯỢNG THEO MA TRẬN ĐỀ THI:
  - Đúng ${quotas.easy} câu có "difficulty_level": "easy" (Mức Dễ - Nhận biết)
  - Đúng ${quotas.medium} câu có "difficulty_level": "medium" (Mức Trung bình - Thông hiểu & Vận dụng)
  - Đúng ${quotas.hard} câu có "difficulty_level": "hard" (Mức Khó - Vận dụng cao)`
      : `BẮT BUỘC toàn bộ ${requestedCount} câu đều có "difficulty_level": "${validDifficulty}" (${validDifficulty === "easy" ? "Mức Dễ" : validDifficulty === "medium" ? "Mức Trung bình" : "Mức Khó - Vận dụng cao"})`;

    const systemPrompt = `
Bạn là trợ lý soạn câu hỏi trắc nghiệm tiếng Việt. Tạo đúng ${requestedCount} câu.

- Chuyên đề bắt buộc: "${topicName}". Mỗi câu phải trực tiếp kiểm tra kiến thức của chuyên đề này.
- Môn: ${subjectName || "Không chỉ định"}. Trình độ: ${grade || "THPT"}.
- Định hướng: ${focusInstruction}
- ${difficultyDistributionGuide}
- Công thức Toán/Lý/Hóa (phân số, căn thức, số mũ, chỉ số, lượng giác, tích phân, bất đẳng thức...) phải bọc thống nhất trong dấu $...$ chuẩn LaTeX (ví dụ: $y = \\frac{\\cos x - 2}{\\cos x - m}$, $m \\ge 2$).

Điều chỉnh độ khó trong phạm vi chuyên đề. Khi trình độ hoặc tài liệu rộng hơn chuyên đề,
ưu tiên kiến thức đúng chuyên đề và chỉ sử dụng phần tài liệu liên quan.
${promptText.trim() ? `Tài liệu hoặc yêu cầu bổ sung của giáo viên:
"""${promptText.trim()}"""` : ""}

Chỉ trả về mảng JSON thuần, mỗi phần tử có content, difficulty_level (easy, medium hoặc hard),
explanation và options. Mỗi options có đúng bốn phương án khác nhau, với content và
is_correct kiểu boolean. Đúng một phương án có is_correct là true.
Kiểm tra phép tính, đáp án và lời giải trước khi trả kết quả.
`;

    let responseText = "";
    let lastError: unknown = null;
    let lastModelName = candidateModels[0] || "gemini-2.5-flash";

    for (const modelName of candidateModels) {
      lastModelName = modelName;
      const model = genAI.getGenerativeModel({
        model: modelName,
        generationConfig: { responseMimeType: "application/json" },
      });

      try {
        const result = await model.generateContent(systemPrompt).catch(async (error: unknown) => {
          if (!(error instanceof GoogleGenerativeAIFetchError) || error.status !== 503) {
            throw error;
          }
          await delay(750);
          return model.generateContent(systemPrompt);
        });
        responseText = result.response.text();
        lastError = null;
        break;
      } catch (error) {
        lastError = error;
        const upstreamStatus = error instanceof GoogleGenerativeAIFetchError ? error.status : undefined;
        if (upstreamStatus === 404) {
          console.warn("Gemini question model 404, trying fallback", { model: modelName });
          continue;
        }
        break;
      }
    }

    if (lastError) {
      const upstreamStatus = lastError instanceof GoogleGenerativeAIFetchError ? lastError.status : undefined;
      console.warn("Gemini question generation failed", { model: lastModelName, status: upstreamStatus });
      if (upstreamStatus === 503) {
        return NextResponse.json(
          { success: false, message: "Dịch vụ Gemini đang tạm thời không khả dụng. Vui lòng thử lại sau." },
          { status: 503 },
        );
      }
      const message = upstreamStatus === 429
        ? "Gemini đang giới hạn lượt yêu cầu. Vui lòng thử lại sau."
        : upstreamStatus === 404
          ? "Model Gemini đang cấu hình không khả dụng. Vui lòng liên hệ quản trị viên."
          : upstreamStatus === 400 || upstreamStatus === 403
            ? "Gemini từ chối yêu cầu. Vui lòng kiểm tra cấu hình hoặc nội dung rồi thử lại."
            : "Không thể tạo câu hỏi từ Gemini lúc này. Vui lòng thử lại.";
      return NextResponse.json(
        { success: false, message },
        { status: upstreamStatus === 429 ? 429 : 502 },
      );
    }

    let payload: unknown;
    try {
      payload = JSON.parse(responseText);
    } catch {
      payload = null;
    }
    const parsed = z.array(generatedQuestionSchema).length(requestedCount).safeParse(payload);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: "Gemini trả về bộ câu hỏi chưa hợp lệ. Vui lòng thử tạo lại." },
        { status: 502 },
      );
    }

    const questions = parsed.data.map((question) => ({
      ...question,
      options: question.options.map((option, index) => ({
        ...option,
        option_label: optionLabels[index],
      })),
    }));
    if (validDifficulty === "mixed") {
      const order = { easy: 1, medium: 2, hard: 3 };
      questions.sort((a, b) => order[a.difficulty_level] - order[b.difficulty_level]);
    }

    return NextResponse.json({ success: true, provider: "google-gemini", questions });
  } catch (error) {
    console.error("Lỗi khi sinh câu hỏi AI:", error);
    return NextResponse.json(
      { success: false, message: "Không thể xử lý yêu cầu sinh câu hỏi của AI" },
      { status: 500 }
    );
  }
}
