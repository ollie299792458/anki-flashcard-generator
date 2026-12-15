import dns from "node:dns";
dns.setDefaultResultOrder("ipv4first");
import { GoogleGenAI } from "@google/genai";

const REQUEST_TIMEOUT_MS = 25_000;
const ALLOWED_MODELS = new Set([
  "gemini-3.5-flash-lite",
  "gemini-4-hydrogen",
  "gemini-4-neon",
]);

function getCandidateModels(preferredModel) {
  const preferred = String(preferredModel ?? "").trim();
  const primary = process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";
  const candidates = [];
  if (preferred && ALLOWED_MODELS.has(preferred)) {
    candidates.push(preferred);
  }
  candidates.push(primary, "gemini-4-hydrogen");
  return [...new Set(candidates)];
}

function getScriptInstruction(script, isInfer = false) {
  if (script === "simplified") {
    return isInfer
      ? "Always output Chinese words in Simplified Chinese (简体中文)."
      : "Write all Chinese sentences in Simplified Chinese (简体中文).";
  }
  if (script === "traditional") {
    return isInfer
      ? "Always output Chinese words in Traditional Chinese (繁體中文)."
      : "Write all Chinese sentences in Traditional Chinese (繁體中文).";
  }
  return isInfer
    ? "Preserve Simplified or Traditional script if Chinese is provided; default to Simplified Chinese when inferring from English."
    : "Match the user's Chinese script (Simplified vs Traditional characters) consistently in every sentence.";
}

function isRetryableFallbackError(err) {
  const status = err?.status ?? err?.statusCode;
  if (status === 429 || status === 503 || status === 504) {
    return true;
  }
  const msg = String(err?.message ?? "").toLowerCase();
  return (
    err?.name === "TimeoutError" ||
    err?.name === "AbortError" ||
    err?.name === "RequestTimeoutError" ||
    msg.includes("503") ||
    msg.includes("429") ||
    msg.includes("service_unavailable") ||
    msg.includes("high demand") ||
    msg.includes("timeout")
  );
}

const FLASHCARD_SCHEMA = {
  type: "object",
  properties: {
    target_word: {
      type: "string",
      description: "The exact Chinese target word or phrase provided by the user.",
    },
    target_pinyin: {
      type: "string",
      description: "Tone-marked pinyin for the target word with standard spacing.",
    },
    target_meaning: {
      type: "string",
      description: "Concise English meaning of the target word.",
    },
    cards: {
      type: "array",
      description: "Generated example sentence flashcards using the target word.",
      items: {
        type: "object",
        properties: {
          hanzi: {
            type: "string",
            description: "Natural Chinese sentence containing the exact target word.",
          },
          pinyin: {
            type: "string",
            description: "Full sentence in tone-marked pinyin with natural word spacing.",
          },
          english: {
            type: "string",
            description: "Natural, idiomatic English translation of the sentence.",
          },
          usage_note: {
            type: "string",
            description: "One short sentence noting grammar, tone, or context for the word in this sentence.",
          },
        },
        required: ["hanzi", "pinyin", "english", "usage_note"],
      },
    },
  },
  required: ["target_word", "target_pinyin", "target_meaning", "cards"],
};

const INFER_SCHEMA = {
  type: "object",
  properties: {
    pairs: {
      type: "array",
      description: "Normalized and inferred Chinese/English word pairs in the exact input order.",
      items: {
        type: "object",
        properties: {
          word: { type: "string", description: "Chinese word or phrase." },
          pinyin: { type: "string", description: "Tone-marked pinyin." },
          translation: { type: "string", description: "Concise English translation." },
          inferred_side: { type: "string", enum: ["chinese", "english", "none"] },
        },
        required: ["word", "pinyin", "translation", "inferred_side"],
      },
    },
  },
  required: ["pairs"],
};

const DIFFICULTY_GUIDANCE = {
  beginner: "HSK 1-2 level: short, high-frequency vocabulary and straightforward everyday sentence structures.",
  intermediate: "HSK 3-4 level: natural conversational and descriptive sentences with varied grammar patterns.",
  advanced: "HSK 5-6 level: nuanced, idiomatic, or formal/literary phrasing with richer context.",
};

function requireApiKey() {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    const err = new Error(
      "GEMINI_API_KEY is not configured. Copy .env.example to .env and set your Gemini API key."
    );
    err.statusCode = 500;
    err.code = "MISSING_API_KEY";
    throw err;
  }
  return apiKey;
}

