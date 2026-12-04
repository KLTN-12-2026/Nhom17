import { randomUUID } from "node:crypto";
import dns from "node:dns";
import fs from "node:fs";
import path from "node:path";
import mongoose from "mongoose";

dns.setDefaultResultOrder("ipv4first");

function loadEnv() {
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, "utf-8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const rawValue = trimmed.slice(eqIdx + 1).trim();
    const value = rawValue.replace(/^["']|["']$/g, "");
    if (key && !(key in process.env)) {
      process.env[key] = value;
    }
  }
}

loadEnv();

const MONGODB_URI = process.env.MONGODB_URI;
if (!MONGODB_URI) {
  console.error("❌ Thiếu biến môi trường MONGODB_URI trong .env.local");
  process.exit(1);
}

function parsePriceArg() {
  const arg = process.argv.find((item) => item.startsWith("--price="));
  if (!arg) return 2000;
  const parsed = Number(arg.split("=")[1]);
  if (!Number.isFinite(parsed) || parsed < 0) {
    console.error("❌ Tham số --price không hợp lệ. Ví dụ: --price=2000 hoặc --price=199000");
    process.exit(1);
  }
  return Math.round(parsed);
}

function clearDirectoryFiles(dirPath) {
  if (!fs.existsSync(dirPath)) return 0;
  let removed = 0;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const target = path.join(dirPath, entry.name);
    if (entry.isFile()) {
      fs.unlinkSync(target);
      removed += 1;
    }
  }
  return removed;
}

