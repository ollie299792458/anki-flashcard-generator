const state = {
  targetWord: "",
  targetPinyin: "",
  targetMeaning: "",
  deckName: "Chinese Flashcards",
  cards: [],
};

const els = {
  banner: document.getElementById("api-key-banner"),
  dismissBanner: document.getElementById("dismiss-banner"),
  form: document.getElementById("generate-form"),
  wordInput: document.getElementById("word-input"),
  translationInput: document.getElementById("translation-input"),
  countSelect: document.getElementById("count-select"),
  difficultySelect: document.getElementById("difficulty-select"),
  deckInput: document.getElementById("deck-input"),
  generateBtn: document.getElementById("generate-btn"),
  spinner: document.querySelector("#generate-btn .btn-spinner"),
  btnLabel: document.querySelector("#generate-btn .btn-label"),
  errorBox: document.getElementById("error-box"),
  resultsSection: document.getElementById("results-section"),
  summaryWord: document.getElementById("summary-word"),
  summaryBadge: document.getElementById("summary-badge"),
  targetPinyinInput: document.getElementById("target-pinyin-input"),
  targetMeaningInput: document.getElementById("target-meaning-input"),
  downloadApkgBtn: document.getElementById("download-apkg-btn"),
  downloadTxtBtn: document.getElementById("download-txt-btn"),
  cardsList: document.getElementById("cards-list"),
};

function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function highlightTarget(sentence, targetWord) {
  const escapedSentence = escapeHtml(sentence);
  const trimmed = String(targetWord ?? "").trim();
  if (!trimmed) return escapedSentence;
  const escapedTarget = escapeHtml(trimmed);
  if (!escapedTarget || !escapedSentence.includes(escapedTarget)) {
    return escapedSentence;
  }
  return escapedSentence
    .split(escapedTarget)
    .join(`<span class="target-word">${escapedTarget}</span>`);
}

function showError(message) {
  els.errorBox.textContent = message;
  els.errorBox.classList.remove("hidden");
}

function clearError() {
  els.errorBox.textContent = "";
  els.errorBox.classList.add("hidden");
}

function setGenerating(loading) {
  els.generateBtn.disabled = loading;
  els.spinner.classList.toggle("hidden", !loading);
  els.btnLabel.textContent = loading ? "Generating..." : "Generate Flashcards";
}

function getSelectedCards() {
  return state.cards.filter((c) => c.included);
}

function updateSummaryBadge() {
  const selectedCount = getSelectedCards().length;
  els.summaryBadge.textContent = `${selectedCount} sentence${
    selectedCount === 1 ? "" : "s"
  } → ${selectedCount * 2} double-sided cards`;
  const noneSelected = selectedCount === 0;
  els.downloadApkgBtn.disabled = noneSelected;
  els.downloadTxtBtn.disabled = noneSelected;
}

function renderVocabHtml() {
  const wordHtml = `<span class="target-word">${escapeHtml(state.targetWord)}</span>`;
  const pinyinHtml = state.targetPinyin
    ? ` <span>(${escapeHtml(state.targetPinyin)})</span>`
    : "";
  const meaningHtml = state.targetMeaning
    ? ` &mdash; ${escapeHtml(state.targetMeaning)}`
    : "";
  return `<div class="vocab-pill">${wordHtml}${pinyinHtml}${meaningHtml}</div>`;
}

function renderCardFaceHtml(card) {
  const highlightedHanzi = highlightTarget(card.hanzi, state.targetWord);
  const escapedPinyin = escapeHtml(card.pinyin);
  const escapedEnglish = escapeHtml(card.english);
  const noteHtml = card.usage_note
    ? `<div class="usage-note">${escapeHtml(card.usage_note)}</div>`
    : "";

  if (card.previewSide === "zh") {
    const front = `
      <div class="face-label">Front · Chinese → Everything</div>
      <div class="zh-text">${highlightedHanzi}</div>
    `;
    if (!card.flipped) return front;
    return `
      ${front}
      <hr class="answer-divider" />
      <div class="face-label">Back</div>
      <div class="pinyin-text">${escapedPinyin}</div>
      <div class="en-text" style="margin-top:6px;">${escapedEnglish}</div>
      ${renderVocabHtml()}
      ${noteHtml}
    `;
  }

  const front = `
    <div class="face-label">Front · English → Everything</div>
    <div class="en-text">${escapedEnglish}</div>
  `;
  if (!card.flipped) return front;
  return `
    ${front}
    <hr class="answer-divider" />
    <div class="face-label">Back</div>
    <div class="zh-text">${highlightedHanzi}</div>
    <div class="pinyin-text">${escapedPinyin}</div>
    ${renderVocabHtml()}
    ${noteHtml}
  `;
}

