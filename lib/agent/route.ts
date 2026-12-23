import { NextResponse } from "next/server";
import { z } from "zod";
import type { Locale } from "@/lib/i18n/config";
import type { Dictionary } from "@/lib/i18n/get-dictionary";
import { AGENT_MAX_MESSAGE_CHARS, AGENT_MAX_MESSAGES } from "@/types/agent";
import type { AgentChatMessage, AgentSource, AgentToolCallEvent, RetrievedAgentChunk } from "@/types/agent";

const agentRequestSchema = z.object({
  locale: z.enum(["zh", "en"]),
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().trim().min(1).max(AGENT_MAX_MESSAGE_CHARS),
      }),
    )
    .min(1)
    .max(AGENT_MAX_MESSAGES),
});

export async function createAgentRouteResponse(
  request: Request,
  deps: {
    /** Runs before any model or embedding call, because those cost money. */
    checkRateLimit?: () => Promise<{ allowed: boolean; resetAt: number }>;
    getDictionary: (locale: Locale) => Promise<Dictionary>;
    retrieveRelevantChunks: (
      query: string,
      options?: { signal?: AbortSignal },
    ) => Promise<RetrievedAgentChunk[]>;
    findSuggestedSources: (query: string) => Promise<AgentSource[]>;
    streamAnswer: (input: {
      locale: Locale;
      context: RetrievedAgentChunk[];
      messages: AgentChatMessage[];
      onDelta: (delta: string) => void;
      onToolCall?: (event: AgentToolCallEvent) => void;
      signal?: AbortSignal;
    }) => Promise<void>;
  },
) {
  const rawPayload = sanitizeAgentRequestPayload(
    await request.json().catch(() => null),
  );
  const payload = agentRequestSchema.safeParse(rawPayload);

  if (!payload.success) {
    return NextResponse.json(
      {
        error: "Invalid request payload.",
      },
      { status: 400 },
    );
  }

  const { locale, messages } = payload.data;
  const dictionary = await deps.getDictionary(locale);
  const latestMessage = messages.at(-1);

  if (!latestMessage || latestMessage.role !== "user") {
    return NextResponse.json(
      {
        error: "The latest message must be a user message.",
      },
      { status: 400 },
    );
  }

  if (deps.checkRateLimit) {
    let rateLimit: { allowed: boolean; resetAt: number };

    try {
      rateLimit = await deps.checkRateLimit();
    } catch (error) {
      // Fail closed: an unlimited public endpoint would spend the API budget.
      console.error("[agent] rate limit check failed", error);
      return NextResponse.json(
        { error: dictionary.agent.errors.generic },
        { status: 503 },
      );
    }

    if (!rateLimit.allowed) {
      const retryAfter = Math.max(
        1,
        Math.ceil((rateLimit.resetAt - Date.now()) / 1000),
      );
      return NextResponse.json(
        { error: dictionary.agent.errors.rateLimited },
        { status: 429, headers: { "Retry-After": String(retryAfter) } },
      );
    }
  }

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const encoder = new TextEncoder();
      const sendEvent = (event: string, data: unknown) => {
        try {
          controller.enqueue(
            encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
          );
        } catch {
          // The client disconnected; there is nothing left to deliver.
        }
      };
      const close = () => {
        try {
          controller.close();
        } catch {
          // Already closed by the client.
        }
      };

      // Open the SSE response before retrieval so headers reach the client
      // immediately and proxies do not sit on an idle connection.
      sendEvent("status", { stage: "retrieving" });

      let chunks: RetrievedAgentChunk[] = [];

      try {
        chunks = await deps.retrieveRelevantChunks(latestMessage.content, {
          signal: request.signal,
        });
      } catch (error) {
        // Embedding providers are optional for the chat path. Let the agent use
        // its article/path tools when semantic retrieval is unavailable.
        console.error("[agent] semantic retrieval failed", error);
      }

      if (request.signal.aborted) {
        close();
        return;
      }

      let sources: AgentSource[] = [];

      if (chunks.length > 0) {
        sources = dedupeSources(chunks);
      } else {
        try {
          sources = await deps.findSuggestedSources(latestMessage.content);
        } catch (error) {
          console.error("[agent] suggested source lookup failed", error);
        }
      }

      sendEvent("sources", {
        sources,
      });
      sendEvent("status", { stage: "answering" });

      try {
        await deps.streamAnswer({
          locale,
          context: chunks,
          messages,
          onDelta(delta) {
            sendEvent("delta", { text: delta });
          },
          onToolCall(event) {
            sendEvent("tool", event);
          },
          signal: request.signal,
        });

        sendEvent("done", {});
        close();
      } catch (error) {
        console.error("[agent] response stream failed", error);
        sendEvent("error", {
          message: dictionary.agent.errors.generic,
        });
        close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Cache-Control": "no-store",
      Connection: "keep-alive",
      "Content-Type": "text/event-stream; charset=utf-8",
    },
  });
}

function sanitizeAgentRequestPayload(payload: unknown) {
  if (!payload || typeof payload !== "object") {
    return payload;
  }

  const rawMessages = Array.isArray((payload as { messages?: unknown[] }).messages)
    ? (payload as { messages: unknown[] }).messages
    : [];

  return {
    ...(payload as Record<string, unknown>),
    messages: rawMessages.filter((message) => {
      if (!message || typeof message !== "object") {
        return false;
      }

      const content = "content" in message ? message.content : "";
      return typeof content === "string" && content.trim().length > 0;
    }),
  };
}

function dedupeSources(chunks: Pick<RetrievedAgentChunk, "path" | "title">[]) {
  return Array.from(
    new Map(chunks.map((chunk) => [chunk.path, { path: chunk.path, title: chunk.title }])).values(),
  );
}
