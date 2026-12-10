// src/lib/ai-agent/tools/teacher-tools.ts
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { Exam, ExamAttempt, Question, User, Topic } from "@/models";
import { analyzeClassExamAttempts } from "@/lib/ai-analysis-service";

export interface TeacherToolContext {
  userId: string;
  role: "admin" | "instructor" | "student";
}

/**
 * Helper kiểm tra quyền sở hữu đề thi của giáo viên
 */
async function verifyExamOwnership(examId: string, context: TeacherToolContext) {
  if (!examId || !mongoose.Types.ObjectId.isValid(examId)) {
    return { valid: false, error: "Mã đề thi không hợp lệ." };
  }

  const query: Record<string, unknown> = {
    _id: new mongoose.Types.ObjectId(examId),
  };

  // Nếu không phải admin, bắt buộc đề thi phải do chính giáo viên đó tạo
  if (context.role !== "admin") {
    query.created_by = new mongoose.Types.ObjectId(context.userId);
  }

  const exam = await Exam.findOne(query).lean();
  if (!exam) {
    return {
      valid: false,
      error: "Không tìm thấy đề thi hoặc bạn không có quyền quản lý đề thi này.",
    };
  }

  return { valid: true, exam };
}

/**
 * Helper điều kiện lọc chỉ lấy bài thi chính thức của đề thi (LOẠI BỎ phần tự ôn tập của từng học viên)
 */
function buildOfficialExamAttemptFilter(examId: mongoose.Types.ObjectId) {
  return {
    exam_id: examId,
    attempt_type: { $ne: "practice" },
    status: { $in: ["submitted", "timed_out"] },
  };
}

/**
 * 0. Liệt kê danh sách các đề thi do chính giáo viên tạo kèm thống kê lượt làm bài thi chính thức
 */
export async function getMyCreatedExams(context: TeacherToolContext) {
  await connectDB();

  const examQuery: Record<string, unknown> = {};
  if (context.role !== "admin") {
    examQuery.created_by = new mongoose.Types.ObjectId(context.userId);
  }

  const exams = await Exam.find(examQuery)
    .sort({ createdAt: -1 })
    .select("title total_questions duration_minutes pass_score max_score is_published createdAt")
    .lean();

  if (!exams || exams.length === 0) {
    return {
      status: "no_data",
      message: "Bạn chưa tạo đề thi nào trên hệ thống.",
    };
  }

  const examIds = exams.map((e) => e._id);
  const attempts = await ExamAttempt.find({
    exam_id: { $in: examIds },
    attempt_type: { $ne: "practice" },
    status: { $in: ["submitted", "timed_out"] },
  })
    .select("exam_id score")
    .lean();

  const statsMap = new Map<string, { count: number; totalScore: number }>();
  for (const att of attempts) {
    if (!att.exam_id) continue;
    const idStr = att.exam_id.toString();
    const cur = statsMap.get(idStr) || { count: 0, totalScore: 0 };
    cur.count += 1;
    cur.totalScore += typeof att.score === "number" ? att.score : 0;
    statsMap.set(idStr, cur);
  }

  return {
    status: "success",
    tong_so_de_thi: exams.length,
    danh_sach_de_thi: exams.map((e) => {
      const stat = statsMap.get(e._id.toString()) || { count: 0, totalScore: 0 };
      return {
        ma_de_thi: e._id.toString(),
        ten_de_thi: e.title,
        so_cau_hoi: e.total_questions,
        thoi_gian_phut: e.duration_minutes,
        trang_thai: e.is_published ? "Đã công bố" : "Bản nháp",
        so_bai_thi_da_nop: stat.count,
        diem_trung_binh: stat.count > 0 ? Math.round((stat.totalScore / stat.count) * 10) / 10 : 0,
      };
    }),
  };
}

/**
 * 1. Phân tích kết quả toàn diện của một đề thi
 */