async function callGeminiStructured({ systemInstruction, input, schema, model: preferredModel }) {
  const apiKey = requireApiKey();
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { timeout: REQUEST_TIMEOUT_MS },
  });

  const models = getCandidateModels(preferredModel);
  let interaction = null;
  let lastError = null;

  for (let i = 0; i < models.length; i++) {
    const model = models[i];
    const hasMore = i < models.length - 1;
    try {
      interaction = await ai.interactions.create(
        {
          model,
          store: false,
          system_instruction: systemInstruction,
          input,
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema,
          },
        },
        {
          timeout_ms: REQUEST_TIMEOUT_MS,
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
          retries: { strategy: "none" },
        }
      );
      break;
    } catch (err) {
      lastError = err;
      if (hasMore && isRetryableFallbackError(err)) {
        continue;
      }
      const wrapped = new Error(
        `Gemini API request failed (${model}): ${err?.message || "Unknown error"}`
      );
      wrapped.statusCode =
        typeof err?.status === "number" && err.status >= 400 ? err.status : 502;
      wrapped.code = "GEMINI_UPSTREAM_ERROR";
      throw wrapped;
    }
  }

  if (!interaction) {
    const wrapped = new Error(
      `Gemini API request failed: ${lastError?.message || "All models failed"}`
    );
    wrapped.statusCode = 502;
    wrapped.code = "GEMINI_UPSTREAM_ERROR";
    throw wrapped;
  }

  if (!interaction.output_text) {
    throw new Error("Gemini returned an empty response.");
  }

  return JSON.parse(interaction.output_text);
}

/**
 * Generates Chinese sentence flashcards using the Gemini Interactions API.
 * Completely stateless (`store: false`).
 */
export async function generateFlashcards({
  word,
  translation,
  count = 4,
  difficulty = "intermediate",
  script = "auto",
  customInstructions = "",
  model,
}) {
  const safeCount = Math.min(10, Math.max(1, Number.parseInt(count, 10) || 4));
  const safeDifficulty = DIFFICULTY_GUIDANCE[difficulty] ? difficulty : "intermediate";
  const safeScript = ["auto", "simplified", "traditional"].includes(script) ? script : "auto";
  const safeGuidance = String(customInstructions ?? "").trim().slice(0, 300);

  const rules = [
    "You are an expert Mandarin Chinese language teacher creating Anki study flashcards.",
    "Follow these rules strictly:",
    `1. ${getScriptInstruction(safeScript, false)}`,
    "2. Use the target word in every generated sentence, matching the user's intended translation/sense.",
    "3. Vary sentence subjects, contexts, and structures naturally across all generated cards.",
    `4. Calibrate sentence complexity to ${safeDifficulty}: ${DIFFICULTY_GUIDANCE[safeDifficulty]}`,
    "5. Provide accurate tone-marked pinyin (e.g. nǐ hǎo, lǜ) with natural word-level spacing and punctuation.",
    "6. Keep usage_note concise (at most 1 short sentence).",
    `7. Return exactly ${safeCount} cards.`,
  ];
  if (safeGuidance) {
    rules.push(`8. Additional user preference: ${safeGuidance}`);
  }
  const systemInstruction = rules.join("\n");

  const input = [
    `Target Chinese word: ${word.trim()}`,
    `Intended English translation: ${translation.trim()}`,
    `Number of sentence cards: ${safeCount}`,
    `Difficulty level: ${safeDifficulty}`,
  ].join("\n");

  const parsed = await callGeminiStructured({
    systemInstruction,
    input,
    schema: FLASHCARD_SCHEMA,
    model,
  });
  if (!Array.isArray(parsed.cards) || parsed.cards.length === 0) {
    throw new Error("Gemini response did not include any flashcard sentences.");
  }

  return {
    target_word: String(parsed.target_word || word).trim(),
    target_pinyin: String(parsed.target_pinyin || "").trim(),
    target_meaning: String(parsed.target_meaning || translation).trim(),
    cards: parsed.cards.slice(0, safeCount).map((c) => ({
      hanzi: String(c.hanzi || "").trim(),
      pinyin: String(c.pinyin || "").trim(),
      english: String(c.english || "").trim(),
      usage_note: String(c.usage_note || "").trim(),
    })),
  };
}

/**
 * Infers missing Chinese or English terms and tone-marked pinyin for one or more entries.
 * Completely stateless (`store: false`).
 */
