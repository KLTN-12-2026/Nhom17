import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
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
      if (body !== undefined) {
        headers["content-type"] = isForm ? "application/x-www-form-urlencoded" : "application/json";
      }
      const response = await fetch(base + path, {
        method,
        headers,
        body: isForm ? body : JSON.stringify(body),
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
      return response.headers.get("content-type")?.includes("application/json")
        ? JSON.parse(text)
        : text;
    },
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
  return { ids, subjects: subjects.map(String), topic: String(topic) };
}

async function checkFlows(db, base) {
  const { ids, subjects, topic } = await seed(db);
  const admin = browser(base);
  const teacher = browser(base);
  const student = browser(base);
  await Promise.all([
    signIn(admin, "admin", base),
    signIn(teacher, "instructor", base),
    signIn(student, "student", base),
  ]);

  const profile = await admin.expect("/api/profile", 200, "PUT", {
    name: "PR43 Admin Updated", phone_number: "", date_of_birth: "",
  });
  assert.equal(profile.profile.name, "PR43 Admin Updated");
  const adminProfile = await admin.expect("/admin/profile");
  assert.ok(!adminProfile.includes("Đơn vị trường học"));
  console.log("PASS admin profile saves without school");

  const registrations = "/api/instructor/specializations";
  const review = (id) => `/api/admin/specializations/${id}`;
  await teacher.expect("/api/admin/specializations", 403);
  await student.expect(registrations, 403, "POST", { subject_ids: [subjects[0]] });
  const sent = await teacher.expect(registrations, 201, "POST", { subject_ids: subjects.slice(0, 2) });
  assert.equal(sent.recognizedSpecializations.length, 0);
  assert.equal(sent.registrations.filter(({ status }) => status === "pending").length, 2);
  await teacher.expect(registrations, 400, "POST", { subject_ids: [subjects[0]] });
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
  assert.equal(reviewed.registrations.find(({ _id }) => _id === rejected).rejection_reason, "Fixture reason");
  const resubmitted = await teacher.expect(registrations, 201, "POST", { subject_ids: [subjects[1]] });
  const retry = resubmitted.registrations.find(({ _id }) => _id === rejected);
  assert.equal(retry.status, "pending");
  assert.equal(retry.rejection_reason, "");
  await teacher.expect(`${registrations}/${rejected}`, 200, "DELETE");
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
  await admin.expect(detail, 200, "DELETE");
  await fresh.expect(registrations, 401);
  const lockedLogin = await signIn(browser(base), "instructor", base, 401);
  assert.match(lockedLogin.url, /ACCOUNT_LOCKED/i);
  assert.ok(!(await admin.expect("/api/admin/users")).users.some(({ _id }) => _id === teacherId));
  assert.ok((await admin.expect("/api/admin/users?trash=true")).users.some(({ _id }) => _id === teacherId));
  const bank = await admin.expect("/api/instructor/questions?status=private&access_scope=public");
  assert.equal(bank.questions.length, 1);
  assert.equal(bank.questions[0].created_by.name, "PR43 instructor");
  assert.equal(await db.collection("examattempts").countDocuments({ user_id: ids.instructor }), 1);
  await admin.expect(detail, 200, "PATCH", { action: "restore", unlock: false });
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
}

if (process.argv[2] === "--serve") {
  await serve(Number(process.argv[3]));
} else {
  await run();
}

async function run() {
  const directory = await mkdtemp(join(tmpdir(), "nhom17-pr43-"));
  let database;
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
    await rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}
