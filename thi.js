(() => {
  const DATA = window.EXAM_DATA;
  const DRAFT_KEY = "bds_exam_thi_draft_v1";
  const BANK_KEY = "bds_exam_thi_bank_v1";

  function loadBank() {
    try {
      const raw = localStorage.getItem(BANK_KEY);
      if (raw) {
        const p = JSON.parse(raw);
        return { wrong: new Set(p.wrong || []), flagged: new Set(p.flagged || []) };
      }
    } catch {}
    return { wrong: new Set(), flagged: new Set() };
  }

  const bank = loadBank();

  const state = {
    questions: [],
    answers: {}, // { [qId]: "A" | "B" | "C" | "D" }
    wrongIds: bank.wrong,
    flaggedIds: bank.flagged,
    revealedIds: new Set(),
    currentIndex: 0,
    viewMode: "focus",
    quizTitle: "",
    durationMinutes: 0,
    remainingSeconds: 0,
    timerId: null,
    isSubmitted: false,
    isExpired: false,
  };

  function saveBank() {
    try {
      localStorage.setItem(
        BANK_KEY,
        JSON.stringify({ wrong: [...state.wrongIds], flagged: [...state.flaggedIds] })
      );
    } catch {}
    updateHomeBankUI();
  }

  function updateHomeBankUI() {
    const wCnt = state.wrongIds.size;
    const fCnt = state.flaggedIds.size;
    const focusCnt = new Set([...state.wrongIds, ...state.flaggedIds]).size;
    const wEl = document.getElementById("bank-wrong-cnt");
    if (!wEl) return;
    wEl.textContent = wCnt;
    document.getElementById("bank-flag-cnt").textContent = fCnt;
    document.getElementById("btn-home-retry-wrong").disabled = wCnt === 0;
    document.getElementById("btn-home-retry-flag").disabled = fCnt === 0;
    document.getElementById("btn-home-retry-focus").disabled = focusCnt === 0;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function shuffleArray(arr) {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function getAllQuestions(partKey) {
    return DATA[partKey].sections.flatMap((s) => s.questions);
  }

  function findQuestionById(id) {
    for (const pk of ["co_so", "chuyen_mon"]) {
      for (const sec of DATA[pk].sections) {
        const found = sec.questions.find((q) => q.id === id);
        if (found) return found;
      }
    }
    return null;
  }

  function saveDraft() {
    if (state.isSubmitted || state.questions.length === 0) return;
    try {
      localStorage.setItem(
        DRAFT_KEY,
        JSON.stringify({
          quizTitle: state.quizTitle,
          questionIds: state.questions.map((q) => q.id),
          answers: state.answers,
          currentIndex: state.currentIndex,
          durationMinutes: state.durationMinutes,
          remainingSeconds: state.remainingSeconds,
        })
      );
    } catch {}
  }

  function clearDraft() {
    try {
      localStorage.removeItem(DRAFT_KEY);
    } catch {}
  }

  function loadDraft() {
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function checkResumeBanner() {
    const draft = loadDraft();
    const banner = document.getElementById("resume-banner");
    if (draft && Array.isArray(draft.questionIds) && draft.questionIds.length > 0) {
      const done = Object.keys(draft.answers || {}).length;
      document.getElementById("resume-info").textContent =
        `${draft.quizTitle} — Đã chọn ${done}/${draft.questionIds.length} câu`;
      banner.style.display = "flex";
    } else {
      banner.style.display = "none";
    }
  }

  function initHome() {
    document.getElementById("cs-total-meta").textContent =
      `${DATA.co_so.total} câu • ${DATA.co_so.sections.length} chuyên đề`;
    document.getElementById("cm-total-meta").textContent =
      `${DATA.chuyen_mon.total} câu`;

    document.getElementById("cs-sections-list").innerHTML = DATA.co_so.sections
      .map(
        (sec) => `
      <button class="section-item" onclick="startSection('co_so', ${sec.index})">
        <span class="section-item-title">${escapeHtml(sec.title)}</span>
        <span class="section-item-count">${sec.count} câu</span>
      </button>`
      )
      .join("");

    const cmAll = getAllQuestions("chuyen_mon");
    const chunkSize = 50;
    const cmChunks = [];
    for (let i = 0; i < cmAll.length; i += chunkSize) {
      const slice = cmAll.slice(i, i + chunkSize);
      cmChunks.push({
        index: cmChunks.length + 1,
        startNum: slice[0].num,
        endNum: slice[slice.length - 1].num,
        count: slice.length,
        startIdx: i,
        endIdx: i + slice.length,
      });
    }
    document.getElementById("cm-chunks-list").innerHTML = cmChunks
      .map(
        (ch) => `
      <button class="section-item" onclick="startCmChunk(${ch.startIdx}, ${ch.endIdx}, 'Chuyên môn - Cụm ${ch.index} (Câu ${ch.startNum}–${ch.endNum})')">
        <span class="section-item-title">Cụm ${ch.index}: Câu ${ch.startNum} – ${ch.endNum}</span>
        <span class="section-item-count">${ch.count} câu</span>
      </button>`
      )
      .join("");

    checkResumeBanner();
    updateHomeBankUI();
  }

  function stopTimer() {
    if (state.timerId !== null) {
      clearInterval(state.timerId);
      state.timerId = null;
    }
  }

  function formatTimer(totalSec) {
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

  function updateTimerUI() {
    const pill = document.getElementById("timer-pill");
    const valEl = document.getElementById("timer-value");
    if (!state.durationMinutes) {
      pill.style.display = "none";
      return;
    }
    pill.style.display = "inline-flex";
    valEl.textContent = formatTimer(state.remainingSeconds);
    pill.classList.toggle("timer-warning", state.remainingSeconds > 0 && state.remainingSeconds <= 300);
    pill.classList.toggle("timer-expired", state.remainingSeconds === 0);
  }

  function startTimer(minutes, customRemainingSec = null) {
    stopTimer();
    state.durationMinutes = minutes || 0;
    state.remainingSeconds = customRemainingSec !== null ? customRemainingSec : state.durationMinutes * 60;
    state.isExpired = false;
    updateTimerUI();

    if (!state.durationMinutes) return;

    state.timerId = setInterval(() => {
      if (state.remainingSeconds > 0) {
        state.remainingSeconds--;
        updateTimerUI();
        if (state.remainingSeconds % 5 === 0) saveDraft();
      }
      if (state.remainingSeconds <= 0) {
        stopTimer();
        state.isExpired = true;
        submitExam(true);
      }
    }, 1000);
  }

  function calcDefaultMinutes(count) {
    return Math.min(120, Math.max(1, Math.ceil((count || 1) * 1.2)));
  }

  function launchQuiz(questions, title, durationMinutes = 0, restored = null) {
    state.questions = questions;
    state.answers = restored ? { ...(restored.answers || {}) } : {};
    state.currentIndex = restored ? (restored.currentIndex || 0) : 0;
    state.quizTitle = title;
    state.isSubmitted = false;
    state.revealedIds = new Set();
    state.isExpired = false;

    document.getElementById("home-screen").style.display = "none";
    document.getElementById("quiz-screen").style.display = "block";
    document.getElementById("topbar-actions").style.display = "flex";
    document.getElementById("quiz-title").textContent = title;
    document.getElementById("finish-banner").style.display = "none";

    document.getElementById("btn-finish-exam").style.display = "inline-flex";
    document.getElementById("btn-finish-exam-toolbar").style.display = "inline-flex";
    document.getElementById("chip-correct").style.display = "none";
    document.getElementById("chip-wrong").style.display = "none";
    document.getElementById("score-label").textContent = "Đã chọn:";
    document.getElementById("nav-legend").innerHTML =
      `<span><i class="dot dot-picked"></i> Đã chọn</span><span><i class="dot dot-empty"></i> Chưa chọn</span>`;

    const effectiveMinutes = durationMinutes > 0 ? durationMinutes : calcDefaultMinutes(questions.length);
    const remSec = restored && restored.remainingSeconds ? restored.remainingSeconds : null;
    startTimer(effectiveMinutes, remSec);
    saveDraft();
    renderQuiz();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  window.startQuiz = function (partKey, mode) {
    const all = getAllQuestions(partKey);
    const label = DATA[partKey].title;
    if (mode === "all") launchQuiz(all, `${label} — Trọn bộ (${all.length} câu • 120 phút)`, 120);
    else if (mode === "random50") launchQuiz(shuffleArray(all).slice(0, 50), `${label} — Đề thi thử 50 câu (60 phút)`, 60);
    else if (mode === "random100") launchQuiz(shuffleArray(all).slice(0, 100), `${label} — Đề thi thử 100 câu (120 phút)`, 120);
  };

  window.startMockExam = function (examId) {
    const exam = (window.MOCK_EXAMS || {})[examId];
    if (!exam) return;
    const qs = (exam.questionIds || []).map(findQuestionById).filter(Boolean);
    if (qs.length) launchQuiz(qs, exam.title, exam.durationMinutes || 120);
  };

  window.startSection = function (partKey, sectionIndex) {
    const sec = DATA[partKey].sections.find((s) => s.index === sectionIndex);
    if (!sec) return;
    launchQuiz(sec.questions, `${DATA[partKey].title} — ${sec.title}`, 0);
  };

  window.startCmChunk = function (startIdx, endIdx, title) {
    const all = getAllQuestions("chuyen_mon");
    const slice = all.slice(startIdx, endIdx);
    const mins = slice.length === 50 ? 60 : 0;
    launchQuiz(slice, title, mins);
  };

  window.goHome = function () {
    stopTimer();
    document.getElementById("quiz-screen").style.display = "none";
    document.getElementById("topbar-actions").style.display = "none";
    document.getElementById("home-screen").style.display = "block";
    checkResumeBanner();
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  window.resetCurrentQuiz = function () {
    if (!confirm("Bạn muốn làm lại toàn bộ đề này từ đầu?")) return;
    clearDraft();
    launchQuiz(state.questions, state.quizTitle, state.durationMinutes);
  };

  window.setViewMode = function (mode) {
    state.viewMode = mode;
    document.getElementById("mode-focus-btn").classList.toggle("active", mode === "focus");
    document.getElementById("mode-list-btn").classList.toggle("active", mode === "list");
    renderQuiz();
  };

  function computeStats() {
    let correct = 0;
    let wrong = 0;
    let answered = 0;
    for (const q of state.questions) {
      const picked = state.answers[q.id];
      if (!picked) continue;
      answered++;
      if (!q.answer) continue;
      if (picked === q.answer) correct++;
      else wrong++;
    }
    const total = state.questions.length;
    return { correct, wrong, answered, remain: total - answered, total };
  }

  function updateStatsUI() {
    const st = computeStats();
    document.getElementById("stat-picked").textContent = st.answered;
    document.getElementById("stat-total-inline").textContent = st.total;
    document.getElementById("sidebar-progress").textContent = `${st.answered}/${st.total}`;

    if (state.isSubmitted) {
      document.getElementById("score-label").textContent = "Điểm:";
      document.getElementById("score-value").textContent = st.correct;
      document.getElementById("score-total").textContent = st.total;
      document.getElementById("stat-correct").textContent = st.correct;
      document.getElementById("stat-wrong").textContent = st.wrong;
      document.getElementById("chip-correct").style.display = "inline-flex";
      document.getElementById("chip-wrong").style.display = "inline-flex";
    } else {
      document.getElementById("score-label").textContent = "Đã chọn:";
      document.getElementById("score-value").textContent = st.answered;
      document.getElementById("score-total").textContent = st.total;
    }
  }

  function submitExam(autoByTimeout = false) {
    if (state.isSubmitted) return;
    const st = computeStats();
    if (!autoByTimeout && st.remain > 0) {
      const ok = confirm(`Bạn mới chọn ${st.answered}/${st.total} câu (còn ${st.remain} câu chưa chọn). Bạn chắc chắn muốn Kết thúc & Nộp bài?`);
      if (!ok) return;
    }

    stopTimer();
    clearDraft();
    state.isSubmitted = true;

    for (const q of state.questions) {
      const p = state.answers[q.id];
      if (!q.answer) continue;
      // Giữ nguyên câu đã từng sai trong Sổ tay để tránh sót khi ăn may đúng 1 lần; chỉ xóa khi người dùng tự bấm ➖ Xóa
      if (p && p !== q.answer) state.wrongIds.add(q.id);
    }
    saveBank();

    document.getElementById("btn-finish-exam").style.display = "none";
    document.getElementById("btn-finish-exam-toolbar").style.display = "none";
    document.getElementById("nav-legend").innerHTML =
      `<span><i class="dot dot-correct"></i> Đúng</span><span><i class="dot dot-wrong"></i> Sai</span><span><i class="dot dot-empty"></i> Bỏ trống</span>`;

    const banner = document.getElementById("finish-banner");
    banner.style.display = "block";
    banner.querySelector("h3").textContent = autoByTimeout
      ? "⏰ Hết giờ! Hệ thống đã tự động chấm bài:"
      : "🏁 Đã nộp bài & Chấm điểm!";

    const pct = st.total > 0 ? Math.round((st.correct / st.total) * 100) : 0;
    const sessionFlagged = state.questions.filter((q) => state.flaggedIds.has(q.id)).length;
    const sessionFocus = new Set([
      ...state.questions.filter((q) => state.answers[q.id] && q.answer && state.answers[q.id] !== q.answer).map((q) => q.id),
      ...state.questions.filter((q) => state.flaggedIds.has(q.id)).map((q) => q.id),
    ]).size;

    document.getElementById("finish-summary-text").innerHTML =
      `Điểm số của bạn: <strong>${st.correct} / ${st.total} điểm</strong> (${pct}%) • Đúng ${st.correct} câu, Sai ${st.wrong} câu, Bỏ trống ${st.remain} câu.`;
    document.getElementById("btn-retry-wrong-session").style.display = st.wrong > 0 ? "inline-flex" : "none";
    document.getElementById("btn-retry-flagged-session").style.display = sessionFlagged > 0 ? "inline-flex" : "none";
    document.getElementById("btn-retry-focus-session").style.display = sessionFocus > 0 ? "inline-flex" : "none";

    renderQuiz();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function buildFeedbackHtml(q, picked) {
    if (!state.isSubmitted) return "";
    if (!picked) {
      return `
        <div class="feedback-box feedback-wrong">
          <div class="feedback-header">
            <span>⚪ Chưa chọn đáp án</span>
            <span class="feedback-answer-pill">Đáp án đúng: ${q.answer}</span>
          </div>
          <div class="feedback-detail"><strong>${q.answer}.</strong> ${escapeHtml(q.options[q.answer] || "")}</div>
          ${q.ref ? `<div class="feedback-ref">📚 ${escapeHtml(q.ref)}</div>` : ""}
        </div>`;
    }
    if (picked === q.answer) {
      return `
        <div class="feedback-box feedback-correct">
          <div class="feedback-header">
            <span>✅ Chính xác! (+1 điểm) — Bạn chọn <strong>${picked}</strong></span>
            <span class="feedback-answer-pill">Đáp án đúng: ${q.answer}</span>
          </div>
          ${q.ref ? `<div class="feedback-ref">📚 ${escapeHtml(q.ref)}</div>` : ""}
        </div>`;
    }
    return `
      <div class="feedback-box feedback-wrong">
        <div class="feedback-header">
          <span>❌ Chưa đúng — Bạn chọn <strong>${picked}</strong></span>
          <span class="feedback-answer-pill">Đáp án đúng: ${q.answer}</span>
        </div>
        <div class="feedback-detail"><strong>${q.answer}.</strong> ${escapeHtml(q.options[q.answer] || "")}</div>
        ${q.ref ? `<div class="feedback-ref">📚 ${escapeHtml(q.ref)}</div>` : ""}
      </div>`;
  }

  function buildQuestionCardHtml(q, idx) {
    const picked = state.answers[q.id];
    const isRevealed = state.revealedIds.has(q.id);
    const optionKeys = ["A", "B", "C", "D"].filter((k) => q.options[k] !== undefined);

    const optionsHtml = optionKeys
      .map((key) => {
        let cls = "option-btn";
        if (!state.isSubmitted) {
          if (isRevealed && q.answer && key === q.answer) cls += " opt-correct";
          else if (picked === key) cls += " opt-picked";
        } else {
          if (key === q.answer) cls += " opt-correct";
          else if (picked === key) cls += " opt-wrong";
        }
        return `
          <button
            class="${cls}"
            ${state.isSubmitted ? "disabled" : ""}
            onclick="selectAnswer('${q.id}', '${key}', ${idx})"
          >
            <span class="option-letter">${key}</span>
            <span>${escapeHtml(q.options[key])}</span>
          </button>`;
      })
      .join("");

    const revealNoteHtml = !state.isSubmitted && isRevealed
      ? `<div class="feedback-box ${q.answer ? "feedback-correct" : "feedback-unknown"}">
          <div class="feedback-header">
            <span>${q.answer ? `👁️ Đang hiện đáp án đúng: <strong>${q.answer}</strong>` : '⚠️ Câu này bảng đáp án gốc đang để dấu "?"'}</span>
          </div>
          ${q.ref ? `<div class="feedback-ref">📚 ${escapeHtml(q.ref)}</div>` : ""}
        </div>`
      : "";

    const isFlagged = state.flaggedIds.has(q.id);
    return `
      <article class="question-card" id="q-card-${idx}">
        <div class="q-actions-row">
          <div class="question-meta" style="margin-bottom:0;">
            <span class="q-badge">Câu ${idx + 1} / ${state.questions.length} (Gốc: Câu ${q.num})</span>
            <span>${escapeHtml(q.sectionTitle)}</span>
          </div>
          <div class="q-action-btns">
            <button class="btn-reveal ${isRevealed ? "is-revealed" : ""}" onclick="toggleQuestionReveal('${q.id}', ${idx})" title="Ẩn hoặc hiện đáp án câu này">
              ${isRevealed ? "🙈 Ẩn" : "👁️ Hiện"}
            </button>
            <button class="btn-flag ${isFlagged ? "is-flagged" : ""}" onclick="toggleFlag('${q.id}', ${idx})">
              ${isFlagged ? "⭐ Đã đánh dấu 50/50" : "☆ Đánh dấu 50/50"}
            </button>
          </div>
        </div>
        <p class="question-text">${escapeHtml(q.question)}</p>
        <div class="options-list">${optionsHtml}</div>
        ${state.isSubmitted ? buildFeedbackHtml(q, picked) : revealNoteHtml}
      </article>`;
  }

  window.toggleQuestionReveal = function (qId, idx) {
    if (state.revealedIds.has(qId)) state.revealedIds.delete(qId);
    else state.revealedIds.add(qId);
    if (state.viewMode === "focus") renderFocus();
    else {
      const el = document.querySelector(`#list-container #q-card-${idx}`);
      if (el) el.outerHTML = buildQuestionCardHtml(state.questions[idx], idx);
    }
  };

  window.toggleFlag = function (qId, idx) {
    if (state.flaggedIds.has(qId)) state.flaggedIds.delete(qId);
    else state.flaggedIds.add(qId);
    saveBank();
    if (state.viewMode === "focus") renderFocus();
    else {
      const el = document.querySelector(`#list-container #q-card-${idx}`);
      if (el) el.outerHTML = buildQuestionCardHtml(state.questions[idx], idx);
    }
    renderNavGrid();
  };

  window.selectAnswer = function (qId, choice, idx) {
    if (state.isSubmitted) return;
    const q = state.questions[idx];
    if (!q) return;

    state.answers[qId] = choice;
    saveDraft();

    if (state.viewMode === "focus") {
      renderFocus();
    } else {
      const cardEl = document.querySelector(`#list-container #q-card-${idx}`);
      if (cardEl) cardEl.outerHTML = buildQuestionCardHtml(q, idx);
    }
    renderNavGrid();
    updateStatsUI();
  };

  function renderFocus() {
    const container = document.getElementById("focus-container");
    const q = state.questions[state.currentIndex];
    if (!q) {
      container.innerHTML = "";
      return;
    }
    container.innerHTML = `
      ${buildQuestionCardHtml(q, state.currentIndex)}
      <div class="focus-nav">
        <button class="btn btn-outline" onclick="prevQuestion()" ${state.currentIndex === 0 ? "disabled" : ""}>← Câu trước</button>
        <span class="shortcut-hint">Phím tắt: A/B/C/D chọn (được đổi lại) • ←/→ chuyển câu</span>
        <button class="btn btn-primary" onclick="nextQuestion()" ${state.currentIndex >= state.questions.length - 1 ? "disabled" : ""}>Câu tiếp →</button>
      </div>`;
  }

  function renderList() {
    document.getElementById("list-container").innerHTML = state.questions
      .map((q, idx) => buildQuestionCardHtml(q, idx))
      .join("");
  }

  function renderNavGrid() {
    const grid = document.getElementById("nav-grid");
    grid.innerHTML = state.questions
      .map((q, idx) => {
        const picked = state.answers[q.id];
        const classes = ["nav-cell"];
        if (state.viewMode === "focus" && idx === state.currentIndex) classes.push("is-current");
        if (state.flaggedIds.has(q.id)) classes.push("is-flagged-nav");
        if (!state.isSubmitted) {
          if (picked) classes.push("is-picked");
        } else if (picked) {
          if (picked === q.answer) classes.push("is-correct");
          else classes.push("is-wrong");
        }
        return `<button class="${classes.join(" ")}" onclick="jumpToQuestion(${idx})">${idx + 1}</button>`;
      })
      .join("");
  }

  window.jumpToQuestion = function (idx) {
    state.currentIndex = idx;
    if (state.viewMode === "focus") {
      renderFocus();
      renderNavGrid();
    } else {
      const el = document.querySelector(`#list-container #q-card-${idx}`);
      if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  };

  window.prevQuestion = function () {
    if (state.currentIndex > 0) {
      state.currentIndex--;
      renderFocus();
      renderNavGrid();
    }
  };

  window.nextQuestion = function () {
    if (state.currentIndex < state.questions.length - 1) {
      state.currentIndex++;
      renderFocus();
      renderNavGrid();
    }
  };

  function renderQuiz() {
    const focusEl = document.getElementById("focus-container");
    const listEl = document.getElementById("list-container");
    if (state.viewMode === "focus") {
      focusEl.style.display = "block";
      listEl.style.display = "none";
      listEl.innerHTML = "";
      renderFocus();
    } else {
      focusEl.style.display = "none";
      focusEl.innerHTML = "";
      listEl.style.display = "block";
      renderList();
    }
    renderNavGrid();
    updateStatsUI();
  }

  document.getElementById("btn-back-home").addEventListener("click", goHome);
  document.getElementById("btn-reset-quiz").addEventListener("click", window.resetCurrentQuiz);
  document.getElementById("btn-finish-exam").addEventListener("click", () => submitExam(false));
  document.getElementById("btn-finish-exam-toolbar").addEventListener("click", () => submitExam(false));

  document.getElementById("btn-resume-exam").addEventListener("click", () => {
    const draft = loadDraft();
    if (!draft) return;
    const qs = (draft.questionIds || []).map(findQuestionById).filter(Boolean);
    if (qs.length) launchQuiz(qs, draft.quizTitle, draft.durationMinutes || 0, draft);
  });

  document.getElementById("btn-discard-resume").addEventListener("click", () => {
    clearDraft();
    checkResumeBanner();
    updateHomeBankUI();
  });

  document.getElementById("btn-retry-wrong-session").addEventListener("click", () => {
    const wrongQs = state.questions.filter((q) => state.answers[q.id] && q.answer && state.answers[q.id] !== q.answer);
    if (wrongQs.length) launchQuiz(wrongQs, `Thi lại các câu sai (${wrongQs.length} câu)`, 0);
  });

  document.getElementById("btn-retry-flagged-session").addEventListener("click", () => {
    const flagQs = state.questions.filter((q) => state.flaggedIds.has(q.id));
    if (flagQs.length) launchQuiz(flagQs, `Thi lại các câu 50/50 (${flagQs.length} câu)`, 0);
  });

  document.getElementById("btn-retry-focus-session").addEventListener("click", () => {
    const focusSet = new Set([
      ...state.questions.filter((q) => state.answers[q.id] && q.answer && state.answers[q.id] !== q.answer).map((q) => q.id),
      ...state.questions.filter((q) => state.flaggedIds.has(q.id)).map((q) => q.id),
    ]);
    const focusQs = state.questions.filter((q) => focusSet.has(q.id));
    if (focusQs.length) launchQuiz(focusQs, `Thi lại Sai + 50/50 (${focusQs.length} câu)`, 0);
  });

  document.getElementById("btn-home-retry-wrong").addEventListener("click", () => {
    const qs = [...state.wrongIds].map(findQuestionById).filter(Boolean);
    if (qs.length) launchQuiz(qs, `Thi lại câu sai tích lũy (${qs.length} câu)`, 0);
  });

  document.getElementById("btn-home-retry-flag").addEventListener("click", () => {
    const qs = [...state.flaggedIds].map(findQuestionById).filter(Boolean);
    if (qs.length) launchQuiz(qs, `Thi lại câu 50/50 (${qs.length} câu)`, 0);
  });

  document.getElementById("btn-home-retry-focus").addEventListener("click", () => {
    const set = new Set([...state.wrongIds, ...state.flaggedIds]);
    const qs = [...set].map(findQuestionById).filter(Boolean);
    if (qs.length) launchQuiz(qs, `Thi lại Sai + 50/50 (${qs.length} câu)`, 0);
  });

  function renderWrongNotebook() {
    const body = document.getElementById("wrong-notebook-body");
    const retryBtn = document.getElementById("btn-modal-retry-wrong");
    const qs = [...state.wrongIds].map(findQuestionById).filter(Boolean);
    retryBtn.disabled = qs.length === 0;
    if (qs.length === 0) {
      body.innerHTML = `<p style="color:#6b7280; text-align:center; padding:24px 0;">🎉 Sổ tay câu sai đang trống! Khi nào làm sai câu nào, câu đó sẽ tự động lưu vào đây để bạn ôn kỹ.</p>`;
      return;
    }
    const rows = qs
      .map(
        (q, i) => `
      <tr>
        <td style="white-space:nowrap;"><strong>#${i + 1}</strong><br><small style="color:#6b7280;">Câu ${q.num}</small></td>
        <td>
          <div style="font-size:0.78rem; color:#2563eb; font-weight:600; margin-bottom:4px;">${escapeHtml(q.sectionTitle)}</div>
          <div style="font-weight:600; margin-bottom:6px;">${escapeHtml(q.question)}</div>
          <div style="color:#15803d;">✅ <strong>${q.answer}.</strong> ${escapeHtml(q.options[q.answer] || "")}</div>
          ${q.ref ? `<div style="font-size:0.8rem; color:#6b7280; margin-top:3px;">📚 ${escapeHtml(q.ref)}</div>` : ""}
        </td>
        <td style="text-align:center; vertical-align:middle;">
          <button class="btn-remove-row" onclick="removeWrongFromNotebook('${q.id}')" title="Đã thuộc, xóa khỏi bảng câu sai">➖ Xóa</button>
        </td>
      </tr>`
      )
      .join("");
    body.innerHTML = `
      <p style="margin-top:0; color:#4b5563;">Đang lưu <strong>${qs.length} câu</strong>. Câu làm đúng lại vẫn được giữ ở đây để bạn ôn kỹ — khi nào chắc chắn không sai nữa thì bấm <strong>➖ Xóa</strong>.</p>
      <table class="wrong-table">
        <thead><tr><th>STT</th><th>Câu hỏi &amp; Đáp án đúng</th><th>Thao tác</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>`;
  }

  window.removeWrongFromNotebook = function (qId) {
    state.wrongIds.delete(qId);
    saveBank();
    renderWrongNotebook();
  };

  document.getElementById("btn-open-wrong-notebook").addEventListener("click", () => {
    renderWrongNotebook();
    document.getElementById("wrong-notebook-modal").style.display = "flex";
  });
  document.getElementById("btn-close-wrong-notebook").addEventListener("click", () => {
    document.getElementById("wrong-notebook-modal").style.display = "none";
  });
  document.getElementById("wrong-notebook-modal").addEventListener("click", (e) => {
    if (e.target.id === "wrong-notebook-modal") e.target.style.display = "none";
  });
  document.getElementById("btn-modal-retry-wrong").addEventListener("click", () => {
    const qs = [...state.wrongIds].map(findQuestionById).filter(Boolean);
    if (qs.length) {
      document.getElementById("wrong-notebook-modal").style.display = "none";
      launchQuiz(qs, `Thi lại Sổ tay câu sai (${qs.length} câu)`, 0);
    }
  });

  document.getElementById("btn-home-clear-bank").addEventListener("click", () => {
    if (!confirm("Xóa toàn bộ danh sách câu Sai & 50/50 đã lưu trong Bản Thi Thử?")) return;
    state.wrongIds.clear();
    state.flaggedIds.clear();
    saveBank();
  });

  document.addEventListener("keydown", (e) => {
    if (document.getElementById("quiz-screen").style.display === "none") return;
    if (state.viewMode !== "focus" || state.isSubmitted) return;
    const tag = (e.target && e.target.tagName) || "";
    if (tag === "INPUT" || tag === "TEXTAREA") return;

    const key = e.key.toUpperCase();
    const map = { "1": "A", "2": "B", "3": "C", "4": "D", A: "A", B: "B", C: "C", D: "D" };
    if (map[key]) {
      const q = state.questions[state.currentIndex];
      if (q && q.options[map[key]] !== undefined) {
        window.selectAnswer(q.id, map[key], state.currentIndex);
      }
    } else if (e.key === "ArrowRight") window.nextQuestion();
    else if (e.key === "ArrowLeft") window.prevQuestion();
  });

  initHome();
})();
