import { prisma } from "@/lib/prisma";

const DEFAULT_RETENTION_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;

export function getLogRetentionDays(value = process.env.LOG_RETENTION_DAYS) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : DEFAULT_RETENTION_DAYS;
}

/**
 * Deletes old MCP call logs and webhook delivery logs, which grow with every
 * request. The admin audit log (`logs`) is a permanent record and is not
 * touched.
 */
export async function cleanupExpiredLogs(now = new Date()) {
  const retentionDays = getLogRetentionDays();
  const cutoff = new Date(now.getTime() - retentionDays * DAY_MS);
  const where = { createdAt: { lt: cutoff } };
  const mcpCallLogs = await prisma.mcpCallLog.deleteMany({ where });
  const webhookDeliveryLogs = await prisma.webhookDeliveryLog.deleteMany({ where });

  return {
    cutoff,
    retentionDays,
    mcpCallLogs: mcpCallLogs.count,
    webhookDeliveryLogs: webhookDeliveryLogs.count,
  };
}
