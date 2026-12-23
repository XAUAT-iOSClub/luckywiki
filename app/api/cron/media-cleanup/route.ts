import { NextResponse } from "next/server";
import { rejectUnauthorizedCron } from "@/lib/cron";
import { cleanupOrphanMediaAssets } from "@/lib/media/cleanup";

export async function GET(request: Request) {
  const unauthorized = rejectUnauthorizedCron(request);

  if (unauthorized) {
    return unauthorized;
  }

  try {
    const result = await cleanupOrphanMediaAssets({ limit: 200 });

    return NextResponse.json({
      data: {
        cutoff: result.cutoff,
        deleted: result.deleted,
        failed: result.failed,
        freedBytes: result.freedBytes,
        graceDays: result.graceDays,
        scanned: result.scanned,
        skipped: result.skipped,
      },
    });
  } catch (error) {
    return NextResponse.json(
      {
        code: "CLEANUP_FAILED",
        error:
          error instanceof Error ? error.message : "Failed to clean up media assets.",
      },
      { status: 500 },
    );
  }
}
