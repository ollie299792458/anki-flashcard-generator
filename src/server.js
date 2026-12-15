import "dotenv/config";
import dns from "node:dns";
dns.setDefaultResultOrder("ipv4first");
import express from "express";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { generateFlashcards, inferWordPairs } from "./gemini.js";
import { synthesizeAudio } from "./tts.js";
import { parseExtraTags } from "./export-utils.js";
import { buildAnkiTxt } from "./export-txt.js";
import { buildAnkiApkg } from "./export-apkg.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, "../public");

export const app = express();
app.use(express.json({ limit: "25mb" }));
app.use(express.static(PUBLIC_DIR));

function makeSafeFilename(word, ext) {
  const cleaned = String(word ?? "flashcards")
    .trim()
    .replace(/[^\p{L}\p{N}_-]+/gu, "-")
    .replace(/^-+|-+$/g, "");
  const base = cleaned || "flashcards";
  return `anki-${base}.${ext}`;
}

function buildContentDisposition(filename) {
  const asciiFallback = filename.replace(/[^\x20-\x7E]/g, "_");
  const encoded = encodeURIComponent(filename);
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}

function makeExportFilename(data, ext) {
  const uniqueWords = [...new Set(data.cards.map((c) => c.targetWord).filter(Boolean))];
  if (uniqueWords.length === 1) {
    return makeSafeFilename(uniqueWords[0], ext);
  }
  if (uniqueWords.length > 1) {
    return `anki-batch-${uniqueWords.length}-words.${ext}`;
  }
  return makeSafeFilename(data.targetWord, ext);
}

export function parseBatchInput(rawInput) {
  const parts = String(rawInput ?? "")
    .split(/[,，\r\n]+/)
    .map((part) => part.trim())
    .filter(Boolean);

  return parts.map((raw) => {
    const match = raw.match(/^(.+?)\s*(?:[:：|]|\s+[-=]\s+)\s*(.+)$/);
    if (match) {
      const left = match[1].trim();
      const right = match[2].trim();
      if (left && right) {
        const leftHasCjk = /[\u4e00-\u9fff]/.test(left);
        const rightHasCjk = /[\u4e00-\u9fff]/.test(right);
        if (!leftHasCjk && rightHasCjk) {
          return { raw, word: right, translation: left };
        }
        return { raw, word: left, translation: right };
      }
    }
    return { raw };
  });
}

function validateExportPayload(body) {
  if (!body || typeof body !== "object") {
    return { error: "Request body must be a JSON object." };
  }
  const topTargetWord = String(body.targetWord ?? "").trim();
  const topTargetPinyin = String(body.targetPinyin ?? "").trim();
  const topTargetMeaning = String(body.targetMeaning ?? "").trim();

  if (!Array.isArray(body.cards) || body.cards.length === 0) {
    return { error: "At least one card is required for export." };
  }

  const cards = body.cards.map((c) => ({
    targetWord: String(c?.targetWord ?? topTargetWord).trim(),
    targetPinyin: String(c?.targetPinyin ?? topTargetPinyin).trim(),
    targetMeaning: String(c?.targetMeaning ?? topTargetMeaning).trim(),
    hanzi: String(c?.hanzi ?? "").trim(),
    pinyin: String(c?.pinyin ?? "").trim(),
    english: String(c?.english ?? "").trim(),
    usage_note: String(c?.usage_note ?? "").trim(),
    audioBase64: typeof c?.audioBase64 === "string" ? c.audioBase64.trim() : "",
    audioMimeType: typeof c?.audioMimeType === "string" ? c.audioMimeType.trim() : "",
  }));

  if (cards.some((c) => !c.targetWord)) {
    return { error: "targetWord is required (either top-level or on every card)." };
  }

  if (cards.some((c) => !c.hanzi || !c.english)) {
    return { error: "Every card must have non-empty hanzi and english fields." };
  }

  return {
    data: {
      deckName: String(body.deckName ?? "Chinese Flashcards").trim() || "Chinese Flashcards",
      targetWord: topTargetWord || cards[0].targetWord,
      targetPinyin: topTargetPinyin || cards[0].targetPinyin,
      targetMeaning: topTargetMeaning || cards[0].targetMeaning,
      extraTags: parseExtraTags(body.extraTags),
      highlightTarget: body.highlightTarget !== false,
      includeNotes: body.includeNotes !== false,
      audioPlacement: body.audioPlacement === "chinese" ? "chinese" : "back",
      cards,
    },
  };
}

function resolveEnvPath() {
  const override = process.env.ENV_FILE_PATH?.trim();
  return override || path.resolve(__dirname, "../.env");
}

async function upsertEnvApiKey(envPath, apiKey) {
  let content = "";
  try {
    content = await fs.readFile(envPath, "utf8");
  } catch (err) {
    if (err?.code !== "ENOENT") {
      throw err;
    }
  }

  const keyLine = `GEMINI_API_KEY=${apiKey}`;
  const pattern = /^\s*GEMINI_API_KEY\s*=.*$/m;
  let nextContent;
  if (pattern.test(content)) {
    nextContent = content.replace(pattern, keyLine);
  } else if (!content) {
    nextContent = `${keyLine}\n`;
  } else {
    nextContent = `${content.replace(/\r?\n$/, "")}\n${keyLine}\n`;
  }

  await fs.writeFile(envPath, nextContent, { encoding: "utf8", mode: 0o600 });
}

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    hasApiKey: Boolean(process.env.GEMINI_API_KEY?.trim()),
  });
});

