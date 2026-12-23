import { NextRequest, NextResponse } from "next/server";
import { canWriteArticles, isRootUser } from "@/lib/auth/permissions";
import { getCurrentSession } from "@/lib/auth/session";
import {
  countActiveApiKeys,
  createApiKey,
  listUserApiKeys,
  MAX_ACTIVE_KEYS_PER_USER,
  parseApiKeyInput,
} from "@/lib/mcp/api-keys";

// 获取当前用户的所有 MCP API Key
export async function GET() {
  const session = await getCurrentSession();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!canWriteArticles(session.user)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const keys = await listUserApiKeys(session.user.id);
  return NextResponse.json({ data: keys });
}

// 创建新的 MCP API Key（与后台页面一致，仅 AUTHOR / ROOT）
export async function POST(request: NextRequest) {
  const session = await getCurrentSession();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!canWriteArticles(session.user)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const input = parseApiKeyInput(body, {
    allowUnlimited: isRootUser(session.user),
  });

  if (!input.ok) {
    return NextResponse.json({ error: input.error }, { status: input.status });
  }

  if ((await countActiveApiKeys(session.user.id)) >= MAX_ACTIVE_KEYS_PER_USER) {
    return NextResponse.json(
      { error: `You can have at most ${MAX_ACTIVE_KEYS_PER_USER} active keys` },
      { status: 409 },
    );
  }

  const result = await createApiKey(session.user.id, input.name, input.rateLimit);
  return NextResponse.json({ data: result }, { status: 201 });
}
