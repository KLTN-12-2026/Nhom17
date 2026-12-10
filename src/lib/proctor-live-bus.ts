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

export function dispatchTeacherAction(action: ITeacherAction) {
  if (!global.__PROCTOR_TEACHER_ACTIONS__) {
    global.__PROCTOR_TEACHER_ACTIONS__ = [];
  }
  global.__PROCTOR_TEACHER_ACTIONS__.unshift(action);
}

export function getTeacherActionsForAttempt(attemptId: string): ITeacherAction[] {
  return (global.__PROCTOR_TEACHER_ACTIONS__ || []).filter(
    (a) => a.attempt_id === attemptId
  );
}
