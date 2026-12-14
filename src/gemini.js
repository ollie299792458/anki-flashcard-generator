import dns from "node:dns";
dns.setDefaultResultOrder("ipv4first");
import { GoogleGenAI } from "@google/genai";

const REQUEST_TIMEOUT_MS = 25_000;

function getCandidateModels() {
  const primary = process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";
  return [...new Set([primary, "gemini-4-hydrogen"])];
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

const DIFFICULTY_GUIDANCE = {
  beginner: "HSK 1-2 level: short, high-frequency vocabulary and straightforward everyday sentence structures.",
  intermediate: "HSK 3-4 level: natural conversational and descriptive sentences with varied grammar patterns.",
  advanced: "HSK 5-6 level: nuanced, idiomatic, or formal/literary phrasing with richer context.",
};

/**
 * Generates Chinese sentence flashcards using the Gemini Interactions API.
 * Completely stateless (`store: false`).
 */
export async function generateFlashcards({
  word,
  translation,
  count = 4,
  difficulty = "intermediate",
}) {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    const err = new Error(
      "GEMINI_API_KEY is not configured. Copy .env.example to .env and set your Gemini API key."
    );
    err.statusCode = 500;
    err.code = "MISSING_API_KEY";
    throw err;
  }

  const safeCount = Math.min(10, Math.max(1, Number.parseInt(count, 10) || 4));
  const safeDifficulty = DIFFICULTY_GUIDANCE[difficulty] ? difficulty : "intermediate";

  const systemInstruction = [
    "You are an expert Mandarin Chinese language teacher creating Anki study flashcards.",
    "Follow these rules strictly:",
    "1. Match the user's Chinese script (Simplified vs Traditional characters) consistently in every sentence.",
    "2. Use the exact target word verbatim inside every generated sentence, strictly matching the user's intended translation/sense.",
    "3. Vary sentence subjects, contexts, and structures naturally across all generated cards.",
    `4. Calibrate sentence complexity to ${safeDifficulty}: ${DIFFICULTY_GUIDANCE[safeDifficulty]}`,
    "5. Provide accurate tone-marked pinyin (e.g. nǐ hǎo, lǜ) with natural word-level spacing and punctuation.",
    "6. Keep usage_note concise (at most 1 short sentence).",
    `7. Return exactly ${safeCount} cards.`,
  ].join("\n");

  const input = [
    `Target Chinese word: ${word.trim()}`,
    `Intended English translation: ${translation.trim()}`,
    `Number of sentence cards: ${safeCount}`,
    `Difficulty level: ${safeDifficulty}`,
  ].join("\n");

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { timeout: REQUEST_TIMEOUT_MS },
  });

  const models = getCandidateModels();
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
            schema: FLASHCARD_SCHEMA,
          },
        },
        {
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

  const parsed = JSON.parse(interaction.output_text);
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
