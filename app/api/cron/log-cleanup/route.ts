import { NextResponse } from "next/server";
import { rejectUnauthorizedCron } from "@/lib/cron";
import { cleanupExpiredLogs } from "@/lib/log-retention";

export async function GET(request: Request) {
  const unauthorized = rejectUnauthorizedCron(request);

  if (unauthorized) {
    return unauthorized;
  }

  try {
    return NextResponse.json({ data: await cleanupExpiredLogs() });
  } catch (error) {
    console.error("[cron/log-cleanup]", error);
    return NextResponse.json(
      { code: "CLEANUP_FAILED", error: "Failed to clean up logs." },
      { status: 500 },
    );
  }
}