function renderCards() {
  els.cardsList.innerHTML = "";
  updateSummaryBadge();

  state.cards.forEach((card, idx) => {
    const wrapper = document.createElement("article");
    wrapper.className = `flashcard-item${card.included ? "" : " excluded"}`;

    wrapper.innerHTML = `
      <div class="card-toolbar">
        <label class="include-toggle">
          <input type="checkbox" data-action="toggle-include" ${card.included ? "checked" : ""} />
          <span>Sentence ${idx + 1}</span>
        </label>
        <div class="card-controls">
          <div class="segmented" role="group" aria-label="Preview card direction">
            <button type="button" data-action="side-zh" class="${
              card.previewSide === "zh" ? "active" : ""
            }">ZH → All</button>
            <button type="button" data-action="side-en" class="${
              card.previewSide === "en" ? "active" : ""
            }">EN → All</button>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" data-action="flip">
            ${card.flipped ? "Show Front Only" : "Flip Card"}
          </button>
          <button type="button" class="btn btn-secondary btn-sm" data-action="toggle-edit">
            ${card.editing ? "Done" : "Edit"}
          </button>
        </div>
      </div>

      <div class="card-face">
        ${renderCardFaceHtml(card)}
      </div>

      ${
        card.editing
          ? `
        <div class="card-editor">
          <label class="field field-wide">
            <span>Chinese Sentence</span>
            <input type="text" data-field="hanzi" value="${escapeHtml(card.hanzi)}" />
          </label>
          <label class="field">
            <span>Pinyin</span>
            <input type="text" data-field="pinyin" value="${escapeHtml(card.pinyin)}" />
          </label>
          <label class="field">
            <span>English Translation</span>
            <input type="text" data-field="english" value="${escapeHtml(card.english)}" />
          </label>
          <label class="field field-wide">
            <span>Usage Note</span>
            <input type="text" data-field="usage_note" value="${escapeHtml(card.usage_note)}" />
          </label>
        </div>
      `
          : ""
      }
    `;

    wrapper.addEventListener("click", (event) => {
      const target = event.target.closest("[data-action]");
      if (!target) return;
      const action = target.dataset.action;
      if (action === "side-zh") {
        card.previewSide = "zh";
        renderCards();
      } else if (action === "side-en") {
        card.previewSide = "en";
        renderCards();
      } else if (action === "flip") {
        card.flipped = !card.flipped;
        renderCards();
      } else if (action === "toggle-edit") {
        card.editing = !card.editing;
        renderCards();
      }
    });

    wrapper.addEventListener("change", (event) => {
      if (event.target.dataset.action === "toggle-include") {
        card.included = event.target.checked;
        renderCards();
      }
    });

    wrapper.addEventListener("input", (event) => {
      const field = event.target.dataset.field;
      if (!field) return;
      card[field] = event.target.value;
      const faceEl = wrapper.querySelector(".card-face");
      if (faceEl) {
        faceEl.innerHTML = renderCardFaceHtml(card);
      }
    });

    els.cardsList.appendChild(wrapper);
  });
}

function renderResults() {
  els.summaryWord.textContent = state.targetWord;
  els.targetPinyinInput.value = state.targetPinyin;
  els.targetMeaningInput.value = state.targetMeaning;
  els.resultsSection.classList.remove("hidden");
  renderCards();
}

async function checkHealth() {
  try {
    const res = await fetch("/api/health");
    if (!res.ok) return;
    const data = await res.json();
    if (!data.hasApiKey) {
      els.banner.classList.remove("hidden");
    }
  } catch {
    // Ignore transient health check failure
  }
}

async function exportFile(format) {
  clearError();
  const selected = getSelectedCards().map(({ hanzi, pinyin, english, usage_note }) => ({
    hanzi,
    pinyin,
    english,
    usage_note,
  }));

  if (selected.length === 0) {
    showError("Select at least one sentence to export.");
    return;
  }

  const deckName = els.deckInput.value.trim() || "Chinese Flashcards";
  state.deckName = deckName;

  const btn = format === "apkg" ? els.downloadApkgBtn : els.downloadTxtBtn;
  const originalText = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Preparing...";

  try {
    const res = await fetch(`/api/export/${format}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        deckName,
        targetWord: state.targetWord,
        targetPinyin: state.targetPinyin,
        targetMeaning: state.targetMeaning,
        cards: selected,
      }),
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || `Failed to export .${format} file.`);
    }

    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const safeWord = state.targetWord.replace(/[^\p{L}\p{N}_-]+/gu, "-") || "flashcards";
    link.href = url;
    link.download = `anki-${safeWord}.${format}`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  } catch (err) {
    showError(err.message);
  } finally {
    btn.textContent = originalText;
    updateSummaryBadge();
  }
}

els.dismissBanner.addEventListener("click", () => {
  els.banner.classList.add("hidden");
});

els.targetPinyinInput.addEventListener("input", (e) => {
  state.targetPinyin = e.target.value;
  renderCards();
});

els.targetMeaningInput.addEventListener("input", (e) => {
  state.targetMeaning = e.target.value;
  renderCards();
});

els.form.addEventListener("submit", async (e) => {
  e.preventDefault();
  clearError();

  const word = els.wordInput.value.trim();
  const translation = els.translationInput.value.trim();
  const count = Number.parseInt(els.countSelect.value, 10) || 4;
  const difficulty = els.difficultySelect.value;
  const deckName = els.deckInput.value.trim() || "Chinese Flashcards";

  if (!word || !translation) {
    showError("Please enter both a Chinese word and its English translation.");
    return;
  }

  setGenerating(true);
  try {
    const res = await fetch("/api/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ word, translation, count, difficulty }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || "Failed to generate flashcards.");
    }

    state.targetWord = data.target_word || word;
    state.targetPinyin = data.target_pinyin || "";
    state.targetMeaning = data.target_meaning || translation;
    state.deckName = deckName;
    state.cards = (data.cards || []).map((c) => ({
      hanzi: c.hanzi || "",
      pinyin: c.pinyin || "",
      english: c.english || "",
      usage_note: c.usage_note || "",
      included: true,
      previewSide: "zh",
      flipped: false,
      editing: false,
    }));

    renderResults();
  } catch (err) {
    showError(err.message);
  } finally {
    setGenerating(false);
  }
});

els.downloadApkgBtn.addEventListener("click", () => exportFile("apkg"));
els.downloadTxtBtn.addEventListener("click", () => exportFile("txt"));

checkHealth();