export async function inferWordPairs(items, { script = "auto", model } = {}) {
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error("At least one word entry is required.");
  }

  const safeScript = ["auto", "simplified", "traditional"].includes(script) ? script : "auto";
  const normalizedItems = items.slice(0, 20).map((item, idx) => ({
    index: idx + 1,
    raw: String(item?.raw ?? "").trim(),
    word: String(item?.word ?? "").trim(),
    translation: String(item?.translation ?? "").trim(),
  }));

  const systemInstruction = [
    "You are an expert Mandarin Chinese lexicographer and language teacher.",
    "For each numbered input item, return one normalized vocabulary pair in the exact same order.",
    "Follow these rules strictly:",
    `1. ${getScriptInstruction(safeScript, true)}`,
    "2. If an item has only Chinese text (either in 'word' or 'raw'), provide accurate tone-marked pinyin, infer a concise natural English translation, and set inferred_side to 'english'.",
    "3. If an item has only English text (either in 'translation' or 'raw'), infer the most natural everyday Mandarin Chinese word or phrase, provide accurate tone-marked pinyin, keep/tidy the English translation, and set inferred_side to 'chinese'.",
    "4. If both Chinese ('word') and English ('translation') are provided, preserve both, provide accurate tone-marked pinyin, and set inferred_side to 'none'.",
    "5. If 'raw' contains both a Chinese word and English translation together, separate them into 'word' and 'translation', add pinyin, and set inferred_side to 'none'.",
    `6. Return exactly ${normalizedItems.length} pairs in the same order.`,
  ].join("\n");

  const input = JSON.stringify({ items: normalizedItems });

  const parsed = await callGeminiStructured({
    systemInstruction,
    input,
    schema: INFER_SCHEMA,
    model,
  });

  if (!Array.isArray(parsed.pairs) || parsed.pairs.length === 0) {
    throw new Error("Gemini response did not include any word pairs.");
  }

  const allowedSides = new Set(["chinese", "english", "none"]);
  return parsed.pairs.slice(0, normalizedItems.length).map((pair) => ({
    word: String(pair?.word ?? "").trim(),
    pinyin: String(pair?.pinyin ?? "").trim(),
    translation: String(pair?.translation ?? "").trim(),
    inferred_side: allowedSides.has(pair?.inferred_side) ? pair.inferred_side : "none",
  }));
}

export const ALLOWED_TTS_VOICES = new Set([
  "Kore",
  "Zephyr",
  "Puck",
  "Charon",
  "Aoede",
  "Iapetus",
  "Sulafat",
  "Achird",
]);

export const ALLOWED_TTS_MODELS = new Set([
  "gemini-3.8-flash-tts",
  "gemini-3.8-flash-lite-tts",
]);

function getTtsCandidateModels(preferredModel) {
  const preferred = String(preferredModel ?? "").trim();
  const candidates = [];
  if (preferred && ALLOWED_TTS_MODELS.has(preferred)) {
    candidates.push(preferred);
  }
  candidates.push("gemini-3.8-flash-tts", "gemini-3.8-flash-lite-tts");
  return [...new Set(candidates)];
}

const DEFAULT_TTS_STYLE =
  "clear, natural Mandarin Chinese pronunciation at a comfortable study pace";

/**
 * Synthesizes Mandarin Chinese speech audio via Gemini 3.8 TTS (v1beta).
 * Returns base64 audio bytes and MIME type (`audio/wav` by default).
 */
export async function synthesizeChineseAudio({
  text,
  voice = "Kore",
  style = "",
  model: preferredModel = "",
}) {
  const trimmedText = String(text ?? "").trim();
  if (!trimmedText) {
    const err = new Error("Text is required for audio synthesis.");
    err.statusCode = 400;
    throw err;
  }

  const apiKey = requireApiKey();
  const safeVoice = ALLOWED_TTS_VOICES.has(voice) ? voice : "Kore";
  const safeStyle = String(style ?? "").trim() || DEFAULT_TTS_STYLE;
  const models = getTtsCandidateModels(preferredModel);

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { apiVersion: "v1beta", timeout: REQUEST_TIMEOUT_MS },
  });

  let interaction = null;
  let usedModel = models[0];
  let lastError = null;

  for (let i = 0; i < models.length; i++) {
    const model = models[i];
    const hasMore = i < models.length - 1;
    try {
      interaction = await ai.interactions.create(
        {
          model,
          store: false,
          input: [
            {
              type: "user_input",
              content: [
                {
                  type: "text",
                  text: trimmedText,
                  annotations: [
                    {
                      type: "speech_metadata",
                      style: safeStyle,
                    },
                  ],
                },
              ],
            },
          ],
          response_format: { type: "audio" },
          generation_config: {
            speech_config: [{ voice: safeVoice }],
          },
        },
        {
          timeout_ms: REQUEST_TIMEOUT_MS,
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
          retries: { strategy: "none" },
        }
      );
      usedModel = model;
      break;
    } catch (err) {
      lastError = err;
      if (hasMore && isRetryableFallbackError(err)) {
        continue;
      }
      const wrapped = new Error(
        `Gemini TTS failed (${model}): ${err?.message || "Unknown error"}`
      );
      wrapped.statusCode =
        typeof err?.status === "number" && err.status >= 400 ? err.status : 502;
      wrapped.code = "GEMINI_TTS_ERROR";
      throw wrapped;
    }
  }

  const audio = interaction?.output_audio;
  if (!audio?.data) {
    const wrapped = new Error(
      `Gemini TTS returned no audio data: ${lastError?.message || "Empty response"}`
    );
    wrapped.statusCode = 502;
    wrapped.code = "GEMINI_TTS_ERROR";
    throw wrapped;
  }

  return {
    audioBase64: audio.data,
    mimeType: audio.mime_type || "audio/wav",
    voice: safeVoice,
    model: usedModel,
  };
}
