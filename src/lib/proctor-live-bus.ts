// src/lib/proctor-live-bus.ts
// Bộ nhớ đệm thao tác tức thời của giáo viên trong cùng server process

export interface ITeacherAction {
  action_id: string;
  attempt_id: string;
  candidate_id: string;
  action_type: "warn" | "revoke" | "dismiss";
  message?: string;
  timestamp: string;
}

// Global state in-memory để chia sẻ giữa các Next.js API routes trong cùng server process
declare global {
  var __PROCTOR_TEACHER_ACTIONS__: ITeacherAction[] | undefined;
}

if (!global.__PROCTOR_TEACHER_ACTIONS__) {
  global.__PROCTOR_TEACHER_ACTIONS__ = [];
}

const MAX_TEACHER_ACTIONS = 500;
const ACTION_TTL_MS = 6 * 60 * 60 * 1000;

export function dispatchTeacherAction(action: ITeacherAction) {
  if (!global.__PROCTOR_TEACHER_ACTIONS__) {
    global.__PROCTOR_TEACHER_ACTIONS__ = [];
  }
  const cutoff = Date.now() - ACTION_TTL_MS;
  global.__PROCTOR_TEACHER_ACTIONS__ = global.__PROCTOR_TEACHER_ACTIONS__.filter(
    (item) => {
      const ts = new Date(item.timestamp).getTime();
      return Number.isFinite(ts) && ts >= cutoff;
    },
  );
  global.__PROCTOR_TEACHER_ACTIONS__.unshift(action);
  if (global.__PROCTOR_TEACHER_ACTIONS__.length > MAX_TEACHER_ACTIONS) {
    global.__PROCTOR_TEACHER_ACTIONS__.length = MAX_TEACHER_ACTIONS;
  }
}

export function getTeacherActionsForAttempt(attemptId: string): ITeacherAction[] {
  return (global.__PROCTOR_TEACHER_ACTIONS__ || []).filter(
    (a) => a.attempt_id === attemptId
  );
}
