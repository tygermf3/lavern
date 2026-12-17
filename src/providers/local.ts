/**
 * Local Provider — Thin wrapper around Ollama for on-device inference.
 *
 * Ollama exposes an OpenAI-compatible API at /v1, so we use the same
 * `openai` npm package with a swapped base URL — same code shape as
 * Mistral, different endpoint, zero API key.
 *
 * Use case: privilege-protected / confidential matters where no document
 * content can leave the host machine. The whole Lavern pipeline
 * (orchestrator + specialists + assembly + evaluator gate) runs against
 * the local Ollama daemon. Cost: $0 (electricity).
 */

import OpenAI from 'openai';
import { config } from '../config.js';

// ── Pricing ─────────────────────────────────────────────────────────────
// On-device inference is free at the API layer. We expose a zero
// pricing table so the spend tracker still reports per-call "cost"
// uniformly across providers (useful for showing "would have cost
// $X via Anthropic" comparisons).
export const LOCAL_PRICING: Record<string, { input: number; output: number }> = {
  'gemma3:27b':       { input: 0, output: 0 },
  'gemma3:12b':       { input: 0, output: 0 },
  'gemma3:4b':        { input: 0, output: 0 },
  'gemma3:1b':        { input: 0, output: 0 },
  'gemma2:2b':        { input: 0, output: 0 },
  'llama3.2:3b':      { input: 0, output: 0 },
};
const DEFAULT_LOCAL_PRICING = { input: 0, output: 0 };

// ── Client Singleton ────────────────────────────────────────────────────

let _client: OpenAI | null = null;

/** Resolve the OpenAI-compatible base URL without double-appending /v1. */
export function resolveLocalOpenAIBaseUrl(rawUrl: string = config.local.baseUrl): string {
  const trimmed = rawUrl.replace(/\/+$/, '');
  return trimmed.endsWith('/v1') ? trimmed : `${trimmed}/v1`;
}

/** True when configured against a remote OpenAI-compatible endpoint (e.g. OpenRouter) rather than local Ollama. */
export function isRemoteOpenAICompat(rawUrl: string = config.local.baseUrl): boolean {
  if (config.local.apiKey) return true;
  const trimmed = rawUrl.replace(/\/+$/, '');
  if (trimmed.endsWith('/v1')) return true;
  return !/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(trimmed);
}

/**
 * Get the local / OpenAI-compatible client (lazy-initialized).
 * Supports both local Ollama (dummy key) and OpenAI-compatible endpoints
 * like OpenRouter (via LAVERN_LOCAL_API_KEY or OPENROUTER_API_KEY).
 */
export function getLocalClient(): OpenAI {
  if (!_client) {
    const baseURL = resolveLocalOpenAIBaseUrl();
    const isOpenRouter = /openrouter\.ai/i.test(baseURL);
    _client = new OpenAI({
      apiKey: config.local.apiKey || 'ollama',
      baseURL,
      ...(isOpenRouter
        ? {
            defaultHeaders: {
              'HTTP-Referer': config.baseUrl,
              'X-Title': 'Lavern',
            },
          }
        : {}),
    });
  }
  return _client;
}

// ── Health check (call before dispatch) ────────────────────────────────

/**
 * Probe the configured endpoint to confirm it's reachable.
 * - Local Ollama: checks /api/tags and verifies the model is pulled.
 * - Remote OpenAI-compatible (e.g. OpenRouter): verifies API key (if OpenRouter)
 *   and probes GET /models.
 * Returns null on success, or an error message string.
 */
export async function checkLocalReady(modelName?: string): Promise<string | null> {
  if (isRemoteOpenAICompat()) {
    const baseUrl = resolveLocalOpenAIBaseUrl();
    if (/openrouter\.ai/i.test(baseUrl) && !config.local.apiKey) {
      return 'OPENROUTER_API_KEY (or LAVERN_LOCAL_API_KEY) is missing. Add your OpenRouter key to .env and restart.';
    }
    const url = `${baseUrl}/models`;
    try {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 6000);
      const headers: Record<string, string> = {};
      if (config.local.apiKey) {
        headers['Authorization'] = `Bearer ${config.local.apiKey}`;
      }
      const res = await fetch(url, { headers, signal: controller.signal });
      clearTimeout(t);
      if (res.status === 401 || res.status === 403) {
        return `Endpoint rejected API key (HTTP ${res.status}) at ${url}. Check OPENROUTER_API_KEY / LAVERN_LOCAL_API_KEY in .env.`;
      }
      if (!res.ok) {
        return `OpenAI-compatible endpoint responded HTTP ${res.status} at ${url}.`;
      }
      return null;
    } catch (err) {
      return `OpenAI-compatible endpoint unreachable at ${url} — ${err instanceof Error ? err.message : String(err)}`;
    }
  }

  const url = `${config.local.baseUrl.replace(/\/$/, '')}/api/tags`;
  try {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 4000);
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(t);
    if (!res.ok) {
      return `Ollama daemon responded ${res.status} at ${url}. Is it running? Open the Ollama menu-bar app.`;
    }
    if (!modelName) return null;
    const data = await res.json() as { models?: Array<{ name?: string }> };
    const models = (data.models ?? []).map(m => m.name ?? '');
    const present = models.some(m => m === modelName || m.startsWith(`${modelName}:`));
    if (!present) {
      return `Ollama daemon is running but model "${modelName}" is not pulled. Run: ollama pull ${modelName}`;
    }
    return null;
  } catch (err) {
    return `Ollama daemon unreachable at ${url} — ${err instanceof Error ? err.message : String(err)}. Open the Ollama menu-bar app.`;
  }
}

