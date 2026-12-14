import "dotenv/config";
import dns from "node:dns";
dns.setDefaultResultOrder("ipv4first");
import express from "express";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { generateFlashcards } from "./gemini.js";
import { buildAnkiTxt } from "./export-txt.js";
import { buildAnkiApkg } from "./export-apkg.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, "../public");

export const app = express();
app.use(express.json({ limit: "1mb" }));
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

function validateExportPayload(body) {
  if (!body || typeof body !== "object") {
    return { error: "Request body must be a JSON object." };
  }
  const targetWord = String(body.targetWord ?? "").trim();
  if (!targetWord) {
    return { error: "targetWord is required." };
  }
  if (!Array.isArray(body.cards) || body.cards.length === 0) {
    return { error: "At least one card is required for export." };
  }

  const cards = body.cards.map((c) => ({
    hanzi: String(c?.hanzi ?? "").trim(),
    pinyin: String(c?.pinyin ?? "").trim(),
    english: String(c?.english ?? "").trim(),
    usage_note: String(c?.usage_note ?? "").trim(),
  }));

  if (cards.some((c) => !c.hanzi || !c.english)) {
    return { error: "Every card must have non-empty hanzi and english fields." };
  }

  return {
    data: {
      deckName: String(body.deckName ?? "Chinese Flashcards").trim() || "Chinese Flashcards",
      targetWord,
      targetPinyin: String(body.targetPinyin ?? "").trim(),
      targetMeaning: String(body.targetMeaning ?? "").trim(),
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

    const result = await generateFlashcards({
      word,
      translation,
      count,
      difficulty,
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

app.post("/api/export/txt", (req, res) => {
  const parsed = validateExportPayload(req.body);
  if (parsed.error) {
    return res.status(400).json({ error: parsed.error });
  }

  const txtContent = buildAnkiTxt(parsed.data);
  const filename = makeSafeFilename(parsed.data.targetWord, "txt");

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
    const filename = makeSafeFilename(parsed.data.targetWord, "apkg");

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