export async function analyzeExamResults(
  context: TeacherToolContext,
  params: { examId: string }
) {
  await connectDB();
  const { valid, error, exam } = await verifyExamOwnership(params.examId, context);
  if (!valid || !exam) {
    return { status: "permission_denied", message: error };
  }

  const attempts = await ExamAttempt.find(buildOfficialExamAttemptFilter(exam._id))
    .populate({
      path: "answers.question_id",
      select: "content difficulty_level topic_id options",
      populate: {
        path: "topic_id",
        select: "topic_name level",
      },
    })
    .select("user_id score total_correct total_wrong answers duration_seconds submit_time")
    .lean();

  // Gọi trực tiếp service phân tích lớp học đã được xây dựng sẵn
  const analysis = await analyzeClassExamAttempts({
    exam_title: exam.title,
    pass_score: exam.pass_score || 5.0,
    max_score: exam.max_score || 10.0,
    attempts: attempts as unknown as Parameters<typeof analyzeClassExamAttempts>[0]["attempts"],
  });

  return {
    status: "success",
    ten_de_thi: exam.title,
    tong_so_cau: exam.total_questions,
    thoi_gian_lam_bai: `${exam.duration_minutes} phút`,
    kpi: analysis.class_summary,
    chan_doan_su_pham: analysis.ai_pedagogical_report,
    chuyen_de_ti_le_sai_cao: analysis.topic_diagnostics.filter((t) => t.severity === "high"),
    top_cau_sai_nhieu_nhat: analysis.top_failed_questions.slice(0, 5),
  };
}

/**
 * 2. Lấy thống kê khảo thí nhanh của bài kiểm tra
 */
export async function getExamStatistics(
  context: TeacherToolContext,
  params: { examId: string }
) {
  await connectDB();
  const { valid, error, exam } = await verifyExamOwnership(params.examId, context);
  if (!valid || !exam) {
    return { status: "permission_denied", message: error };
  }

  const attempts = await ExamAttempt.find(buildOfficialExamAttemptFilter(exam._id))
    .select("score total_correct total_wrong duration_seconds submit_time")
    .lean();

  if (!attempts || attempts.length === 0) {
    return {
      status: "no_data",
      ten_de_thi: exam.title,
      message: "Chưa có học viên nào nộp bài cho đề thi này.",
    };
  }

  const scores = attempts.map((a) => (typeof a.score === "number" ? a.score : 0));
  const totalStudents = attempts.length;
  const passScore = exam.pass_score || 5.0;
  const passedStudents = scores.filter((s) => s >= passScore).length;
  const passRate = Math.round((passedStudents / totalStudents) * 100);

  const avgScore = Math.round((scores.reduce((a, b) => a + b, 0) / totalStudents) * 10) / 10;
  const maxScore = Math.max(...scores);
  const minScore = Math.min(...scores);

  return {
    status: "success",
    ten_de_thi: exam.title,
    so_hoc_sinh_nop_bai: totalStudents,
    diem_trung_binh: avgScore,
    diem_cao_nhat: maxScore,
    diem_thap_nhat: minScore,
    diem_dat_chuan: passScore,
    so_hoc_sinh_dat_chuan: passedStudents,
    ty_le_dat_chuan: `${passRate}%`,
  };
}

/**
 * 3. Lấy danh sách các câu hỏi bị học sinh làm sai nhiều nhất
 */
export async function getMostIncorrectQuestions(
  context: TeacherToolContext,
  params: { examId: string; limit?: number }
) {
  await connectDB();
  const { valid, error, exam } = await verifyExamOwnership(params.examId, context);
  if (!valid || !exam) {
    return { status: "permission_denied", message: error };
  }

  const limit = Math.min(Math.max(Number(params.limit) || 5, 1), 15);

  const attempts = await ExamAttempt.find(buildOfficialExamAttemptFilter(exam._id))
    .populate({
      path: "answers.question_id",
      select: "content difficulty_level topic_id options",
      populate: {
        path: "topic_id",
        select: "topic_name level",
      },
    })
    .select("user_id score total_correct total_wrong answers duration_seconds submit_time")
    .lean();

  const analysis = await analyzeClassExamAttempts({
    exam_title: exam.title,
    pass_score: exam.pass_score || 5.0,
    max_score: exam.max_score || 10.0,
    attempts: attempts as unknown as Parameters<typeof analyzeClassExamAttempts>[0]["attempts"],
  });

  return {
    status: "success",
    ten_de_thi: exam.title,
    so_luong_trich_xuat: limit,
    danh_sach_cau_hoi_sai_nhieu: analysis.top_failed_questions.slice(0, limit),
  };
}