// ── Types ───────────────────────────────────────────────────────────────

export interface LocalToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface LocalChatOptions {
  model: string;
  messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[];
  tools?: LocalToolDefinition[];
  toolChoice?: 'auto' | 'none' | 'required';
  temperature?: number;
  maxTokens?: number;
  /** Optional reasoning effort for models that support it. */
  reasoningEffort?: 'none' | 'low' | 'medium' | 'high';  /** Optional override for request timeout in ms. Local models can be slow. */
  timeoutMs?: number;
}

export interface LocalChatResult {
  message: OpenAI.Chat.Completions.ChatCompletionMessage;
  usage: OpenAI.Completions.CompletionUsage | undefined;
  finishReason: string | null;
  model: string;
  cost: number;
}

// ── Chat Completion ─────────────────────────────────────────────────────

/**
 * Run a single chat completion against Ollama (OpenAI-compatible).
 * Returns assistant message + usage. Caller handles tool execution.
 */
export async function localChat(options: LocalChatOptions): Promise<LocalChatResult> {
  const client = getLocalClient();

  // begin mfn request typing compatibility block
  const requestBody:
    OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming = {
      model: options.model,
      messages: options.messages,
      tools:
        options.tools as
          OpenAI.Chat.Completions.ChatCompletionTool[] | undefined,
      tool_choice:
        options.toolChoice ?? (options.tools ? 'auto' : undefined),
      temperature: options.temperature ?? 0.1,
      max_tokens: options.maxTokens ?? 4096,
    };

  // Preserve the explicit local-server option without changing its value.
  if (options.reasoningEffort !== undefined) {
    Object.assign(requestBody, {
      reasoning_effort: options.reasoningEffort,
    });
  }

  const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);
  const MAX_RETRIES = 3;
  let response: OpenAI.Chat.Completions.ChatCompletion | undefined;
  let lastError: unknown;

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      response = await client.chat.completions.create(requestBody, {
        timeout: options.timeoutMs ?? 3_600_000,
      });
      break;
    } catch (err) {
      lastError = err;
      const status =
        err && typeof err === 'object' && 'status' in err && typeof (err as { status: unknown }).status === 'number'
          ? (err as { status: number }).status
          : undefined;
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      const retryable =
        (status !== undefined && RETRYABLE_STATUS.has(status)) ||
        msg.includes('rate limit') ||
        msg.includes('temporarily') ||
        msg.includes('econnreset') ||
        msg.includes('fetch failed');
      if (!retryable || attempt >= MAX_RETRIES) {
        throw err;
      }
      const delayMs = Math.min(2000 * Math.pow(2, attempt), 15_000);
      await new Promise(resolve => setTimeout(resolve, delayMs));
    }
  }
  if (!response) {
    throw lastError ?? new Error('Local / OpenAI-compatible request failed without a response.');
  }
  // end mfn request typing compatibility block
  if (!response.choices || response.choices.length === 0) {
    throw new Error('Local Ollama returned no choices — response may have been filtered or empty.');
  }
  const choice = response.choices[0];
  const usage = response.usage;

  // Cost is $0 on-device, but compute tokens for telemetry parity.
  const pricing = LOCAL_PRICING[options.model] ?? DEFAULT_LOCAL_PRICING;
  const inputTokens = usage?.prompt_tokens ?? 0;
  const outputTokens = usage?.completion_tokens ?? 0;
  const cost = (inputTokens * pricing.input / 1_000_000) +
               (outputTokens * pricing.output / 1_000_000);

  return {
    message: choice.message,
    usage,
    finishReason: choice.finish_reason,
    model: response.model,
    cost,
  };
}
