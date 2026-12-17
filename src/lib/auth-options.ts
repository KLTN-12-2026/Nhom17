import { connectDB } from "@/lib/db";
import { loginSchema } from "@/lib/validations/auth";
import { User } from "@/models/User";
import bcrypt from "bcryptjs";
import { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import GoogleProvider from "next-auth/providers/google";

const googleClientId = process.env.GOOGLE_CLIENT_ID;
const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET;

interface CachedAuthUser {
  name?: string | null;
  email?: string | null;
  role?: "admin" | "instructor" | "student";
  avatar_url?: string | null;
  status?: string | null;
  is_active?: boolean | null;
  is_deleted?: boolean | null;
  session_version?: number | null;
}

const AUTH_USER_CACHE_TTL_MS = 8_000;
const AUTH_USER_CACHE_MAX_SIZE = 2_000;

const globalForAuthCache = globalThis as typeof globalThis & {
  __USER_AUTH_CACHE__?: Map<string, { expiresAt: number; user: CachedAuthUser | null }>;
};

function getUserAuthCache() {
  if (!globalForAuthCache.__USER_AUTH_CACHE__) {
    globalForAuthCache.__USER_AUTH_CACHE__ = new Map();
  }
  return globalForAuthCache.__USER_AUTH_CACHE__;
}

export function invalidateUserAuthCache(userId: string) {
  if (!userId) return;
  getUserAuthCache().delete(String(userId));
}

export function isAccountBlocked(
  user:
    | {
        is_deleted?: boolean | null;
        status?: string | null;
        is_active?: boolean | null;
      }
    | null
    | undefined,
): boolean {
  if (!user) return true;
  return Boolean(
    user.is_deleted || user.status === "disabled" || user.is_active === false,
  );
}

export const authOptions: NextAuthOptions = {
  providers: [
    ...(googleClientId && googleClientSecret
      ? [
          GoogleProvider({
            clientId: googleClientId,
            clientSecret: googleClientSecret,
          }),
        ]
      : []),
    CredentialsProvider({
      name: "Credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        const data = loginSchema.parse(credentials);
        await connectDB();
        const user = await User.findOne({ email: data.email }).select(
          "+password status is_active is_deleted name email role session_version",
        );

        if (!user) {
          return null;
        }

        if (!user || !user.password) {
          return null;
        }

        const isValid = await bcrypt.compare(data.password, user.password);
        if (!isValid) {
          return null;
        }

        if (isAccountBlocked(user)) {
          throw new Error("ACCOUNT_LOCKED");
        }

        return {
          id: user._id.toString(),
          name: user.name,
          email: user.email,
          role: user.role,
          sessionVersion: user.session_version ?? 0,
        };
      },
    }),
  ],

  session: {
    strategy: "jwt",
  },

  pages: {
    signIn: "/auth/login",
  },

  callbacks: {
    async signIn({ user, account }) {
      if (account?.provider === "google") {
        if (!user.email) return false;
        await connectDB();
        const existingUser = await User.findOne({ email: user.email });
        if (!existingUser) {
          // Tự động tạo tài khoản Học viên khi đăng nhập Google lần đầu
          await User.create({
            name: user.name || "Google User",
            email: user.email,
            avatar_url: user.image || "",
            role: "student",
            status: "active",
            is_active: true,
            is_deleted: false,
          });
        } else {
          if (isAccountBlocked(existingUser)) {
            return "/auth/login?error=AccountLocked";
          }
          if (user.image && !existingUser.avatar_url) {
            existingUser.avatar_url = user.image;
            await existingUser.save();
          }
        }
      }
      return true;
    },

    async jwt({ token, user, account }) {
      if (user) {
        if (account?.provider === "google") {
          await connectDB();
          const dbUser = await User.findOne({ email: user.email }).select(
            "_id is_deleted status is_active session_version",
          );
          if (!dbUser || isAccountBlocked(dbUser)) {
            token.isLocked = true;
            delete token.id;
            delete token.role;
            return token;
          }
          token.id = dbUser._id.toString();
          token.sessionVersion = dbUser.session_version ?? 0;
        } else {
          token.id = user.id;
          token.role = user.role;
          token.sessionVersion = user.sessionVersion ?? 0;
        }
      }

      if (token.id) {
        try {
          const userIdStr = String(token.id);
          const cache = getUserAuthCache();
          const nowMs = Date.now();
          const cachedEntry = cache.get(userIdStr);
          let dbUser: CachedAuthUser | null | undefined;

          if (cachedEntry && cachedEntry.expiresAt > nowMs) {
            dbUser = cachedEntry.user;
          } else {
            await connectDB();
            dbUser = (await User.findById(userIdStr)
              .select(
                "name email role avatar_url status is_active is_deleted session_version",
              )
              .lean()) as CachedAuthUser | null;

            if (cache.size >= AUTH_USER_CACHE_MAX_SIZE) {
              const oldestKey = cache.keys().next().value;
              if (oldestKey) cache.delete(oldestKey);
            }
            cache.set(userIdStr, {
              expiresAt: nowMs + AUTH_USER_CACHE_TTL_MS,
              user: dbUser,
            });
          }

          if (
            !dbUser ||
            isAccountBlocked(dbUser) ||
            (dbUser.session_version ?? 0) !== (token.sessionVersion ?? 0)
          ) {
            token.isLocked = true;
            delete token.id;
            delete token.role;
            return token;
          }

          token.isLocked = false;
          token.name = dbUser.name;
          token.email = dbUser.email;
          token.role = dbUser.role;
          if (dbUser.avatar_url) {
            token.picture = dbUser.avatar_url;
          }
        } catch (err) {
          console.error("[next-auth][jwt] Lỗi kiểm tra người dùng trong DB:", err);
          return token;
        }
      }

      return token;
    },

    async session({ session, token }) {
      session.isLocked = Boolean(token?.isLocked);
      if (session.user && token) {
        if (token.isLocked || !token.id) {
          session.user.id = "";
        } else {
          session.user.id = token.id as string;
          session.user.name = token.name ?? null;
          session.user.email = token.email ?? null;
          session.user.image = token.picture ?? null;
          session.user.role = token.role as "admin" | "instructor" | "student";
        }
      }
      return session;
    },
  },

  logger: {
    error(code, metadata) {
      // Bỏ qua cảnh báo decrypt token cũ/không khớp để không spam console
      if (code === "JWT_SESSION_ERROR") {
        return;
      }
      console.error(`[next-auth][error][${code}]`, metadata);
    },
  },

  secret: process.env.NEXTAUTH_SECRET,
};
