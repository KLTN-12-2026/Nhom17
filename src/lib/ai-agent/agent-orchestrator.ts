// src/lib/ai-agent/agent-orchestrator.ts
import mongoose from "mongoose";
import type { ChatCompletionMessageParam } from "openai/resources/chat/completions";
import { z } from "zod";
import { createBeeknoeeChatCompletion, getBeeknoeeErrorDetails } from "@/lib/ai-beeknoee";
import { connectDB } from "@/lib/db";
import { AiConversation, IAiConversation } from "@/models/AiConversation";
import { STUDENT_AGENT_SYSTEM_PROMPT } from "./prompts/student-prompt";
import { TEACHER_AGENT_SYSTEM_PROMPT } from "./prompts/teacher-prompt";
import { studentFunctionDefinitions, teacherFunctionDefinitions } from "./tool-definitions";
import * as studentTools from "./tools/student-tools";
import * as teacherTools from "./tools/teacher-tools";

const MAX_TOOL_STEPS = 4;
const toolArgumentsSchema = z.record(z.string(), z.unknown());

function parseToolArguments(value: string) {
  try {
    return toolArgumentsSchema.parse(JSON.parse(value));
  } catch {
    return null;
  }
}

export interface AgentChatInput {
  userId: string;
  userRole: "admin" | "instructor" | "student";
  message: string;
  conversationId?: string | null;
  contextId?: string | null;
  contextType?: "exam" | "attempt" | "general";
}

export interface AgentChatOutput {
  success: boolean;
  conversationId: string;
  title: string;
  message: string;
  toolCalls?: Array<{ name: string; args: Record<string, unknown> }>;
  error?: string;
}

/**
 * Dispatcher thực thi các Tools của Học viên
 */
async function executeStudentTool(
  toolName: string,
  args: Record<string, unknown>,
  userId: string
) {
  const context: studentTools.StudentToolContext = { userId };

  switch (toolName) {
    case "analyzeMyLearningResults":
      return await studentTools.analyzeMyLearningResults(context);

    case "getMyExamHistory":
      return await studentTools.getMyExamHistory(context, {
        limit: typeof args.limit === "number" ? args.limit : undefined,
      });

    case "getMyExamResult":
      return await studentTools.getMyExamResult(context, {
        attemptId: String(args.attemptId || ""),
      });

    case "explainMyAnswer":
      return await studentTools.explainMyAnswer(context, {
        questionId: String(args.questionId || ""),
        attemptId: args.attemptId ? String(args.attemptId) : undefined,
      });

    case "searchLearningKnowledge":
      return await studentTools.searchLearningKnowledge(context, {
        keyword: String(args.keyword || ""),
        subjectId: args.subjectId ? String(args.subjectId) : undefined,
      });

    default:
      return { status: "error", message: `Không tìm thấy công cụ học viên: ${toolName}` };
  }
}

/**
 * Dispatcher thực thi các Tools của Giáo viên
 */
async function executeTeacherTool(
  toolName: string,
  args: Record<string, unknown>,
  userId: string,
  userRole: "admin" | "instructor" | "student"
) {
  const context: teacherTools.TeacherToolContext = { userId, role: userRole };

  switch (toolName) {
    case "getMyCreatedExams":
      return await teacherTools.getMyCreatedExams(context);

    case "inspectExamQuestions":
      return await teacherTools.inspectExamQuestions(context, {
        examId: String(args.examId || ""),
      });

    case "analyzeExamResults":
      return await teacherTools.analyzeExamResults(context, {
        examId: String(args.examId || ""),
      });

    case "getExamStatistics":
      return await teacherTools.getExamStatistics(context, {
        examId: String(args.examId || ""),
      });

    case "getMostIncorrectQuestions":
      return await teacherTools.getMostIncorrectQuestions(context, {
        examId: String(args.examId || ""),
        limit: typeof args.limit === "number" ? args.limit : undefined,
      });

    case "analyzeStudentPerformance":
      return await teacherTools.analyzeStudentPerformance(context, {
        examId: String(args.examId || ""),
        studentIdentifier: String(args.studentIdentifier || ""),
      });

    case "explainQuestion":
      return await teacherTools.explainQuestion(context, {
        questionId: String(args.questionId || ""),
      });

    case "teachingAssistant":
      return await teacherTools.teachingAssistant(context, {
        topicName: String(args.topicName || ""),
        targetGrade: args.targetGrade ? String(args.targetGrade) : undefined,
      });

    default:
      return { status: "error", message: `Không tìm thấy công cụ giáo viên: ${toolName}` };
  }
}

