import {
  escapeHtml,
  highlightTargetWord,
  parseExtraTags,
  sanitizeTag,
} from "./export-utils.js";

function sanitizeField(html) {
  return String(html ?? "")
    .replace(/\t+/g, " ")
    .replace(/\r?\n/g, "<br>");
}

function sanitizeHeaderValue(value, fallback) {
  const cleaned = String(value ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .trim();
  return cleaned || fallback;
}

function buildTargetSummaryBlock(targetWord, targetPinyin, targetMeaning) {
  const wordHtml = `<strong style="color:#c83e2b;">${escapeHtml(targetWord)}</strong>`;
  const pinyinHtml = targetPinyin
    ? ` <span style="color:#57534e;">(${escapeHtml(targetPinyin)})</span>`
    : "";
  const meaningHtml = targetMeaning
    ? ` &mdash; ${escapeHtml(targetMeaning)}`
    : "";
  return `<div style="margin-top:12px;padding:8px 12px;border-radius:6px;background:#f5f2ed;font-size:0.95em;">${wordHtml}${pinyinHtml}${meaningHtml}</div>`;
}

function buildNoteBlock(usageNote) {
  const trimmed = String(usageNote ?? "").trim();
  if (!trimmed) {
    return "";
  }
  return `<div style="margin-top:8px;font-size:0.9em;color:#57534e;font-style:italic;">${escapeHtml(trimmed)}</div>`;
}

/**
 * Generates an Anki 2.1.54+ tab-separated .txt file with #deck, #notetype, and #html headers.
 * Emits 2 rows per sentence (Chinese -> Everything, English -> Everything) for the Basic note type.
 */
export function buildAnkiTxt({
  deckName = "Chinese Flashcards",
  targetWord = "",
  targetPinyin = "",
  targetMeaning = "",
  extraTags = [],
  highlightTarget = true,
  includeNotes = true,
  cards = [],
}) {
  const safeDeck = sanitizeHeaderValue(deckName, "Chinese Flashcards");
  const normalizedExtraTags = parseExtraTags(extraTags);

  const lines = [
    "#separator:tab",
    "#html:true",
    `#deck:${safeDeck}`,
    "#notetype:Basic",
    "#tags column:3",
  ];

  for (const card of cards) {
    const cardWord = String(card.targetWord ?? targetWord ?? "").trim();
    const cardPinyin = String(card.targetPinyin ?? targetPinyin ?? "").trim();
    const cardMeaning = String(card.targetMeaning ?? targetMeaning ?? "").trim();
    const wordTag = sanitizeTag(cardWord);
    const targetBlock = buildTargetSummaryBlock(cardWord, cardPinyin, cardMeaning);

    const highlightedHanzi = highlightTarget
      ? highlightTargetWord(card.hanzi, cardWord)
      : escapeHtml(card.hanzi);
    const escapedPinyin = escapeHtml(card.pinyin);
    const escapedEnglish = escapeHtml(card.english);
    const noteBlock = includeNotes ? buildNoteBlock(card.usage_note) : "";

    // Row 1: Chinese -> Everything Else
    const zhFront = `<div style="font-size:1.6em;line-height:1.5;">${highlightedHanzi}</div>`;
    const zhBack = [
      `<div style="font-size:1.15em;color:#57534e;margin-bottom:6px;">${escapedPinyin}</div>`,
      `<div style="font-size:1.15em;font-weight:600;">${escapedEnglish}</div>`,
      targetBlock,
      noteBlock,
    ]
      .filter(Boolean)
      .join("");
    const zhTags = [...new Set(["chinese", "zh-to-en", wordTag, ...normalizedExtraTags])].join(" ");
    lines.push(
      [
        sanitizeField(zhFront),
        sanitizeField(zhBack),
        sanitizeField(zhTags),
      ].join("\t")
    );

    // Row 2: English -> Everything Else
    const enFront = `<div style="font-size:1.25em;line-height:1.5;">${escapedEnglish}</div>`;
    const enBack = [
      `<div style="font-size:1.5em;line-height:1.5;margin-bottom:6px;">${highlightedHanzi}</div>`,
      `<div style="font-size:1.1em;color:#57534e;">${escapedPinyin}</div>`,
      targetBlock,
      noteBlock,
    ]
      .filter(Boolean)
      .join("");
    const enTags = [...new Set(["chinese", "en-to-zh", wordTag, ...normalizedExtraTags])].join(" ");
    lines.push(
      [
        sanitizeField(enFront),
        sanitizeField(enBack),
        sanitizeField(enTags),
      ].join("\t")
    );
  }

  return `${lines.join("\n")}\n`;
}
