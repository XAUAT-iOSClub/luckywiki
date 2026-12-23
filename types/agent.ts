export type AgentLocale = "zh" | "en";

export type AgentChatMessage = {
  role: "user" | "assistant";
  content: string;
};

export type AgentSource = {
  path: string;
  title: string;
};

export type RetrievedAgentChunk = AgentSource & {
  heading: string | null;
  content: string;
  score: number;
};

export type AgentToolCallEvent = {
  name: string;
  label: string;
  summary: string;
};

export type StreamAgentAnswerInput = {
  locale: AgentLocale;
  context: Array<{
    title: string;
    path: string;
    heading: string | null;
    content: string;
    /** Retrieval confidence. Missing values are treated as confident. */
    score?: number;
  }>;
  messages: AgentChatMessage[];
  onDelta: (delta: string) => void;
  onToolCall?: (event: AgentToolCallEvent) => void;
  signal?: AbortSignal;
};

/** Request limits shared by the chat client and `/api/agent`. */
export const AGENT_MAX_MESSAGES = 12;
export const AGENT_MAX_MESSAGE_CHARS = 4_000;
