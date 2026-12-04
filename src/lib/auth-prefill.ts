const REGISTRATION_PREFILL_KEY = "ai_quizz_register_prefill";
const PREFILL_TTL_MS = 2 * 60 * 1000;

interface RegistrationPrefillPayload {
  email: string;
  password: string;
  createdAt: number;
}

export function saveRegistrationPrefill(email: string, password: string): void {
  if (typeof window === "undefined") return;
  try {
    const payload: RegistrationPrefillPayload = {
      email: email.trim().toLowerCase(),
      password,
      createdAt: Date.now(),
    };
    window.sessionStorage.setItem(
      REGISTRATION_PREFILL_KEY,
      JSON.stringify(payload),
    );
  } catch {
    // Bỏ qua nếu trình duyệt chặn sessionStorage
  }
}

export function consumeRegistrationPrefill(): {
  email: string;
  password: string;
} | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(REGISTRATION_PREFILL_KEY);
    if (!raw) return null;
    window.sessionStorage.removeItem(REGISTRATION_PREFILL_KEY);

    const parsed = JSON.parse(raw) as Partial<RegistrationPrefillPayload>;
    if (
      typeof parsed.email !== "string" ||
      typeof parsed.password !== "string" ||
      typeof parsed.createdAt !== "number"
    ) {
      return null;
    }

    if (Date.now() - parsed.createdAt > PREFILL_TTL_MS) {
      return null;
    }

    return {
      email: parsed.email,
      password: parsed.password,
    };
  } catch {
    return null;
  }
}

