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
import { createLogger } from '../utils/logger.js';

const logger = createLogger('LOCAL-PROVIDER');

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
let _ollamaClient: OpenAI | null = null;

/** Resolve the OpenAI-compatible base URL without double-appending /v1. */
export function resolveLocalOpenAIBaseUrl(rawUrl: string = config.local.baseUrl): string {
  const trimmed = rawUrl.replace(/\/+$/, '');
  return trimmed.endsWith('/v1') ? trimmed : `${trimmed}/v1`;
}

/**
 * Resolve the strict local Ollama daemon base URL (never a remote cloud proxy
 * like openrouter.ai), normalized with `/v1` for OpenAI-compatible chat calls.
 */
export function resolveStrictOllamaBaseUrl(): string {
  const candidates = [config.claw.localModelUrl, config.local.baseUrl, 'http://127.0.0.1:11434'];
  for (const raw of candidates) {
    const trimmed = (raw || '').trim().replace(/\/v1\/?$/, '').replace(/\/+$/, '');
    if (!trimmed) continue;
    if (/openrouter\.ai|api\.openai\.com|api\.anthropic\.com|api\.mistral\.ai/i.test(trimmed)) continue;
    return `${trimmed}/v1`;
  }
  return 'http://127.0.0.1:11434/v1';
}

/** Resolve the bare HTTP origin for Ollama native endpoints (`/api/tags`). */
export function resolveStrictOllamaOrigin(): string {
  return resolveStrictOllamaBaseUrl().replace(/\/v1\/?$/, '');
}

/** True when configured against a remote OpenAI-compatible endpoint (e.g. OpenRouter) rather than local Ollama. */
export function isRemoteOpenAICompat(rawUrl: string = config.local.baseUrl): boolean {
  if (config.local.apiKey) return true;
  const trimmed = rawUrl.replace(/\/+$/, '');
  if (trimmed.endsWith('/v1')) return true;
  return !/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(trimmed);
}

/**
 * Dedicated client pinned strictly to the local Ollama daemon (zero cloud API key).
 */
