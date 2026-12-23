import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

/** Returns an error response unless the request carries `CRON_SECRET`. */
export function rejectUnauthorizedCron(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();

  if (!secret) {
    return NextResponse.json(
      {
        code: "CRON_NOT_CONFIGURED",
        error: "Set CRON_SECRET before enabling cron jobs.",
      },
      { status: 503 },
    );
  }

  const received = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);

  if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
    return NextResponse.json(
      { code: "UNAUTHORIZED", error: "Invalid cron authorization." },
      { status: 401 },
    );
  }

  return null;
}