app.post("/api/setup/api-key", async (req, res) => {
  if (process.env.GEMINI_API_KEY?.trim()) {
    return res.status(409).json({
      error: "GEMINI_API_KEY is already configured. Edit .env to change it.",
    });
  }

  const rawKey = req.body?.apiKey;
  if (typeof rawKey !== "string") {
    return res.status(400).json({ error: "A valid apiKey string is required." });
  }
  const apiKey = rawKey.trim();
  if (!apiKey || /[\r\n]/.test(apiKey)) {
    return res.status(400).json({ error: "API key cannot be empty or contain newlines." });
  }

  process.env.GEMINI_API_KEY = apiKey;

  let persisted = true;
  try {
    await upsertEnvApiKey(resolveEnvPath(), apiKey);
  } catch {
    persisted = false;
  }

  return res.json({ ok: true, persisted });
});

app.post("/api/infer-words", async (req, res) => {
  try {
    let items;
    if (typeof req.body?.rawInput === "string") {
      items = parseBatchInput(req.body.rawInput);
    } else if (Array.isArray(req.body?.items)) {
      items = req.body.items
        .map((item) => ({
          raw: String(item?.raw ?? "").trim(),
          word: String(item?.word ?? "").trim(),
          translation: String(item?.translation ?? "").trim(),
        }))
        .filter((item) => item.raw || item.word || item.translation);
    } else {
      return res.status(400).json({
        error: "Provide either 'rawInput' (comma-separated string) or a non-empty 'items' array.",
      });
    }

    if (items.length === 0) {
      return res.status(400).json({
        error: "Enter at least one Chinese or English word to infer.",
      });
    }
    if (items.length > 20) {
      return res.status(400).json({
        error: "Batch limit is 20 words at a time.",
      });
    }

    const allowedScripts = new Set(["auto", "simplified", "traditional"]);
    const script = allowedScripts.has(req.body?.script) ? req.body.script : "auto";
    const model = typeof req.body?.model === "string" ? req.body.model.trim() : "";

    const pairs = await inferWordPairs(items, { script, model });
    return res.json({ pairs });
  } catch (err) {
    const status = err.statusCode || 500;
    return res.status(status).json({
      error: err.message || "Failed to infer word pairs.",
      code: err.code || "INFER_ERROR",
    });
  }
});

app.post("/api/generate", async (req, res) => {
  try {
    const word = String(req.body?.word ?? "").trim();
    const translation = String(req.body?.translation ?? "").trim();

    if (!word || !translation) {
      return res.status(400).json({
        error: "Both 'word' and 'translation' are required.",
      });
    }

    const rawCount = Number.parseInt(req.body?.count, 10);
    const count = Number.isFinite(rawCount)
      ? Math.min(10, Math.max(1, rawCount))
      : 4;

    const allowedDifficulties = new Set(["beginner", "intermediate", "advanced"]);
    const difficulty = allowedDifficulties.has(req.body?.difficulty)
      ? req.body.difficulty
      : "intermediate";

    const allowedScripts = new Set(["auto", "simplified", "traditional"]);
    const script = allowedScripts.has(req.body?.script) ? req.body.script : "auto";
    const customInstructions =
      typeof req.body?.customInstructions === "string"
        ? req.body.customInstructions.trim()
        : "";
    const model = typeof req.body?.model === "string" ? req.body.model.trim() : "";

    const result = await generateFlashcards({
      word,
      translation,
      count,
      difficulty,
      script,
      customInstructions,
      model,
    });

    return res.json(result);
  } catch (err) {
    const status = err.statusCode || 500;
    return res.status(status).json({
      error: err.message || "Failed to generate flashcards.",
      code: err.code || "GENERATION_ERROR",
    });
  }
});

app.post("/api/audio", async (req, res) => {
  try {
    const text = String(req.body?.text ?? "").trim();
    if (!text) {
      return res.status(400).json({ error: "Text is required for audio synthesis." });
    }
    if (text.length > 500) {
      return res.status(400).json({ error: "Audio text must be 500 characters or fewer." });
    }

    const provider = req.body?.provider === "gemini" ? "gemini" : "edge";
    const voice = typeof req.body?.voice === "string" ? req.body.voice.trim() : "";
    const style = typeof req.body?.style === "string" ? req.body.style.trim() : "";
    const model = typeof req.body?.model === "string" ? req.body.model.trim() : "";

    const result = await synthesizeAudio({ text, provider, voice, style, model });
    return res.json(result);
  } catch (err) {
    const status = err.statusCode || 500;
    return res.status(status).json({
      error: err.message || "Failed to generate Chinese audio.",
      code: err.code || "AUDIO_ERROR",
    });
  }
});

app.post("/api/export/txt", (req, res) => {
  const parsed = validateExportPayload(req.body);
  if (parsed.error) {
    return res.status(400).json({ error: parsed.error });
  }

  const txtContent = buildAnkiTxt(parsed.data);
  const filename = makeExportFilename(parsed.data, "txt");

  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader("Content-Disposition", buildContentDisposition(filename));
  return res.send(txtContent);
});

app.post("/api/export/apkg", async (req, res) => {
  const parsed = validateExportPayload(req.body);
  if (parsed.error) {
    return res.status(400).json({ error: parsed.error });
  }

  try {
    const apkgBuffer = await buildAnkiApkg(parsed.data);
    const filename = makeExportFilename(parsed.data, "apkg");

    res.setHeader("Content-Type", "application/octet-stream");
    res.setHeader("Content-Disposition", buildContentDisposition(filename));
    return res.send(apkgBuffer);
  } catch (err) {
    return res.status(500).json({
      error: err.message || "Failed to generate .apkg file.",
    });
  }
});

const isMainModule =
  process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url;

if (isMainModule) {
  const port = Number.parseInt(process.env.PORT, 10) || 3000;
  app.listen(port, () => {
    console.log(`Chinese Anki Flashcard Creator running at http://localhost:${port}`);
  });
}