/**
 * Trình điều phối hội thoại chính (Agent Orchestrator)
 */
export async function runAgentConversation(
  input: AgentChatInput
): Promise<AgentChatOutput> {
  await connectDB();

  const { userId, userRole, message, conversationId, contextId, contextType } = input;
  const agentRole = userRole === "student" ? "student" : "teacher";

  // 1. Tải hoặc khởi tạo phiên hội thoại trong MongoDB
  let conversation: IAiConversation | null = null;

  if (conversationId && mongoose.Types.ObjectId.isValid(conversationId)) {
    conversation = await AiConversation.findOne({
      _id: new mongoose.Types.ObjectId(conversationId),
      user_id: new mongoose.Types.ObjectId(userId),
      agent_role: agentRole,
    });
  }

  if (!conversation) {
    conversation = new AiConversation({
      user_id: new mongoose.Types.ObjectId(userId),
      agent_role: agentRole,
      title: "Cuộc trò chuyện mới",
      context_id: contextId && mongoose.Types.ObjectId.isValid(contextId) ? new mongoose.Types.ObjectId(contextId) : null,
      context_type: contextType || "general",
      messages: [],
    }) as IAiConversation;
  }

  const activeConv = conversation;

  // Cập nhật tiêu đề hội thoại nếu là tin nhắn đầu tiên
  if (activeConv.messages.length === 0) {
    const cleanTitle = message.slice(0, 45).replace(/[\r\n]+/g, " ").trim();
    activeConv.title = cleanTitle ? `${cleanTitle}...` : "Cuộc trò chuyện mới";
  }

  const systemPrompt = agentRole === "student"
    ? STUDENT_AGENT_SYSTEM_PROMPT
    : TEACHER_AGENT_SYSTEM_PROMPT;
  const messages: ChatCompletionMessageParam[] = [{ role: "system", content: systemPrompt }];
  for (const previous of activeConv.messages) {
    messages.push({
      role: previous.role === "model" ? "assistant" : previous.role,
      content: previous.content || "(Thao tác dữ liệu)",
    });
  }

  // Gắn thêm ngữ cảnh nếu cuộc trò chuyện gắn với đề thi hoặc bài làm cụ thể
  let contextualMessage = message;
  if (activeConv.context_id && activeConv.messages.length === 0) {
    if (activeConv.context_type === "attempt") {
      contextualMessage = `[Học viên đang xem bài làm có ID: ${activeConv.context_id}]. Yêu cầu: ${message}`;
    } else if (activeConv.context_type === "exam") {
      contextualMessage = `[Giáo viên đang làm việc với đề thi có ID: ${activeConv.context_id}]. Yêu cầu: ${message}`;
    }
  }

  messages.push({ role: "user", content: contextualMessage });

  const definitions = agentRole === "student" ? studentFunctionDefinitions : teacherFunctionDefinitions;
  const tools = definitions.map((definition) => ({ type: "function" as const, function: definition }));
  const allowedToolNames = new Set(definitions.map((definition) => definition.name));

  let responseText = "";
  const executedToolCalls: Array<{ name: string; args: Record<string, unknown> }> = [];

  try {
    const chatOptions = { messages, tools, temperature: 0.4, max_tokens: 2048 };
    for (let step = 0; step <= MAX_TOOL_STEPS; step += 1) {
      const isFinalStep = step === MAX_TOOL_STEPS;
      const result = await createBeeknoeeChatCompletion({
        ...chatOptions,
        ...(isFinalStep ? { tool_choice: "none" } : {}),
      });
      const reply = result.choices[0]?.message;
      if (!reply) throw new Error("Beeknoee không trả về tin nhắn");

      const calls = reply.tool_calls ?? [];
      const assistantMessage = {
        role: "assistant" as const,
        content: reply.content,
        tool_calls: reply.tool_calls,
        // Beeknoee dùng chữ ký này khi tiếp tục lượt gọi công cụ.
        ...("thought_signature" in reply ? { thought_signature: reply.thought_signature } : {}),
      };
      messages.push(assistantMessage);

      if (calls.length === 0 || isFinalStep) {
        responseText = reply.content?.trim() || "";
        break;
      }

      for (const call of calls) {
        let output: Record<string, unknown> = {
          status: "error",
          message: "Công cụ hoặc đối số không hợp lệ.",
        };
        if (call.type === "function" && allowedToolNames.has(call.function.name)) {
          const name = call.function.name;
          const args = parseToolArguments(call.function.arguments);
          if (args) {
            output = agentRole === "student"
              ? await executeStudentTool(name, args, userId)
              : await executeTeacherTool(name, args, userId, userRole);
            executedToolCalls.push({ name, args });
          }
        }
        messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(output) });
      }
    }

    const isDataQuery = agentRole === "teacher"
      ? /đề thi|thống kê|học viên|học sinh|sai nhiều|phổ điểm|kết quả|bài nộp|tôi đã tạo/i.test(message)
      : /kết quả|điểm|lịch sử|yếu|lỗ hổng|so sánh|bài làm|tiến độ/i.test(message);

    if (isDataQuery && executedToolCalls.length === 0) {
      const fallbackToolName = agentRole === "teacher" ? "getMyCreatedExams" : "analyzeMyLearningResults";
      const realData = agentRole === "teacher"
        ? await teacherTools.getMyCreatedExams({ userId, role: userRole })
        : await studentTools.analyzeMyLearningResults({ userId });

      messages.push({
        role: "user",
        content: `Dữ liệu thực tế vừa truy xuất từ hệ thống:\n${JSON.stringify(realData)}\n\nHãy trả lời lại câu hỏi "${message}" dựa trên dữ liệu này. Nếu danh sách trống hoặc chưa có bài nộp, hãy nói rõ là chưa có dữ liệu.`,
      });
      const groundedResult = await createBeeknoeeChatCompletion({ ...chatOptions, tool_choice: "none" });
      responseText = groundedResult.choices[0]?.message.content?.trim() || "";
      executedToolCalls.push({ name: fallbackToolName, args: {} });
    }

    if (!responseText) throw new Error("Beeknoee trả về câu trả lời trống");
  } catch (apiError) {
    executedToolCalls.length = 0;
    console.error("Beeknoee agent chat failed", getBeeknoeeErrorDetails(apiError));

    if (
      agentRole === "student" &&
      (message.includes("kết quả") ||
        message.includes("điểm") ||
        message.includes("học tập"))
    ) {
      try {
        const directStats = await studentTools.analyzeMyLearningResults({
          userId,
        });
        if (directStats.status === "success") {
          responseText =
            `### 📊 TỔNG HỢP KẾT QUẢ HỌC TẬP CỦA BẠN:\n\n` +
            `- **Số lượt đã làm:** ${directStats.tong_luot_lam_bai} bài\n` +
            `- **Điểm trung bình:** ${directStats.diem_trung_binh} / 10\n` +
            `- **Tỷ lệ chính xác:** ${directStats.ty_le_chinh_xac_chung}\n` +
            `- **Chuyên đề nắm vững:** ${directStats.chuyen_de_manh?.join(", ") || "Đang tích lũy"}\n` +
            `- **Chuyên đề cần củng cố:** ${directStats.chuyen_de_yeu_can_cai_thien?.join(", ") || "Không có chuyên đề báo động"}\n\n` +
            `*(Hệ thống đã trích xuất dữ liệu bài thi trực tiếp từ cơ sở dữ liệu).*`;
        } else {
          responseText =
            directStats.message || "Bạn chưa có dữ liệu bài làm để phân tích.";
        }
      } catch {
        responseText =
          "Hệ thống AI hiện đang tạm thời gián đoạn kết nối. Bạn vui lòng thử lại sau ít phút nhé!";
      }
    } else {
      responseText =
        "Hệ thống Trợ lý AI hiện đang tạm thời gián đoạn kết nối hoặc đang bảo trì. Bạn vui lòng thử lại sau ít phút nhé!";
    }
  }

  // 4. Lưu tin nhắn vào MongoDB
  activeConv.messages.push({
    role: "user",
    content: message,
    timestamp: new Date(),
  });

  activeConv.messages.push({
    role: "model",
    content: responseText,
    tool_calls: executedToolCalls.map((t) => ({
      name: t.name,
      args: t.args,
    })),
    timestamp: new Date(),
  });

  await activeConv.save();

  return {
    success: true,
    conversationId: (activeConv._id as mongoose.Types.ObjectId).toString(),
    title: activeConv.title,
    message: responseText,
    toolCalls: executedToolCalls,
  };
}
