import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { syncRoomNotifications } from "@/lib/room-notifications";

function isAuthorizedCronRequest(request: Request): boolean {
  const configuredSecret = process.env.CRON_SECRET?.trim();
  if (!configuredSecret) {
    return true;
  }

  const authHeader = request.headers.get("authorization") || "";
  if (authHeader === `Bearer ${configuredSecret}`) {
    return true;
  }

  const { searchParams } = new URL(request.url);
  return searchParams.get("secret") === configuredSecret;
}

async function handleSync(request: Request) {
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json(
      { success: false, message: "Unauthorized cron request." },
      { status: 401 }
    );
  }

  try {
    await connectDB();
    await syncRoomNotifications();
    return NextResponse.json({
      success: true,
      synced_at: new Date().toISOString(),
    });
  } catch (error) {
    console.error("Lỗi đồng bộ thông báo lịch thi định kỳ:", error);
    return NextResponse.json(
      { success: false, message: "Không thể đồng bộ thông báo phòng thi." },
      { status: 500 }
    );
  }
}

export async function GET(request: Request) {
  return handleSync(request);
}

export async function POST(request: Request) {
  return handleSync(request);
}