function makeQuestionDoc({
  topicId,
  createdBy,
  roadmapId,
  content,
  difficulty_level,
  access_scope,
  explanation,
  options,
}) {
  return {
    _id: new mongoose.Types.ObjectId(),
    topic_id: topicId,
    created_by: createdBy,
    content,
    difficulty_level,
    is_ai_generated: false,
    access_scope,
    source_roadmap_id: access_scope === "roadmap_only" ? roadmapId : null,
    explanation,
    options: options.map(([label, text, isCorrect]) => ({
      _id: new mongoose.Types.ObjectId(),
      option_label: label,
      content: text,
      is_correct: Boolean(isCorrect),
    })),
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

function buildExamSnapshotItems(questions, scorePerQuestion) {
  return questions.map((q, idx) => ({
    _id: new mongoose.Types.ObjectId(),
    question_id: q._id,
    question_order: idx + 1,
    question_score: scorePerQuestion,
    question_snapshot: {
      content: q.content,
      difficulty_level: q.difficulty_level,
      explanation: q.explanation,
      options: q.options.map((opt) => ({
        option_id: opt._id,
        option_label: opt.option_label,
        content: opt.content,
        is_correct: opt.is_correct,
      })),
    },
  }));
}

async function main() {
  const roadmapPrice = parsePriceArg();
  console.log("\n========================================================");
  console.log("🧹 LÀM SẠCH DỮ LIỆU CŨ & TẠO BỘ LỘ TRÌNH CHUẨN AI-QUIZZ");
  console.log("========================================================");

  const conn = await mongoose.connect(MONGODB_URI, {
    serverSelectionTimeoutMS: 20000,
  });
  const db = conn.connection.db;

  try {
    const usersCol = db.collection("users");
    const totalUsers = await usersCol.countDocuments();
    const instructor = await usersCol.findOne({ role: "instructor" });

    if (!instructor) {
      throw new Error(
        "Không tìm thấy tài khoản role 'instructor' trong collection users. Đã dừng trước khi xóa dữ liệu.",
      );
    }

    const roleSummary = await usersCol
      .aggregate([{ $group: { _id: "$role", count: { $sum: 1 } } }])
      .toArray();
    console.log(
      `👥 Giữ nguyên ${totalUsers} tài khoản (${roleSummary.map((r) => `${r._id}: ${r.count}`).join(", ")})`,
    );
    console.log(
      `👨‍🏫 Giáo viên sở hữu bộ dữ liệu: ${instructor.name || instructor.email} (${instructor.email})`,
    );

    // 1. Xóa sạch mọi collection nội dung/lịch sử/lộ trình, chỉ giữ lại users
    const collectionsToWipe = [
      "subjects",
      "topics",
      "questions",
      "exams",
      "examrooms",
      "examattempts",
      "aiconversations",
      "roadmaps",
      "learningprogresses",
      "orders",
      "passwordresettokens",
    ];

    for (const colName of collectionsToWipe) {
      const res = await db.collection(colName).deleteMany({});
      console.log(`  🗑️ Đã xóa ${res.deletedCount} bản ghi ở ${colName}`);
    }

    // 2. Dọn các file upload test cũ trên đĩa
    const privateUploadDir = path.join(process.cwd(), "uploads", "roadmaps");
    const publicUploadDir = path.join(process.cwd(), "public", "uploads", "roadmaps");
    const removedPrivate = clearDirectoryFiles(privateUploadDir);
    const removedPublic = clearDirectoryFiles(publicUploadDir);
    console.log(
      `  📁 Đã xóa ${removedPrivate} file trong uploads/roadmaps và ${removedPublic} file trong public/uploads/roadmaps`,
    );

    fs.mkdirSync(privateUploadDir, { recursive: true });

    // 3. Tạo 2 file tài liệu bài giảng thật trong uploads/roadmaps/
    const material1StoredName = `${randomUUID()}.md`;
    const material1Content = `# Sổ tay Công thức & Phương pháp Khảo sát Hàm số (Giải tích 12)

## 1. Tính đơn điệu của hàm số
- Cho hàm số $y = f(x)$ có đạo hàm trên khoảng $K$:
  - $f'(x) \\ge 0, \\forall x \\in K$ (dấu bằng tại hữu hạn điểm) $\\Rightarrow$ hàm số **đồng biến** trên $K$.
  - $f'(x) \\le 0, \\forall x \\in K$ (dấu bằng tại hữu hạn điểm) $\\Rightarrow$ hàm số **nghịch biến** trên $K$.
- **Hàm bậc ba $y = ax^3 + bx^2 + cx + d$ ($a \\ne 0$)**:
  - Đồng biến trên $\\mathbb{R} \\Leftrightarrow a > 0$ và $\\Delta' = b^2 - 3ac \\le 0$.

## 2. Cực trị của hàm số
- **Điều kiện cần & đủ**: $x_0$ là nghiệm đơn (đổi dấu $f'$) hoặc dùng $f''(x_0)$:
  - $f'(x_0) = 0$ và $f''(x_0) < 0 \\Rightarrow$ **Cực đại**.
  - $f'(x_0) = 0$ và $f''(x_0) > 0 \\Rightarrow$ **Cực tiểu**.
- **Hàm trùng phương $y = ax^4 + bx^2 + c$**:
  - Có 3 cực trị khi $a \\cdot b < 0$; tạo tam giác vuông cân khi $b^3 + 8a = 0$.

## 3. Đường tiệm cận đồ thị phân thức $y = \\frac{ax + b}{cx + d}$
- **Tiệm cận ngang**: $y = \\frac{a}{c}$ (khi $\\lim_{x \\to \\pm\\infty} y = y_0$).
- **Tiệm cận đứng**: $x = -\\frac{d}{c}$ (nghiệm mẫu không triệt tiêu tử).
`;

    const material2StoredName = `${randomUUID()}.md`;
    const material2Content = `# Chuyên đề Nguyên hàm - Tích phân & Ứng dụng (Giải tích 12)

## 1. Bảng nguyên hàm cốt lõi
- $\\int x^n dx = \\frac{x^{n+1}}{n+1} + C$ ($n \\ne -1$)
- $\\int \\frac{1}{ax+b} dx = \\frac{1}{a}\\ln|ax+b| + C$
- $\\int e^{ax+b} dx = \\frac{1}{a}e^{ax+b} + C$

## 2. Hai phương pháp tính trọng tâm
1. **Đổi biến số**: Đặt $t = u(x) \\Rightarrow dt = u'(x)dx$, nhớ **đổi cận** khi tính tích phân xác định.
2. **Từng phần**: $\\int u\\,dv = u\\cdot v - \\int v\\,du$ (thứ tự ưu tiên đặt $u$: **Nhất log - Nhì đa - Tam lượng - Tứ mũ**).

## 3. Ứng dụng hình học
- **Diện tích hình phẳng** giới hạn bởi $y = f(x), y = g(x), x = a, x = b$:
  $$S = \\int_a^b |f(x) - g(x)|\\,dx$$
- **Thể tích khối tròn xoay** quanh trục $Ox$:
  $$V = \\pi \\int_a^b f^2(x)\\,dx$$
`;

    fs.writeFileSync(path.join(privateUploadDir, material1StoredName), material1Content, "utf-8");
    fs.writeFileSync(path.join(privateUploadDir, material2StoredName), material2Content, "utf-8");

    // 4. Tạo Môn học & Cây chuyên đề 2 cấp
    const subjectId = new mongoose.Types.ObjectId();
    const now = new Date();
    await db.collection("subjects").insertOne({
      _id: subjectId,
      subject_name: "Toán Học THPT",
      description:
        "Chương trình Giải tích 12 trọng tâm ôn thi THPT: Ứng dụng đạo hàm, Khảo sát đồ thị, Nguyên hàm và Tích phân.",
      created_by: instructor._id,
      createdAt: now,
      updatedAt: now,
    });

    const chap1Id = new mongoose.Types.ObjectId();
    const chap2Id = new mongoose.Types.ObjectId();
    const topic1_1Id = new mongoose.Types.ObjectId();
    const topic1_2Id = new mongoose.Types.ObjectId();
    const topic2_1Id = new mongoose.Types.ObjectId();
    const topic2_2Id = new mongoose.Types.ObjectId();

    await db.collection("topics").insertMany([
      {
        _id: chap1Id,
        subject_id: subjectId,
        parent_id: null,
        created_by: instructor._id,
        topic_name: "Chương 1: Ứng dụng đạo hàm để khảo sát và vẽ đồ thị hàm số",
        level: 1,
        description: "Tính đơn điệu, cực trị, giá trị lớn nhất - nhỏ nhất, đường tiệm cận và tương giao đồ thị.",
        createdAt: now,
        updatedAt: now,
      },
      {
        _id: topic1_1Id,
        subject_id: subjectId,
        parent_id: chap1Id,
        created_by: instructor._id,
        topic_name: "Dạng 1.1: Tính đơn điệu và cực trị của hàm số",
        level: 2,
        description: "Xét dấu đạo hàm y', tìm cực đại - cực tiểu và bài toán tham số m.",
        createdAt: now,
        updatedAt: now,
      },
      {
        _id: topic1_2Id,
        subject_id: subjectId,
        parent_id: chap1Id,
        created_by: instructor._id,
        topic_name: "Dạng 1.2: Đường tiệm cận và tương giao đồ thị hàm số",
        level: 2,
        description: "Tìm tiệm cận đứng, tiệm cận ngang và biện luận số giao điểm của hai đồ thị.",
        createdAt: now,
        updatedAt: now,
      },
      {
        _id: chap2Id,
        subject_id: subjectId,
        parent_id: null,
        created_by: instructor._id,
        topic_name: "Chương 2: Nguyên hàm, Tích phân và Ứng dụng",
        level: 1,
        description: "Bảng nguyên hàm cơ bản, phương pháp đổi biến, từng phần và tính diện tích - thể tích.",
        createdAt: now,
        updatedAt: now,
      },
      {
        _id: topic2_1Id,
        subject_id: subjectId,
        parent_id: chap2Id,
        created_by: instructor._id,
        topic_name: "Dạng 2.1: Nguyên hàm cơ bản và phương pháp đổi biến, từng phần",
        level: 2,
        description: "Tính nguyên hàm và tích phân bằng phương pháp đổi biến số và từng phần.",
        createdAt: now,
        updatedAt: now,
      },
      {
        _id: topic2_2Id,
        subject_id: subjectId,
        parent_id: chap2Id,
        created_by: instructor._id,
        topic_name: "Dạng 2.2: Ứng dụng tích phân tính diện tích và thể tích",
        level: 2,
        description: "Chuyên đề độc quyền trong Lộ trình: Tính diện tích hình phẳng, thể tích tròn xoay và bài toán chuyển động.",
        createdAt: now,
        updatedAt: now,
      },
    ]);

    // 5. Chuẩn bị ID cho Lộ trình trước để gắn source_roadmap_id
    const roadmapId = new mongoose.Types.ObjectId();

    // 6. Tạo 20 câu hỏi phân tầng (7 public Demo + 13 roadmap_only Độc quyền)
    const questions = [
      // --- Dạng 1.1: 3 public + 3 roadmap_only ---
      makeQuestionDoc({
        topicId: topic1_1Id,
        createdBy: instructor._id,
        roadmapId,
        difficulty_level: "easy",
        access_scope: "public",
        content: "Hàm số y = x³ - 3x + 2 đồng biến trên khoảng nào sau đây?",
        explanation: "Ta có y' = 3x² - 3 = 0 ⇔ x = -1 hoặc x = 1. Bảng xét dấu cho y' > 0 trên (-∞; -1) và (1; +∞). Vậy hàm số đồng biến trên (1; +∞).",
        options: [
          ["A", "(-1; 1)", false],
          ["B", "(1; +∞)", true],
          ["C", "(-∞; 1)", false],
          ["D", "(-1; +∞)", false],
        ],
      }),
      makeQuestionDoc({
        topicId: topic1_1Id,
        createdBy: instructor._id,
        roadmapId,
        difficulty_level: "easy",
        access_scope: "public",
        content: "Cho hàm số y = -x⁴ + 2x² + 3. Số điểm cực trị của hàm số đã cho là:",
        explanation: "y' = -4x³ + 4x = 0 ⇔ -4x(x² - 1) = 0 ⇔ x = 0, x = 1, x = -1. Đây là 3 nghiệm đơn phân biệt nên hàm số có 3 điểm cực trị.",
        options: [
          ["A", "1", false],
          ["B", "2", false],
          ["C", "3", true],
          ["D", "0", false],
        ],
      }),
      makeQuestionDoc({
        topicId: topic1_1Id,
        createdBy: instructor._id,
        roadmapId,
        difficulty_level: "medium",
        access_scope: "public",
        content: "Giá trị cực tiểu của hàm số y = x³ - 3x² - 9x + 2 bằng:",
        explanation: "y' = 3x² - 6x - 9 = 0 ⇔ x = -1 hoặc x = 3. Với y'' = 6x - 6, ta có y''(3) = 12 > 0 nên hàm số đạt cực tiểu tại x = 3. Giá trị cực tiểu y(3) = 27 - 27 - 27 + 2 = -25.",
        options: [
          ["A", "-25", true],
          ["B", "7", false],
          ["C", "3", false],
          ["D", "-1", false],
        ],
      }),
      makeQuestionDoc({
        topicId: topic1_1Id,
        createdBy: instructor._id,
        roadmapId,
        difficulty_level: "medium",
        access_scope: "roadmap_only",
        content: "Tìm giá trị thực của tham số m để hàm số y = (1/3)x³ - mx² + (m² - 4)x + 3 đạt cực đại tại x = 3:",
        explanation: "y' = x² - 2mx + m² - 4. Điều kiện y'(3) = 0 ⇔ m² - 6m + 5 = 0 ⇔ m = 1 hoặc m = 5. Kiểm tra y''(3) = 6 - 2m: tại m = 5 thì y''(3) = -4 < 0 (đạt cực đại), còn m = 1 cho y''(3) = 4 > 0 (cực tiểu, loại). Vậy m = 5.",
        options: [
          ["A", "m = 1", false],
          ["B", "m = 1 hoặc m = 5", false],
          ["C", "m = 5", true],
          ["D", "m = -1", false],
        ],
      }),
      makeQuestionDoc({
        topicId: topic1_1Id,
        createdBy: instructor._id,
        roadmapId,
        difficulty_level: "medium",
        access_scope: "roadmap_only",
        content: "Có bao nhiêu giá trị nguyên của tham số m thuộc đoạn [-10; 10] để hàm số y = (1/3)x³ - x² + mx + 1 đồng biến trên ℝ?",
        explanation: "Hàm bậc ba đồng biến trên ℝ khi y' = x² - 2x + m ≥ 0 ∀x ∈ ℝ ⇔ Δ' = 1 - m ≤ 0 ⇔ m ≥ 1. Trong [-10; 10] có các số nguyên m ∈ {1; 2; ...; 10}, tổng cộng 10 giá trị.",
        options: [
          ["A", "9", false],
          ["B", "10", true],
          ["C", "11", false],
          ["D", "21", false],
        ],
      }),
      makeQuestionDoc({
        topicId: topic1_1Id,
        createdBy: instructor._id,
        roadmapId,
        difficulty_level: "hard",
        access_scope: "roadmap_only",
        content: "Đồ thị hàm số y = x⁴ - 2(m + 1)x² + m² có ba điểm cực trị tạo thành một tam giác vuông cân khi giá trị của m là:",
        explanation: "Điều kiện có 3 cực trị: a·b < 0 ⇔ -2(m + 1) < 0 ⇔ m > -1. Tam giác cực trị vuông cân ⇔ b³ + 8a = 0 ⇔ [-2(m + 1)]³ + 8 = 0 ⇔ (m + 1)³ = 1 ⇔ m = 0 (thỏa mãn m > -1).",
        options: [
          ["A", "m = 0", true],
          ["B", "m = 1", false],
          ["C", "m = -1", false],
          ["D", "m = 2", false],
        ],
      }),

      // --- Dạng 1.2: 2 public + 3 roadmap_only ---
      makeQuestionDoc({
        topicId: topic1_2Id,
        createdBy: instructor._id,
        roadmapId,
        difficulty_level: "easy",
        access_scope: "public",
        content: "Đường tiệm cận ngang của đồ thị hàm số y = (2x - 1) / (x + 3) có phương trình là:",
        explanation: "Do lim(x → ±∞) (2x - 1)/(x + 3) = 2 nên đường tiệm cận ngang của đồ thị là y = 2.",
        options: [
          ["A", "y = 2", true],
          ["B", "x = -3", false],
          ["C", "y = -1/3", false],
          ["D", "x = 2", false],
        ],
      }),
      makeQuestionDoc({
        topicId: topic1_2Id,
        createdBy: instructor._id,
        roadmapId,
        difficulty_level: "easy",
        access_scope: "public",
        content: "Đường tiệm cận đứng của đồ thị hàm số y = (3x + 2) / (2x - 4) là:",
        explanation: "Mẫu thức 2x - 4 = 0 ⇔ x = 2, tại x = 2 tử thức 3(2) + 2 = 8 ≠ 0. Vậy tiệm cận đứng là x = 2.",
        options: [
          ["A", "y = 3/2", false],
          ["B", "x = -2", false],
          ["C", "x = 2", true],
          ["D", "y = -1/2", false],
        ],
      }),
      makeQuestionDoc({
        topicId: topic1_2Id,
        createdBy: instructor._id,
        roadmapId,
        difficulty_level: "medium",
        access_scope: "roadmap_only",
        content: "Số giao điểm của đồ thị hàm số y = x³ - 3x² + 2 và đường thẳng y = 2 là:",
        explanation: "Phương trình hoành độ giao điểm: x³ - 3x² + 2 = 2 ⇔ x²(x - 3) = 0 ⇔ x = 0 hoặc x = 3. Phương trình có 2 nghiệm phân biệt nên có 2 giao điểm.",
        options: [
          ["A", "0", false],
          ["B", "1", false],
          ["C", "2", true],
          ["D", "3", false],
        ],
      }),
      makeQuestionDoc({
        topicId: topic1_2Id,
        createdBy: instructor._id,
        roadmapId,
        difficulty_level: "medium",
        access_scope: "roadmap_only",
        content: "Tổng số đường tiệm cận đứng và tiệm cận ngang của đồ thị hàm số y = √(x² + 3) / (x - 1) là:",
        explanation: "TXĐ: x ≠ 1. Khi x → +∞ thì y → 1 (TCN y = 1); khi x → -∞ thì y → -1 (TCN y = -1). Tại x → 1⁺ thì y → +∞ nên x = 1 là TCĐ. Tổng cộng có 3 đường tiệm cận.",
        options: [
          ["A", "1", false],
          ["B", "2", false],
          ["C", "3", true],
          ["D", "4", false],
        ],
      }),
      makeQuestionDoc({
        topicId: topic1_2Id,
        createdBy: instructor._id,
        roadmapId,
        difficulty_level: "hard",
        access_scope: "roadmap_only",
        content: "Đường thẳng d: y = x + m cắt đồ thị hàm số y = (2x - 1) / (x + 1) tại hai điểm phân biệt A, B thỏa mãn AB = 2√2. Tổng bình phương các giá trị m tìm được bằng:",
        explanation: "Xét phương trình x² + (m - 1)x + m + 1 = 0 (x ≠ -1). Có Δ = m² - 6m - 3 > 0 và x = -1 không là nghiệm với mọi m. Khi đó AB² = 2(x₁ - x₂)² = 2Δ = 8 ⇔ m² - 6m - 3 = 4 ⇔ m² - 6m - 7 = 0 ⇔ m = -1 hoặc m = 7. Tổng bình phương (-1)² + 7² = 50.",
        options: [
          ["A", "36", false],
          ["B", "48", false],
          ["C", "50", true],
          ["D", "38", false],
        ],
      }),

      // --- Dạng 2.1: 2 public + 3 roadmap_only ---
      makeQuestionDoc({
        topicId: topic2_1Id,
        createdBy: instructor._id,
        roadmapId,
        difficulty_level: "easy",
        access_scope: "public",
        content: "Họ tất cả các nguyên hàm của hàm số f(x) = 3x² + 2 là:",
        explanation: "Áp dụng công thức cơ bản ∫(3x² + 2)dx = 3·(x³/3) + 2x + C = x³ + 2x + C.",
        options: [
          ["A", "6x + C", false],
          ["B", "x³ + 2x + C", true],
          ["C", "3x³ + 2x + C", false],
          ["D", "x³ + C", false],
        ],
      }),
      makeQuestionDoc({
        topicId: topic2_1Id,
        createdBy: instructor._id,
        roadmapId,
        difficulty_level: "easy",
        access_scope: "public",
        content: "Tìm họ nguyên hàm F(x) = ∫e^(2x) dx:",
        explanation: "Theo công thức nguyên hàm hàm số mũ ∫e^(ax)dx = (1/a)e^(ax) + C, ta được (1/2)e^(2x) + C.",
        options: [
          ["A", "(1/2)e^(2x) + C", true],
          ["B", "2e^(2x) + C", false],
          ["C", "e^(2x) + C", false],
          ["D", "e^(2x)/x + C", false],
        ],
      }),
      makeQuestionDoc({
        topicId: topic2_1Id,
        createdBy: instructor._id,
        roadmapId,
        difficulty_level: "medium",
        access_scope: "roadmap_only",
        content: "Biết F(x) là một nguyên hàm của f(x) = 1 / (2x - 1) trên khoảng (1/2; +∞) thỏa mãn F(1) = 3. Giá trị của F(5) bằng:",
        explanation: "F(x) = (1/2)ln|2x - 1| + C. Thay F(1) = (1/2)ln(1) + C = 3 ⇒ C = 3. Vậy F(5) = (1/2)ln(9) + 3 = 3 + ln 3.",
        options: [
          ["A", "3 + ln 9", false],
          ["B", "3 + ln 3", true],
          ["C", "3 + 2ln 3", false],
          ["D", "ln 3", false],
        ],
      }),
      makeQuestionDoc({
        topicId: topic2_1Id,
        createdBy: instructor._id,
        roadmapId,
        difficulty_level: "medium",
        access_scope: "roadmap_only",
        content: "Giá trị của tích phân I = ∫₀^(π/2) x·sin(x) dx bằng:",
        explanation: "Đặt u = x, dv = sin(x)dx ⇒ du = dx, v = -cos(x). Ta có I = [-x·cos(x)]₀^(π/2) + ∫₀^(π/2) cos(x)dx = 0 + [sin(x)]₀^(π/2) = 1.",
        options: [
          ["A", "1", true],
          ["B", "π/2", false],
          ["C", "0", false],
          ["D", "π/2 - 1", false],
        ],
      }),
      makeQuestionDoc({
        topicId: topic2_1Id,
        createdBy: instructor._id,
        roadmapId,
        difficulty_level: "hard",
        access_scope: "roadmap_only",
        content: "Cho tích phân I = ∫₁ᵉ (ln x / x) dx. Bằng cách đặt t = ln x, giá trị của I bằng:",
        explanation: "Đặt t = ln x ⇒ dt = dx/x. Đổi cận: x = 1 ⇒ t = 0; x = e ⇒ t = 1. Khi đó I = ∫₀¹ t dt = [t²/2]₀¹ = 1/2.",
        options: [
          ["A", "1", false],
          ["B", "e/2", false],
          ["C", "1/2", true],
          ["D", "2", false],
        ],
      }),

      // --- Dạng 2.2: 0 public + 4 roadmap_only (khóa 100% trước khi mua) ---
      makeQuestionDoc({
        topicId: topic2_2Id,
        createdBy: instructor._id,
        roadmapId,
        difficulty_level: "medium",
        access_scope: "roadmap_only",
        content: "Diện tích hình phẳng giới hạn bởi đồ thị hàm số y = x² - 4, trục hoành Ox và hai đường thẳng x = -2, x = 2 bằng:",
        explanation: "Trên [-2; 2], ta có x² - 4 ≤ 0 nên S = ∫₋₂² (4 - x²)dx = [4x - x³/3]₋₂² = (8 - 8/3) - (-8 + 8/3) = 32/3.",
        options: [
          ["A", "16/3", false],
          ["B", "32/3", true],
          ["C", "8/3", false],
          ["D", "64/3", false],
        ],
      }),
      makeQuestionDoc({
        topicId: topic2_2Id,
        createdBy: instructor._id,
        roadmapId,
        difficulty_level: "medium",
        access_scope: "roadmap_only",
        content: "Cho hình phẳng (H) giới hạn bởi đồ thị y = √x, trục Ox và đường thẳng x = 4. Thể tích khối tròn xoay tạo thành khi quay (H) quanh trục Ox bằng:",
        explanation: "V = π∫₀⁴ (√x)² dx = π∫₀⁴ x dx = π[x²/2]₀⁴ = 8π.",
        options: [
          ["A", "4π", false],
          ["B", "16π", false],
          ["C", "8π", true],
          ["D", "8", false],
        ],
      }),
      makeQuestionDoc({
        topicId: topic2_2Id,
        createdBy: instructor._id,
        roadmapId,
        difficulty_level: "hard",
        access_scope: "roadmap_only",
        content: "Diện tích hình phẳng giới hạn bởi hai đường cong y = x² và y = 2x + 3 bằng:",
        explanation: "Hoành độ giao điểm: x² = 2x + 3 ⇔ x = -1 hoặc x = 3. Diện tích S = |∫₋₁³ (x² - 2x - 3)dx| = |[x³/3 - x² - 3x]₋₁³| = |-9 - 5/3| = 32/3.",
        options: [
          ["A", "32/3", true],
          ["B", "16/3", false],
          ["C", "28/3", false],
          ["D", "64/3", false],
        ],
      }),
      makeQuestionDoc({
        topicId: topic2_2Id,
        createdBy: instructor._id,
        roadmapId,
        difficulty_level: "hard",
        access_scope: "roadmap_only",
        content: "Một chất điểm chuyển động với vận tốc v(t) = 3t² + 2t (m/s). Quãng đường chất điểm đi được từ thời điểm t = 1 giây đến t = 3 giây là:",
        explanation: "Quãng đường S = ∫₁³ v(t)dt = ∫₁³ (3t² + 2t)dt = [t³ + t²]₁³ = (27 + 9) - (1 + 1) = 34 (m).",
        options: [
          ["A", "36 m", false],
          ["B", "34 m", true],
          ["C", "32 m", false],
          ["D", "26 m", false],
        ],
      }),
    ];

    await db.collection("questions").insertMany(questions);

    // 7. Tạo 2 Đề thi thử chính thức gắn vào Lộ trình (snapshot đầy đủ, tổng 10 điểm)
    const qMap = questions; // index 0..19
    const exam1Id = new mongoose.Types.ObjectId();
    const exam1Questions = [qMap[3], qMap[4], qMap[5], qMap[8], qMap[9]];
    const exam2Id = new mongoose.Types.ObjectId();
    const exam2Questions = [
      qMap[2],
      qMap[3],
      qMap[5],
      qMap[8],
      qMap[10],
      qMap[13],
      qMap[14],
      qMap[15],
      qMap[16],
      qMap[18],
    ];

    await db.collection("exams").insertMany([
      {
        _id: exam1Id,
        subject_id: subjectId,
        subject_ids: [subjectId],
        created_by: instructor._id,
        title: "Mini Test Chặng 1: Đạo hàm, Cực trị & Tiệm cận (15 phút)",
        duration_minutes: 15,
        total_questions: exam1Questions.length,
        pass_score: 5,
        max_score: 10,
        shuffle_questions: true,
        shuffle_options: true,
        allow_view_result_immediately: true,
        is_published: true,
        questions: buildExamSnapshotItems(exam1Questions, 2),
        createdAt: now,
        updatedAt: now,
      },
      {
        _id: exam2Id,
        subject_id: subjectId,
        subject_ids: [subjectId],
        created_by: instructor._id,
        title: "Đề Tổng ôn Giải tích 12 Chuẩn Cấu Trúc (30 phút)",
        duration_minutes: 30,
        total_questions: exam2Questions.length,
        pass_score: 7,
        max_score: 10,
        shuffle_questions: true,
        shuffle_options: true,
        allow_view_result_immediately: true,
        is_published: true,
        questions: buildExamSnapshotItems(exam2Questions, 1),
        createdAt: now,
        updatedAt: now,
      },
    ]);

    // 8. Tạo 1 Lộ trình chuẩn 3 giai đoạn (dùng chung _id nội dung giữa stages và contents)
    const stage1Contents = [
      {
        _id: new mongoose.Types.ObjectId(),
        content_type: "lesson",
        title: "Sổ tay Công thức & Phương pháp Khảo sát Hàm số",
        topic_id: topic1_1Id,
        exam_id: null,
        resource_url: `/uploads/roadmaps/${material1StoredName}`,
        file_name: "so-tay-don-dieu-cuc-tri-tiem-can.md",
        order: 1,
      },
      {
        _id: new mongoose.Types.ObjectId(),
        content_type: "practice",
        title: "Thực hành chuyên đề: Tính đơn điệu và cực trị",
        topic_id: topic1_1Id,
        exam_id: null,
        resource_url: "",
        file_name: "",
        order: 2,
      },
      {
        _id: new mongoose.Types.ObjectId(),
        content_type: "practice",
        title: "Thực hành chuyên đề: Đường tiệm cận và tương giao đồ thị",
        topic_id: topic1_2Id,
        exam_id: null,
        resource_url: "",
        file_name: "",
        order: 3,
      },
      {
        _id: new mongoose.Types.ObjectId(),
        content_type: "exam",
        title: "Mini Test Chặng 1: Đạo hàm, Cực trị & Tiệm cận (15 phút)",
        exam_id: exam1Id,
        topic_id: null,
        resource_url: "",
        file_name: "",
        order: 4,
      },
    ];

    const stage2Contents = [
      {
        _id: new mongoose.Types.ObjectId(),
        content_type: "lesson",
        title: "Tài liệu: Kỹ thuật Đổi biến, Từng phần & Ứng dụng Hình phẳng",
        topic_id: topic2_1Id,
        exam_id: null,
        resource_url: `/uploads/roadmaps/${material2StoredName}`,
        file_name: "chuyen-de-nguyen-ham-tich-phan-nang-cao.md",
        order: 1,
      },
      {
        _id: new mongoose.Types.ObjectId(),
        content_type: "practice",
        title: "Thực hành chuyên đề: Nguyên hàm và phương pháp đổi biến, từng phần",
        topic_id: topic2_1Id,
        exam_id: null,
        resource_url: "",
        file_name: "",
        order: 2,
      },
      {
        _id: new mongoose.Types.ObjectId(),
        content_type: "practice",
        title: "Chuyên đề Độc quyền: Ứng dụng tích phân tính Diện tích - Thể tích",
        topic_id: topic2_2Id,
        exam_id: null,
        resource_url: "",
        file_name: "",
        order: 3,
      },
    ];

    const stage3Contents = [
      {
        _id: new mongoose.Types.ObjectId(),
        content_type: "exam",
        title: "Đề Tổng ôn Giải tích 12 Chuẩn Cấu Trúc (30 phút)",
        exam_id: exam2Id,
        topic_id: null,
        resource_url: "",
        file_name: "",
        order: 1,
      },
    ];

    const stages = [
      {
        _id: new mongoose.Types.ObjectId(),
        stage_title: "Giai đoạn 1: Nền tảng Hàm số & Đạo hàm",
        order: 1,
        description:
          "Nắm chắc bảng biến thiên, tìm cực trị, tiệm cận và tương giao đồ thị kèm bài test đánh giá giữa chặng.",
        contents: stage1Contents,
      },
      {
        _id: new mongoose.Types.ObjectId(),
        stage_title: "Giai đoạn 2: Chuyên sâu Nguyên hàm & Tích phân",
        order: 2,
        description:
          "Thành thạo đổi biến, từng phần và mở khóa toàn bộ chuyên đề Ứng dụng tích phân tính diện tích - thể tích.",
        contents: stage2Contents,
      },
      {
        _id: new mongoose.Types.ObjectId(),
        stage_title: "Giai đoạn 3: Tổng ôn & Thi thử Chuẩn Cấu Trúc",
        order: 3,
        description:
          "Thử sức với đề tổng hợp 30 phút (10 câu chọn lọc) để kiểm tra mức độ làm chủ kiến thức.",
        contents: stage3Contents,
      },
    ];

    const flattenedContents = stages
      .flatMap((stage) => stage.contents.map((item) => ({ ...item })))
      .map((item, idx) => ({ ...item, order: idx + 1 }));

    await db.collection("roadmaps").insertOne({
      _id: roadmapId,
      subject_id: subjectId,
      teacher_id: instructor._id,
      title: "Lộ trình Chinh phục Giải tích 12 — Từ Nền tảng đến Vận dụng cao (8+)",
      description:
        "- Ôn tập bài bản theo 3 giai đoạn từ nền tảng đạo hàm đến nguyên hàm - tích phân nâng cao.\n- Kèm 2 bộ tài liệu tóm tắt công thức độc quyền có thể xem trực tiếp hoặc tải xuống.\n- Mở khóa ngay 13 câu hỏi chuyên sâu (bao gồm trọn chuyên đề Ứng dụng Tích phân) trong Ngân hàng câu hỏi.\n- Tích hợp 2 đề thi thử bấm giờ tự động chấm điểm, cập nhật tiến độ & bảng xếp hạng học viên.",
      price: roadmapPrice,
      cover_image: "",
      is_published: true,
      stages,
      contents: flattenedContents,
      createdAt: now,
      updatedAt: now,
    });

    const publicCount = questions.filter((q) => q.access_scope === "public").length;
    const exclusiveCount = questions.filter((q) => q.access_scope === "roadmap_only").length;

    console.log("\n✅ TẠO DỮ LIỆU CHUẨN HOÀN TẤT:");
    console.log(`- Users giữ nguyên: ${totalUsers} tài khoản`);
    console.log("- Môn học: Toán Học THPT (2 chương, 4 dạng bài)");
    console.log(
      `- Câu hỏi: ${questions.length} câu (${publicCount} Công khai Demo + ${exclusiveCount} Độc quyền Lộ trình)`,
    );
    console.log("- Tài liệu thật: 2 file .md trong uploads/roadmaps/");
    console.log("- Đề thi thử: 2 đề (15 phút & 30 phút, đã xuất bản)");
    console.log(
      `- Lộ trình: 1 lộ trình xuất bản (3 giai đoạn, 8 nội dung, giá ${roadmapPrice.toLocaleString("vi-VN")} ₫)`,
    );
    console.log("========================================================\n");
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((err) => {
  console.error("❌ Lỗi khi thực thi script:", err?.message || err);
  if (err?.reason?.servers) {
    for (const [host, desc] of err.reason.servers.entries()) {
      console.error(`  -> ${host}: ${desc?.error?.message || desc?.type || "unknown"}`);
    }
  }
  process.exit(1);
});
