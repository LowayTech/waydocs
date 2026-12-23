// Waydocs: the AI's models and limits, as they are where the Cloudflare project's variables say nothing else. The keys
// are never here: they are the project's secrets (loway/api/worker.js).
// Only what costs nothing goes in: Gemini's free tier and OpenRouter's `:free` models (loway/tests/ai.test.mjs refuses any other).
//
// `limit`: requests a day, the whole team's together (a provider counts by project, not by person). `image`: it takes pictures.
// `half`: so few that one person gets half of them at most (each is counted apart, so the others aren't).
// `chars`: the longest request it takes. `until`: the day (UTC) the provider takes it away; it is not offered from then on.
// The first of the list is what a person who never chose gets: the ones with the most requests come first.
//
// Gemini's limits are its free tier's as read on 2026-12-22 (Google publishes none in its docs: each project's are at
// aistudio.google.com/rate-limit), each model with its own, over at midnight Pacific.
// OpenRouter's free models share one count, `shared`: 50 a day, 1000 once the account has bought 10 credits, over at
// 00:00 UTC. `list`, `ids`: the variable with the models, and what an id there has to look like. `person`: how many of those one person can use, so one alone doesn't take the day from the others.
//
// The variables: GEMINI_MODELS and OPENROUTER_MODELS (ids and commas) replace a provider's list, in the order given, which
// is also the one "Automático" follows; AI_LIMITS, e.g. {"gemini-3.8-flash": 8, "openrouter": 1000, "person": 100}.
export const PROVIDERS = {
  gemini: { name: "Gemini", key: "GEMINI_API_KEY", list: "GEMINI_MODELS", ids: /^(?:gemini|gemma)-[a-z0-9.-]+$/, zone: "America/Los_Angeles",
    url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
    models: {
      "gemini-3.5-flash-lite": { name: "Gemini 3.5 Flash-Lite", limit: 500, image: true },
      "gemini-3.1-flash-lite": { name: "Gemini 3.1 Flash-Lite", limit: 500, image: true },
      // 16 thousand tokens a minute: a longer request never goes through
      "gemma-4-31b-it": { name: "Gemma 4 31B", limit: 14400, image: true, chars: 40000 },
      "gemma-4-26b-a4b-it": { name: "Gemma 4 26B", limit: 14400, image: true, chars: 40000 },
      "gemini-4-hydrogen": { name: "Gemini 4 Hydrogen", limit: 20, half: true, image: true },
      "gemini-helium": { name: "Gemini Helium", limit: 20, half: true, image: true },
      "gemini-3.8-flash": { name: "Gemini 3.8 Flash", limit: 20, half: true, image: true },
      "gemini-3.6-flash": { name: "Gemini 3.6 Flash", limit: 20, half: true, image: true },
    } },
  openrouter: { name: "OpenRouter", key: "OPENROUTER_API_KEY", list: "OPENROUTER_MODELS", ids: /^[\w.~-]+\/[\w.-]+:free$|^openrouter\/free$/, zone: "UTC", shared: 50, person: 10,
    url: "https://openrouter.ai/api/v1/chat/completions",
    models: {
      auto: { name: "Automático", image: true },
      "z-ai/glm-5.3:free": { name: "GLM 5.3", until: "2027-01-07" },
      "nvidia/nemotron-3-ultra-550b-a55b:free": { name: "Nemotron 3 Ultra" },
      "google/gemma-4-31b-it:free": { name: "Gemma 4 31B", image: true },
      "openrouter/free": { name: "Sorteado entre os grátis", image: true },
    } },
};

// "Automático": the models tried in turn, each at most once, going on only when one is overloaded or down.
export const AUTO = {
  text: ["z-ai/glm-5.3:free", "nvidia/nemotron-3-ultra-550b-a55b:free", "openrouter/free"],
  image: ["google/gemma-4-31b-it:free", "openrouter/free"],
};

// characters a request can have, field by field; `image` as a data URL (the panel shrinks the picture until it fits)
export const LIMITS = { instruction: 4000, title: 300, text: 60000 };
// what was said before about the note goes along, the latest first, up to this many characters
export const HISTORY_CHARS = 40000;
export const IMAGE_CHARS = 900000;
// a model only the variables know, until AI_LIMITS says more
export const UNKNOWN_LIMIT = 20;
export const ANSWER_TOKENS = 16000;
