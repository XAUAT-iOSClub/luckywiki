import { getDictionary } from "@/lib/i18n/get-dictionary";
import { createAgentRouteResponse } from "@/lib/agent/route";
import { checkAgentRateLimit } from "@/lib/agent/rate-limit";
import { streamAgentAnswer } from "@/lib/agent/openai";
import {
  findSuggestedAgentSources,
  retrieveRelevantAgentChunks,
} from "@/lib/agent/search";

export async function POST(request: Request) {
  return createAgentRouteResponse(request, {
    checkRateLimit: () => checkAgentRateLimit(request),
    getDictionary,
    retrieveRelevantChunks: retrieveRelevantAgentChunks,
    findSuggestedSources: findSuggestedAgentSources,
    streamAnswer: streamAgentAnswer,
  });
}
