import initSqlJs from "sql.js";
import JSZip from "jszip";
import {
  ankiChecksum,
  deterministicGuid,
  deterministicIntId,
  escapeHtml,
  highlightTargetWord,
  parseExtraTags,
  sanitizeTag,
} from "./export-utils.js";

export const MODEL_ID = 1948273645;
export const NOTE_TYPE_NAME = "Chinese Sentence (Double-Sided)";

let sqlPromise;

function getSql() {
  if (!sqlPromise) {
    sqlPromise = initSqlJs();
  }
  return sqlPromise;
}

const CARD_CSS = `
.card {
  font-family: "PingFang SC", "Noto Sans SC", "Microsoft YaHei", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  font-size: 20px;
  line-height: 1.55;
  text-align: center;
  color: #1c1917;
  background-color: #faf8f5;
  padding: 24px 18px;
}
.nightMode .card {
  color: #f5f5f4;
  background-color: #1c1917;
}
.zh-sentence {
  font-size: 1.55em;
  font-weight: 500;
  margin-bottom: 10px;
}
.en-sentence {
  font-size: 1.15em;
  font-weight: 600;
  margin: 8px 0;
}
.pinyin {
  font-size: 1.05em;
  color: #57534e;
  margin: 6px 0;
}
.nightMode .pinyin {
  color: #a8a29e;
}
.target-word {
  color: #c83e2b;
  font-weight: 700;
}
.nightMode .target-word {
  color: #f87171;
}
.vocab-box {
  margin: 14px auto 0;
  padding: 10px 14px;
  max-width: 460px;
  border-radius: 8px;
  background: #f2ede6;
  font-size: 0.9em;
}
.nightMode .vocab-box {
  background: #292524;
}
.usage-note {
  margin-top: 10px;
  font-size: 0.85em;
  color: #57534e;
  font-style: italic;
}
.nightMode .usage-note {
  color: #a8a29e;
}
hr#answer {
  border: none;
  border-top: 1px solid #e7e5e4;
  margin: 16px 0;
}
.nightMode hr#answer {
  border-top-color: #44403c;
}
`.trim();

function createAnkiSchema(db) {
  db.run(`
    CREATE TABLE col (
      id integer primary key,
      crt integer not null,
      mod integer not null,
      scm integer not null,
      ver integer not null,
      dty integer not null,
      usn integer not null,
      ls integer not null,
      conf text not null,
      models text not null,
      decks text not null,
      dconf text not null,
      tags text not null
    );
    CREATE TABLE notes (
      id integer primary key,
      guid text not null,
      mid integer not null,
      mod integer not null,
      usn integer not null,
      tags text not null,
      flds text not null,
      sfld text not null,
      csum integer not null,
      flags integer not null,
      data text not null
    );
    CREATE TABLE cards (
      id integer primary key,
      nid integer not null,
      did integer not null,
      ord integer not null,
      mod integer not null,
      usn integer not null,
      type integer not null,
      queue integer not null,
      due integer not null,
      ivl integer not null,
      factor integer not null,
      reps integer not null,
      lapses integer not null,
      left integer not null,
      odue integer not null,
      odid integer not null,
      flags integer not null,
      data text not null
    );
    CREATE TABLE revlog (
      id integer primary key,
      cid integer not null,
      usn integer not null,
      ease integer not null,
      ivl integer not null,
      lastIvl integer not null,
      factor integer not null,
      time integer not null,
      type integer not null
    );
    CREATE TABLE graves (
      usn integer not null,
      oid integer not null,
      type integer not null
    );
    CREATE INDEX ix_notes_usn on notes (usn);
    CREATE INDEX ix_cards_usn on cards (usn);
    CREATE INDEX ix_notes_csum on notes (csum);
    CREATE INDEX ix_cards_nid on cards (nid);
    CREATE INDEX ix_cards_sched on cards (did, queue, due);
  `);
}

