import { getToken } from "next-auth/jwt";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

export async function proxy(req: NextRequest) {
  let token = null;
  try {
    token = await getToken({
      req,
      secret: process.env.NEXTAUTH_SECRET,
    });
  } catch {
    token = null;
  }

  const { pathname, searchParams } = req.nextUrl;
  const isTokenLocked = Boolean(token?.isLocked || (token && !token.id));

  const clearSessionCookies = (response: NextResponse) => {
    const baseCookieNames = new Set([
      "next-auth.session-token",
      "__Secure-next-auth.session-token",
    ]);
    for (const cookie of req.cookies.getAll()) {
      if (
        cookie.name.startsWith("next-auth.session-token") ||
        cookie.name.startsWith("__Secure-next-auth.session-token")
      ) {
        baseCookieNames.add(cookie.name);
      }
    }
    for (const cookieName of baseCookieNames) {
      response.cookies.delete(cookieName);
    }
    return response;
  };

  if (token && isTokenLocked) {
    if (pathname === "/auth/login") {
      if (searchParams.get("error") !== "AccountLocked") {
        const lockedUrl = new URL("/auth/login", req.url);
        lockedUrl.searchParams.set("error", "AccountLocked");
        return clearSessionCookies(NextResponse.redirect(lockedUrl));
      }
      return clearSessionCookies(NextResponse.next());
    }

    const lockedUrl = new URL("/auth/login", req.url);
    lockedUrl.searchParams.set("error", "AccountLocked");
    return clearSessionCookies(NextResponse.redirect(lockedUrl));
  }

  // 1. Nếu người dùng đã đăng nhập mà cố tình vào trang Đăng nhập / Đăng ký
  // -> Tự động chuyển hướng về callbackUrl an toàn hoặc Dashboard tương ứng với vai trò của họ
  if (token && (pathname === "/auth/login" || pathname === "/auth/register")) {
    const callbackUrl = searchParams.get("callbackUrl");
    if (
      pathname === "/auth/login" &&
      callbackUrl &&
      callbackUrl.startsWith("/") &&
      !callbackUrl.startsWith("//") &&
      !callbackUrl.startsWith("/auth/login")
    ) {
      return NextResponse.redirect(new URL(callbackUrl, req.url));
    }

    if (token.role === "admin") {
      return NextResponse.redirect(new URL("/admin", req.url));
    }
    if (token.role === "instructor") {
      return NextResponse.redirect(new URL("/instructor", req.url));
    }
    return NextResponse.redirect(new URL("/student", req.url));
  }

  // 2. Chuyển hướng thông minh tại "/dashboard" về đúng phân hệ theo vai trò
  if (pathname === "/dashboard") {
    if (!token) {
      const loginUrl = new URL("/auth/login", req.url);
      loginUrl.searchParams.set("callbackUrl", pathname);
      return NextResponse.redirect(loginUrl);
    }

    if (token.role === "admin") {
      return NextResponse.redirect(new URL("/admin", req.url));
    }
    if (token.role === "instructor") {
      return NextResponse.redirect(new URL("/instructor", req.url));
    }
    return NextResponse.redirect(new URL("/student", req.url));
  }

  // 3. Phân hệ Admin: Bắt buộc đăng nhập và role === "admin"
  if (pathname.startsWith("/admin")) {
    if (!token) {
      const loginUrl = new URL("/auth/login", req.url);
      loginUrl.searchParams.set("callbackUrl", pathname);
      return NextResponse.redirect(loginUrl);
    }

    if (token.role !== "admin") {
      return NextResponse.redirect(new URL("/unauthorized", req.url));
    }
  }

  // 4. Phân hệ Instructor (Giáo viên): Bắt buộc đăng nhập và role === "instructor" hoặc "admin"
  if (pathname.startsWith("/instructor")) {
    if (!token) {
      const loginUrl = new URL("/auth/login", req.url);
      loginUrl.searchParams.set("callbackUrl", pathname);
      return NextResponse.redirect(loginUrl);
    }

    if (token.role !== "instructor" && token.role !== "admin") {
      return NextResponse.redirect(new URL("/unauthorized", req.url));
    }
  }

  // 5. Phân hệ Student (Học viên): Bắt buộc đã đăng nhập
  if (pathname.startsWith("/student")) {
    if (!token) {
      const loginUrl = new URL("/auth/login", req.url);
      loginUrl.searchParams.set("callbackUrl", pathname);
      return NextResponse.redirect(loginUrl);
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/admin/:path*",
    "/instructor/:path*",
    "/student/:path*",
    "/dashboard/:path*",
    "/auth/login",
    "/auth/register",
  ],
};
