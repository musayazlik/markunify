/**
 * Where AI sorting sends its prompts: pure helpers, no browser APIs.
 *
 * - `openrouter`: OpenRouter (any of its models, web research, cost reporting).
 * - `anthropic`: Claude through the Anthropic API with the user's own API key
 *   (pay-as-you-go; a Claude plan runs through the MCP server instead).
 * - `custom`: any OpenAI-compatible chat-completions endpoint the user runs or
 *   trusts (Ollama, LM Studio, vLLM, llama.cpp, a self-hosted gateway).
 * - `builtin`: the browser's own on-device model (Chrome's Gemini Nano through
 *   the Prompt API). Nothing leaves the device.
 */

export type AiProvider = 'openrouter' | 'anthropic' | 'custom' | 'builtin';
export const AI_PROVIDERS: readonly AiProvider[] = ['openrouter', 'anthropic', 'custom', 'builtin'];

/** An OpenAI-compatible API. */
export interface Endpoint {
  /** Base URL without a trailing slash, e.g. "http://localhost:11434/v1". */
  base: string;
  /** Host permission pattern for it (match patterns have no port). */
  origin: string;
  /** Shown in messages, e.g. "localhost:11434". */
  label: string;
  /** OpenRouter: attribution headers, server tools and cost reporting. */
  openRouter: boolean;
}

export const OPENROUTER_ENDPOINT: Endpoint = {
  base: 'https://openrouter.ai/api/v1',
  origin: 'https://openrouter.ai/*',
  label: 'OpenRouter',
  openRouter: true,
};

export const ANTHROPIC_ENDPOINT: Endpoint = {
  base: 'https://api.anthropic.com',
  origin: 'https://api.anthropic.com/*',
  label: 'Anthropic',
  openRouter: false,
};

/** Claude Opus 5.5: strong at research and judgement; any Claude model ID can be chosen in Settings. */
export const DEFAULT_ANTHROPIC_MODEL = 'claude-opus-5-5';
/** The Claude models Settings offers before "Test" has asked Anthropic which ones the key can use. */
export const CLAUDE_MODELS: readonly { id: string; name: string }[] = [
  { id: 'claude-opus-5-5', name: 'Claude Opus 5.5' },
  { id: 'claude-fable-5-2', name: 'Claude Fable 5.2' },
  { id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5' },
  { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5' },
];
/** A Claude model ID as the Anthropic API names it, e.g. "claude-opus-5-5". */
export const ANTHROPIC_MODEL = /^claude-[a-z0-9][\w.-]{0,79}$/;
/** Anthropic API keys start with "sk-ant-". */
export const ANTHROPIC_KEY = /^sk-ant-[\w-]{20,300}$/;

export const MAX_ENDPOINT_LENGTH = 300;

/** Local OpenAI-compatible servers Settings fills in with one click (default ports). */
export interface EndpointPreset {
  id: string;
  /** Product name, shown as is in every language. */
  name: string;
  base: string;
  /** The server asks for an API key (9router: one made in its dashboard). */
  needsKey: boolean;
}

export const ENDPOINT_PRESETS: readonly EndpointPreset[] = [
  // 9router: one local endpoint in front of many providers and subscriptions.
  { id: '9router', name: '9router', base: 'http://localhost:20128/v1', needsKey: true },
  { id: 'ollama', name: 'Ollama', base: 'http://localhost:11434/v1', needsKey: false },
  { id: 'lmstudio', name: 'LM Studio', base: 'http://localhost:1234/v1', needsKey: false },
];

/** The preset a saved base address belongs to, if any. */
export function endpointPreset(base: string): EndpointPreset | undefined {
  const e = parseEndpoint(base);
  return e ? ENDPOINT_PRESETS.find((p) => p.base === e.base) : undefined;
}

/**
 * Reads the base URL typed in Settings. Only http(s), no credentials, query or
 * fragment (a key belongs in the key field, not in the address). Returns
 * undefined when the address cannot be used.
 */
export function parseEndpoint(input: string): Endpoint | undefined {
  const text = input.trim();
  if (!text || text.length > MAX_ENDPOINT_LENGTH) return undefined;
  let u: URL;
  try {
    u = new URL(text);
  } catch {
    return undefined;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return undefined;
  if (u.username || u.password || u.search || u.hash || !u.hostname) return undefined;
  const path = u.pathname.replace(/\/+$/, '');
  // Typing the full chat URL is a common slip: keep only the base.
  const base = `${u.protocol}//${u.host}${path.replace(/\/chat\/completions$/i, '')}`;
  return {
    base,
    origin: `${u.protocol}//${u.hostname}/*`,
    label: u.host,
    openRouter: u.hostname === 'openrouter.ai',
  };
}

/** True for addresses on this computer or a private network, where plain http is expected. */
export function isLocalEndpoint(e: Endpoint): boolean {
  const host = new URL(e.base).hostname.replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host === '::1') return true;
  const v4 = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(host);
  if (!v4) return /^f[cd][0-9a-f]{2}:/i.test(host) || /^fe80:/i.test(host);
  const [a, b] = [Number(v4[1]), Number(v4[2])];
  return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 100 && b >= 64 && b <= 127);
}

/** Model names of local servers: "llama3.2:3b", "qwen/qwen3-8b", "Meta-Llama-3.1-8B-Instruct-Q4_K_M.gguf". */
export const ENDPOINT_MODEL = /^[\w.:/@+-]{1,200}$/;

/** Model IDs from an OpenAI-compatible `GET /models` answer ({ data: [{ id }] }). */
export function parseModelIds(body: unknown): string[] {
  const data = (body as { data?: unknown } | undefined)?.data ?? (body as { models?: unknown } | undefined)?.models;
  if (!Array.isArray(data)) return [];
  const ids = new Set<string>();
  for (const m of data) {
    const id = (m as { id?: unknown; name?: unknown } | null)?.id ?? (m as { name?: unknown } | null)?.name;
    if (typeof id === 'string' && ENDPOINT_MODEL.test(id)) ids.add(id);
    if (ids.size >= 500) break;
  }
  return [...ids].sort((a, b) => a.localeCompare(b));
}

/** Languages Chrome's built-in model reads and writes. */
const BUILTIN_LANGUAGES = ['en', 'es', 'ja', 'de', 'fr'] as const;
export type BuiltinLanguage = (typeof BUILTIN_LANGUAGES)[number];

/** The UI language if the built-in model supports it, English otherwise. */
export function builtinLanguage(uiLanguage: string): BuiltinLanguage {
  const base = uiLanguage.toLowerCase().split(/[-_]/)[0] ?? '';
  return (BUILTIN_LANGUAGES as readonly string[]).includes(base) ? (base as BuiltinLanguage) : 'en';
}

/** The on-device model has a small context: fewer folders are offered. */
export const BUILTIN_MAX_FOLDERS = 120;

/** Shown in the log as the model that decided. */
export const BUILTIN_MODEL_NAME = 'Chrome built-in AI';

/** Requests in flight at the same time during bulk sorting. */
export function parallelFor(provider: AiProvider): number {
  return provider === 'openrouter' || provider === 'anthropic' ? 3 : provider === 'custom' ? 2 : 1;
}
