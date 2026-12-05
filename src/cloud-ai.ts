import type { ConversationTurn } from './ai-context';

export const geminiDefaultModel = 'gemini-3.8-flash';

export type CloudConfig = { model: string; key: string };
export type AiSettingsView = { model: string; hasKey: boolean; defaultModel: string };
export type AiRun = { engine: 'gemini' | 'windows' };

export type ModelTool = {
  type: 'function';
  function: { name: string; description: string; parameters: Record<string, unknown> };
};
export type ModelMessage = {
  content?: string;
  tool_calls?: { function?: { name?: string; arguments?: Record<string, unknown> } }[];
};

export function isCloudModel(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z0-9][a-z0-9._:-]{0,119}$/i.test(value);
}

function parseArguments(value: unknown): Record<string, unknown> | undefined {
  if (typeof value === 'string') value = JSON.parse(value);
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

export async function chatCloud(
  config: CloudConfig,
  system: string,
  prompt: string,
  tools: ModelTool[] = [],
  maxTokens = 1536,
  history: ConversationTurn[] = [],
  temperature?: number,
): Promise<ModelMessage> {
  const response = await fetch('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(20_000),
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + config.key,
    },
    body: JSON.stringify({
      model: config.model,
      max_tokens: maxTokens,
      ...(temperature !== undefined ? { temperature } : {}),
      messages: [{ role: 'system', content: system }, ...history, { role: 'user', content: prompt }],
      ...(tools.length ? { tools } : {}),
    }),
  });
  if (!response.ok) throw new Error('Gemini returned HTTP ' + response.status + '.');
  const data = await response.json() as { choices?: { finish_reason?: string; message?: {
    content?: string; tool_calls?: { function?: { name?: string; arguments?: unknown } }[];
  } }[] };
  const choice = data.choices?.[0];
  if (!choice?.message || choice.finish_reason === 'length' || choice.finish_reason === 'content_filter') {
    throw new Error('Incomplete Gemini response.');
  }
  return {
    content: choice.message.content,
    tool_calls: choice.message.tool_calls?.map(call => ({
      function: { name: call.function?.name, arguments: parseArguments(call.function?.arguments) },
    })),
  };
}
