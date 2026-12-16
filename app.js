(() => {
  const DATA = window.EXAM_DATA;
  const WRONG_STORAGE_KEY = "bds_exam_wrong_ids_v1";

  const state = {
    questions: [],
    answers: {}, // { [questionId]: "A" | "B" | "C" | "D" }
    revealedIds: new Set(),
    currentIndex: 0,
    viewMode: "focus", // "focus" | "list"
    quizTitle: "",
    wrongIds: new Set(loadWrongIds()),
    durationMinutes: 0,
    remainingSeconds: 0,
    timerId: null,
    isExpired: false,
  };

  function loadWrongIds() {
    try {
      const raw = localStorage.getItem(WRONG_STORAGE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  function saveWrongIds() {
    try {
      localStorage.setItem(WRONG_STORAGE_KEY, JSON.stringify([...state.wrongIds]));
    } catch {
      // ignore storage errors
    }
    updateWrongBankUI();
  }

  function updateWrongBankUI() {
    const count = state.wrongIds.size;
    document.getElementById("wrong-count-badge").textContent = count;
    const btn = document.getElementById("btn-practice-wrong");
    btn.disabled = count === 0;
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
    for (const partKey of ["co_so", "chuyen_mon"]) {
      for (const sec of DATA[partKey].sections) {
        const found = sec.questions.find((q) => q.id === id);
        if (found) return found;
      }
    }
    return null;
  }

  function initHome() {
    document.getElementById("cs-total-meta").textContent =
      `${DATA.co_so.total} câu • ${DATA.co_so.sections.length} chuyên đề`;
    document.getElementById("cm-total-meta").textContent =
      `${DATA.chuyen_mon.total} câu`;

    const csList = document.getElementById("cs-sections-list");
    csList.innerHTML = DATA.co_so.sections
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

    const cmList = document.getElementById("cm-chunks-list");
    cmList.innerHTML = cmChunks
      .map(
        (ch) => `
      <button class="section-item" onclick="startCmChunk(${ch.startIdx}, ${ch.endIdx}, 'Chuyên môn - Cụm ${ch.index} (Câu ${ch.startNum}–${ch.endNum})')">
        <span class="section-item-title">Cụm ${ch.index}: Câu ${ch.startNum} – ${ch.endNum}</span>
        <span class="section-item-count">${ch.count} câu</span>
      </button>`
      )
      .join("");

    updateWrongBankUI();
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

  function startTimer(minutes) {
    stopTimer();
    state.durationMinutes = minutes || 0;
    state.remainingSeconds = state.durationMinutes * 60;
    state.isExpired = false;
    updateTimerUI();

    if (!state.durationMinutes) return;

    state.timerId = setInterval(() => {
      if (state.remainingSeconds > 0) {
        state.remainingSeconds--;
        updateTimerUI();
      }
      if (state.remainingSeconds <= 0) {
        stopTimer();
        state.isExpired = true;
        renderQuiz();
      }
    }, 1000);
  }

  function calcDefaultMinutes(count) {
    return Math.min(120, Math.max(1, Math.ceil((count || 1) * 1.2)));
  }

  function launchQuiz(questions, title, durationMinutes = 0) {
    state.questions = questions;
    state.answers = {};
    state.revealedIds = new Set();
    state.currentIndex = 0;
    state.quizTitle = title;

    document.getElementById("home-screen").style.display = "none";
    document.getElementById("quiz-screen").style.display = "block";
    document.getElementById("topbar-actions").style.display = "flex";
    document.getElementById("quiz-title").textContent = title;
    document.getElementById("finish-banner").style.display = "none";

    const effectiveMinutes = durationMinutes > 0 ? durationMinutes : calcDefaultMinutes(questions.length);
    startTimer(effectiveMinutes);
    renderQuiz();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  window.startQuiz = function (partKey, mode) {
    const all = getAllQuestions(partKey);
    const label = DATA[partKey].title;
    if (mode === "all") {
      launchQuiz(all, `${label} — Trọn bộ (${all.length} câu • 120 phút)`, 120);
    } else if (mode === "random50") {
      launchQuiz(shuffleArray(all).slice(0, 50), `${label} — Đề thi thử 50 câu (60 phút)`, 60);
    } else if (mode === "random100") {
      launchQuiz(shuffleArray(all).slice(0, 100), `${label} — Đề thi thử 100 câu (120 phút)`, 120);
    }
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
    updateWrongBankUI();
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  window.resetCurrentQuiz = function () {
    state.answers = {};
    state.revealedIds = new Set();
    state.currentIndex = 0;
    document.getElementById("finish-banner").style.display = "none";
    startTimer(state.durationMinutes);
    renderQuiz();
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
      if (q.answer === null) continue;
      if (picked === q.answer) correct++;
      else wrong++;
    }
    const total = state.questions.length;
    return { correct, wrong, answered, remain: total - answered, total };
  }

  function updateStatsUI() {
    const st = computeStats();
    document.getElementById("score-value").textContent = st.correct;
    document.getElementById("score-total").textContent = st.total;
    document.getElementById("stat-correct").textContent = st.correct;
    document.getElementById("stat-wrong").textContent = st.wrong;
    document.getElementById("stat-remain").textContent = st.remain;
    document.getElementById("sidebar-progress").textContent = `${st.answered}/${st.total}`;

    const banner = document.getElementById("finish-banner");
    if ((st.answered === st.total && st.total > 0) || state.isExpired) {
      if (st.answered === st.total && st.total > 0) stopTimer();
      banner.style.display = "block";
      banner.querySelector("h3").textContent = state.isExpired
        ? "⏰ Đã hết thời gian làm bài!"
        : "🎉 Bạn đã hoàn thành bài thi!";
      const pct = st.total > 0 ? Math.round((st.correct / st.total) * 100) : 0;
      document.getElementById("finish-summary-text").innerHTML =
        `Điểm số của bạn: <strong>${st.correct} / ${st.total} điểm</strong> (${pct}%) • Đúng ${st.correct} câu, Sai ${st.wrong} câu, Chưa làm ${st.remain} câu.`;
      const retryWrongBtn = document.getElementById("btn-retry-wrong-session");
      retryWrongBtn.style.display = st.wrong > 0 ? "inline-flex" : "none";
    } else {
      banner.style.display = "none";
    }
  }

  function buildFeedbackHtml(q, picked) {
    if (!picked) return "";
    if (q.answer === null) {
      return `
        <div class="feedback-box feedback-unknown">
          <div class="feedback-header">
            <span>⚠️ Bạn chọn <strong>${picked}</strong> — Câu này bảng đáp án gốc đang để dấu "?"</span>
            <span class="feedback-answer-pill">Chưa có đáp án</span>
          </div>
          ${q.ref ? `<div class="feedback-ref">📚 ${escapeHtml(q.ref)}</div>` : ""}
        </div>`;
    }

    const isCorrect = picked === q.answer;
    const correctText = q.options[q.answer] || "";

    if (isCorrect) {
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
        <div class="feedback-detail">
          <strong>${q.answer}.</strong> ${escapeHtml(correctText)}
        </div>
        ${q.ref ? `<div class="feedback-ref">📚 ${escapeHtml(q.ref)}</div>` : ""}
      </div>`;
  }

  window.toggleQuestionReveal = function (qId, idx) {
    if (state.revealedIds.has(qId)) state.revealedIds.delete(qId);
    else state.revealedIds.add(qId);

    if (state.viewMode === "focus") {
      renderFocus();
    } else {
      const cardEl = document.querySelector(`#list-container #q-card-${idx}`);
      if (cardEl && state.questions[idx]) {
        cardEl.outerHTML = buildQuestionCardHtml(state.questions[idx], idx);
      }
    }
  };

  function buildQuestionCardHtml(q, idx) {
    const picked = state.answers[q.id];
    const isAnswered = Boolean(picked);
    const isRevealed = state.revealedIds.has(q.id);
    const optionKeys = ["A", "B", "C", "D"].filter((k) => q.options[k] !== undefined);

    const optionsHtml = optionKeys
      .map((key) => {
        let cls = "option-btn";
        if (isRevealed && !isAnswered) {
          if (q.answer && key === q.answer) cls += " opt-correct";
        } else if (isAnswered) {
          if (q.answer === null) {
            if (picked === key) cls += " opt-selected-unknown";
          } else if (key === q.answer) {
            cls += " opt-correct";
          } else if (picked === key) {
            cls += " opt-wrong";
          }
        }
        return `
          <button
            class="${cls}"
            ${isAnswered || state.isExpired ? "disabled" : ""}
            onclick="selectAnswer('${q.id}', '${key}', ${idx})"
          >
            <span class="option-letter">${key}</span>
            <span>${escapeHtml(q.options[key])}</span>
          </button>`;
      })
      .join("");

    const revealNoteHtml = !isAnswered && isRevealed
      ? `<div class="feedback-box ${q.answer ? "feedback-correct" : "feedback-unknown"}">
          <div class="feedback-header">
            <span>${q.answer ? `👁️ Đang hiện đáp án đúng: <strong>${q.answer}</strong>` : '⚠️ Câu này bảng đáp án gốc đang để dấu "?"'}</span>
          </div>
          ${q.ref ? `<div class="feedback-ref">📚 ${escapeHtml(q.ref)}</div>` : ""}
        </div>`
      : "";

    return `
      <article class="question-card" id="q-card-${idx}">
        <div class="question-meta">
          <span class="q-badge">Câu ${idx + 1} / ${state.questions.length} (Gốc: Câu ${q.num})</span>
          <div class="q-action-btns">
            <span>${escapeHtml(q.sectionTitle)}</span>
            <button class="btn-reveal ${isRevealed ? "is-revealed" : ""}" onclick="toggleQuestionReveal('${q.id}', ${idx})" title="Ẩn hoặc hiện đáp án câu này">
              ${isRevealed ? "🙈 Ẩn" : "👁️ Hiện"}
            </button>
          </div>
        </div>
        <p class="question-text">${escapeHtml(q.question)}</p>
        <div class="options-list">${optionsHtml}</div>
        ${isAnswered ? buildFeedbackHtml(q, picked) : revealNoteHtml}
      </article>`;
  }

  window.selectAnswer = function (qId, choice, idx) {
    if (state.isExpired || state.answers[qId]) return;
    const q = state.questions[idx];
    if (!q) return;

    state.answers[qId] = choice;

    if (q.answer !== null) {
      if (choice === q.answer) {
        state.wrongIds.delete(qId);
      } else {
        state.wrongIds.add(qId);
      }
      saveWrongIds();
    }

    if (state.viewMode === "focus") {
      renderFocus();
    } else {
      const cardEl = document.querySelector(`#list-container #q-card-${idx}`);
      if (cardEl) {
        cardEl.outerHTML = buildQuestionCardHtml(q, idx);
      }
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
        <button class="btn btn-outline" onclick="prevQuestion()" ${state.currentIndex === 0 ? "disabled" : ""}>
          ← Câu trước
        </button>
        <span class="shortcut-hint">Phím tắt: A/B/C/D để chọn • ←/→ chuyển câu</span>
        <button class="btn btn-primary" onclick="nextQuestion()" ${state.currentIndex >= state.questions.length - 1 ? "disabled" : ""}>
          Câu tiếp →
        </button>
      </div>`;
  }

  function renderList() {
    const container = document.getElementById("list-container");
    container.innerHTML = state.questions.map((q, idx) => buildQuestionCardHtml(q, idx)).join("");
  }

  function renderNavGrid() {
    const grid = document.getElementById("nav-grid");
    grid.innerHTML = state.questions
      .map((q, idx) => {
        const picked = state.answers[q.id];
        const classes = ["nav-cell"];
        if (state.viewMode === "focus" && idx === state.currentIndex) {
          classes.push("is-current");
        }
        if (picked) {
          if (q.answer === null) classes.push("is-unknown");
          else if (picked === q.answer) classes.push("is-correct");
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
      const el = document.getElementById(`q-card-${idx}`);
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

  // Event listeners
  document.getElementById("btn-back-home").addEventListener("click", goHome);
  document.getElementById("btn-reset-quiz").addEventListener("click", window.resetCurrentQuiz);

  document.getElementById("btn-practice-wrong").addEventListener("click", () => {
    const qs = [...state.wrongIds].map(findQuestionById).filter(Boolean);
    if (qs.length > 0) {
      launchQuiz(qs, `Ôn lại các câu từng làm sai (${qs.length} câu)`);
    }
  });

  document.getElementById("btn-retry-wrong-session").addEventListener("click", () => {
    const wrongQs = state.questions.filter(
      (q) => state.answers[q.id] && q.answer !== null && state.answers[q.id] !== q.answer
    );
    if (wrongQs.length > 0) {
      launchQuiz(wrongQs, `Làm lại các câu sai (${wrongQs.length} câu)`);
    }
  });

  document.addEventListener("keydown", (e) => {
    if (document.getElementById("quiz-screen").style.display === "none") return;
    if (state.viewMode !== "focus") return;
    const tag = (e.target && e.target.tagName) || "";
    if (tag === "INPUT" || tag === "TEXTAREA") return;

    const key = e.key.toUpperCase();
    const map = { "1": "A", "2": "B", "3": "C", "4": "D", A: "A", B: "B", C: "C", D: "D" };
    if (map[key]) {
      const q = state.questions[state.currentIndex];
      if (q && q.options[map[key]] !== undefined && !state.answers[q.id]) {
        window.selectAnswer(q.id, map[key], state.currentIndex);
      }
    } else if (e.key === "ArrowRight") {
      window.nextQuestion();
    } else if (e.key === "ArrowLeft") {
      window.prevQuestion();
    }
  });

  initHome();
})();
