//src\types\next-auth.d.ts
import { DefaultSession } from "next-auth";

declare module "next-auth" {
  interface Session {
    isLocked?: boolean;
    user: {
      id: string;
      role: "admin" | "instructor" | "student";
    } & DefaultSession["user"];
  }

  interface User {
    id: string;
    role: "admin" | "instructor" | "student";
    sessionVersion?: number;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    id?: string;
    role?: "admin" | "instructor" | "student";
    isLocked?: boolean;
    sessionVersion?: number;
  }
}