export function getStrictOllamaClient(): OpenAI {
  if (!_ollamaClient) {
    _ollamaClient = new OpenAI({
      apiKey: 'ollama',
      baseURL: resolveStrictOllamaBaseUrl(),
    });
  }
  return _ollamaClient;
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
  reasoningEffort?: 'none' | 'low' | 'medium' | 'high';
  /** Optional override for request timeout in ms. Local models can be slow. */
  timeoutMs?: number;
  /** Optional AbortSignal to cancel in-flight requests and retry backoff immediately on session halt. */
  signal?: AbortSignal;
  /** When true, pin this call to `options.model` without rotating to `fallbackModels` (used by Dissent/Quorum seats). */
  disableFallback?: boolean;
  /** When true, route strictly to the local Ollama daemon (`resolveStrictOllamaBaseUrl()`), never to remote OpenAI-compat endpoints like OpenRouter. */
  forceLocalOllama?: boolean;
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
  const strictOllama = Boolean(options.forceLocalOllama);
  const client = strictOllama ? getStrictOllamaClient() : getLocalClient();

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

  const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504, 520, 522, 523, 524]);
  const remoteCompat = strictOllama ? false : isRemoteOpenAICompat();
  const disableFallback = strictOllama || Boolean(options.disableFallback);
  const configuredFallbacks = remoteCompat && !disableFallback ? (config.local.fallbackModels ?? []) : [];
  const modelChain = [
    options.model,
    ...configuredFallbacks.filter(m => m && m !== options.model),
  ];
  const maxAttempts = disableFallback ? (strictOllama ? 1 : 2) : Math.max(4, modelChain.length + 1);
  const firstTokenTimeoutMs = config.local.firstTokenTimeoutMs ?? 75_000;
  let response: OpenAI.Chat.Completions.ChatCompletion | undefined;
  let streamedResult: LocalChatResult | undefined;
  let lastError: unknown;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (options.signal?.aborted) {
      throw new Error('Request aborted (session halted).');
    }
    const activeModel = modelChain[attempt % modelChain.length];
    const endpointLabel = remoteCompat
      ? `OpenAI-compatible endpoint (${activeModel})`
      : `Local Ollama (${activeModel})`;
    const attemptBody: OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming = {
      ...requestBody,
      model: activeModel,
    };

    const attemptController = new AbortController();
    let watchdogTimedOut = false;
    let watchdogTimer: ReturnType<typeof setTimeout> | undefined;
    const onParentAbort = () => attemptController.abort(options.signal?.reason);
    if (options.signal) {
      if (options.signal.aborted) {
        throw new Error('Request aborted (session halted).');
      }
      options.signal.addEventListener('abort', onParentAbort, { once: true });
    }
    const armWatchdog = (ms: number) => {
      if (watchdogTimer) clearTimeout(watchdogTimer);
      watchdogTimer = setTimeout(() => {
        watchdogTimedOut = true;
        attemptController.abort(new Error(`First-token/idle timeout after ${ms}ms on ${activeModel}`));
      }, ms);
    };
    const clearWatchdog = () => {
      if (watchdogTimer) {
        clearTimeout(watchdogTimer);
        watchdogTimer = undefined;
      }
    };

    try {
      if (remoteCompat) {
        // Arm a fast first-token watchdog (default 75s) so congested :free models
        // fail over promptly instead of waiting 5 minutes for an upstream 504.
        armWatchdog(firstTokenTimeoutMs);

        const stream = await client.chat.completions.create(
          {
            ...attemptBody,
            stream: true,
            stream_options: { include_usage: true },
          },
          { timeout: options.timeoutMs ?? 3_600_000, signal: attemptController.signal },
        );

        const contentParts: string[] = [];
        const reasoningParts: string[] = [];
        const toolCallMap = new Map<
          number,
          { id: string; type: 'function'; function: { name: string; arguments: string } }
        >();
        let finishReason: string | null = null;
        let streamModel = activeModel;
        let streamUsage: OpenAI.Completions.CompletionUsage | undefined;
        let receivedFirstMeaningfulDelta = false;

        for await (const chunk of stream) {
          if (options.signal?.aborted) {
            throw new Error('Request aborted (session halted).');
          }
          const embeddedErr = (chunk as unknown as {
            error?: { message?: string; code?: number | string };
          }).error;
          if (embeddedErr) {
            const embeddedCode = typeof embeddedErr.code === 'number' ? embeddedErr.code : undefined;
            const streamErr = new Error(
              `${endpointLabel} stream error (code ${embeddedErr.code ?? 'unknown'}: ${embeddedErr.message ?? 'unknown error'})`
            );
            if (embeddedCode !== undefined) {
              Object.assign(streamErr, { status: embeddedCode });
            }
            throw streamErr;
          }

          if (chunk.model) streamModel = chunk.model;
          if (chunk.usage) streamUsage = chunk.usage;

          const deltaChoice = chunk.choices?.[0];
          if (!deltaChoice) continue;

          if (deltaChoice.finish_reason) {
            finishReason = deltaChoice.finish_reason;
          }
          const rawDelta = deltaChoice.delta as typeof deltaChoice.delta & { reasoning?: string };
          if (rawDelta?.reasoning) {
            if (!receivedFirstMeaningfulDelta) receivedFirstMeaningfulDelta = true;
            armWatchdog(180_000);
            reasoningParts.push(rawDelta.reasoning);
          }
          if (deltaChoice.delta?.content) {
            if (!receivedFirstMeaningfulDelta) receivedFirstMeaningfulDelta = true;
            armWatchdog(180_000);
            contentParts.push(deltaChoice.delta.content);
          }
          if (deltaChoice.delta?.tool_calls) {
            if (!receivedFirstMeaningfulDelta) receivedFirstMeaningfulDelta = true;
            armWatchdog(180_000);
            for (const tc of deltaChoice.delta.tool_calls) {
              const idx = tc.index ?? 0;
              let entry = toolCallMap.get(idx);
              if (!entry) {
                entry = { id: '', type: 'function', function: { name: '', arguments: '' } };
                toolCallMap.set(idx, entry);
              }
              if (tc.id) entry.id = tc.id;
              if (tc.function?.name) entry.function.name += tc.function.name;
              if (tc.function?.arguments) entry.function.arguments += tc.function.arguments;
            }
          }
        }
        clearWatchdog();

        const toolCalls = [...toolCallMap.entries()]
          .sort((a, b) => a[0] - b[0])
          .map(([, tc]) => tc);

        if (contentParts.length === 0 && toolCalls.length === 0 && !finishReason) {
          const emptyErr = new Error(
            `${endpointLabel} returned an empty stream — response may have been rate-limited, filtered, or dropped.`
          );
          Object.assign(emptyErr, { status: 503 });
          throw emptyErr;
        }

        const pricing = LOCAL_PRICING[activeModel] ?? DEFAULT_LOCAL_PRICING;
        const inputTokens = streamUsage?.prompt_tokens ?? 0;
        const outputTokens = streamUsage?.completion_tokens ?? 0;
        const cost = (inputTokens * pricing.input / 1_000_000) +
                     (outputTokens * pricing.output / 1_000_000);

        const assembledMessage: OpenAI.Chat.Completions.ChatCompletionMessage = {
          role: 'assistant',
          content: contentParts.length > 0 ? contentParts.join('') : null,
          refusal: null,
          ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
        };
        if (reasoningParts.length > 0) {
          Object.assign(assembledMessage, { reasoning: reasoningParts.join('') });
        }

        streamedResult = {
          message: assembledMessage,
          usage: streamUsage,
          finishReason,
          model: streamModel,
          cost,
        };
        break;
      }

      const candidate = await client.chat.completions.create(attemptBody, {
        timeout: options.timeoutMs ?? 3_600_000,
        signal: attemptController.signal,
      });

      // OpenRouter frequently returns HTTP 200 with an embedded `{ error: { code, message } }`
      // and no `choices` array when an upstream (:free or busy) provider rate-limits or drops.
      if (!candidate.choices || candidate.choices.length === 0) {
        const embeddedErr = (candidate as unknown as {
          error?: { message?: string; code?: number | string; metadata?: unknown };
        }).error;
        const embeddedCode = typeof embeddedErr?.code === 'number' ? embeddedErr.code : undefined;
        const detail = embeddedErr?.message
          ? ` (code ${embeddedErr.code ?? 'unknown'}: ${embeddedErr.message})`
          : ' — response may have been rate-limited, filtered, or empty.';
        const emptyErr = new Error(`${endpointLabel} returned no choices${detail}`);
        Object.assign(emptyErr, { status: embeddedCode ?? 503 });
        throw emptyErr;
      }

      response = candidate;
      break;
    } catch (err) {
      clearWatchdog();
      if (options.signal?.aborted) {
        throw err;
      }
      const effectiveErr = watchdogTimedOut
        ? Object.assign(new Error(`${endpointLabel} stalled >${Math.round(firstTokenTimeoutMs / 1000)}s without tokens`), { status: 504 })
        : err;
      lastError = effectiveErr;
      const status =
        effectiveErr && typeof effectiveErr === 'object' && 'status' in effectiveErr && typeof (effectiveErr as { status: unknown }).status === 'number'
          ? (effectiveErr as { status: number }).status
          : undefined;
      const msg = effectiveErr instanceof Error ? effectiveErr.message.toLowerCase() : '';
      const hasFallbackPool = modelChain.length > 1;
      // Allow failover across candidate models even on 400/404 provider-unavailable errors on :free endpoints
      const retryable =
        watchdogTimedOut ||
        (status !== undefined && RETRYABLE_STATUS.has(status)) ||
        (hasFallbackPool && (status === 404 || status === 400)) ||
        msg.includes('rate limit') ||
        msg.includes('temporarily') ||
        msg.includes('timeout') ||
        msg.includes('stalled') ||
        msg.includes('aborted') ||
        msg.includes('econnreset') ||
        msg.includes('fetch failed');
      if (!retryable || attempt >= maxAttempts - 1) {
        logger.error('Chat completion failed (giving up)', {
          model: activeModel,
          attempt: attempt + 1,
          maxAttempts,
          status,
          error: effectiveErr instanceof Error ? effectiveErr.message : String(effectiveErr),
        });
        throw effectiveErr;
      }
      const nextModel = modelChain[(attempt + 1) % modelChain.length];
      const rotatingModel = nextModel !== activeModel;
      const delayMs = rotatingModel ? 500 : Math.min(2000 * Math.pow(2, attempt), 15_000);
      logger.warn(
        rotatingModel
          ? 'OpenRouter :free model failed/stalled — failing over to fallback model'
          : 'Transient chat completion error — retrying',
        {
          fromModel: activeModel,
          toModel: nextModel,
          attempt: attempt + 1,
          maxAttempts,
          status,
          delayMs,
          error: effectiveErr instanceof Error ? effectiveErr.message : String(effectiveErr),
        },
      );
      await new Promise(resolve => setTimeout(resolve, delayMs));
    } finally {
      clearWatchdog();
      if (options.signal) {
        options.signal.removeEventListener('abort', onParentAbort);
      }
    }
  }
  if (streamedResult) {
    return streamedResult;
  }
  if (!response || !response.choices || response.choices.length === 0) {
    throw lastError ?? new Error(`Chat completion failed without choices.`);
  }
  // end mfn request typing compatibility block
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