function buildModelsJson(deckId, nowSeconds) {
  const fieldNames = [
    "ChineseSentence",
    "English",
    "Pinyin",
    "TargetWord",
    "TargetPinyin",
    "TargetMeaning",
    "Notes",
  ];

  const flds = fieldNames.map((name, ord) => ({
    name,
    ord,
    sticky: false,
    rtl: false,
    font: "Arial",
    size: 20,
    media: [],
  }));

  const vocabAndNotes = `
    <div class="vocab-box">
      <span class="target-word">{{TargetWord}}</span>
      {{#TargetPinyin}} <span>({{TargetPinyin}})</span>{{/TargetPinyin}}
      {{#TargetMeaning}} &mdash; {{TargetMeaning}}{{/TargetMeaning}}
    </div>
    {{#Notes}}<div class="usage-note">{{Notes}}</div>{{/Notes}}
  `.trim();

  const tmpls = [
    {
      name: "Chinese → Everything",
      ord: 0,
      qfmt: `<div class="zh-sentence">{{ChineseSentence}}</div>`,
      afmt: `{{FrontSide}}<hr id="answer"><div class="pinyin">{{Pinyin}}</div><div class="en-sentence">{{English}}</div>${vocabAndNotes}`,
      bqfmt: "",
      bafmt: "",
      did: null,
    },
    {
      name: "English → Everything",
      ord: 1,
      qfmt: `<div class="en-sentence">{{English}}</div>`,
      afmt: `{{FrontSide}}<hr id="answer"><div class="zh-sentence">{{ChineseSentence}}</div><div class="pinyin">{{Pinyin}}</div>${vocabAndNotes}`,
      bqfmt: "",
      bafmt: "",
      did: null,
    },
  ];

  return {
    [String(MODEL_ID)]: {
      id: MODEL_ID,
      name: NOTE_TYPE_NAME,
      type: 0,
      mod: nowSeconds,
      usn: -1,
      sortf: 0,
      did: deckId,
      tmpls,
      flds,
      css: CARD_CSS,
      latexPre: "",
      latexPost: "",
      latexsvg: false,
      req: [
        [0, "all", [0]],
        [1, "all", [1]],
      ],
      tags: [],
      vers: [],
    },
  };
}

function buildDecksJson(deckId, deckName, nowSeconds) {
  const safeName = String(deckName || "Chinese Flashcards").trim() || "Chinese Flashcards";
  return {
    "1": {
      id: 1,
      name: "Default",
      mod: nowSeconds,
      usn: -1,
      lrnToday: [0, 0],
      revToday: [0, 0],
      newToday: [0, 0],
      timeToday: [0, 0],
      collapsed: false,
      browserCollapsed: false,
      desc: "",
      dyn: 0,
      conf: 1,
      extendNew: 0,
      extendRev: 0,
    },
    [String(deckId)]: {
      id: deckId,
      name: safeName,
      mod: nowSeconds,
      usn: -1,
      lrnToday: [0, 0],
      revToday: [0, 0],
      newToday: [0, 0],
      timeToday: [0, 0],
      collapsed: false,
      browserCollapsed: false,
      desc: "Double-sided Chinese sentence flashcards",
      dyn: 0,
      conf: 1,
      extendNew: 0,
      extendRev: 0,
    },
  };
}

function buildDeckConfigJson(nowSeconds) {
  return {
    "1": {
      id: 1,
      name: "Default",
      mod: nowSeconds,
      usn: 0,
      maxTaken: 60,
      autoplay: true,
      timer: 0,
      replayq: true,
      new: {
        bury: false,
        delays: [1, 10],
        initialFactor: 2500,
        ints: [1, 4, 0],
        order: 1,
        perDay: 20,
      },
      rev: {
        bury: false,
        ease4: 1.3,
        ivlFct: 1,
        maxIvl: 36500,
        perDay: 200,
        hardFactor: 1.2,
      },
      lapse: {
        delays: [10],
        leechAction: 1,
        leechFails: 8,
        minInt: 1,
        mult: 0,
      },
    },
  };
}

function buildColConf(deckId) {
  return {
    activeDecks: [deckId],
    curDeck: deckId,
    newSpread: 0,
    collapseTime: 1200,
    timeLim: 0,
    estTimes: true,
    dueCounts: true,
    curModel: MODEL_ID,
    nextPos: 1,
    sortType: "noteFld",
    sortBackwards: false,
    addToCur: true,
  };
}

/**
 * Generates an Anki .apkg archive (Buffer) with a single double-sided note type
 * (2 card templates per note) for additive import into Anki.
 */