/**
 * 4. Phân tích kết quả cụ thể của một học sinh trong đề thi được chọn
 */
export async function analyzeStudentPerformance(
  context: TeacherToolContext,
  params: { examId: string; studentIdentifier: string }
) {
  await connectDB();
  const { valid, error, exam } = await verifyExamOwnership(params.examId, context);
  if (!valid || !exam) {
    return { status: "permission_denied", message: error };
  }

  const { studentIdentifier } = params;
  if (!studentIdentifier || !studentIdentifier.trim()) {
    return { status: "error", message: "Vui lòng cung cấp tên, email hoặc ID của học sinh." };
  }

  // Tìm học sinh
  let studentQuery: Record<string, unknown> = {};
  if (mongoose.Types.ObjectId.isValid(studentIdentifier)) {
    studentQuery = {
      _id: new mongoose.Types.ObjectId(studentIdentifier),
      is_deleted: { $ne: true },
    };
  } else {
    const escaped = studentIdentifier.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    studentQuery = {
      is_deleted: { $ne: true },
      $or: [
        { email: studentIdentifier.trim().toLowerCase() },
        { name: { $regex: escaped, $options: "i" } },
      ],
    };
  }

  const student = await User.findOne(studentQuery).select("name email role").lean();
  if (!student) {
    return { status: "not_found", message: `Không tìm thấy học sinh với thông tin: ${studentIdentifier}` };
  }

  const attempt = await ExamAttempt.findOne({
    ...buildOfficialExamAttemptFilter(exam._id),
    user_id: student._id,
  })
    .populate({
      path: "answers.question_id",
      select: "content difficulty_level options",
    })
    .lean();

  if (!attempt) {
    return {
      status: "no_attempt",
      message: `Học sinh ${student.name} (${student.email}) chưa nộp bài cho đề thi "${exam.title}".`,
    };
  }

  return {
    status: "success",
    hoc_sinh: {
      ten: student.name,
      email: student.email,
    },
    ten_de_thi: exam.title,
    diem_so: attempt.score,
    so_cau_dung: attempt.total_correct,
    so_cau_sai: attempt.total_wrong,
    thoi_gian_lam: `${Math.floor((attempt.duration_seconds || 0) / 60)} phút`,
    danh_gia_ai: attempt.ai_analysis || null,
  };
}

/**
 * 5. Giải thích và phân tích câu hỏi trong ngân hàng câu hỏi
 */
export async function explainQuestion(
  _context: TeacherToolContext,
  params: { questionId: string }
) {
  await connectDB();
  const { questionId } = params;

  if (!questionId || !mongoose.Types.ObjectId.isValid(questionId)) {
    return { status: "error", message: "Mã câu hỏi không hợp lệ." };
  }

  const question = await Question.findById(questionId)
    .populate("topic_id", "topic_name level")
    .lean();

  if (!question) {
    return { status: "not_found", message: "Không tìm thấy câu hỏi trong ngân hàng." };
  }

  const topic = question.topic_id as { topic_name?: string; level?: number } | null;
  const options = (question.options || []) as Array<{
    option_label: string;
    content: string;
    is_correct: boolean;
  }>;
  const correctOption = options.find((o) => o.is_correct);

  return {
    status: "success",
    ma_cau_hoi: question._id.toString(),
    noi_dung: question.content,
    do_kho: question.difficulty_level,
    chuyen_de: topic?.topic_name || "Chưa phân loại",
    dap_an_chuan: correctOption ? `${correctOption.option_label}. ${correctOption.content}` : "Chưa rõ",
    cac_phuong_an: options.map((o) => ({
      nhan: o.option_label,
      noi_dung: o.content,
      dung: o.is_correct,
    })),
    loi_giai_chi_tiet: question.explanation || "Chưa có lời giải chi tiết được lưu trong hệ thống.",
  };
}

/**
 * 6. Hỗ trợ phương pháp sư phạm và truyền đạt kiến thức
 */
