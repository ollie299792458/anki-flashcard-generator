import dns from "node:dns";
dns.setDefaultResultOrder("ipv4first");
import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";
import { synthesizeChineseAudio } from "./gemini.js";

export const EDGE_VOICES = new Set([
  "zh-CN-XiaoxiaoNeural",
  "zh-CN-YunxiNeural",
  "zh-CN-XiaoyiNeural",
  "zh-CN-YunjianNeural",
  "zh-TW-HsiaoChenNeural",
  "zh-TW-YunJheNeural",
]);

const DEFAULT_EDGE_VOICE = "zh-CN-XiaoxiaoNeural";
const EDGE_TIMEOUT_MS = 20_000;

/**
 * Synthesizes Mandarin Chinese speech via Microsoft Edge Neural TTS (free, MP3).
 * Streams audio entirely in memory (zero disk state).
 */
export async function synthesizeEdgeAudio({
  text,
  voice = DEFAULT_EDGE_VOICE,
}) {
  const trimmedText = String(text ?? "").trim();
  if (!trimmedText) {
    const err = new Error("Text is required for audio synthesis.");
    err.statusCode = 400;
    throw err;
  }

  const safeVoice = EDGE_VOICES.has(voice) ? voice : DEFAULT_EDGE_VOICE;
  const tts = new MsEdgeTTS({
    connectionTimeoutMs: 10_000,
    synthesisTimeoutMs: EDGE_TIMEOUT_MS,
  });

  try {
    await tts.setMetadata(safeVoice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    const { audioStream } = tts.toStream(trimmedText);

    const buffer = await new Promise((resolve, reject) => {
      const chunks = [];
      const timer = setTimeout(() => {
        audioStream.destroy(new Error("Edge TTS stream timed out."));
      }, EDGE_TIMEOUT_MS);

      audioStream.on("data", (chunk) => {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      });
      audioStream.on("end", () => {
        clearTimeout(timer);
        resolve(Buffer.concat(chunks));
      });
      audioStream.on("error", (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });

    if (!buffer.length) {
      throw new Error("Edge TTS returned empty audio.");
    }

    return {
      audioBase64: buffer.toString("base64"),
      mimeType: "audio/mpeg",
      voice: safeVoice,
      provider: "edge",
      model: "edge-neural-tts",
    };
  } catch (err) {
    const wrapped = new Error(`Edge TTS failed: ${err?.message || "Unknown error"}`);
    wrapped.statusCode =
      typeof err?.statusCode === "number" && err.statusCode >= 400 ? err.statusCode : 502;
    wrapped.code = "EDGE_TTS_ERROR";
    throw wrapped;
  } finally {
    try {
      tts.close();
    } catch {
      // Ignore close cleanup errors
    }
  }
}

/**
 * Unified Chinese TTS router: defaults to free Edge Neural TTS,
 * with optional Gemini 3.8 TTS when provider === "gemini".
 */
export async function synthesizeAudio({
  text,
  provider = "edge",
  voice,
  style,
  model,
}) {
  if (provider === "gemini") {
    const result = await synthesizeChineseAudio({ text, voice, style, model });
    return { ...result, provider: "gemini" };
  }
  return synthesizeEdgeAudio({ text, voice });
}
