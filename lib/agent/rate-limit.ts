import { getCurrentSession } from "@/lib/auth/session";
import {
  checkRateLimitOrAllowInDevelopment,
  getClientIp,
  type RateLimitResult,
} from "@/lib/rate-limit";

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const DEFAULT_PER_MINUTE = 10;
const DEFAULT_PER_DAY = 200;

/**
 * Limits the public chat endpoint, which spends model tokens on every call.
 * Signed-in users are counted per account, so people behind one shared address
 * (a campus network, for example) do not use up each other's quota.
 */
export async function checkAgentRateLimit(request: Request): Promise<RateLimitResult> {
  const session = await getCurrentSession();
  const identity = session?.user
    ? `user:${session.user.id}`
    : `ip:${getClientIp(request.headers)}`;
  const minute = await checkRateLimitOrAllowInDevelopment(
    "agent-minute",
    identity,
    readLimit(process.env.AGENT_RATE_LIMIT_PER_MINUTE, DEFAULT_PER_MINUTE),
    MINUTE_MS,
  );

  if (!minute.allowed) {
    return minute;
  }

  return checkRateLimitOrAllowInDevelopment(
    "agent-day",
    identity,
    readLimit(process.env.AGENT_RATE_LIMIT_PER_DAY, DEFAULT_PER_DAY),
    DAY_MS,
  );
}

function readLimit(value: string | undefined, fallback: number) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}