export async function buildAnkiApkg({
  deckName = "Chinese Flashcards",
  targetWord = "",
  targetPinyin = "",
  targetMeaning = "",
  extraTags = [],
  highlightTarget = true,
  includeNotes = true,
  audioPlacement = "back",
  cards = [],
}) {
  const SQL = await getSql();
  const db = new SQL.Database();
  const normalizedExtraTags = parseExtraTags(extraTags);
  const placeOnChinese = audioPlacement === "chinese";
  const zip = new JSZip();
  const mediaManifest = {};
  const seenMediaFiles = new Set();
  let mediaIndex = 0;

  try {
    createAnkiSchema(db);

    const nowMs = Date.now();
    const nowSeconds = Math.floor(nowMs / 1000);
    const safeDeckName =
      String(deckName || "Chinese Flashcards").trim() || "Chinese Flashcards";
    const deckId = deterministicIntId(safeDeckName);

    const colStmt = db.prepare(
      `INSERT INTO col (id, crt, mod, scm, ver, dty, usn, ls, conf, models, decks, dconf, tags)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    colStmt.run([
      1,
      nowSeconds,
      nowMs,
      nowMs,
      11,
      0,
      0,
      0,
      JSON.stringify(buildColConf(deckId)),
      JSON.stringify(buildModelsJson(deckId, nowSeconds)),
      JSON.stringify(buildDecksJson(deckId, safeDeckName, nowSeconds)),
      JSON.stringify(buildDeckConfigJson(nowSeconds)),
      "{}",
    ]);
    colStmt.free();

    const noteStmt = db.prepare(
      `INSERT INTO notes (id, guid, mid, mod, usn, tags, flds, sfld, csum, flags, data)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const cardStmt = db.prepare(
      `INSERT INTO cards (id, nid, did, ord, mod, usn, type, queue, due, ivl, factor, reps, lapses, left, odue, odid, flags, data)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    const baseId = nowMs * 1000;
    cards.forEach((card, index) => {
      const noteId = baseId + index * 10;
      const cardWord = String(card.targetWord ?? targetWord ?? "").trim();
      const cardPinyin = String(card.targetPinyin ?? targetPinyin ?? "").trim();
      const cardMeaning = String(card.targetMeaning ?? targetMeaning ?? "").trim();
      const wordTag = sanitizeTag(cardWord);
      const highlightedHanzi = highlightTarget
        ? highlightTargetWord(card.hanzi, cardWord)
        : escapeHtml(card.hanzi);
      const sfld = String(card.hanzi ?? "").trim();
      const csum = ankiChecksum(highlightedHanzi);
      const guid = deterministicGuid(cardWord, card.hanzi);

      let chineseField = highlightedHanzi;
      let pinyinField = escapeHtml(card.pinyin);

      const audioBase64 =
        typeof card.audioBase64 === "string" ? card.audioBase64.trim() : "";
      if (audioBase64) {
        const mime = String(card.audioMimeType ?? "").toLowerCase();
        const ext = mime.includes("mp3") || mime.includes("mpeg") ? "mp3" : "wav";
        const filename = `zh-${guid}.${ext}`;
        if (!seenMediaFiles.has(filename)) {
          seenMediaFiles.add(filename);
          zip.file(String(mediaIndex), Buffer.from(audioBase64, "base64"));
          mediaManifest[String(mediaIndex)] = filename;
          mediaIndex += 1;
        }
        const soundTag = `[sound:${filename}]`;
        if (placeOnChinese) {
          chineseField = `${chineseField} ${soundTag}`;
        } else {
          pinyinField = `${pinyinField} ${soundTag}`;
        }
      }

      const fields = [
        chineseField,
        escapeHtml(card.english),
        pinyinField,
        escapeHtml(cardWord),
        escapeHtml(cardPinyin),
        escapeHtml(cardMeaning),
        includeNotes ? escapeHtml(card.usage_note || "") : "",
      ];
      const flds = fields.join("\x1f");
      const noteTags = [...new Set(["chinese", wordTag, ...normalizedExtraTags])];
      const tags = ` ${noteTags.join(" ")} `;

      noteStmt.run([
        noteId,
        guid,
        MODEL_ID,
        nowSeconds,
        -1,
        tags,
        flds,
        sfld,
        csum,
        0,
        "",
      ]);

      // Template 0: Chinese -> Everything, Template 1: English -> Everything
      for (const ord of [0, 1]) {
        const cardId = noteId + ord + 1;
        cardStmt.run([
          cardId,
          noteId,
          deckId,
          ord,
          nowSeconds,
          -1,
          0,
          0,
          index + 1,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          "",
        ]);
      }
    });

    noteStmt.free();
    cardStmt.free();

    const sqliteBytes = db.export();
    zip.file("collection.anki2", sqliteBytes);
    zip.file("media", JSON.stringify(mediaManifest));
    return await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
  } finally {
    db.close();
  }
}
