/**
 * Catálogo dos provedores de IA suportados pela plataforma.
 * O padrão recomendado é o Google Gemini (mais barato e eficiente).
 */

export type AiProviderId =
  | "gemini"
  | "openai"
  | "claude"
  | "perplexity"
  | "grok"
  | "openrouter";

export interface AiModelOption {
  id: string;
  label: string;
  badge?: string;
}

export interface AiProviderMeta {
  id: AiProviderId;
  name: string;
  tagline: string;
  authUrl: string;
  authSteps: string[];
  defaultBaseUrl: string;
  defaultModel: string;
  keyPlaceholder: string;
  models: AiModelOption[];
}

export const AI_PROVIDERS: AiProviderMeta[] = [
  {
    id: "gemini",
    name: "Google Gemini",
    tagline: "Padrão recomendado — menor custo e alta velocidade para atendimento em escala.",
    authUrl: "https://aistudio.google.com/apikey",
    authSteps: [
      "Acesse o Google AI Studio pelo botão acima e faça login com sua conta Google.",
      "Clique em 'Create API Key' e selecione (ou crie) um projeto.",
      "Copie a chave gerada (começa com AIza...) e cole abaixo.",
    ],
    defaultBaseUrl: "https://generativelanguage.googleapis.com/v1beta",
    defaultModel: "gemini-2.5-flash-lite",
    keyPlaceholder: "AIzaSy...",
    models: [
      { id: "gemini-2.5-flash-lite", label: "Gemini 2.5 Flash-Lite", badge: "Mais barato e eficiente" },
      { id: "gemini-2.5-flash", label: "Gemini 2.5 Flash", badge: "Equilibrado" },
      { id: "gemini-2.5-pro", label: "Gemini 2.5 Pro", badge: "Alta complexidade" },
      { id: "gemini-2.0-flash", label: "Gemini 2.0 Flash" },
    ],
  },
  {
    id: "openai",
    name: "OpenAI",
    tagline: "Modelos GPT-4o / GPT-4.1 para respostas consultivas e raciocínio geral.",
    authUrl: "https://platform.openai.com/api-keys",
    authSteps: [
      "Acesse OpenAI Platform > API Keys.",
      "Clique em 'Create new secret key', dê um nome (ex: NexusReply) e copie a chave.",
      "Verifique se há créditos de faturamento ativos em Billing.",
    ],
    defaultBaseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-4o-mini",
    keyPlaceholder: "sk-proj-...",
    models: [
      { id: "gpt-4o-mini", label: "GPT-4o mini", badge: "Econômico" },
      { id: "gpt-4.1-mini", label: "GPT-4.1 mini" },
      { id: "gpt-4.1-nano", label: "GPT-4.1 nano", badge: "Ultra rápido" },
      { id: "gpt-4o", label: "GPT-4o" },
    ],
  },
  {
    id: "claude",
    name: "Anthropic Claude",
    tagline: "Excelente naturalidade em português, empatia e aderência a instruções.",
    authUrl: "https://console.anthropic.com/settings/keys",
    authSteps: [
      "Acesse Anthropic Console > API Keys.",
      "Clique em 'Create Key' e copie a chave (começa com sk-ant-...).",
      "Certifique-se de ter saldo pré-pago em Billing.",
    ],
    defaultBaseUrl: "https://api.anthropic.com/v1",
    defaultModel: "claude-3-5-haiku-latest",
    keyPlaceholder: "sk-ant-api03-...",
    models: [
      { id: "claude-3-5-haiku-latest", label: "Claude 3.5 Haiku", badge: "Mais barato" },
      { id: "claude-sonnet-4-20250514", label: "Claude Sonnet 4", badge: "Alta qualidade" },
      { id: "claude-3-7-sonnet-latest", label: "Claude 3.7 Sonnet" },
    ],
  },
  {
    id: "perplexity",
    name: "Perplexity",
    tagline: "Modelos Sonar com busca web em tempo real integrada.",
    authUrl: "https://www.perplexity.ai/settings/api",
    authSteps: [
      "Acesse Perplexity Settings > API.",
      "Adicione créditos na conta API e clique em 'Generate' para criar sua chave.",
      "Cole a chave gerada (começa com pplx-...) abaixo.",
    ],
    defaultBaseUrl: "https://api.perplexity.ai",
    defaultModel: "sonar",
    keyPlaceholder: "pplx-...",
    models: [
      { id: "sonar", label: "Sonar", badge: "Mais barato" },
      { id: "sonar-pro", label: "Sonar Pro" },
      { id: "sonar-reasoning", label: "Sonar Reasoning" },
    ],
  },
  {
    id: "grok",
    name: "xAI Grok",
    tagline: "Modelos Grok da xAI com baixa latência e respostas diretas.",
    authUrl: "https://console.x.ai/",
    authSteps: [
      "Acesse o xAI Console e entre na seção API Keys.",
      "Clique em 'Create API key' e copie a chave gerada (xai-...).",
      "Garanta que o faturamento da equipe esteja ativo.",
    ],
    defaultBaseUrl: "https://api.x.ai/v1",
    defaultModel: "grok-3-mini",
    keyPlaceholder: "xai-...",
    models: [
      { id: "grok-3-mini", label: "Grok 3 Mini", badge: "Mais barato" },
      { id: "grok-3", label: "Grok 3" },
      { id: "grok-2-latest", label: "Grok 2 Latest" },
    ],
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    tagline: "Gateway unificado com acesso a dezenas de modelos com uma única chave.",
    authUrl: "https://openrouter.ai/keys",
    authSteps: [
      "Acesse OpenRouter > Keys.",
      "Clique em 'Create Key' e copie o token (sk-or-v1-...).",
      "Escolha o modelo desejado (ex: google/gemini-2.5-flash-lite).",
    ],
    defaultBaseUrl: "https://openrouter.ai/api/v1",
    defaultModel: "google/gemini-2.5-flash-lite",
    keyPlaceholder: "sk-or-v1-...",
    models: [
      { id: "google/gemini-2.5-flash-lite", label: "Gemini 2.5 Flash-Lite (via OR)", badge: "Mais barato" },
      { id: "google/gemini-2.5-flash", label: "Gemini 2.5 Flash (via OR)" },
      { id: "anthropic/claude-3.5-haiku", label: "Claude 3.5 Haiku (via OR)" },
      { id: "openai/gpt-4o-mini", label: "GPT-4o mini (via OR)" },
      { id: "meta-llama/llama-3.3-70b-instruct", label: "Llama 3.3 70B (via OR)" },
    ],
  },
];

export const AI_PROVIDER_MAP: Record<AiProviderId, AiProviderMeta> = Object.fromEntries(
  AI_PROVIDERS.map((p) => [p.id, p]),
) as Record<AiProviderId, AiProviderMeta>;

export function isAiProviderId(v: string): v is AiProviderId {
  return v in AI_PROVIDER_MAP;
}