export async function teachingAssistant(
  _context: TeacherToolContext,
  params: { topicName: string; targetGrade?: string }
) {
  await connectDB();
  const { topicName, targetGrade = "Lớp 12 (Ôn thi THPT Quốc Gia)" } = params;

  // Tìm kiếm thông tin chuyên đề trong cơ sở dữ liệu nếu có
  const matchedTopic = await Topic.findOne({
    topic_name: { $regex: topicName.trim(), $options: "i" },
  }).lean();

  return {
    status: "success",
    chuyen_de_yeu_cau: topicName,
    doi_tuong_hoc_sinh: targetGrade,
    chuyen_de_he_thong: matchedTopic ? matchedTopic.topic_name : null,
    goi_y_su_pham: {
      muc_tieu: `Giúp học sinh nắm chắc bản chất, không học vẹt công thức ở phần ${topicName}.`,
      phuong_phap: "Phân bậc tư duy từ Nhận biết -> Thông hiểu -> Vận dụng -> Bài toán thực tế.",
      loi_thuong_gap: "Học sinh hay nhầm lẫn điều kiện biên, quên xét điều kiện xác định hoặc tính toán vội vàng.",
    },
  };
}

/**
 * 7. Đọc và phân tích nội dung, cấu trúc, độ khó các câu hỏi bên trong một đề thi
 */
export async function inspectExamQuestions(
  context: TeacherToolContext,
  params: { examId: string }
) {
  await connectDB();

  const check = await verifyExamOwnership(params.examId, context);
  if (!check.valid || !check.exam) {
    return { status: "error", message: check.error };
  }

  const exam = check.exam;
  const rawQuestions = Array.isArray(exam.questions) ? [...exam.questions] : [];
  rawQuestions.sort((a, b) => (a.question_order || 0) - (b.question_order || 0));

  if (rawQuestions.length === 0) {
    return {
      status: "no_data",
      ten_de_thi: exam.title,
      message: "Đề thi này hiện chưa có câu hỏi nào.",
    };
  }

  // Fallback lấy từ bảng Question nếu câu hỏi chưa có snapshot
  const missingIds = rawQuestions
    .filter((q) => !q.question_snapshot && q.question_id)
    .map((q) => q.question_id);

  const fallbackMap = new Map<
    string,
    {
      content: string;
      difficulty_level: string;
      explanation?: string;
      options: Array<{ option_label: string; content: string; is_correct: boolean }>;
    }
  >();

  if (missingIds.length > 0) {
    const dbQuestions = await Question.find({ _id: { $in: missingIds } })
      .select("content difficulty_level explanation options")
      .lean();
    for (const dq of dbQuestions) {
      fallbackMap.set(dq._id.toString(), {
        content: dq.content,
        difficulty_level: dq.difficulty_level,
        explanation: dq.explanation,
        options: Array.isArray(dq.options) ? dq.options : [],
      });
    }
  }

  const diffCount = { easy: 0, medium: 0, hard: 0 };
  const questionsList = rawQuestions.map((item, idx) => {
    const snap =
      item.question_snapshot ||
      (item.question_id ? fallbackMap.get(item.question_id.toString()) : undefined);

    const diff = snap?.difficulty_level || "medium";
    if (diff === "easy") diffCount.easy += 1;
    else if (diff === "hard") diffCount.hard += 1;
    else diffCount.medium += 1;

    const options: Array<{
      option_label: string;
      content: string;
      is_correct: boolean;
    }> = Array.isArray(snap?.options) ? snap.options : [];
    const correctOpt = options.find((o) => o.is_correct);

    return {
      thu_tu: item.question_order || idx + 1,
      diem: item.question_score ?? 0,
      do_kho: diff === "easy" ? "Dễ" : diff === "hard" ? "Khó" : "Trung bình",
      noi_dung: snap?.content || "(Không có nội dung câu hỏi)",
      cac_lua_chon: options.map((o) => `${o.option_label}. ${o.content}`),
      dap_an_dung: correctOpt ? `${correctOpt.option_label}. ${correctOpt.content}` : "Chưa xác định",
      loi_giai: snap?.explanation || null,
    };
  });

  return {
    status: "success",
    ten_de_thi: exam.title,
    thoi_gian_phut: exam.duration_minutes,
    tong_so_cau: questionsList.length,
    diem_dat: exam.pass_score,
    diem_toi_da: exam.max_score,
    da_phat_hanh: Boolean(exam.is_published),
    phan_bo_do_kho: {
      de: diffCount.easy,
      trung_binh: diffCount.medium,
      kho: diffCount.hard,
    },
    danh_sach_cau_hoi: questionsList,
  };
}
