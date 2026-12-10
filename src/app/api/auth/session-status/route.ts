import { NextResponse } from "next/server";
import { getServerAuthSession } from "@/lib/auth-guards";

export async function GET() {
  const session = await getServerAuthSession();
  const locked = Boolean(session?.isLocked);
  const authenticated = Boolean(session?.user?.id && !locked);

  return NextResponse.json(
    {
      authenticated,
      locked,
    },
    {
      headers: {
        "Cache-Control": "no-store",
      },
    },
  );
}
