import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer as createHttpServer } from "node:http";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";

const root = fileURLToPath(new URL("../", import.meta.url));
const { MongoClient, ObjectId } = mongoose.mongo;
const password = "Pr43-Local-Test!123";
const services = [];

async function freePort() {
  const socket = createServer();
  await new Promise((resolve, reject) => {
    socket.once("error", reject);
    socket.listen(0, "127.0.0.1", resolve);
  });
  const { port } = socket.address();
  await new Promise((resolve, reject) =>
    socket.close((error) => (error ? reject(error) : resolve())),
  );
  return port;
}

function start(name, command, args, env = process.env) {
  const process = spawn(command, args, {
    cwd: root,
    env,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  const service = { name, process, output: "", error: null };
  services.push(service);
  for (const stream of [process.stdout, process.stderr]) {
    stream.on("data", (chunk) => {
      service.output = (service.output + chunk).slice(-12000);
    });
  }
  process.on("error", (error) => { service.error = error; });
  return service;
}

async function waitFor(service, probe) {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    if (service.error) throw service.error;
    if (service.process.exitCode !== null) {
      throw new Error(`${service.name} exited with code ${service.process.exitCode}`);
    }
    try {
      if (await probe()) return;
    } catch {
      // The service has not started accepting connections yet.
    }
    await delay(400);
  }
  throw new Error(`${service.name} did not start within 90 seconds`);
}

function stop(service) {
  const child = service.process;
  if (!child.pid || child.exitCode !== null) return;
  child.kill("SIGTERM");
}

async function serve(port) {
  // Reproduce Next.js reloading the routes while Mongoose still has the pre-PR43 User model.
  mongoose.model("User", new mongoose.Schema({
    name: String,
    email: String,
    password: { type: String, select: false },
    role: String,
    status: String,
    is_active: Boolean,
    email_verified_at: Date,
  }, { timestamps: true }));
  // Reproduce a development reload after adding the evidence field to specialization requests.
  mongoose.model("TeacherSpecialization", new mongoose.Schema({
    user_id: mongoose.Schema.Types.ObjectId,
    subject_id: mongoose.Schema.Types.ObjectId,
    status: String,
    rejection_reason: String,
    submitted_at: Date,
    reviewed_by: mongoose.Schema.Types.ObjectId,
    reviewed_at: Date,
  }, { timestamps: true }));
  // Reproduce the cached schemas present before loading the chapter changes in dev.
  mongoose.model("Roadmap", new mongoose.Schema({
    title: String,
    stages: [{ stage_title: String, contents: [{ title: String, resource_url: String }] }],
  }, { timestamps: true }));
  mongoose.model("ExamAttempt", new mongoose.Schema({
    user_id: mongoose.Schema.Types.ObjectId,
    exam_id: mongoose.Schema.Types.ObjectId,
    status: String,
  }, { timestamps: true }));
  const { default: next } = await import("next");
  const hostname = "127.0.0.1";
  const app = next({ dev: true, dir: root, hostname, port, webpack: true });
  await app.prepare();
  createHttpServer(app.getRequestHandler()).listen(port, hostname);
}

function browser(base, cookies = []) {
  const jar = new Map(cookies);
  return {
    jar,
    async expect(path, status = 200, method = "GET", body) {
      const headers = { cookie: [...jar].map(([key, value]) => `${key}=${value}`).join("; ") };
      const isForm = body instanceof URLSearchParams;
      if (body !== undefined && !(body instanceof FormData)) {
        headers["content-type"] = isForm ? "application/x-www-form-urlencoded" : "application/json";
      }
      const response = await fetch(base + path, {
        method,
        headers,
        body: isForm || body instanceof FormData ? body : JSON.stringify(body),
        redirect: "manual",
        signal: AbortSignal.timeout(60_000),
      });
      for (const cookie of response.headers.getSetCookie()) {
        const pair = cookie.split(";")[0];
        const equals = pair.indexOf("=");
        jar.set(pair.slice(0, equals), pair.slice(equals + 1));
      }
      const text = await response.text();
      assert.equal(response.status, status, `${method} ${path}: ${text.slice(0, 500)}`);
      if (status === 303) return response.headers.get("location");
      return response.headers.get("content-type")?.includes("application/json")
        ? JSON.parse(text)
        : text;
    },
  };
}

async function startCloudinaryFixture() {
  const apiKey = "test-key";
  const apiSecret = "test-secret";
  const assets = new Map();
  const server = createHttpServer(async (request, response) => {
    try {
      const url = new URL(request.url, "http://127.0.0.1");
      if (request.method === "POST" && url.pathname === "/v1_1/test-cloud/image/upload") {
        const chunks = [];
        for await (const chunk of request) chunks.push(chunk);
        const multipart = new Request(url, {
          method: "POST",
          headers: request.headers,
          body: Buffer.concat(chunks),
        });
        const form = await multipart.formData();
        assert.equal(form.get("api_key"), apiKey);
        assert.equal(form.get("type"), "authenticated");
        assert.ok(form.get("signature"));
        const publicId = form.get("public_id");
        const bytes = Buffer.from(await form.get("file").arrayBuffer());
        const format = bytes.subarray(0, 5).toString() === "%PDF-" ? "pdf" : "png";
        assets.set(publicId, bytes);
        response.writeHead(200, { "Content-Type": "application/json" });
        response.end(JSON.stringify({ public_id: publicId, resource_type: "image", type: "authenticated", format }));
        return;
      }
      if (request.method === "GET" && url.pathname === "/v1_1/test-cloud/image/download") {
        const parameters = [...url.searchParams.entries()]
          .filter(([key]) => key !== "signature" && key !== "api_key")
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([key, value]) => `${key}=${value}`)
          .join("&");
        const signature = createHash("sha1").update(parameters + apiSecret).digest("hex");
        const bytes = assets.get(url.searchParams.get("public_id"));
        const expiresAt = Number(url.searchParams.get("expires_at"));
        if (bytes && url.searchParams.get("signature") === signature &&
          url.searchParams.get("api_key") === apiKey && url.searchParams.get("type") === "authenticated" &&
          expiresAt > Date.now() / 1000 && expiresAt <= Date.now() / 1000 + 300) {
          response.writeHead(200);
          response.end(bytes);
          return;
        }
      }
      response.writeHead(403).end();
    } catch (error) {
      response.writeHead(500).end(error.message);
    }
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    url: `cloudinary://${apiKey}:${apiSecret}@test-cloud?upload_prefix=${encodeURIComponent(base)}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

async function signIn(client, role, base, status = 200) {
  const { csrfToken } = await client.expect("/api/auth/csrf");
  return client.expect("/api/auth/callback/credentials", status, "POST", new URLSearchParams({
    csrfToken,
    email: `${role}@pr43.test`,
    password,
    callbackUrl: base,
    json: "true",
  }));
}

async function seed(db) {
  const ids = { admin: new ObjectId(), instructor: new ObjectId(), student: new ObjectId() };
  const subjects = [new ObjectId(), new ObjectId(), new ObjectId()];
  const topic = new ObjectId();
  const child = new ObjectId();
  const timestamp = { createdAt: new Date(), updatedAt: new Date() };
  const hashed = await bcrypt.hash(password, 8);
  await db.collection("users").insertMany(Object.entries(ids).map(([role, _id]) => ({
    _id, role, name: `PR43 ${role}`, email: `${role}@pr43.test`,
    password: hashed, status: "active", is_active: true, ...timestamp,
  })));
  await db.collection("teacherspecializations").createIndex({ user_id: 1, subject_id: 1 }, { unique: true });
  await db.collection("subjects").insertMany(subjects.map((_id, index) => ({
    _id, subject_name: `PR43 subject ${index + 1}`, is_locked: false, ...timestamp,
  })));
  await db.collection("topics").insertMany([
    { _id: topic, subject_id: subjects[0], topic_name: "Chapter", level: 1, ...timestamp },
    { _id: child, subject_id: subjects[0], topic_name: "Topic", parent_id: topic, level: 2, ...timestamp },
  ]);
  const fixtures = [
    { content: "Legacy public question", access_scope: "public" },
    { content: "Private question", status: "private", access_scope: "public" },
    { content: "Roadmap-only question", status: "public", access_scope: "roadmap_only" },
  ];
  await db.collection("questions").insertMany(fixtures.map((question) => ({
    ...question, topic_id: child, created_by: ids.instructor, difficulty_level: "easy",
    options: ["A", "B", "C", "D"].map((label, index) => ({
      _id: new ObjectId(), option_label: label, content: label, is_correct: index === 0,
    })),
    ...timestamp,
  })));
  await db.collection("examattempts").insertOne({
    user_id: ids.instructor, exam_id: new ObjectId(), ...timestamp,
  });
  return { ids, subjects: subjects.map(String), topic: String(topic), child: String(child) };
}

async function checkFlows(db, base) {
  const { ids, subjects, topic, child } = await seed(db);
  const admin = browser(base);
  const teacher = browser(base);
  const student = browser(base);
  await Promise.all([
    signIn(admin, "admin", base),
    signIn(teacher, "instructor", base),
    signIn(student, "student", base),
  ]);

  const alreadyTrashedId = new ObjectId();
  const trashDate = new Date();
  await db.collection("users").insertOne({
    _id: alreadyTrashedId, role: "student", name: "PR43 already trashed",
    email: "trashed@pr43.test", status: "disabled", is_active: false,
    is_deleted: true, deleted_at: trashDate, locked_at: trashDate,
  });
  const existingTrash = await admin.expect("/api/admin/users?trash=true");
  assert.ok(existingTrash.users.some(({ _id }) => _id === String(alreadyTrashedId)));
  const restoredExisting = await admin.expect(`/api/admin/users/${alreadyTrashedId}`, 200, "PATCH", {
    action: "restore", unlock: true,
  });
  assert.equal(restoredExisting.user.is_deleted, false);
  assert.equal(restoredExisting.user.status, "active");
  assert.equal(restoredExisting.user.locked_at, null);
  console.log("PASS restore an account already in trash after the User schema reloads");

  const profile = await admin.expect("/api/profile", 200, "PUT", {
    name: "PR43 Admin Updated", phone_number: "", date_of_birth: "",
  });
  assert.equal(profile.profile.name, "PR43 Admin Updated");
  const adminProfile = await admin.expect("/admin/profile");
  assert.ok(!adminProfile.includes("Đơn vị trường học"));
  console.log("PASS admin profile saves without school");

  const registrations = "/api/instructor/specializations";
  const review = (id) => `/api/admin/specializations/${id}`;
  const instructorProfile = await teacher.expect("/instructor/profile");
  assert.ok(instructorProfile.includes("Minh chứng chuyên môn (bắt buộc)"));
  assert.ok(instructorProfile.includes("Loại giấy tờ (bắt buộc)"));
  const pdf = Buffer.from("%PDF-1.7\n%%EOF");
  const registrationForm = (subjectIds, kind = "transcript") => {
    const form = new FormData();
    subjectIds.forEach((id) => form.append("subject_ids", id));
    form.set("evidence", new File([pdf], "fixture.pdf", { type: "application/pdf" }));
    form.set("evidence_kind", kind);
    return form;
  };
  await teacher.expect("/api/admin/specializations", 403);
  await student.expect(registrations, 403, "POST", { subject_ids: [subjects[0]] });
  const jsonWithoutEvidence = await teacher.expect(registrations, 400, "POST", { subject_ids: [subjects[0]] });
  assert.match(jsonWithoutEvidence.error, /minh chứng/);
  const missingFile = registrationForm([subjects[0]]);
  missingFile.delete("evidence");
  await teacher.expect(registrations, 400, "POST", missingFile);
  const missingKind = registrationForm([subjects[0]]);
  missingKind.delete("evidence_kind");
  await teacher.expect(registrations, 400, "POST", missingKind);
  const invalidFile = registrationForm([subjects[0]]);
  invalidFile.set("evidence", new File(["plain text"], "invalid.pdf", { type: "application/pdf" }));
  await teacher.expect(registrations, 400, "POST", invalidFile);
  assert.equal((await teacher.expect(registrations)).registrations.length, 0);

  const sent = await teacher.expect(registrations, 201, "POST", registrationForm(subjects.slice(0, 2)));
  assert.equal(sent.recognizedSpecializations.length, 0);
  assert.equal(sent.registrations.filter(({ status }) => status === "pending").length, 2);
  assert.ok(sent.registrations.every(({ evidence_kind }) => evidence_kind === "transcript"));
  assert.deepEqual((await teacher.expect("/api/instructor/subjects")).subjects, []);
  await teacher.expect(registrations, 400, "POST", registrationForm([subjects[0]]));
  const [approved, rejected] = subjects.slice(0, 2).map(
    (subjectId) => sent.registrations.find((row) => row.subject_id === subjectId)._id,
  );
  const pending = await admin.expect("/api/admin/specializations?status=pending");
  assert.equal(pending.total, 2);
  await admin.expect(review(approved), 200, "PATCH", { action: "approve" });
  await admin.expect(review(rejected), 200, "PATCH", { action: "reject", rejection_reason: "Fixture reason" });
  await teacher.expect(`${registrations}/${approved}`, 409, "DELETE");
  const reviewed = await teacher.expect(registrations);
  assert.deepEqual(reviewed.recognizedSpecializations.map(({ _id }) => _id), [subjects[0]]);
  const approvedSubjects = await teacher.expect("/api/instructor/subjects");
  assert.deepEqual(approvedSubjects.subjects.map(({ _id }) => _id), [subjects[0]]);
  assert.ok(approvedSubjects.topics.every(({ subject_id }) => subject_id === subjects[0]));
  assert.equal(reviewed.registrations.find(({ _id }) => _id === rejected).rejection_reason, "Fixture reason");
  const missingReplacement = registrationForm([subjects[1]]);
  missingReplacement.delete("evidence");
  await teacher.expect(registrations, 400, "POST", missingReplacement);
  assert.equal((await teacher.expect(registrations)).registrations.find(({ _id }) => _id === rejected).status, "rejected");
  const resubmitted = await teacher.expect(registrations, 201, "POST", registrationForm([subjects[1]]));
  const retry = resubmitted.registrations.find(({ _id }) => _id === rejected);
  assert.equal(retry.status, "pending");
  assert.equal(retry.rejection_reason, "");
  await teacher.expect(`${registrations}/${rejected}`, 200, "DELETE");
  await db.collection("teacherspecializations").updateOne(
    { _id: new ObjectId(approved) }, { $unset: { evidence: "" } },
  );
  assert.deepEqual((await teacher.expect(registrations)).recognizedSpecializations.map(({ _id }) => _id), [subjects[0]]);
  console.log("PASS required evidence for new and resubmitted registrations, with legacy approvals preserved");
  console.log("PASS submit, approve, reject with reason, resubmit and withdraw");

  const teacherId = String(ids.instructor);
  const detail = `/api/admin/users/${teacherId}`;
  const list = await admin.expect("/api/admin/users");
  const listed = list.users.find(({ _id }) => _id === teacherId);
  assert.deepEqual(listed.specializations.map(({ _id }) => _id), [subjects[0]]);
  assert.deepEqual((await admin.expect(detail)).user.specializations, listed.specializations);
  const page = await admin.expect("/admin/specializations");
  assert.ok(page.includes(`/admin/users/${teacherId}`), "Review page links to the teacher profile");
  assert.ok((await admin.expect(`/admin/users/${teacherId}`)).includes("PR43 instructor"));

  const idleBeforeLock = browser(base, teacher.jar);
  await admin.expect(detail, 200, "PATCH", { status: "disabled" });
  assert.equal((await teacher.expect(registrations, 401)).code, "ACCOUNT_LOCKED");
  await admin.expect(detail, 200, "PATCH", { status: "active" });
  assert.equal((await idleBeforeLock.expect(registrations, 401)).code, "ACCOUNT_LOCKED");
  const fresh = browser(base);
  await signIn(fresh, "instructor", base);
  await fresh.expect(registrations);

  const idleBeforeTrash = browser(base, fresh.jar);
  const moved = await admin.expect(detail, 200, "DELETE");
  assert.equal(moved.user._id, teacherId);
  assert.equal(moved.user.is_deleted, true);
  assert.equal(moved.user.status, "disabled");
  assert.equal(moved.user.is_active, false);
  assert.ok(moved.user.deleted_at);
  const trashedUser = await db.collection("users").findOne({ _id: ids.instructor });
  assert.equal(trashedUser.is_deleted, true);
  assert.ok(trashedUser.deleted_at instanceof Date);
  assert.ok(trashedUser.session_version > 0);
  await fresh.expect(registrations, 401);
  const lockedLogin = await signIn(browser(base), "instructor", base, 401);
  assert.match(lockedLogin.url, /ACCOUNT_LOCKED/i);
  assert.ok(!(await admin.expect("/api/admin/users")).users.some(({ _id }) => _id === teacherId));
  assert.ok((await admin.expect("/api/admin/users?trash=true")).users.some(({ _id }) => _id === teacherId));
  const trashPage = await admin.expect("/admin/users?tab=trash");
  assert.ok(trashPage.replaceAll("<!-- -->", "").includes("Thùng rác tài khoản (1)"));
  assert.ok((await admin.expect(`/admin/users/${teacherId}`)).includes("/admin/users?tab=trash"));
  const bank = await admin.expect("/api/instructor/questions?status=private&access_scope=public");
  assert.equal(bank.questions.length, 1);
  assert.equal(bank.questions[0].created_by.name, "PR43 instructor");
  assert.equal(await db.collection("examattempts").countDocuments({ user_id: ids.instructor }), 1);
  const restored = await admin.expect(detail, 200, "PATCH", { action: "restore", unlock: false });
  assert.equal(restored.user.is_deleted, false);
  assert.ok(!(await admin.expect("/api/admin/users?trash=true")).users.some(({ _id }) => _id === teacherId));
  assert.equal((await admin.expect(detail)).user.status, "disabled");
  await admin.expect(detail, 200, "PATCH", { status: "active" });
  await idleBeforeTrash.expect(registrations, 401);
  await signIn(teacher, "instructor", base);
  await teacher.expect(registrations);
  console.log("PASS user APIs, profile link, account lock, session revocation, trash and restore");
  console.log("PASS question author and exam history survive trash");

  const catalog = await student.expect(`/api/student/practice/topics?subject_id=${subjects[0]}`);
  assert.equal(catalog.stats.totalQuestions, 1);
  assert.equal(catalog.stats.totalLockedQuestions, 1);
  const practice = await student.expect("/api/student/practice/start", 200, "POST", {
    topic_id: topic, question_count: 10,
  });
  assert.deepEqual(practice.questions.map(({ content }) => content), ["Legacy public question"]);
  console.log("PASS practice counts and access rules for public, private and roadmap-only questions");

  const roadmapId = new ObjectId();
  const contentId = new ObjectId();
  await db.collection("roadmaps").insertOne({
    _id: roadmapId,
    subject_id: new ObjectId(subjects[0]),
    teacher_id: ids.instructor,
    title: "PR43 practice link to a chapter",
    price: 0,
    is_published: true,
    contents: [{
      _id: contentId,
      content_type: "practice",
      topic_id: new ObjectId(topic),
      order: 1,
    }],
  });

  const startPath = "/api/student/practice/start";
  const startInput = {
    topic_id: topic,
    roadmap_id: String(roadmapId),
    content_id: String(contentId),
    question_count: 2,
  };
  await student.expect(startPath, 403, "POST", startInput);
  await student.expect(`/api/student/roadmaps/${roadmapId}/enroll`, 200, "POST");
  const chapterPractice = await student.expect(`/api/student/practice/topics?topic_id=${topic}`);
  assert.equal(chapterPractice.requested_topic._id, topic);
  assert.equal(chapterPractice.requested_topic.question_count, 2);

  const linkedPractice = await student.expect(startPath, 200, "POST", startInput);
  assert.deepEqual(
    linkedPractice.questions.map(({ content }) => content).sort(),
    ["Legacy public question", "Roadmap-only question"],
  );
  const result = await student.expect("/api/student/practice/submit", 200, "POST", {
    attempt_id: linkedPractice.attempt_id,
    answers: linkedPractice.questions.map((question) => ({
      question_id: question._id,
      selected_option_id: question.options[0]._id,
    })),
  });
  assert.equal(result.score, 10);
  assert.equal(result.roadmap_progress.completion_percentage, 100);
  console.log("PASS roadmap link to a chapter opens a two-question practice and records progress");

  const withEvidence = await teacher.expect(registrations, 201, "POST", registrationForm(subjects.slice(1), "degree"));
  const requestsWithEvidence = withEvidence.registrations.filter((row) => row.evidence_kind === "degree");
  assert.equal(requestsWithEvidence.length, 2);
  assert.ok(requestsWithEvidence.every((row) => !("evidence" in row)));
  const [firstEvidence, secondEvidence] = requestsWithEvidence;
  const evidenceUrl = (id) => `/api/specializations/${id}/evidence`;
  const firstLink = new URL(await teacher.expect(evidenceUrl(firstEvidence._id), 303));
  const secondLink = new URL(await admin.expect(evidenceUrl(secondEvidence._id), 303));
  assert.equal(firstLink.searchParams.get("public_id"), secondLink.searchParams.get("public_id"));
  assert.deepEqual(Buffer.from(await (await fetch(firstLink)).arrayBuffer()), pdf);
  assert.equal((await fetch(new URL(firstLink.pathname, firstLink))).status, 403);
  await browser(base).expect(evidenceUrl(firstEvidence._id), 401);
  await student.expect(evidenceUrl(firstEvidence._id), 403);
  await admin.expect("/api/admin/users", 201, "POST", {
    name: "PR43 Other Teacher",
    email: "other-teacher@pr43.test",
    password,
    role: "instructor",
    status: "active",
  });
  const otherTeacher = browser(base);
  await signIn(otherTeacher, "other-teacher", base);
  await otherTeacher.expect(evidenceUrl(firstEvidence._id), 404);
  const queue = await admin.expect("/admin/specializations");
  assert.ok(queue.includes(evidenceUrl(firstEvidence._id)));

  await admin.expect(review(firstEvidence._id), 200, "PATCH", {
    action: "reject", rejection_reason: "Please replace the fixture",
  });
  const image = Buffer.from("89504e470d0a1a0a", "hex");
  const imageForm = new FormData();
  imageForm.set("subject_ids", firstEvidence.subject_id);
  imageForm.set("evidence", new File([image], "fixture.png", { type: "image/png" }));
  imageForm.set("evidence_kind", "certificate");
  const replacement = await teacher.expect(registrations, 201, "POST", imageForm);
  assert.equal(replacement.registrations.find(({ _id }) => _id === firstEvidence._id).evidence_kind, "certificate");
  const newImageLink = await admin.expect(evidenceUrl(firstEvidence._id), 303);
  assert.deepEqual(Buffer.from(await (await fetch(newImageLink)).arrayBuffer()), image);
  const savedPdfLink = await admin.expect(evidenceUrl(secondEvidence._id), 303);
  assert.deepEqual(Buffer.from(await (await fetch(savedPdfLink)).arrayBuffer()), pdf);
  console.log("PASS authenticated PDF/image uploads, shared evidence, replacement and access controls");

  await checkStudyMaterialFlows({ db, base, admin, teacher, student, otherTeacher, ids, subjectId: subjects[0], topic, child });
  await checkChapterRoadmaps({ db, teacher, student, ids, subjectId: subjects[0], topic, child });
}

async function checkChapterRoadmaps({ db, teacher, student, ids, subjectId, topic, child }) {
  const instructorRoadmaps = "/api/instructor/roadmaps";
  const studentRoadmaps = "/api/student/roadmaps";
  const practiceStart = "/api/student/practice/start";
  const makeFile = () => new File(["Chapter lesson fixture"], "chapter.txt", { type: "text/plain" });
  const materialForm = new FormData();
  materialForm.set("subject_id", subjectId);
  materialForm.set("file", makeFile());
  const { material_id: materialId } = await teacher.expect("/api/instructor/materials", 201, "POST", materialForm);
  const file = new FormData();
  file.set("file", makeFile());
  file.set("kind", "material");
  const uploaded = await teacher.expect(instructorRoadmaps + "/upload", 200, "POST", file);

  const topicObjectId = new ObjectId(child);
  const baseQuestion = await db.collection("questions").findOne({ topic_id: topicObjectId, content: "Legacy public question" });
  assert.ok(baseQuestion);
  const createdExam = (await teacher.expect("/api/instructor/exams", 200, "POST", {
    title: "Chapter test", subject_id: subjectId, is_published: true,
    duration_minutes: 15, max_score: 20, pass_score: 5,
    questions: [{ question_id: String(baseQuestion._id), question_order: 1, question_score: 20 }],
  })).exam;
  const examId = new ObjectId(createdExam._id);
  const exam = await db.collection("exams").findOne({ _id: examId });

  const lesson = { title: "Shared chapter lesson", content_type: "lesson", order: 1, study_material_id: materialId };
  const privateLesson = { title: "Private chapter lesson", content_type: "lesson", order: 1, resource_url: uploaded.url, file_name: uploaded.file_name };
  const practice = { title: "Chapter practice", content_type: "practice", order: 2, topic_id: topic };
  const test = { title: "End of chapter", content_type: "exam", order: 3, exam_id: String(examId) };
  const first = { stage_title: "Stage one", order: 1, pass_score: 7, contents: [lesson, practice, test] };
  const second = { stage_title: "Stage two", order: 2, pass_score: 8, contents: [privateLesson, practice, test] };
  const input = { title: "Sequential course A", subject_id: subjectId, price: 0, is_published: false, stages: [first, second] };
  await teacher.expect(instructorRoadmaps, 400, "POST", {
    ...input, stages: [{ ...first, contents: [{ ...lesson, study_material_id: undefined, resource_url: "https://example.invalid/material.pdf" }] }],
  });
  const draft = (await teacher.expect(instructorRoadmaps, 201, "POST", { ...input, stages: [{ ...first, contents: [lesson] }] })).roadmap;
  assert.equal(draft.chapter_unlocking, true);
  const rejected = await teacher.expect(`${instructorRoadmaps}/${draft._id}/publish`, 400, "PATCH", { is_published: true });
  assert.ok(rejected.message.includes(first.stage_title));

  const pdfForm = new FormData();
  pdfForm.set("file", new File(["%PDF-1.4\n"], "chapter.pdf", { type: "application/pdf" }));
  pdfForm.set("kind", "material");
  const pdf = await teacher.expect(instructorRoadmaps + "/upload", 200, "POST", pdfForm);
  const pdfLesson = { ...privateLesson, resource_url: pdf.url, file_name: pdf.file_name };
  const pdfInput = { ...input, title: "Draft with PDF",
    stages: [{ ...first, contents: [pdfLesson] }, { ...second, contents: [pdfLesson] }] };
  const pdfDraft = (await teacher.expect(instructorRoadmaps, 201, "POST", pdfInput)).roadmap;
  const pdfDraftUrl = `${instructorRoadmaps}/${pdfDraft._id}`;
  const reopenDraft = async () => (await teacher.expect(instructorRoadmaps)).roadmaps.find(({ _id }) => _id === pdfDraft._id);
  const beforeEdit = await reopenDraft();
  assert.equal(beforeEdit.chapter_unlocking, true);
  assert.deepEqual(beforeEdit.stages.map(({ pass_score }) => pass_score), [7, 8]);
  assert.equal(beforeEdit.stages[0].contents[0].required, true);
  const pdfRejected = await teacher.expect(pdfDraftUrl + "/publish", 400, "PATCH", { is_published: true });
  assert.ok(pdfRejected.message.includes(first.stage_title));
  assert.equal((await reopenDraft()).is_published, false);

  // Simulate a draft already saved by the old model during a development reload.
  const oldDraftId = new ObjectId(pdfDraft._id);
  await db.collection("roadmaps").updateOne({ _id: oldDraftId }, { $unset: { chapter_unlocking: "" }, $set: { is_published: true } });
  assert.equal((await reopenDraft()).chapter_unlocking, false);
  const recovery = { ...pdfInput, stages: beforeEdit.stages, chapter_unlocking: true };
  await teacher.expect(pdfDraftUrl, 409, "PUT", recovery);
  await teacher.expect(pdfDraftUrl + "/publish", 200, "PATCH", { is_published: false });
  const oldOrderId = new ObjectId();
  await db.collection("orders").insertOne({ _id: oldOrderId, user_id: ids.student, roadmap_id: oldDraftId, status: "pending" });
  await teacher.expect(pdfDraftUrl, 409, "PUT", recovery);
  await db.collection("orders").deleteOne({ _id: oldOrderId });
  await teacher.expect(pdfDraftUrl, 200, "PUT", recovery);
  const recoveredDraft = await reopenDraft();
  assert.equal(recoveredDraft.chapter_unlocking, true);
  assert.deepEqual(recoveredDraft.stages.map(({ pass_score }) => pass_score), [7, 8]);
  assert.equal(recoveredDraft.stages[0].contents[0].resource_url, pdf.url);
  await teacher.expect(pdfDraftUrl + "/publish", 400, "PATCH", { is_published: true });
  console.log("PASS PDF-only publication is rejected and chapter scores survive reopening and draft recovery");

  const a = (await teacher.expect(`${instructorRoadmaps}/${draft._id}`, 200, "PUT", {
    ...input, stages: [{ ...first, _id: draft.stages[0]._id, contents: [{ ...lesson, _id: draft.stages[0].contents[0]._id }, practice, test] }, second],
  })).roadmap;
  assert.equal(a.stages[0]._id, draft.stages[0]._id);
  assert.equal(a.stages[0].contents[0]._id, draft.stages[0].contents[0]._id);
  const b = (await teacher.expect(instructorRoadmaps, 201, "POST", { ...input, title: "Sequential course B", price: 1000, stages: [first] })).roadmap;

  const questionInput = {
    topic_id: child, content: "Course A exclusive question", access_scope: "roadmap_only",
    options: [{ option_label: "A", content: "One", is_correct: true }, ...["B", "C", "D"].map((label) => ({ option_label: label, content: label, is_correct: false }))],
  };
  await teacher.expect("/api/instructor/questions", 400, "POST", questionInput);
  const qa = (await teacher.expect("/api/instructor/questions", 201, "POST", { ...questionInput, source_roadmap_id: a._id })).question;
  const qb = (await teacher.expect("/api/instructor/questions", 201, "POST", {
    ...questionInput, content: "Course B exclusive question", difficulty_level: "hard", source_roadmap_id: b._id,
  })).question;
  assert.equal(qa.source_roadmap_id, a._id);
  assert.equal(qb.source_roadmap_id, b._id);
  const [examQuestion] = exam.questions;
  const privateQuestion = await db.collection("questions").findOne({ topic_id: topicObjectId, status: "private" });
  const unassignedQuestion = await db.collection("questions").findOne({
    topic_id: topicObjectId, access_scope: "roadmap_only", source_roadmap_id: null,
  });
  for (const [questionId, reason] of [
    [baseQuestion._id, "trùng với câu 1"],
    [new ObjectId(), "không tìm thấy câu gốc"],
    [privateQuestion._id, "Riêng tư (Chỉ tạo đề)"],
    [unassignedQuestion._id, "chưa gắn Lộ trình nguồn"],
    [new ObjectId(qa._id), "thuộc lộ trình khác"],
  ]) {
    const rejectedExamId = new ObjectId();
    await db.collection("exams").insertOne({
      ...exam, _id: rejectedExamId,
      questions: [examQuestion, { ...examQuestion, question_id: questionId, question_order: 2 }],
    });
    const result = await teacher.expect(instructorRoadmaps, 400, "POST", {
      ...input, is_published: true,
      stages: [{ ...first, contents: [lesson, { ...test, exam_id: String(rejectedExamId) }] }],
    });
    assert.ok(result.message.includes(`đề «${exam.title}», câu 2`));
    assert.ok(result.message.includes(reason));
  }
  console.log("PASS chapter test publication identifies the exact question and rejection reason");
  for (const course of [a, b]) await teacher.expect(`${instructorRoadmaps}/${course._id}/publish`, 200, "PATCH", { is_published: true });
  await teacher.expect(`/api/instructor/materials/${materialId}`, 409, "DELETE");
  await teacher.expect(`${instructorRoadmaps}/${a._id}`, 409, "PUT", { ...input, is_published: true, stages: a.stages.map((stage) => ({ ...stage, pass_score: 5 })) });

  const urlA = `${studentRoadmaps}/${a._id}`;
  const urlB = `${studentRoadmaps}/${b._id}`;
  const [lessonA, practiceA, testA] = a.stages[0].contents.map((item) => item._id);
  const [lesson2, practice2, test2] = a.stages[1].contents.map((item) => item._id);
  const [, practiceB] = b.stages[0].contents.map((item) => item._id);
  const examURL = (operation, item) => `${urlA}/exams/${examId}/${operation}?content_id=${item}`;
  const practiceInput = (course, item) => ({ topic_id: topic, roadmap_id: course._id, content_id: item, question_count: 10 });
  const catalogURL = (course, item) => `/api/student/practice/topics?topic_id=${topic}&subject_id=${subjectId}&roadmap_id=${course._id}&content_id=${item}`;
  await student.expect(`${urlA}/materials/${lessonA}`, 403);
  await student.expect(urlB, 403);
  const orderId = new ObjectId();
  await db.collection("orders").insertOne({ _id: orderId, user_id: ids.student, roadmap_id: new ObjectId(b._id), status: "pending" });
  await student.expect(urlB, 403);
  await db.collection("orders").updateOne({ _id: orderId }, { $set: { status: "completed" } });
  await student.expect(urlB);
  await student.expect(`${urlA}/enroll`, 200, "POST");
  assert.equal((await student.expect(urlA)).roadmap.stages[1].locked, true);
  assert.equal(await student.expect(`${urlA}/materials/${lessonA}`), "Chapter lesson fixture");
  await student.expect(`${urlA}/materials/${lesson2}`, 403);
  await student.expect(urlA, 403, "POST", { content_id: lesson2, completed: true });
  await student.expect(urlA, 400, "POST", { content_id: testA, completed: true });
  await student.expect(examURL("start", test2), 403, "POST");
  await student.expect(practiceStart, 403, "POST", practiceInput(a, practice2));
  await student.expect(catalogURL(a, practice2), 403);
  console.log("PASS publication rules, enrollment, payment and server-side chapter locks");

  const attempt = await student.expect(examURL("start", testA), 200, "POST");
  assert.equal(attempt.exam.pass_score, 7);
  const failure = await student.expect(examURL("submit", testA), 200, "POST", { attempt_id: attempt.attempt_id, answers: [] });
  assert.equal(failure.passed, false);
  assert.equal((await student.expect(urlA)).roadmap.stages[1].locked, true);
  const retry = await student.expect(examURL("start", testA), 200, "POST");
  assert.notEqual(retry.attempt_id, attempt.attempt_id);
  const passBody = { attempt_id: retry.attempt_id, answers: [{ question_id: String(baseQuestion._id), selected_option_id: String(baseQuestion.options[0]._id) }] };
  const [firstResult, secondResult] = await Promise.all([
    student.expect(examURL("submit", testA), 200, "POST", passBody),
    student.expect(examURL("submit", testA), 200, "POST", passBody),
  ]);
  assert.deepEqual(firstResult, secondResult);
  assert.deepEqual(await student.expect(examURL("submit", testA), 200, "POST", { ...passBody, answers: [] }), firstResult);
  assert.equal(firstResult.score, 20);
  assert.equal(firstResult.passed, true);
  assert.equal((await student.expect(urlA)).roadmap.stages[1].locked, true);

  const [catalogA, catalogB] = await Promise.all([student.expect(catalogURL(a, practiceA)), student.expect(catalogURL(b, practiceB))]);
  assert.equal(catalogA.requested_topic.question_count, 2);
  assert.equal(catalogB.requested_topic.question_count, 2);
  assert.deepEqual(catalogA.requested_topic.difficulty_breakdown, { easy: 1, medium: 1, hard: 0 });
  assert.deepEqual(catalogB.requested_topic.difficulty_breakdown, { easy: 1, medium: 0, hard: 1 });
  const easyPractice = await student.expect(practiceStart, 200, "POST", { ...practiceInput(a, practiceA), difficulty: "easy" });
  assert.equal(easyPractice.total_questions, 1);
  assert.equal(easyPractice.questions[0]._id, String(baseQuestion._id));
  const mediumPractice = await student.expect(practiceStart, 200, "POST", { ...practiceInput(a, practiceA), difficulty: "medium" });
  assert.equal(mediumPractice.total_questions, 1);
  assert.equal(mediumPractice.questions[0]._id, qa._id);
  const unavailableDifficulty = await student.expect(practiceStart, 400, "POST", { ...practiceInput(a, practiceA), difficulty: "hard" });
  assert.ok(unavailableDifficulty.message.includes("ở mức đã chọn"));
  const hardPractice = await student.expect(practiceStart, 200, "POST", { ...practiceInput(b, practiceB), difficulty: "hard" });
  assert.equal(hardPractice.total_questions, 1);
  assert.equal(hardPractice.questions[0]._id, qb._id);
  console.log("PASS practice difficulty counts, filtering and empty-level feedback use the active roadmap");
  const practiceResultA = await student.expect(practiceStart, 200, "POST", practiceInput(a, practiceA));
  assert.deepEqual(practiceResultA.questions.map(({ _id }) => _id).sort(), [String(baseQuestion._id), qa._id].sort());
  const practiceResultB = await student.expect(practiceStart, 200, "POST", practiceInput(b, practiceB));
  assert.deepEqual(practiceResultB.questions.map(({ _id }) => _id).sort(), [String(baseQuestion._id), qb._id].sort());
  await student.expect("/api/student/practice/submit", 200, "POST", { attempt_id: practiceResultA.attempt_id, answers: [] });
  assert.equal((await student.expect(urlA)).roadmap.stages[1].locked, true);
  await student.expect(urlA, 200, "POST", { content_id: lessonA, completed: true });
  const opened = (await student.expect(urlA)).roadmap;
  assert.equal(opened.stages[0].completed, true);
  assert.equal(opened.stages[1].locked, false);
  assert.equal(opened.completion_percentage, 50);
  assert.equal(await student.expect(`${urlA}/materials/${lesson2}`), "Chapter lesson fixture");
  const secondTest = await student.expect(examURL("start", test2), 200, "POST");
  assert.notEqual(secondTest.attempt_id, retry.attempt_id);
  assert.equal(secondTest.exam.pass_score, 8);
  assert.equal((await student.expect(urlB)).roadmap.completion_percentage, 0);
  const board = await teacher.expect(`${instructorRoadmaps}/${a._id}/leaderboard`);
  assert.equal(board.leaderboard.find(({ user_id }) => user_id === String(ids.student)).completion_percentage, 50);
  console.log("PASS scoring, concurrent submissions, retakes, chapter unlock and course-isolated questions and progress");

  const importForm = new FormData();
  for (const [key, value] of Object.entries({
    mode: "practice", subject_id: subjectId, topic_id: child, roadmap_id: b._id, access_scope: "roadmap_only",
    questions: JSON.stringify([{ ...questionInput, content: "Imported question for B", difficulty_level: "easy" }]),
  })) importForm.set(key, value);
  importForm.set("file", new File(["Question fixture"], "questions.txt", { type: "text/plain" }));
  const imported = await teacher.expect(instructorRoadmaps + "/import-file", 200, "POST", importForm);
  assert.equal(imported.inserted_count, 1);
  const importedQuestion = await db.collection("questions").findOne({ content: "Imported question for B" });
  assert.equal(String(importedQuestion.source_roadmap_id), b._id);
  const bulk = await teacher.expect("/api/instructor/questions/bulk-scope", 200, "PATCH", {
    question_ids: [String(importedQuestion._id)], access_scope: "public",
  });
  assert.equal(bulk.modifiedCount, 1);
  const publicQuestion = await db.collection("questions").findOne({ _id: importedQuestion._id });
  assert.equal(publicQuestion.source_roadmap_id, null);
  console.log("PASS imports bind exclusive questions to their course and bulk changes clear the source when made public");
}

async function checkStudyMaterialFlows({ db, base, admin, teacher, student, otherTeacher, ids, subjectId, topic, child }) {
  // Subjects created in the curriculum UI are owned by an administrator.
  await db.collection("subjects").updateOne({ _id: new ObjectId(subjectId) }, { $set: { created_by: ids.admin } });
  await db.collection("topics").updateOne({ _id: new ObjectId(child) }, { $set: { created_by: ids.instructor } });

  const topicQuestions = "/api/instructor/questions?topic_id=" + topic;
  const authored = await admin.expect(topicQuestions + "&author_id=" + ids.instructor);
  assert.ok(authored.questions.length > 0);
  assert.ok(authored.questions.every(({ created_by }) => created_by._id === String(ids.instructor)));
  assert.equal((await admin.expect(topicQuestions + "&author_id=" + ids.admin)).questions.length, 0);
  console.log("PASS curriculum question list filters by topic and author");

  const uploads = "/api/instructor/materials";
  const materialList = "/api/materials?subjectId=" + subjectId;
  const content = "Sample study material for the curriculum";
  const materialForm = (topicId, filename = "study-material.txt") => {
    const form = new FormData();
    form.set("subject_id", subjectId);
    if (topicId) form.set("topic_id", topicId);
    form.set("file", new File([content], filename, { type: "text/plain" }));
    return form;
  };

  await teacher.expect(uploads, 400, "POST", materialForm(null, "unsupported.zip"));
  const general = (await teacher.expect(uploads, 201, "POST", materialForm())).material_id;
  const specific = (await teacher.expect(uploads, 201, "POST", materialForm(child))).material_id;
  const generalFile = "/api/materials/" + general + "/file";
  const topicFile = "/api/materials/" + specific + "/file";

  const listed = await student.expect(materialList);
  assert.equal(listed.materials.length, 2);
  assert.ok(listed.materials.some(({ _id, topic_id }) => _id === general && topic_id === null));
  const childMaterials = materialList + "&topicId=" + child;
  assert.deepEqual((await student.expect(childMaterials)).materials.map(({ _id }) => _id), [specific]);
  for (const { uploaded_by } of listed.materials) {
    assert.deepEqual(uploaded_by, { _id: String(ids.instructor), name: "PR43 instructor" });
  }
  assert.equal(await student.expect(generalFile), content);
  const download = await fetch(base + topicFile + "?download=1", {
    headers: { cookie: [...student.jar].map(([name, value]) => name + "=" + value).join("; ") },
  });
  assert.equal(download.status, 200);
  assert.match(download.headers.get("content-disposition"), /^attachment/);
  assert.equal(await download.text(), content);
  console.log("PASS approved teacher uploads to an admin-created subject; student lists, previews and downloads both scopes");

  await browser(base).expect(materialList, 401);
  await browser(base).expect(generalFile, 401);
  await student.expect(uploads, 403, "POST", materialForm());
  await otherTeacher.expect(uploads, 403, "POST", materialForm());
  assert.deepEqual((await otherTeacher.expect(materialList)).materials, []);
  await otherTeacher.expect(generalFile, 404);
  await otherTeacher.expect(uploads + "/" + specific, 403, "DELETE");

  const chapterLock = "/api/admin/topics/" + topic + "/lock";
  await admin.expect(chapterLock, 200, "PATCH", { is_locked: true });
  assert.deepEqual((await student.expect(materialList)).materials.map(({ _id }) => _id), [general]);
  assert.deepEqual((await student.expect(childMaterials)).materials, []);
  await student.expect(topicFile, 404);
  assert.equal(await admin.expect(topicFile), content);
  await admin.expect(chapterLock, 200, "PATCH", { is_locked: false });
  assert.deepEqual((await student.expect(childMaterials)).materials.map(({ _id }) => _id), [specific]);
  assert.equal(await student.expect(topicFile), content);

  const childLock = "/api/admin/topics/" + child + "/lock";
  await admin.expect(childLock, 200, "PATCH", { is_locked: true });
  await admin.expect(chapterLock, 200, "PATCH", { is_locked: true });
  await admin.expect(chapterLock, 200, "PATCH", { is_locked: false });
  assert.deepEqual((await student.expect(childMaterials)).materials, []);
  await student.expect(topicFile, 404);
  await admin.expect(childLock, 200, "PATCH", { is_locked: false });
  assert.equal(await student.expect(topicFile), content);
  console.log("PASS locking a chapter hides materials on its child topic; reopening preserves independent child locks");

  const subjectLock = "/api/admin/subjects/" + subjectId + "/lock";
  await admin.expect(subjectLock, 200, "PATCH", { is_locked: true });
  assert.deepEqual((await student.expect(materialList)).materials, []);
  await student.expect(generalFile, 404);
  await teacher.expect(uploads, 403, "POST", materialForm());
  await admin.expect(subjectLock, 200, "PATCH", { is_locked: false });
  assert.equal(await student.expect(generalFile), content);

  await teacher.expect(uploads + "/" + general, 200, "DELETE");
  await admin.expect(uploads + "/" + specific, 200, "DELETE");
  assert.deepEqual((await student.expect(materialList)).materials, []);
  await student.expect(generalFile, 404);
  await student.expect(topicFile, 404);
  console.log("PASS study material visibility, role permissions, lock and unlock, and delete");
}

if (process.argv[2] === "--serve") {
  await serve(Number(process.argv[3]));
} else {
  await run();
}

async function run() {
  const directory = await mkdtemp(join(tmpdir(), "nhom17-pr43-"));
  let database;
  let cloudinaryFixture;
  try {
    const mongoPort = await freePort();
    const uri = `mongodb://127.0.0.1:${mongoPort}/pr43_test?serverSelectionTimeoutMS=1500`;
    const mongo = start("MongoDB", "mongod", [
      "--dbpath", directory, "--bind_ip", "127.0.0.1", "--port", String(mongoPort),
    ]);
    console.log("Starting isolated MongoDB and Next.js...");
    await waitFor(mongo, async () => {
      const probe = new MongoClient(uri);
      try {
        await probe.db().command({ ping: 1 });
        return true;
      } finally {
        await probe.close();
      }
    });
    database = new MongoClient(uri);
    cloudinaryFixture = await startCloudinaryFixture();
    const webPort = await freePort();
    const base = `http://127.0.0.1:${webPort}`;
    const web = start("Next.js", process.execPath, [fileURLToPath(import.meta.url), "--serve", String(webPort)], {
      ...process.env,
      MONGODB_URI: uri,
      NEXTAUTH_URL: base,
      NEXTAUTH_SECRET: randomUUID(),
      NEXT_TELEMETRY_DISABLED: "1",
      GOOGLE_CLIENT_ID: "",
      GOOGLE_CLIENT_SECRET: "",
      CLOUDINARY_URL: cloudinaryFixture.url,
    });
    await waitFor(web, async () => {
      const response = await fetch(`${base}/api/auth/csrf`, { signal: AbortSignal.timeout(10_000) });
      return response.ok;
    });
    await checkFlows(database.db(), base);
  } catch (error) {
    console.error(error);
    for (const { name, output } of services) {
      if (output) console.error(`\n${name}:\n${output}`);
    }
    process.exitCode = 1;
  } finally {
    await database?.close();
    for (const service of services.toReversed()) stop(service);
    await cloudinaryFixture?.close();
    await rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}
