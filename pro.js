(() => {
  const DATA = window.EXAM_DATA;
  const INSIGHTS = window.STUDY_INSIGHTS || { tips: {}, hardNumbersIds: [], trapIds: [], cmTopics: {}, cheatsheet: {} };
  const STORAGE_KEY = "bds_exam_pro_state_v1";
  const IS_PRO2 = window.PRO_MODE === "pro2";
  const IS_PRO3 = window.PRO_MODE === "pro3";
  const IS_PRO6 = window.PRO_MODE === "pro6";
  const IS_PRO8 = window.PRO_MODE === "pro8";
  const IS_PRO9 = window.PRO_MODE === "pro9";
  const IS_PRO8_LIKE = IS_PRO8 || IS_PRO9;
  const IS_PRO6_LIKE = IS_PRO6 || IS_PRO8_LIKE;
  const IS_SMALL_PACK = IS_PRO2 || IS_PRO3;

  function loadProState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          mastered: new Set(parsed.mastered || []),
          wrong: new Set(parsed.wrong || []),
          flagged: new Set(parsed.flagged || []),
        };
      }
    } catch {}
    return { mastered: new Set(), wrong: new Set(), flagged: new Set() };
  }

  const saved = loadProState();

  const state = {
    questions: [],
    answers: {}, // { [qId]: "A"|"B"|"C"|"D" } (original key)
    optionOrderMap: {}, // { [qId]: ["C","A","D","B"] } display order
    questionRevealMap: {}, // { [qId]: true | false } per-question Ẩn/Hiện
    currentIndex: 0,
    viewMode: "focus",
    quizTitle: "",
    masteredIds: saved.mastered,
    wrongIds: saved.wrong,
    flaggedIds: saved.flagged,
    durationMinutes: 0,
    remainingSeconds: 0,
    timerId: null,
    isExpired: false,
    // Pro 3 loop state
    baseQuestions: [],
    baseTitle: "",
    baseDurationMinutes: 0,
    pro3Round: 1,
    pro3LastWrongIds: new Set(),
    pro3FilteredMode: false,
    pro6RevealMode: false,
    pro6Mode: "show", // "show" | "hide" | "show_focus" | "hide_focus" | "show_correct" | "hide_correct"
    pro6SessionWrongIds: new Set(),
    pro6CurrentBatch: null, // { examId, batchIndex, batchSize }
    // Pro 8 / Pro 9 Co so flow state
    pro8CsFlowActive: false,
    pro8Stage: 1, // 1 = mo, 2 = dong, 3 = sua loi
    pro8CurrentPackIdx: -1,
    pro8StageCfg: { s1: 25, s2: 15, s3: 5, total: 45, breakMins: 15, isFast: false },
    pro8Stage2WrongIds: new Set(),
    pro8Stage2HasAttempted: false,
    timerLabelPrefix: "",
  };

  function saveProState() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          mastered: [...state.masteredIds],
          wrong: [...state.wrongIds],
          flagged: [...state.flaggedIds],
        })
      );
    } catch {}
    updateDashboardUI();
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

  function getEverythingQuestions() {
    return [...getAllQuestions("co_so"), ...getAllQuestions("chuyen_mon")];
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

  function updateDashboardUI() {
    const all = getEverythingQuestions();
    const totalAll = all.length;
    const masteredCnt = state.masteredIds.size;
    const wrongCnt = state.wrongIds.size;
    const flaggedCnt = state.flaggedIds.size;
    const unseenCnt = all.filter((q) => !state.masteredIds.has(q.id) && !state.wrongIds.has(q.id)).length;
    const focusSet = new Set([...state.wrongIds, ...state.flaggedIds]);
    const focusCnt = focusSet.size;
    const pct = totalAll ? Math.round((masteredCnt / totalAll) * 100) : 0;

    document.getElementById("stat-mastered").textContent = masteredCnt;
    document.getElementById("stat-total-all").textContent = totalAll;
    document.getElementById("stat-mastered-pct").textContent = `${pct}%`;
    document.getElementById("mastery-fill").style.width = `${pct}%`;

    document.getElementById("cnt-wrong").textContent = wrongCnt;
    document.getElementById("cnt-flagged").textContent = flaggedCnt;
    document.getElementById("cnt-unseen").textContent = unseenCnt;
    document.getElementById("cnt-focus").textContent = focusCnt;

    document.getElementById("btn-run-wrong").disabled = wrongCnt === 0;
    document.getElementById("btn-run-flagged").disabled = flaggedCnt === 0;
    document.getElementById("btn-run-unseen").disabled = unseenCnt === 0;
    document.getElementById("btn-run-focus").disabled = focusCnt === 0;

    renderHomeLists();
  }

  function renderHomeLists() {
    if (IS_PRO6_LIKE) {
      renderPro6Exams();
      return;
    }
    const csList = document.getElementById("cs-sections-list");
    if (!csList) return;
    if (IS_SMALL_PACK) {
      const csItems = [];
      for (const sec of DATA.co_so.sections) {
        const shortTitle = sec.title.replace(/^PHẦN\s+[IVXLCDM]+\.\s*/i, "");
        if (sec.questions.length <= 25) {
          const done = sec.questions.filter((q) => state.masteredIds.has(q.id)).length;
          csItems.push(`
            <button class="section-item" onclick="startSectionChunk('co_so', ${sec.index}, 0, 0, ${sec.count}, 30)">
              <span class="section-item-title">Phần ${sec.index}: ${escapeHtml(shortTitle)}</span>
              <span class="section-item-count">${done}/${sec.count} chắc • 30p</span>
            </button>`);
        } else {
          let sub = 0;
          for (let i = 0; i < sec.questions.length; i += 25) {
            sub++;
            const end = Math.min(i + 25, sec.questions.length);
            const slice = sec.questions.slice(i, end);
            const done = slice.filter((q) => state.masteredIds.has(q.id)).length;
            csItems.push(`
              <button class="section-item" onclick="startSectionChunk('co_so', ${sec.index}, ${sub}, ${i}, ${end}, 30)">
                <span class="section-item-title">Phần ${sec.index}.${sub}: ${escapeHtml(shortTitle)}</span>
                <span class="section-item-count">${done}/${slice.length} chắc • 30p</span>
              </button>`);
          }
        }
      }
      csList.innerHTML = csItems.join("");
    } else {
      csList.innerHTML = DATA.co_so.sections
        .map((sec) => {
          const done = sec.questions.filter((q) => state.masteredIds.has(q.id)).length;
          return `
            <button class="section-item" onclick="startSection('co_so', ${sec.index})">
              <span class="section-item-title">${escapeHtml(sec.title)}</span>
              <span class="section-item-count">${done}/${sec.count} chắc</span>
            </button>`;
        })
        .join("");
    }

    // Render 6 Chuyen Mon topics
    const cmTopicsEl = document.getElementById("cm-topics-list");
    const topics = INSIGHTS.cmTopics || {};
    const topicKeys = Object.keys(topics);
    if (topicKeys.length > 0) {
      cmTopicsEl.innerHTML = topicKeys
        .map((tName) => {
          const ids = topics[tName] || [];
          const done = ids.filter((id) => state.masteredIds.has(id)).length;
          return `
            <button class="section-item" onclick="startTopic('${escapeHtml(tName).replace(/'/g, "\\'")}')">
              <span class="section-item-title">${escapeHtml(tName)}</span>
              <span class="section-item-count">${done}/${ids.length} chắc</span>
            </button>`;
        })
        .join("");
    } else {
      cmTopicsEl.innerHTML = `<p class="muted-text">Đang tải phân nhóm chủ đề...</p>`;
    }

    // Render Chuyen Mon chunks (25q/30m in Pro 2, 50q in Pro)
    const cmAll = getAllQuestions("chuyen_mon");
    const chunkSize = IS_SMALL_PACK ? 25 : 50;
    const cmChunks = [];
    for (let i = 0; i < cmAll.length; i += chunkSize) {
      const slice = cmAll.slice(i, i + chunkSize);
      const done = slice.filter((q) => state.masteredIds.has(q.id)).length;
      cmChunks.push({
        index: cmChunks.length + 1,
        startNum: slice[0].num,
        endNum: slice[slice.length - 1].num,
        count: slice.length,
        done,
        startIdx: i,
        endIdx: i + slice.length,
      });
    }
    const chunkMins = IS_SMALL_PACK ? 30 : 0;
    document.getElementById("cm-chunks-list").innerHTML = cmChunks
      .map(
        (ch) => `
        <button class="section-item" onclick="startCmChunk(${ch.startIdx}, ${ch.endIdx}, 'Chuyên môn - Cụm ${ch.index} (Câu ${ch.startNum}–${ch.endNum})', ${chunkMins})">
          <span class="section-item-title">Cụm ${ch.index}: Câu ${ch.startNum} – ${ch.endNum}</span>
          <span class="section-item-count">${IS_SMALL_PACK ? `${ch.done}/${ch.count} chắc • 30p` : `${ch.count} câu`}</span>
        </button>`
      )
      .join("");

    if (IS_SMALL_PACK) renderMockExamChunks();
  }

  const PRO8_CS_PACK_SIZE = 40;
  const PRO9_FAST_START_INDEX = 160; // Giữ nguyên Gói 1-4 (160 câu đầu), từ câu 161 chia 60 câu/gói
  const PRO9_FAST_PACK_SIZE = 60;

  function getActivePro8StageCfg() {
    return state.pro8StageCfg || { s1: 25, s2: 15, s3: 5, total: 45, breakMins: 15, isFast: false };
  }

  function buildPro8CsPacks() {
    const allCs = getAllQuestions("co_so");
    const packs = [];
    let i = 0;
    while (i < allCs.length) {
      const isFast = IS_PRO9 && i >= PRO9_FAST_START_INDEX;
      const packSize = isFast ? PRO9_FAST_PACK_SIZE : PRO8_CS_PACK_SIZE;
      const stageCfg = isFast
        ? { s1: 30, s2: 15, s3: 5, total: 50, breakMins: 10, isFast: true }
        : { s1: 25, s2: 15, s3: 5, total: 45, breakMins: 15, isFast: false };
      const slice = allCs.slice(i, i + packSize);
      const parts = [];
      for (const q of slice) {
        const cleanTitle = q.sectionTitle
          .replace(/^PHẦN\s+[IVXLCDM]+\.\s*/i, "")
          .replace(/^CÂU HỎI\s+/i, "")
          .trim();
        const prev = parts[parts.length - 1];
        if (!prev || prev.sectionIndex !== q.sectionIndex) {
          parts.push({
            sectionIndex: q.sectionIndex,
            shortTitle: cleanTitle,
            startNum: q.num,
            endNum: q.num,
          });
        } else {
          prev.endNum = q.num;
        }
      }
      const partsSummary = parts
        .map((pt) => `Phần ${pt.sectionIndex}. ${pt.shortTitle} (câu ${pt.startNum}–${pt.endNum})`)
        .join(" + ");
      const packNo = packs.length + 1;
      const gStart = i + 1;
      const gEnd = i + slice.length;
      packs.push({
        idx: packs.length,
        packNo,
        label: `Gói ${packNo} (Câu ${gStart}–${gEnd})`,
        partsSummary,
        questions: slice,
        stageCfg,
      });
      i += slice.length;
    }
    return packs;
  }

  function renderPro6Exams() {
    const exams = window.PRO6_EXAMS || {};
    const buildExamCard = (examId, badgeNum) => {
      const ex = exams[examId];
      if (!ex || !ex.questionIds) return "";
      const ids = ex.questionIds;
      const total = ids.length;
      const totalDone = ids.filter((id) => state.masteredIds.has(id)).length;
      const pct = total ? Math.round((totalDone / total) * 100) : 0;

      const batchBtns = [];
      for (let i = 0; i < total; i += 25) {
        const bIdx = Math.floor(i / 25);
        const slice = ids.slice(i, i + 25);
        const done = slice.filter((id) => state.masteredIds.has(id)).length;
        const startNum = i + 1;
        const endNum = i + slice.length;
        const isDoneAll = done === slice.length && slice.length > 0;
        batchBtns.push(`
          <button class="pro6-batch-btn ${isDoneAll ? "is-done-all" : ""}" data-exam="${examId}" data-batch="${bIdx}"
            onclick="startPro6Batch('${examId}', ${bIdx}, 25, 30)">
            <strong>Đợt ${bIdx + 1} <span class="pro6-batch-time">• 30p</span></strong>
            <span class="pro6-batch-range">Câu ${startNum}–${endNum} (${slice.length} câu)</span>
            <small>Đã chắc: <b>${done}/${slice.length}</b></small>
          </button>`);
      }

      return `
        <div class="pro6-exam-card">
          <div class="pro6-exam-head">
            <div>
              <span class="pro6-exam-num">Đề ${badgeNum}</span>
              <strong>${escapeHtml(ex.shortName)}</strong>
              <span class="pro6-exam-progress">Đã chắc <b>${totalDone}/${total}</b> (${pct}%)</span>
            </div>
            <button class="btn btn-mock btn-sm" onclick="startPro6Exam('${examId}')">
              📝 Làm trọn đề (${total} câu • 120p)
            </button>
          </div>
          <div class="pro6-batch-grid">${batchBtns.join("")}</div>
        </div>`;
    };

    const csWrap = document.getElementById("pro6-cs-exams");
    if (csWrap) {
      csWrap.innerHTML =
        buildExamCard("cs_de1", 1) +
        buildExamCard("cs_de2", 2) +
        buildExamCard("cs_de3", 3) +
        buildExamCard("cs_de4", 4);
    }
    const cmWrap = document.getElementById("pro6-cm-exams");
    if (cmWrap) {
      cmWrap.innerHTML =
        buildExamCard("cm_de1", 1) +
        buildExamCard("cm_de2", 2) +
        buildExamCard("cm_de3", 3) +
        buildExamCard("cm_de4", 4);
    }

    if (IS_PRO8_LIKE) {
      const packsWrap = document.getElementById("pro8-cs-packs");
      if (packsWrap) {
        const packs = buildPro8CsPacks();
        packsWrap.innerHTML = packs
          .map((p) => {
            const done = p.questions.filter((q) => state.masteredIds.has(q.id)).length;
            const isDoneAll = done === p.questions.length && p.questions.length > 0;
            const cfg = p.stageCfg;
            const fastClass = cfg.isFast ? "pro9-pack-fast" : "";
            const countBadge = cfg.isFast
              ? `<span class="pro8-pack-count pro9-pack-count-fast">⚡ Tăng tốc • ${p.questions.length} câu</span>`
              : `<span class="pro8-pack-count">${p.questions.length} câu</span>`;
            return `
              <button class="pro8-pack-btn ${fastClass} ${isDoneAll ? "is-done-all" : ""}" data-pack="${p.idx}" onclick="startPro8CsPack(${p.idx})">
                <div class="pro8-pack-top">
                  <span class="pro8-pack-title">${escapeHtml(p.label)}</span>
                  ${countBadge}
                </div>
                <div class="pro8-pack-parts">📚 Gồm: ${escapeHtml(p.partsSummary)}</div>
                <span class="pro8-pack-meta">${done}/${p.questions.length} chắc • ${cfg.total}p (${cfg.s1}p mở + ${cfg.s2}p đóng + ${cfg.s3}p sửa lỗi)</span>
              </button>`;
          })
          .join("");
        const csMeta = document.getElementById("cs-total-meta");
        if (csMeta) {
          csMeta.textContent = IS_PRO9
            ? `${DATA.co_so.total} câu • ${packs.length} gói (Gói 1–4: 40c/45p • Gói 5+: 60c/50p)`
            : `${DATA.co_so.total} câu • ${packs.length} gói (≤ 40 CÂU/GÓI • 45p)`;
        }
      }
    }
  }

  function renderMockExamChunks() {
    const mocks = window.MOCK_EXAMS || {};
    const buildGroup = (examId, shortName) => {
      const exam = mocks[examId];
      if (!exam || !exam.questionIds) return "";
      const ids = exam.questionIds;
      const totalDone = ids.filter((id) => state.masteredIds.has(id)).length;
      const chunkBtns = [];
      for (let i = 0; i < ids.length; i += 25) {
        const partIdx = Math.floor(i / 25);
        const slice = ids.slice(i, i + 25);
        const done = slice.filter((id) => state.masteredIds.has(id)).length;
        const startNum = i + 1;
        const endNum = i + slice.length;
        const isDoneAll = done === slice.length && slice.length > 0;
        chunkBtns.push(`
          <button class="mock-chunk-btn ${isDoneAll ? "is-done-all" : ""}" onclick="startMockExamChunk('${examId}', ${partIdx}, 25, 30)">
            <strong>${IS_PRO3 ? "🔁 " : ""}Phần ${partIdx + 1}</strong>
            <span>Câu ${startNum}–${endNum}</span>
            <small>${done}/${slice.length} chắc${IS_PRO2 ? " • 30p" : ""}</small>
          </button>`);
      }
      return `
        <div class="mock-exam-group">
          <div class="mock-exam-group-head">
            <span>📝 <strong>${escapeHtml(shortName)}</strong> <small class="muted-text">(${totalDone}/${ids.length} chắc)</small></span>
            <button class="btn btn-mock btn-sm" onclick="startMockExam('${examId}')">
              ${IS_PRO3 ? "🔁 Trọn 100 câu" : "📝 Trọn 100 câu (120p)"}
            </button>
          </div>
          <div class="mock-chunk-grid">${chunkBtns.join("")}</div>
        </div>`;
    };

    const csWrap = document.getElementById("cs-mock-chunks");
    if (csWrap) {
      csWrap.innerHTML = buildGroup("cs_de1", "Đề số 1 — Cơ sở") + buildGroup("cs_de2", "Đề số 2 — Cơ sở");
    }
    const cmWrap = document.getElementById("cm-mock-chunks");
    if (cmWrap) {
      cmWrap.innerHTML = buildGroup("cm_de1", "Đề số 1 — Chuyên môn") + buildGroup("cm_de2", "Đề số 2 — Chuyên môn");
    }
  }

  function initHome() {
    if (IS_PRO8_LIKE) {
      const csMeta = document.getElementById("cs-total-meta");
      const cmMeta = document.getElementById("cm-total-meta");
      const packs = buildPro8CsPacks();
      if (csMeta) {
        csMeta.textContent = IS_PRO9
          ? `${DATA.co_so.total} câu • ${packs.length} gói (Gói 1–4: 40c/45p • Gói 5+: 60c/50p)`
          : `${DATA.co_so.total} câu • ${packs.length} gói (≤ 40 CÂU/GÓI • 45p)`;
      }
      if (cmMeta) cmMeta.textContent = `${DATA.chuyen_mon.total} câu • 4 Đề (100+100+100+98 • 0 câu trùng)`;
    } else if (IS_PRO6) {
      const csMeta = document.getElementById("cs-total-meta");
      const cmMeta = document.getElementById("cm-total-meta");
      if (csMeta) csMeta.textContent = `${DATA.co_so.total} câu • 4 Đề (100+100+100+113 • 0 câu trùng)`;
      if (cmMeta) cmMeta.textContent = `${DATA.chuyen_mon.total} câu • 4 Đề (100+100+100+98 • 0 câu trùng)`;
    } else if (IS_SMALL_PACK) {
      let csPackCount = 0;
      for (const sec of DATA.co_so.sections) {
        csPackCount += Math.ceil(sec.questions.length / 25);
      }
      const cmPackCount = Math.ceil(DATA.chuyen_mon.total / 25);
      document.getElementById("cs-total-meta").textContent =
        `${DATA.co_so.total} câu • ${csPackCount} gói nhỏ (≤ 25 câu/30p)`;
      document.getElementById("cm-total-meta").textContent =
        `${DATA.chuyen_mon.total} câu • ${cmPackCount} cụm (≤ 25 câu/30p)`;
    } else {
      document.getElementById("cs-total-meta").textContent =
        `${DATA.co_so.total} câu • ${DATA.co_so.sections.length} chuyên đề`;
      document.getElementById("cm-total-meta").textContent =
        `${DATA.chuyen_mon.total} câu • ${Object.keys(INSIGHTS.cmTopics || {}).length} chủ đề`;
    }

    const hnCnt = (INSIGHTS.hardNumbersIds || []).length;
    const trCnt = (INSIGHTS.trapIds || []).length;
    const tipCnt = Object.keys(INSIGHTS.tips || {}).length;
    const elHn = document.getElementById("lbl-hard-num");
    const elTr = document.getElementById("lbl-traps");
    const elTip = document.getElementById("lbl-tips");
    if (hnCnt && elHn) elHn.textContent = `Số liệu, Thời hạn, Thuế & Phạt (${hnCnt} câu)`;
    if (trCnt && elTr) elTr.textContent = `Bẫy phủ định KHÔNG / TRỪ / SAI (${trCnt} câu)`;
    if (tipCnt && elTip) elTip.textContent = `Câu có Mẹo chốt đáp án (${tipCnt} câu)`;

    updateDashboardUI();
  }

  function stopTimer() {
    if (state.timerId) {
      clearInterval(state.timerId);
      state.timerId = null;
    }
  }

  function formatTime(sec) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  function startTimer(minutes, prefix = "") {
    stopTimer();
    state.timerLabelPrefix = prefix || "";
    const pill = document.getElementById("timer-pill");
    const valEl = document.getElementById("timer-value");
    if (!minutes || minutes <= 0) {
      pill.style.display = "none";
      state.durationMinutes = 0;
      state.isExpired = false;
      return;
    }
    state.durationMinutes = minutes;
    state.remainingSeconds = minutes * 60;
    state.isExpired = false;
    pill.style.display = "inline-flex";
    pill.classList.remove("timer-warn", "timer-expired");
    const renderVal = () => {
      const t = formatTime(state.remainingSeconds);
      valEl.textContent = state.timerLabelPrefix ? `${state.timerLabelPrefix} • ${t}` : t;
    };
    renderVal();

    state.timerId = setInterval(() => {
      state.remainingSeconds--;
      if (state.remainingSeconds <= 0) {
        state.remainingSeconds = 0;
        state.isExpired = true;
        renderVal();
        pill.classList.add("timer-expired");
        stopTimer();
        if (IS_PRO8_LIKE && state.pro8CsFlowActive) {
          handlePro8StageTimerExpired();
        } else {
          alert("⏰ Hết giờ làm bài! Bạn vẫn có thể xem lại đáp án đã chọn.");
        }
      } else {
        renderVal();
        if (state.remainingSeconds <= 300) pill.classList.add("timer-warn");
      }
    }, 1000);
  }

  function calcDefaultMinutes(count) {
    return Math.min(120, Math.max(1, Math.ceil((count || 1) * 1.2)));
  }

  function isPro3ShowRound() {
    return IS_PRO3 && state.pro3Round % 2 === 1;
  }

  function isRevealMode() {
    return isPro3ShowRound() || (IS_PRO6_LIKE && state.pro6RevealMode);
  }

  function isQuestionRevealed(qId) {
    if (qId && Object.prototype.hasOwnProperty.call(state.questionRevealMap, qId)) {
      return Boolean(state.questionRevealMap[qId]);
    }
    return isRevealMode();
  }

  window.toggleQuestionReveal = function (qId, idx) {
    state.questionRevealMap[qId] = !isQuestionRevealed(qId);
    if (state.viewMode === "focus") renderFocus();
    else renderSingleCard(idx);
  };

  const PRO6_EXAM_ORDER = ["cm_de1", "cm_de2", "cm_de3", "cm_de4", "cs_de1", "cs_de2", "cs_de3", "cs_de4"];
  const PRO8_CM_ORDER = ["cm_de1", "cm_de2", "cm_de3", "cm_de4"];

  function showPro8Alert(html, isBreak = false) {
    const el = document.getElementById("pro8-stage-alert");
    if (!el) return;
    el.innerHTML = html;
    el.classList.toggle("is-break", Boolean(isBreak));
    el.style.display = "flex";
  }

  function hidePro8Alert() {
    const el = document.getElementById("pro8-stage-alert");
    if (el) el.style.display = "none";
  }

  function updatePro8StageUI() {
    if (!IS_PRO8_LIKE) return;
    const bar = document.getElementById("pro8-stage-bar");
    const nextBox = document.getElementById("pro8-stage-next-box");
    const finishStageBtn = document.getElementById("btn-pro8-finish-stage-next");
    const breakEl = document.getElementById("pro8-break-reminder");

    if (!state.pro8CsFlowActive) {
      if (bar) bar.style.display = "none";
      if (nextBox) nextBox.style.display = "none";
      if (finishStageBtn) finishStageBtn.style.display = "none";
      if (breakEl) breakEl.style.display = "none";
      hidePro8Alert();
      return;
    }

    if (bar) bar.style.display = "block";
    if (nextBox) nextBox.style.display = "flex";

    const cfg = getActivePro8StageCfg();
    const st = state.pro8Stage;
    const stageMeta = {
      1: {
        badge: "Giai đoạn 1/3",
        title: `Lần 1 — Đọc ghi nhớ (Dạng mở • ${cfg.s1} phút)`,
        actionLabel: `▶ Sang Lần 2: Làm bài chốt (${cfg.s2}p)`,
        nextTitle: "👀 Đã đọc ghi nhớ xong Lần 1 (Dạng mở)?",
        nextSub: `Chuyển sang Lần 2 — Làm bài chốt (Dạng đóng • đếm ngược ${cfg.s2} phút).`,
      },
      2: {
        badge: "Giai đoạn 2/3",
        title: `Lần 2 — Làm bài chốt (Dạng đóng • ${cfg.s2} phút)`,
        actionLabel: `🔧 Nộp & Sang Sửa lỗi nóng (${cfg.s3}p)`,
        nextTitle: "✍️ Xong Lần 2 — Làm bài chốt?",
        nextSub: `Chuyển sang Giai đoạn 3 — Sửa lỗi nóng các câu vừa làm sai (${cfg.s3} phút).`,
      },
      3: {
        badge: "Giai đoạn 3/3",
        title: `Sửa lỗi nóng (Xem lại câu vừa sai • ${cfg.s3} phút)`,
        actionLabel: `✅ Hoàn thành gói ${cfg.total}p (Nhắc nghỉ ${cfg.breakMins}p)`,
        nextTitle: `🔧 Đã rà xong lỗi nóng (${cfg.s3} phút)?`,
        nextSub: `Bấm hoàn thành gói ${cfg.total} phút và nghỉ giải lao ${cfg.breakMins} phút trước khi sang gói tiếp theo.`,
      },
    }[st];

    const badgeEl = document.getElementById("pro8-stage-badge");
    const titleEl = document.getElementById("pro8-stage-title");
    const actionEl = document.getElementById("btn-pro8-stage-action");
    const nextTitleEl = document.getElementById("pro8-stage-next-title");
    const nextSubEl = document.getElementById("pro8-stage-next-sub");
    const nextBtnEl = document.getElementById("btn-pro8-stage-next");

    if (badgeEl) badgeEl.textContent = stageMeta.badge;
    if (titleEl) titleEl.textContent = stageMeta.title;
    if (actionEl) actionEl.textContent = stageMeta.actionLabel;
    if (nextTitleEl) nextTitleEl.textContent = stageMeta.nextTitle;
    if (nextSubEl) nextSubEl.textContent = stageMeta.nextSub;
    if (nextBtnEl) nextBtnEl.textContent = stageMeta.actionLabel;

    const chipLabels = {
      1: `1️⃣ Lần 1: Đọc ghi nhớ (${cfg.s1}p mở)`,
      2: `2️⃣ Lần 2: Làm bài chốt (${cfg.s2}p đóng)`,
      3: `3️⃣ Sửa lỗi nóng (${cfg.s3}p)`,
    };
    for (const num of [1, 2, 3]) {
      const chip = document.getElementById(`pro8-chip-${num}`);
      if (!chip) continue;
      chip.textContent = chipLabels[num];
      chip.classList.toggle("active", num === st);
      chip.classList.toggle("is-done", num < st);
    }

    if (breakEl) {
      breakEl.innerHTML = `☕ <strong>Hoàn thành gói ${cfg.total} phút (${cfg.s1}p mở + ${cfg.s2}p đóng + ${cfg.s3}p sửa lỗi)!</strong> Nghỉ giải lao <strong>${cfg.breakMins} phút</strong> để não bộ củng cố trí nhớ trước khi sang gói tiếp theo nhé!`;
    }

    if (finishStageBtn) {
      if (st === 2) {
        finishStageBtn.style.display = "inline-flex";
        finishStageBtn.textContent = `🔧 Sang Giai đoạn 3: Sửa lỗi nóng (${cfg.s3}p)`;
      } else if (st === 3) {
        finishStageBtn.style.display = "inline-flex";
        finishStageBtn.textContent = `✅ Hoàn thành gói ${cfg.total}p`;
      } else {
        finishStageBtn.style.display = "none";
      }
    }
  }

  function handlePro8StageTimerExpired() {
    const cfg = getActivePro8StageCfg();
    if (state.pro8Stage === 1) {
      showPro8Alert(
        `<span>⏰ <strong>Hết ${cfg.s1} phút Đọc ghi nhớ (Lần 1)!</strong> Hãy chuyển sang Lần 2 — Làm bài chốt (${cfg.s2} phút).</span>
         <button class="btn btn-primary btn-sm" onclick="startPro8Stage(2)">▶ Sang Lần 2 (${cfg.s2}p)</button>`,
        false
      );
      return;
    }
    if (state.pro8Stage === 2) {
      renderQuiz();
      showPro8Alert(
        `<span>⏰ <strong>Hết ${cfg.s2} phút Làm bài chốt (Lần 2)!</strong> Bấm để sang Giai đoạn 3 — Sửa lỗi nóng (${cfg.s3} phút).</span>
         <button class="btn btn-primary btn-sm" onclick="startPro8Stage(3)">🔧 Sang Sửa lỗi nóng (${cfg.s3}p)</button>`,
        false
      );
      checkFinish(true);
      return;
    }
    if (state.pro8Stage === 3) {
      window.completePro8Package();
    }
  }

  window.completePro8Package = function () {
    stopTimer();
    const cfg = getActivePro8StageCfg();
    const breakEl = document.getElementById("pro8-break-reminder");
    if (breakEl) {
      breakEl.innerHTML = `☕ <strong>Hoàn thành gói ${cfg.total} phút (${cfg.s1}p mở + ${cfg.s2}p đóng + ${cfg.s3}p sửa lỗi)!</strong> Nghỉ giải lao <strong>${cfg.breakMins} phút</strong> để não bộ củng cố trí nhớ trước khi sang gói tiếp theo nhé!`;
      breakEl.style.display = "block";
    }
    const finishStageBtn = document.getElementById("btn-pro8-finish-stage-next");
    if (finishStageBtn) finishStageBtn.style.display = "none";
    const stageNextBox = document.getElementById("pro8-stage-next-box");
    if (stageNextBox) stageNextBox.style.display = "none";
    showPro8Alert(
      `<span>☕ <strong>Hoàn thành gói ${cfg.total} phút (${cfg.s1}p mở + ${cfg.s2}p đóng + ${cfg.s3}p sửa lỗi)!</strong> Hãy nghỉ giải lao <strong>${cfg.breakMins} phút</strong> trước khi học gói tiếp theo.</span>
       <button class="btn btn-primary btn-sm" onclick="goNextPro6Batch()">⏭️ Sang gói kế tiếp</button>`,
      true
    );
    const banner = document.getElementById("finish-banner");
    const titleEl = document.getElementById("finish-banner-title");
    const sumEl = document.getElementById("finish-summary-text");
    if (titleEl) titleEl.textContent = `☕ Hoàn thành gói ${cfg.total} phút — Nghỉ giải lao ${cfg.breakMins} phút!`;
    if (sumEl) {
      const wrongCnt = state.pro8Stage2WrongIds.size;
      sumEl.textContent =
        wrongCnt > 0
          ? `Bạn đã hoàn thành 3 giai đoạn (${cfg.s1}p mở + ${cfg.s2}p đóng + ${cfg.s3}p sửa ${wrongCnt} câu lỗi nóng). Nghỉ giải lao ${cfg.breakMins} phút nhé!`
          : `Bạn đã hoàn thành trọn vẹn 3 giai đoạn của gói ${cfg.total} phút! Nghỉ giải lao ${cfg.breakMins} phút nhé!`;
    }
    updatePro6NextBatchUI();
    if (banner) banner.style.display = "block";
  };

  window.startPro8Stage = function (stageNum) {
    if (!IS_PRO8_LIKE || !state.pro8CsFlowActive) return;
    hidePro8Alert();
    const cfg = getActivePro8StageCfg();
    const breakEl = document.getElementById("pro8-break-reminder");
    if (breakEl) breakEl.style.display = "none";

    state.pro8Stage = stageNum;
    if (stageNum === 1) {
      window.setPro6Mode("show", { pro8Minutes: cfg.s1, pro8Prefix: "Mở" });
    } else if (stageNum === 2) {
      state.pro8Stage2WrongIds = new Set();
      state.pro8Stage2HasAttempted = true;
      window.setPro6Mode("hide", { pro8Minutes: cfg.s2, pro8Prefix: "Đóng" });
    } else if (stageNum === 3) {
      const hotQs = state.baseQuestions.filter(
        (q) => state.pro8Stage2WrongIds.has(q.id) || state.flaggedIds.has(q.id)
      );
      if (hotQs.length > 0) {
        window.setPro6Mode("show_focus", {
          pro8Minutes: cfg.s3,
          pro8Prefix: "Sửa lỗi",
          pro8CustomQs: hotQs,
        });
        showPro8Alert(
          `<span>🔧 <strong>Giai đoạn 3 — Sửa lỗi nóng (${cfg.s3} phút):</strong> Đang lọc <strong>${hotQs.length} câu</strong> vừa làm sai / đánh dấu 50-50 để bạn chốt lại ngay!</span>`,
          false
        );
      } else {
        window.setPro6Mode("show", { pro8Minutes: cfg.s3, pro8Prefix: "Sửa lỗi" });
        showPro8Alert(
          `<span>🎉 <strong>Tuyệt vời!</strong> Không có câu sai ở Lần 2 — dùng <strong>${cfg.s3} phút</strong> này rà nhanh lại toàn gói rồi bấm Hoàn thành (nghỉ giải lao ${cfg.breakMins} phút)!</span>
           <button class="btn btn-primary btn-sm" onclick="completePro8Package()">✅ Hoàn thành ngay</button>`,
          true
        );
      }
    }
    updatePro8StageUI();
  };

  window.advancePro8Stage = function () {
    if (!IS_PRO8_LIKE || !state.pro8CsFlowActive) return;
    if (state.pro8Stage === 1) window.startPro8Stage(2);
    else if (state.pro8Stage === 2) window.startPro8Stage(3);
    else window.completePro8Package();
  };

  window.startPro8CsPack = function (packIdx) {
    const packs = buildPro8CsPacks();
    const pack = packs[packIdx];
    if (!pack) return;
    const cfg = pack.stageCfg || { s1: 25, s2: 15, s3: 5, total: 45, breakMins: 15, isFast: false };
    state.pro6CurrentBatch = null;
    state.pro8CsFlowActive = true;
    state.pro8CurrentPackIdx = packIdx;
    state.pro8StageCfg = cfg;
    state.pro8Stage2WrongIds = new Set();
    state.pro8Stage2HasAttempted = false;
    state.baseQuestions = [...pack.questions];
    state.baseTitle = `${pack.label} — ${pack.partsSummary} • ${cfg.total} phút`;
    state.baseDurationMinutes = cfg.total;
    state.quizTitle = state.baseTitle;
    state.pro6SessionWrongIds = new Set();

    document.getElementById("home-screen").style.display = "none";
    document.getElementById("quiz-screen").style.display = "block";
    document.getElementById("topbar-actions").style.display = "flex";
    document.getElementById("quiz-title").textContent = state.baseTitle;
    window.startPro8Stage(1);
  };

  function getNextPro6BatchInfo() {
    if (!IS_PRO6_LIKE) return null;
    if (IS_PRO8_LIKE && state.pro8CsFlowActive) {
      const packs = buildPro8CsPacks();
      const nextIdx = state.pro8CurrentPackIdx + 1;
      if (nextIdx >= 0 && nextIdx < packs.length) {
        const nextPack = packs[nextIdx];
        const nextCfg = nextPack.stageCfg || { total: 45 };
        return {
          isPro8CsPack: true,
          packIdx: nextIdx,
          count: nextPack.questions.length,
          label: `${nextPack.label} (${nextPack.questions.length} câu)`,
          fullLabel: `${nextPack.label} (${nextPack.questions.length} câu • ${nextCfg.total} phút)`,
        };
      }
      return null;
    }

    if (!state.pro6CurrentBatch) return null;
    const exams = window.PRO6_EXAMS || {};
    const { examId, batchIndex, batchSize } = state.pro6CurrentBatch;
    const curExam = exams[examId];
    if (!curExam || !curExam.questionIds) return null;

    const nextStart = (batchIndex + 1) * batchSize;
    if (nextStart < curExam.questionIds.length) {
      const count = Math.min(batchSize, curExam.questionIds.length - nextStart);
      const endNum = nextStart + count;
      return {
        examId,
        batchIndex: batchIndex + 1,
        batchSize,
        count,
        label: `Đợt ${batchIndex + 2} (Câu ${nextStart + 1}–${endNum})`,
        fullLabel: `${curExam.shortName} — Đợt ${batchIndex + 2} (Câu ${nextStart + 1}–${endNum})`,
      };
    }

    const orderList = IS_PRO8_LIKE ? PRO8_CM_ORDER : PRO6_EXAM_ORDER;
    const orderIdx = orderList.indexOf(examId);
    if (orderIdx !== -1 && orderIdx + 1 < orderList.length) {
      const nextExamId = orderList[orderIdx + 1];
      const nextExam = exams[nextExamId];
      if (nextExam && nextExam.questionIds && nextExam.questionIds.length) {
        const count = Math.min(batchSize, nextExam.questionIds.length);
        return {
          examId: nextExamId,
          batchIndex: 0,
          batchSize,
          count,
          label: `${nextExam.shortName} — Đợt 1 (Câu 1–${count})`,
          fullLabel: `${nextExam.shortName} — Đợt 1 (Câu 1–${count})`,
        };
      }
    }
    if (IS_PRO8_LIKE && examId === "cm_de4") {
      const packs = buildPro8CsPacks();
      if (packs.length > 0) {
        return {
          isPro8CsPack: true,
          packIdx: 0,
          count: packs[0].questions.length,
          label: `${packs[0].label} (${packs[0].questions.length} câu)`,
          fullLabel: `Chuyển sang Cơ sở: ${packs[0].label} (${packs[0].questions.length} câu • 45 phút)`,
        };
      }
    }
    return null;
  }

  function updatePro6NextBatchUI() {
    if (!IS_PRO6_LIKE) return;
    const next = getNextPro6BatchInfo();
    const box = document.getElementById("pro6-next-batch-box");
    const btnBottom = document.getElementById("btn-pro6-next-batch");
    const sub = document.getElementById("pro6-next-batch-sub");
    const btnFinish = document.getElementById("btn-pro6-finish-next-batch");

    if (!next || (IS_PRO8_LIKE && state.pro8CsFlowActive && state.pro8Stage < 3 && document.getElementById("finish-banner").style.display === "none")) {
      if (box) box.style.display = "none";
      if (btnFinish) btnFinish.style.display = next && IS_PRO8_LIKE && state.pro8CsFlowActive && state.pro8Stage === 3 ? "inline-flex" : "none";
      return;
    }

    if (box) box.style.display = "flex";
    if (sub) sub.textContent = `Tiếp theo: ${next.fullLabel}`;
    const btnText = next.isPro8CsPack
      ? `⏭️ Sang gói kế tiếp (${next.label})`
      : `⏭️ Làm tiếp ${next.count} câu kế tiếp (${next.label})`;
    if (btnBottom) btnBottom.textContent = btnText;
    if (btnFinish) {
      btnFinish.style.display = "inline-flex";
      btnFinish.textContent = btnText;
    }
  }

  window.goNextPro6Batch = function () {
    const next = getNextPro6BatchInfo();
    if (!next) return;
    if (next.isPro8CsPack) {
      window.startPro8CsPack(next.packIdx);
      return;
    }
    window.startPro6Batch(next.examId, next.batchIndex, next.batchSize, 30);
  };

  function getPro6FocusQuestions() {
    return state.baseQuestions.filter(
      (q) =>
        state.pro8Stage2WrongIds.has(q.id) ||
        state.pro6SessionWrongIds.has(q.id) ||
        state.wrongIds.has(q.id) ||
        state.flaggedIds.has(q.id)
    );
  }

  function getPro6CorrectQuestions() {
    return state.baseQuestions.filter((q) => state.masteredIds.has(q.id));
  }

  function updatePro6ModeBar() {
    if (!IS_PRO6_LIKE) return;
    const total = state.baseQuestions.length;
    const focusCnt = getPro6FocusQuestions().length;
    const correctCnt = getPro6CorrectQuestions().length;
    const m = state.pro6Mode;

    const pairs = [
      ["btn-pro6-show", "btn-pro6-show-b", `👁️ Hiện (${total})`, m === "show", false],
      ["btn-pro6-hide", "btn-pro6-hide-b", `✍️ Ẩn (${total})`, m === "hide", false],
      ["btn-pro6-show-focus", "btn-pro6-show-focus-b", `👁️ Hiện (Sai + 50/50) (${focusCnt})`, m === "show_focus", focusCnt === 0],
      ["btn-pro6-hide-focus", "btn-pro6-hide-focus-b", `✍️ Ẩn (Sai + 50/50) (${focusCnt})`, m === "hide_focus", focusCnt === 0],
      ["btn-pro6-show-correct", "btn-pro6-show-correct-b", `👁️ Hiện (Câu đúng) (${correctCnt})`, m === "show_correct", correctCnt === 0],
      ["btn-pro6-hide-correct", "btn-pro6-hide-correct-b", `✍️ Ẩn (Câu đúng) (${correctCnt})`, m === "hide_correct", correctCnt === 0],
    ];
    for (const [id1, id2, label, isActive, isDis] of pairs) {
      for (const id of [id1, id2]) {
        const el = document.getElementById(id);
        if (!el) continue;
        el.textContent = label;
        el.classList.toggle("active", isActive);
        el.disabled = isDis;
      }
    }

    const statsInline = document.getElementById("quiz-stats-inline");
    if (statsInline) statsInline.style.display = state.pro6RevealMode ? "none" : "flex";
  }

  window.setPro6Mode = function (mode, opts = {}) {
    if (!IS_PRO6_LIKE) return;
    const isFocus = mode === "show_focus" || mode === "hide_focus";
    const isCorrect = mode === "show_correct" || mode === "hide_correct";
    const isShow = mode === "show" || mode === "show_focus" || mode === "show_correct";

    let targetQs = state.baseQuestions;
    if (opts.pro8CustomQs) {
      targetQs = opts.pro8CustomQs;
    } else if (isFocus) {
      targetQs = getPro6FocusQuestions();
      if (targetQs.length === 0) {
        alert("Hiện chưa có câu Sai hay câu 50/50 nào trong đợt này!");
        return;
      }
    } else if (isCorrect) {
      targetQs = getPro6CorrectQuestions();
      if (targetQs.length === 0) {
        alert("Hiện chưa có câu Đúng nào trong đợt này!");
        return;
      }
    }

    const shuffleQs = document.getElementById("opt-shuffle-questions").checked;
    const shuffleOpts = document.getElementById("opt-shuffle-options").checked;
    const finalQs = shuffleQs ? shuffleArray(targetQs) : [...targetQs];

    state.pro6Mode = mode;
    state.pro6RevealMode = isShow;
    state.questions = finalQs;
    state.answers = {};
    state.optionOrderMap = {};
    state.questionRevealMap = {};
    for (const q of finalQs) {
      const keys = Object.keys(q.options);
      state.optionOrderMap[q.id] = shuffleOpts ? shuffleArray(keys) : keys;
    }
    state.currentIndex = 0;

    document.getElementById("finish-banner").style.display = "none";

    if (IS_PRO8_LIKE && state.pro8CsFlowActive) {
      if (opts.pro8Minutes) {
        startTimer(opts.pro8Minutes, opts.pro8Prefix || "");
      }
    } else if (isShow) {
      stopTimer();
      const pill = document.getElementById("timer-pill");
      if (pill) pill.style.display = "none";
    } else {
      const mins =
        !isFocus && !isCorrect && state.baseDurationMinutes > 0
          ? state.baseDurationMinutes
          : calcDefaultMinutes(finalQs.length);
      startTimer(mins, "");
    }

    updatePro6ModeBar();
    updatePro6NextBatchUI();
    updatePro8StageUI();
    renderQuiz();
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  function getPro3RoundMeta(round) {
    const isShow = round % 2 === 1;
    const isFilter = round >= 6;
    if (round === 1) return { isShow: true, isFilter: false, short: "V1 Hiện", desc: "👁️ Hiện đáp án đúng (Đọc ghi nhớ)" };
    if (round === 2) return { isShow: false, isFilter: false, short: "V2 Ẩn", desc: "✍️ Ẩn đáp án — Thi thử" };
    if (round === 3) return { isShow: true, isFilter: false, short: "V3 Hiện", desc: "👁️ Hiện đáp án (Quay lại Vòng 1)" };
    if (round === 4) return { isShow: false, isFilter: false, short: "V4 Ẩn", desc: "✍️ Ẩn đáp án — Thi thử (Quay lại Vòng 2)" };
    if (round === 5) return { isShow: true, isFilter: false, short: "V5 Hiện", desc: "👁️ Hiện đáp án (Ôn trước vòng lọc)" };
    if (isShow) {
      return {
        isShow: true,
        isFilter: true,
        short: `V${round} Hiện`,
        desc: "👁️ Hiện đáp án — Câu Sai + 50/50",
      };
    }
    return {
      isShow: false,
      isFilter: true,
      short: `V${round} Ẩn (Sai+50/50)`,
      desc: "🎯 Ẩn đáp án — Chỉ câu làm sai + 50/50",
    };
  }

  function syncPro3WrongFromCurrentRound() {
    if (!IS_PRO3 || isPro3ShowRound()) return;
    for (const q of state.questions) {
      const picked = state.answers[q.id];
      if (!picked || !q.answer) continue;
      if (picked === q.answer) state.pro3LastWrongIds.delete(q.id);
      else state.pro3LastWrongIds.add(q.id);
    }
  }

  function getPro3FocusQuestions() {
    const hasSessionWrong = state.pro3LastWrongIds.size > 0;
    return state.baseQuestions.filter((q) => {
      if (state.flaggedIds.has(q.id)) return true;
      if (hasSessionWrong) return state.pro3LastWrongIds.has(q.id);
      return state.wrongIds.has(q.id);
    });
  }

  function renderPro3RoundBar() {
    if (!IS_PRO3) return;
    const bar = document.getElementById("pro3-round-bar");
    if (!bar) return;

    const r = state.pro3Round;
    const meta = getPro3RoundMeta(r);
    const nextMeta = getPro3RoundMeta(r + 1);

    const badge = document.getElementById("pro3-round-badge");
    badge.textContent = `Vòng ${r}`;
    badge.className = `pro3-round-pill ${meta.isShow ? "is-show" : "is-hide"}`;

    document.getElementById("pro3-round-desc").textContent = meta.desc;
    document.getElementById("pro3-round-count").textContent =
      state.pro3FilteredMode
        ? `${state.questions.length}/${state.baseQuestions.length} câu (Đã lọc)`
        : `${state.questions.length} câu`;

    const nextLabel = nextMeta.isShow
      ? `▶ Sang Vòng ${r + 1}: Hiện đáp án`
      : nextMeta.isFilter
      ? `▶ Sang Vòng ${r + 1}: Ẩn (Sai + 50/50)`
      : `▶ Sang Vòng ${r + 1}: Ẩn đáp án (Thi)`;

    const btnTopNext = document.getElementById("btn-pro3-next-round");
    if (btnTopNext) btnTopNext.textContent = nextLabel;

    const btnFullReset = document.getElementById("btn-pro3-full-reset");
    if (btnFullReset) {
      btnFullReset.style.display = state.pro3FilteredMode ? "inline-flex" : "none";
      btnFullReset.textContent = `📚 Đủ đề gốc (${state.baseQuestions.length} câu)`;
    }

    const studyBox = document.getElementById("pro3-study-next-box");
    if (studyBox) {
      studyBox.style.display = meta.isShow ? "flex" : "none";
      const t = document.getElementById("pro3-study-next-title");
      const s = document.getElementById("pro3-study-next-sub");
      const b = document.getElementById("btn-pro3-study-next");
      if (t) t.textContent = `👀 Đã xem xong Vòng ${r} (Hiện đáp án)?`;
      if (s) {
        s.textContent = nextMeta.isFilter
          ? "Bấm nút bên cạnh để sang vòng Ẩn đáp án — CHỈ thi các câu làm sai + 50/50!"
          : "Bấm nút bên cạnh để ẩn đáp án và tự thi kiểm tra trí nhớ ngay!";
      }
      if (b) b.textContent = nextLabel;
    }

    // Render step chips: V1..max(6, r+1)
    const maxStep = Math.max(6, r + 1);
    const track = document.getElementById("pro3-steps-track");
    if (track) {
      const chips = [];
      for (let i = 1; i <= maxStep; i++) {
        const m = getPro3RoundMeta(i);
        const cls = ["pro3-step-chip"];
        if (i === r) cls.push("is-active");
        else if (i < r) cls.push("is-done");
        chips.push(`<button class="${cls.join(" ")}" onclick="startPro3Round(${i})">${m.short}</button>`);
      }
      track.innerHTML = chips.join('<span class="pro3-step-arrow">→</span>');
    }

    // Ẩn/hiện cụm Đúng/Sai inline ở vòng Hiện
    const statsInline = document.getElementById("quiz-stats-inline");
    if (statsInline) statsInline.style.display = meta.isShow ? "none" : "flex";
  }

  window.startPro3Round = function (roundNum, forceFullBase = false) {
    if (!IS_PRO3) return;
    syncPro3WrongFromCurrentRound();

    const meta = getPro3RoundMeta(roundNum);
    let targetQs = state.baseQuestions;
    let filtered = false;

    if (meta.isFilter && !forceFullBase) {
      const focusQs = getPro3FocusQuestions();
      if (focusQs.length === 0) {
        const goFull = confirm(
          "🎉 Tuyệt vời! Bạn không còn câu làm sai hay câu 50/50 nào trong bộ này.\n\nBấm OK để tiếp tục vòng này với toàn bộ bộ câu hỏi gốc, hoặc Hủy để ở lại."
        );
        if (!goFull) return;
        targetQs = state.baseQuestions;
        filtered = false;
      } else {
        targetQs = focusQs;
        filtered = true;
      }
    }

    const shuffleQs = document.getElementById("opt-shuffle-questions").checked;
    const shuffleOpts = document.getElementById("opt-shuffle-options").checked;
    const finalQs = shuffleQs ? shuffleArray(targetQs) : [...targetQs];

    state.pro3Round = roundNum;
    state.pro3FilteredMode = filtered;
    state.questions = finalQs;
    state.answers = {};
    state.optionOrderMap = {};
    state.questionRevealMap = {};
    for (const q of finalQs) {
      const keys = Object.keys(q.options);
      state.optionOrderMap[q.id] = shuffleOpts ? shuffleArray(keys) : keys;
    }
    state.currentIndex = 0;

    document.getElementById("finish-banner").style.display = "none";
    const liveBar = document.getElementById("live-retry-bar");
    if (liveBar) liveBar.style.display = "none";

    if (meta.isShow) {
      stopTimer();
      const pill = document.getElementById("timer-pill");
      if (pill) pill.style.display = "none";
    } else {
      const mins =
        !filtered && state.baseDurationMinutes > 0
          ? state.baseDurationMinutes
          : calcDefaultMinutes(finalQs.length);
      startTimer(mins);
    }

    renderPro3RoundBar();
    renderQuiz();
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  function launchQuiz(questions, title, durationMinutes = 0) {
    if (IS_PRO3) {
      state.baseQuestions = [...questions];
      state.baseTitle = title;
      state.baseDurationMinutes = durationMinutes;
      state.quizTitle = title;
      state.pro3LastWrongIds = new Set();
      state.pro3FilteredMode = false;

      document.getElementById("home-screen").style.display = "none";
      document.getElementById("quiz-screen").style.display = "block";
      document.getElementById("topbar-actions").style.display = "flex";
      document.getElementById("quiz-title").textContent = title;
      window.startPro3Round(1, true);
      return;
    }

    if (IS_PRO6_LIKE) {
      state.pro8CsFlowActive = false;
      state.baseQuestions = [...questions];
      state.baseTitle = title;
      state.baseDurationMinutes = durationMinutes;
      state.quizTitle = title;
      state.pro6SessionWrongIds = new Set();
      state.pro8Stage2WrongIds = new Set();
      state.pro8Stage2HasAttempted = false;

      document.getElementById("home-screen").style.display = "none";
      document.getElementById("quiz-screen").style.display = "block";
      document.getElementById("topbar-actions").style.display = "flex";
      document.getElementById("quiz-title").textContent = title;
      updatePro8StageUI();
      window.setPro6Mode("show");
      return;
    }

    const shuffleQs = document.getElementById("opt-shuffle-questions").checked;
    const shuffleOpts = document.getElementById("opt-shuffle-options").checked;

    const finalQs = shuffleQs ? shuffleArray(questions) : [...questions];
    state.questions = finalQs;
    state.answers = {};
    state.optionOrderMap = {};
    state.questionRevealMap = {};

    for (const q of finalQs) {
      const keys = Object.keys(q.options);
      state.optionOrderMap[q.id] = shuffleOpts ? shuffleArray(keys) : keys;
    }

    state.currentIndex = 0;
    state.quizTitle = title;

    document.getElementById("home-screen").style.display = "none";
    document.getElementById("quiz-screen").style.display = "block";
    document.getElementById("topbar-actions").style.display = "flex";
    document.getElementById("quiz-title").textContent = title;
    document.getElementById("finish-banner").style.display = "none";

    const effectiveMinutes = durationMinutes > 0 ? durationMinutes : calcDefaultMinutes(finalQs.length);
    startTimer(effectiveMinutes);
    renderQuiz();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  window.startPro6Exam = function (examId) {
    const ex = (window.PRO6_EXAMS || {})[examId];
    if (!ex) return;
    state.pro6CurrentBatch = null;
    const qs = (ex.questionIds || []).map(findQuestionById).filter(Boolean);
    if (qs.length) launchQuiz(qs, ex.title, ex.durationMinutes || 120);
  };

  window.startPro6Batch = function (examId, batchIndex, batchSize = 25, durationMinutes = 30) {
    const ex = (window.PRO6_EXAMS || {})[examId];
    if (!ex) return;
    state.pro6CurrentBatch = { examId, batchIndex, batchSize };
    const start = batchIndex * batchSize;
    const sliceIds = (ex.questionIds || []).slice(start, start + batchSize);
    const qs = sliceIds.map(findQuestionById).filter(Boolean);
    if (!qs.length) return;
    const title = `${ex.shortName} — Đợt ${batchIndex + 1} (Câu ${start + 1}–${start + qs.length} • ${durationMinutes} phút)`;
    launchQuiz(qs, title, durationMinutes);
  };

  window.startQuiz = function (partKey, mode) {
    const all = getAllQuestions(partKey);
    const label = DATA[partKey].title;
    if (mode === "all") launchQuiz(all, `${label} — Trọn bộ (${all.length} câu)`, 120);
    else if (mode === "random25") launchQuiz(shuffleArray(all).slice(0, 25), `${label} — Thi thử 25 câu (30 phút)`, 30);
    else if (mode === "random50") launchQuiz(shuffleArray(all).slice(0, 50), `${label} — Thi thử 50 câu`, 60);
    else if (mode === "random100") launchQuiz(shuffleArray(all).slice(0, 100), `${label} — Thi thử 100 câu`, 120);
  };

  window.startMockExam = function (examId) {
    const exam = (window.MOCK_EXAMS || {})[examId];
    if (!exam) return;
    const qs = (exam.questionIds || []).map(findQuestionById).filter(Boolean);
    if (qs.length) launchQuiz(qs, exam.title, exam.durationMinutes || 120);
  };

  window.startMockExamChunk = function (examId, chunkIndex, chunkSize = 25, durationMinutes = 30) {
    const exam = (window.MOCK_EXAMS || {})[examId];
    if (!exam) return;
    const start = chunkIndex * chunkSize;
    const sliceIds = (exam.questionIds || []).slice(start, start + chunkSize);
    const qs = sliceIds.map(findQuestionById).filter(Boolean);
    if (!qs.length) return;
    const baseName = exam.title.replace(/\s*\(.*?\)\s*$/, "");
    const title = `${baseName} — Phần ${chunkIndex + 1} (Câu ${start + 1}–${start + qs.length})`;
    launchQuiz(qs, title, durationMinutes);
  };

  window.startSection = function (partKey, sectionIndex) {
    const sec = DATA[partKey].sections.find((s) => s.index === sectionIndex);
    if (!sec) return;
    launchQuiz(sec.questions, `${sec.title} (${sec.count} câu)`, 0);
  };

  window.startSectionChunk = function (partKey, sectionIndex, subIndex, startIdx, endIdx, durationMinutes = 30) {
    const sec = DATA[partKey].sections.find((s) => s.index === sectionIndex);
    if (!sec) return;
    const slice = sec.questions.slice(startIdx, endIdx);
    const shortTitle = sec.title.replace(/^PHẦN\s+[IVXLCDM]+\.\s*/i, "");
    const label = subIndex > 0 ? `Phần ${sec.index}.${subIndex}` : `Phần ${sec.index}`;
    launchQuiz(slice, `${label}: ${shortTitle} (${slice.length} câu • ${durationMinutes} phút)`, durationMinutes);
  };

  window.startCmChunk = function (startIdx, endIdx, title, durationMinutes = 0) {
    const cmAll = getAllQuestions("chuyen_mon");
    launchQuiz(cmAll.slice(startIdx, endIdx), title, durationMinutes);
  };

  window.startTopic = function (topicName) {
    const ids = (INSIGHTS.cmTopics || {})[topicName] || [];
    const qs = ids.map(findQuestionById).filter(Boolean);
    if (qs.length) launchQuiz(qs, `Chuyên môn: ${topicName} (${qs.length} câu)`, 0);
  };

  window.startSpecial = function (kind) {
    let qs = [];
    let title = "";
    if (kind === "hard_numbers") {
      qs = (INSIGHTS.hardNumbersIds || []).map(findQuestionById).filter(Boolean);
      title = `🔢 Số liệu, Thời hạn, Thuế & Mức phạt (${qs.length} câu)`;
    } else if (kind === "traps") {
      qs = (INSIGHTS.trapIds || []).map(findQuestionById).filter(Boolean);
      title = `⚠️ Bẫy phủ định KHÔNG / TRỪ / SAI (${qs.length} câu)`;
    } else if (kind === "with_tips") {
      qs = Object.keys(INSIGHTS.tips || {}).map(findQuestionById).filter(Boolean);
      title = `💡 Bộ câu có Mẹo chốt đáp án (${qs.length} câu)`;
    }
    if (qs.length) launchQuiz(qs, title, 0);
  };

  window.goHome = function () {
    stopTimer();
    state.pro8CsFlowActive = false;
    updatePro8StageUI();
    document.getElementById("quiz-screen").style.display = "none";
    document.getElementById("home-screen").style.display = "block";
    document.getElementById("topbar-actions").style.display = "none";
    updateDashboardUI();
  };

  window.resetCurrentQuiz = function () {
    if (IS_PRO3) {
      if (!confirm("Bạn muốn quay về Vòng 1 (Hiện đáp án) với toàn bộ đề gốc?")) return;
      state.pro3LastWrongIds = new Set();
      window.startPro3Round(1, true);
      return;
    }
    if (IS_PRO8_LIKE && state.pro8CsFlowActive) {
      const cfg = getActivePro8StageCfg();
      if (!confirm(`Bạn muốn làm lại gói ${cfg.total} phút này từ Giai đoạn 1 (${cfg.s1}p mở)?`)) return;
      window.startPro8CsPack(state.pro8CurrentPackIdx);
      return;
    }
    if (IS_PRO6_LIKE) {
      if (!confirm("Bạn muốn làm lại toàn bộ đợt này từ đầu?")) return;
      window.setPro6Mode(state.pro6Mode === "hide" || state.pro6Mode === "hide_focus" ? "hide" : "show");
      return;
    }
    if (!confirm("Bạn muốn làm lại toàn bộ đề này từ đầu?")) return;
    launchQuiz(state.questions, state.quizTitle, state.durationMinutes);
  };

  window.setViewMode = function (mode) {
    state.viewMode = mode;
    document.getElementById("mode-focus-btn").classList.toggle("active", mode === "focus");
    document.getElementById("mode-list-btn").classList.toggle("active", mode === "list");
    renderQuiz();
  };

  window.toggleFlag = function (qId, idx) {
    if (state.flaggedIds.has(qId)) state.flaggedIds.delete(qId);
    else state.flaggedIds.add(qId);
    saveProState();
    if (state.viewMode === "focus") renderFocus();
    else renderSingleCard(idx);
    updateLiveRetryBar();
    if (IS_PRO6_LIKE) updatePro6ModeBar();
  };

  window.selectAnswer = function (qId, optKey, idx) {
    if (state.isExpired) return;
    if (isQuestionRevealed(qId)) return;
    if (state.answers[qId]) return;
    const q = state.questions[idx];
    state.answers[qId] = optKey;

    if (q.answer) {
      if (optKey === q.answer) {
        state.masteredIds.add(qId);
        if (IS_PRO3) state.pro3LastWrongIds.delete(qId);
        if (IS_PRO8_LIKE && state.pro8CsFlowActive && state.pro8Stage === 2) {
          state.pro8Stage2WrongIds.delete(qId);
        }
        // Không tự động xóa khỏi wrongIds; chỉ xóa khi người dùng tự bấm ➖ Xóa trong Bảng Sai & 50/50
      } else {
        state.wrongIds.add(qId);
        state.masteredIds.delete(qId);
        if (IS_PRO3) state.pro3LastWrongIds.add(qId);
        if (IS_PRO6_LIKE) state.pro6SessionWrongIds.add(qId);
        if (IS_PRO8_LIKE && state.pro8CsFlowActive && state.pro8Stage === 2) {
          state.pro8Stage2WrongIds.add(qId);
        }
      }
      saveProState();
    }
    if (IS_PRO6_LIKE) updatePro6ModeBar();

    if (state.viewMode === "focus") {
      renderFocus();
    } else {
      renderSingleCard(idx);
    }
    renderNavGrid();
    updateStatsUI();
    checkFinish();
  };

  function getDisplayLabels(q) {
    const order = state.optionOrderMap[q.id] || Object.keys(q.options);
    const letters = ["A", "B", "C", "D"];
    return order.map((origKey, i) => ({
      origKey,
      dispLetter: letters[i] || origKey,
      text: q.options[origKey],
    }));
  }

  function renderFeedbackHtml(q, picked, dispItems) {
    if (!picked) return "";
    const tip = (INSIGHTS.tips || {})[q.id];
    const tipHtml = tip ? `<div class="tip-box"><strong>💡 Mẹo chốt:</strong> ${escapeHtml(tip)}</div>` : "";
    const refHtml = q.ref ? `<div class="feedback-ref">${escapeHtml(q.ref)}</div>` : "";

    if (!q.answer) {
      return `
        <div class="feedback-box feedback-unknown">
          <div class="feedback-title">⚠️ Câu này chưa có đáp án chuẩn</div>
          ${refHtml}${tipHtml}
        </div>`;
    }

    const correctItem = dispItems.find((x) => x.origKey === q.answer);
    const correctLabel = correctItem ? `${correctItem.dispLetter}. ${correctItem.text}` : q.answer;
    const isCorrect = picked === q.answer;

    if (isCorrect) {
      return `
        <div class="feedback-box feedback-correct">
          <div class="feedback-title">✅ Chính xác! Đáp án đúng là ${escapeHtml(correctItem ? correctItem.dispLetter : q.answer)}</div>
          ${refHtml}${tipHtml}
        </div>`;
    }
    return `
      <div class="feedback-box feedback-wrong">
        <div class="feedback-title">❌ Chưa đúng — Đáp án đúng là: ${escapeHtml(correctLabel)}</div>
        ${refHtml}${tipHtml}
      </div>`;
  }

  function buildQuestionCardHtml(q, idx, showNavButtons) {
    const showMode = isQuestionRevealed(q.id);
    const picked = state.answers[q.id];
    const dispItems = getDisplayLabels(q);
    const isFlagged = state.flaggedIds.has(q.id);
    const isShuffled = document.getElementById("opt-shuffle-options").checked;

    const optionsHtml = dispItems
      .map((item) => {
        const classes = ["option-btn"];
        let hideWrongText = false;
        if (showMode) {
          classes.push("pro3-reveal-opt");
          if (q.answer && item.origKey === q.answer) {
            classes.push("opt-correct");
          } else if (IS_PRO6_LIKE) {
            classes.push("pro6-blank-opt");
            hideWrongText = true;
          }
        } else if (picked) {
          if (q.answer) {
            if (item.origKey === q.answer) classes.push("opt-correct");
            else if (item.origKey === picked) classes.push("opt-wrong");
          } else if (item.origKey === picked) {
            classes.push("opt-selected-unknown");
          }
        }
        return `
          <button class="${classes.join(" ")}" ${showMode || picked || state.isExpired ? "disabled" : ""}
            ${showMode || state.isExpired ? "" : `onclick="selectAnswer('${q.id}', '${item.origKey}', ${idx})"`}>
            <span class="option-letter">${item.dispLetter}</span>
            ${hideWrongText ? "" : `<span class="opt-text">${escapeHtml(item.text)}</span>`}
          </button>`;
      })
      .join("");

    const navHtml = showNavButtons
      ? `
        <div class="focus-nav">
          <button class="btn btn-outline" onclick="prevQuestion()" ${idx === 0 ? "disabled" : ""}>← Câu trước</button>
          <span class="focus-counter">Câu ${idx + 1} / ${state.questions.length}</span>
          <button class="btn btn-primary" onclick="nextQuestion()" ${idx === state.questions.length - 1 ? "disabled" : ""}>Câu tiếp →</button>
        </div>`
      : "";

    return `
      <div class="question-card" id="q-card-${idx}">
        <div class="q-actions-row">
          <span class="q-section-tag">${escapeHtml(q.sectionTitle)} • Câu #${q.num} ${isShuffled ? '<span class="shuffle-badge">🔀 Đã đảo A/B/C/D</span>' : ""}</span>
          <div class="q-action-btns">
            <button class="btn-reveal ${showMode ? "is-revealed" : ""}" onclick="toggleQuestionReveal('${q.id}', ${idx})" title="Ẩn hoặc hiện đáp án câu này">
              ${showMode ? "🙈 Ẩn" : "👁️ Hiện"}
            </button>
            <button class="btn-flag ${isFlagged ? "is-flagged" : ""}" onclick="toggleFlag('${q.id}', ${idx})">
              ${isFlagged ? "⭐ Đã đánh dấu 50/50" : "☆ Đánh dấu 50/50"}
            </button>
          </div>
        </div>
        <div class="q-text"><strong>Câu ${idx + 1}.</strong> ${escapeHtml(q.question)}</div>
        <div class="options-list">${optionsHtml}</div>
        ${showMode ? "" : renderFeedbackHtml(q, picked, dispItems)}
        ${navHtml}
      </div>`;
  }

  function renderFocus() {
    const q = state.questions[state.currentIndex];
    if (!q) return;
    document.getElementById("focus-container").innerHTML = buildQuestionCardHtml(q, state.currentIndex, true);
  }

  function renderList() {
    document.getElementById("list-container").innerHTML = state.questions
      .map((q, idx) => buildQuestionCardHtml(q, idx, false))
      .join("");
  }

  function renderSingleCard(idx) {
    const el = document.querySelector(`#list-container #q-card-${idx}`);
    const q = state.questions[idx];
    if (el && q) el.outerHTML = buildQuestionCardHtml(q, idx, false);
  }

  function updateStatsUI() {
    let correct = 0;
    let wrong = 0;
    for (const q of state.questions) {
      const p = state.answers[q.id];
      if (!p || !q.answer) continue;
      if (p === q.answer) correct++;
      else wrong++;
    }
    const answered = Object.keys(state.answers).length;
    const remain = state.questions.length - answered;

    document.getElementById("stat-correct").textContent = correct;
    document.getElementById("stat-wrong").textContent = wrong;
    document.getElementById("stat-remain").textContent = remain;
    document.getElementById("score-value").textContent = correct;
    document.getElementById("score-total").textContent = state.questions.length;
    document.getElementById("sidebar-progress").textContent = `${answered}/${state.questions.length}`;
    updateLiveRetryBar();
  }

  function updateLiveRetryBar() {
    const bar = document.getElementById("live-retry-bar");
    if (!bar) return;
    if (isPro3ShowRound()) {
      bar.style.display = "none";
      return;
    }
    const sessionWrong = state.questions.filter((q) => state.answers[q.id] && q.answer && state.answers[q.id] !== q.answer);
    const sessionFlagged = state.questions.filter((q) => state.flaggedIds.has(q.id));
    const focusSet = new Set([...sessionWrong.map((q) => q.id), ...sessionFlagged.map((q) => q.id)]);

    if (sessionWrong.length === 0 && sessionFlagged.length === 0) {
      bar.style.display = "none";
      return;
    }

    bar.style.display = "flex";
    const btnW = document.getElementById("btn-live-retry-wrong");
    const btnF = document.getElementById("btn-live-retry-flagged");
    const btnM = document.getElementById("btn-live-retry-focus");

    btnW.textContent = `🔁 Làm lại các câu sai (${sessionWrong.length})`;
    btnW.disabled = sessionWrong.length === 0;

    btnF.textContent = `⭐ Làm lại các câu 50/50 (${sessionFlagged.length})`;
    btnF.disabled = sessionFlagged.length === 0;

    btnM.textContent = `🎯 Làm lại Sai + 50/50 (${focusSet.size})`;
    btnM.disabled = focusSet.size === 0;
  }

  function checkFinish(forceShow = false) {
    if (!forceShow && Object.keys(state.answers).length < state.questions.length) return;
    stopTimer();
    let correct = 0;
    let wrong = 0;
    for (const q of state.questions) {
      const p = state.answers[q.id];
      if (q.answer && p === q.answer) correct++;
      else if (q.answer && p) wrong++;
    }
    const pct = state.questions.length ? Math.round((correct / state.questions.length) * 100) : 0;
    const sessionFlagged = state.questions.filter((q) => state.flaggedIds.has(q.id)).length;
    const sessionFocus = new Set([
      ...state.questions.filter((q) => state.answers[q.id] && q.answer && state.answers[q.id] !== q.answer).map((q) => q.id),
      ...state.questions.filter((q) => state.flaggedIds.has(q.id)).map((q) => q.id),
    ]).size;

    const titleEl = document.getElementById("finish-banner-title");
    if (titleEl && !IS_PRO3) {
      titleEl.textContent =
        forceShow && state.isExpired
          ? "⏰ Hết giờ Lần 2 (15 phút) — Sẵn sàng Sửa lỗi nóng!"
          : "🎉 Bạn đã hoàn thành đợt ôn luyện!";
    }
    document.getElementById("finish-summary-text").textContent =
      `Bạn đạt ${correct}/${state.questions.length} điểm (${pct}%). Số câu sai: ${wrong}.`;
    document.getElementById("finish-banner").style.display = "block";
    const btnRW = document.getElementById("btn-retry-wrong-session");
    const btnRF = document.getElementById("btn-retry-flagged-session");
    const btnRM = document.getElementById("btn-retry-focus-session");
    if (btnRW) btnRW.style.display = wrong > 0 ? "inline-flex" : "none";
    if (btnRF) btnRF.style.display = sessionFlagged > 0 ? "inline-flex" : "none";
    if (btnRM) btnRM.style.display = sessionFocus > 0 ? "inline-flex" : "none";

    if (IS_PRO6_LIKE) {
      updatePro6NextBatchUI();
      updatePro8StageUI();
      const focusCnt = getPro6FocusQuestions().length;
      const correctCnt = getPro6CorrectQuestions().length;
      const bHF = document.getElementById("btn-pro6-finish-hide-focus");
      const bSF = document.getElementById("btn-pro6-finish-show-focus");
      const bSC = document.getElementById("btn-pro6-finish-show-correct");
      const bHC = document.getElementById("btn-pro6-finish-hide-correct");
      if (bHF) {
        bHF.style.display = focusCnt > 0 ? "inline-flex" : "none";
        bHF.textContent = `✍️ Ẩn (Sai + 50/50) (${focusCnt})`;
      }
      if (bSF) {
        bSF.style.display = focusCnt > 0 ? "inline-flex" : "none";
        bSF.textContent = `👁️ Hiện (Sai + 50/50) (${focusCnt})`;
      }
      if (bSC) {
        bSC.style.display = correctCnt > 0 ? "inline-flex" : "none";
        bSC.textContent = `👁️ Hiện (Câu đúng) (${correctCnt})`;
      }
      if (bHC) {
        bHC.style.display = correctCnt > 0 ? "inline-flex" : "none";
        bHC.textContent = `✍️ Ẩn (Câu đúng) (${correctCnt})`;
      }
    }

    if (IS_PRO3) {
      syncPro3WrongFromCurrentRound();
      const nextRound = state.pro3Round + 1;
      const nextMeta = getPro3RoundMeta(nextRound);
      const btnNext = document.getElementById("btn-pro3-finish-next");
      const titleEl = document.getElementById("finish-banner-title");
      if (titleEl) titleEl.textContent = `🎉 Hoàn thành Vòng ${state.pro3Round}!`;
      if (btnNext) {
        btnNext.style.display = "inline-flex";
        btnNext.textContent = nextMeta.isShow
          ? `▶ Sang Vòng ${nextRound}: Hiện đáp án`
          : nextMeta.isFilter
          ? `▶ Sang Vòng ${nextRound}: Ẩn (Sai + 50/50)`
          : `▶ Sang Vòng ${nextRound}: Ẩn đáp án (Thi)`;
      }
    }
  }

  function renderNavGrid() {
    const grid = document.getElementById("nav-grid");
    grid.innerHTML = state.questions
      .map((q, idx) => {
        const picked = state.answers[q.id];
        const classes = ["nav-cell"];
        if (state.viewMode === "focus" && idx === state.currentIndex) classes.push("is-current");
        if (picked) {
          if (!q.answer) classes.push("is-unknown");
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

  // Cheatsheet Modal
  function renderCheatsheetTab(tabName) {
    const body = document.getElementById("cheatsheet-body");
    const cs = INSIGHTS.cheatsheet || {};
    if (tabName === "numbers") {
      body.innerHTML = cs.numbersHtml || "<p>Chưa có dữ liệu.</p>";
    } else if (tabName === "traps") {
      body.innerHTML = cs.trapsHtml || "<p>Chưa có dữ liệu.</p>";
    } else {
      body.innerHTML = `
        <h4>🎯 Quy trình Phễu 3 Vòng cho 811 câu</h4>
        <ol>
          <li><strong>Vòng 1 (Quét nhanh):</strong> Chọn từng chuyên đề hoặc cụm, bật <em>"Làm tiếp câu mới"</em>. Câu nào làm đúng sẽ tự vào nhóm <strong>Đã chắc</strong>. Câu nào phân vân dù đoán trúng hãy bấm <strong>⭐ Đánh dấu 50/50</strong>.</li>
          <li><strong>Vòng 2 (Cày tinh):</strong> Dùng nút <strong>Lọc Phễu Vòng 2 (Sai + 50/50)</strong> và <strong>Cụm Ôn Cấp Tốc</strong> (50 câu Số liệu cứng + 21 câu Bẫy phủ định).</li>
          <li><strong>Vòng 3 (Thi thật):</strong> Bật <strong>🔀 Đảo đáp án A/B/C/D</strong> và <strong>🎲 Trộn câu hỏi</strong>, chạy <em>Thi thử 50 hoặc 100 câu</em> có bấm giờ để chống học vẹt vị trí.</li>
        </ol>
        <h4>⚡ 4 Mẹo đọc đề 1 đáp án đúng</h4>
        <ul>
          <li>Thấy <strong>KHÔNG / TRỪ / SAI</strong> → Khoanh tròn trong đầu trước khi đọc A/B/C/D.</li>
          <li>Thấy từ tuyệt đối (<em>mọi trường hợp, tất cả, luôn luôn</em>) → thường là đáp án nhiễu.</li>
          <li>Thấy 2 đáp án cấu trúc giống hệt nhau chỉ khác 1 cụm từ → 90% đáp án đúng nằm trong cặp này.</li>
          <li>Gạch 2 đáp án sai rõ nhất trước, rồi mới so 2 đáp án còn lại theo căn cứ luật.</li>
        </ul>`;
    }
  }

  document.getElementById("btn-open-cheatsheet").addEventListener("click", () => {
    document.getElementById("cheatsheet-modal").style.display = "flex";
    renderCheatsheetTab("numbers");
  });
  document.getElementById("btn-close-cheatsheet").addEventListener("click", () => {
    document.getElementById("cheatsheet-modal").style.display = "none";
  });
  document.getElementById("cheatsheet-modal").addEventListener("click", (e) => {
    if (e.target.id === "cheatsheet-modal") e.target.style.display = "none";
  });
  document.querySelectorAll(".modal-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".modal-tab").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      renderCheatsheetTab(btn.dataset.tab);
    });
  });

  // Funnel button listeners
  document.getElementById("btn-run-wrong").addEventListener("click", () => {
    const qs = [...state.wrongIds].map(findQuestionById).filter(Boolean);
    if (qs.length) launchQuiz(qs, `Ôn lại câu làm sai (${qs.length} câu)`);
  });
  document.getElementById("btn-run-flagged").addEventListener("click", () => {
    const qs = [...state.flaggedIds].map(findQuestionById).filter(Boolean);
    if (qs.length) launchQuiz(qs, `Ôn câu phân vân 50/50 (${qs.length} câu)`);
  });
  document.getElementById("btn-run-unseen").addEventListener("click", () => {
    const qs = getEverythingQuestions().filter((q) => !state.masteredIds.has(q.id) && !state.wrongIds.has(q.id));
    if (qs.length) launchQuiz(qs, `Làm tiếp câu chưa làm (${qs.length} câu)`);
  });
  document.getElementById("btn-run-focus").addEventListener("click", () => {
    const set = new Set([...state.wrongIds, ...state.flaggedIds]);
    const qs = [...set].map(findQuestionById).filter(Boolean);
    if (qs.length) launchQuiz(qs, `Phễu Vòng 2: Sai + 50/50 (${qs.length} câu)`);
  });
  document.getElementById("btn-reset-progress").addEventListener("click", () => {
    if (!confirm("Xóa toàn bộ tiến độ Đã chắc / Sai / 50-50 trên Bản Pro?")) return;
    state.masteredIds.clear();
    state.wrongIds.clear();
    state.flaggedIds.clear();
    saveProState();
  });

  document.getElementById("btn-back-home").addEventListener("click", goHome);
  document.getElementById("btn-reset-quiz").addEventListener("click", window.resetCurrentQuiz);
  const elRetryWrongSession = document.getElementById("btn-retry-wrong-session");
  if (elRetryWrongSession) {
    elRetryWrongSession.addEventListener("click", () => {
      const wrongQs = state.questions.filter((q) => state.answers[q.id] && q.answer && state.answers[q.id] !== q.answer);
      if (wrongQs.length) launchQuiz(wrongQs, `Làm lại các câu sai (${wrongQs.length} câu)`);
    });
  }

  document.addEventListener("keydown", (e) => {
    if (document.getElementById("quiz-screen").style.display === "none") return;
    if (state.viewMode !== "focus") return;
    const tag = (e.target && e.target.tagName) || "";
    if (tag === "INPUT" || tag === "TEXTAREA") return;

    const key = e.key.toUpperCase();
    const keyIdx = { "1": 0, "2": 1, "3": 2, "4": 3, A: 0, B: 1, C: 2, D: 3 }[key];
    if (keyIdx !== undefined) {
      const q = state.questions[state.currentIndex];
      if (q && !isQuestionRevealed(q.id) && !state.answers[q.id]) {
        const order = state.optionOrderMap[q.id] || Object.keys(q.options);
        if (order[keyIdx]) window.selectAnswer(q.id, order[keyIdx], state.currentIndex);
      }
    } else if (e.key === "ArrowRight") window.nextQuestion();
    else if (e.key === "ArrowLeft") window.prevQuestion();
  });

  // Notebook Modal (Câu sai & 50/50 - chỉ xóa khi bấm ➖)
  let currentNbTab = "wrong";

  function renderNotebookModal(tab = currentNbTab) {
    currentNbTab = tab;
    document.getElementById("nb-wrong-tab-cnt").textContent = state.wrongIds.size;
    document.getElementById("nb-flag-tab-cnt").textContent = state.flaggedIds.size;
    document.querySelectorAll("[data-nb]").forEach((b) => b.classList.toggle("active", b.dataset.nb === tab));

    const ids = tab === "wrong" ? [...state.wrongIds] : [...state.flaggedIds];
    const qs = ids.map(findQuestionById).filter(Boolean);
    const body = document.getElementById("notebook-body");

    if (qs.length === 0) {
      body.innerHTML = `<p class="muted-text" style="text-align:center; padding:24px 0;">Danh sách này đang trống.</p>`;
      return;
    }

    const rows = qs
      .map(
        (q, i) => `
      <tr>
        <td style="white-space:nowrap;"><strong>#${i + 1}</strong><br><small class="muted-text">Câu ${q.num}</small></td>
        <td>
          <div style="font-size:0.78rem; color:#2563eb; font-weight:600; margin-bottom:4px;">${escapeHtml(q.sectionTitle)}</div>
          <div style="font-weight:600; margin-bottom:6px;">${escapeHtml(q.question)}</div>
          <div style="color:#15803d;">✅ <strong>${q.answer}.</strong> ${escapeHtml(q.options[q.answer] || "")}</div>
          ${q.ref ? `<div style="font-size:0.8rem; color:#6b7280; margin-top:3px;">📚 ${escapeHtml(q.ref)}</div>` : ""}
        </td>
        <td style="text-align:center; vertical-align:middle;">
          <button class="btn btn-outline btn-sm" style="border-color:#fca5a5; color:#b91c1c; background:#fee2e2;"
            onclick="removeFromProNotebook('${tab}', '${q.id}')">➖ Xóa</button>
        </td>
      </tr>`
      )
      .join("");

    body.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px; flex-wrap:wrap; gap:8px;">
        <span class="muted-text">Đang lưu <strong>${qs.length} câu</strong> (chỉ xóa khi bạn bấm <strong>➖ Xóa</strong>).</span>
        <button class="btn btn-primary btn-sm" onclick="retryNotebookTab('${tab}')">Ôn lại ${qs.length} câu này</button>
      </div>
      <table class="cs-table">
        <thead><tr><th>STT</th><th>Câu hỏi &amp; Đáp án đúng</th><th>Thao tác</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>`;
  }

  window.removeFromProNotebook = function (tab, qId) {
    if (tab === "wrong") state.wrongIds.delete(qId);
    else state.flaggedIds.delete(qId);
    saveProState();
    renderNotebookModal(tab);
  };

  window.retryNotebookTab = function (tab) {
    const ids = tab === "wrong" ? [...state.wrongIds] : [...state.flaggedIds];
    const qs = ids.map(findQuestionById).filter(Boolean);
    if (qs.length) {
      document.getElementById("notebook-modal").style.display = "none";
      launchQuiz(qs, tab === "wrong" ? `Ôn lại câu làm sai (${qs.length} câu)` : `Ôn câu 50/50 (${qs.length} câu)`);
    }
  };

  document.getElementById("btn-open-notebook").addEventListener("click", () => {
    document.getElementById("notebook-modal").style.display = "flex";
    renderNotebookModal("wrong");
  });
  document.getElementById("btn-close-notebook").addEventListener("click", () => {
    document.getElementById("notebook-modal").style.display = "none";
  });
  document.getElementById("notebook-modal").addEventListener("click", (e) => {
    if (e.target.id === "notebook-modal") e.target.style.display = "none";
  });
  document.querySelectorAll("[data-nb]").forEach((btn) => {
    btn.addEventListener("click", () => renderNotebookModal(btn.dataset.nb));
  });

  const elLiveW = document.getElementById("btn-live-retry-wrong");
  if (elLiveW) {
    elLiveW.addEventListener("click", () => {
      const qs = state.questions.filter((q) => state.answers[q.id] && q.answer && state.answers[q.id] !== q.answer);
      if (qs.length) launchQuiz(qs, `Làm lại các câu sai (${qs.length} câu)`);
    });
  }

  const elLiveF = document.getElementById("btn-live-retry-flagged");
  if (elLiveF) {
    elLiveF.addEventListener("click", () => {
      const qs = state.questions.filter((q) => state.flaggedIds.has(q.id));
      if (qs.length) launchQuiz(qs, `Làm lại các câu 50/50 (${qs.length} câu)`);
    });
  }

  const elLiveM = document.getElementById("btn-live-retry-focus");
  if (elLiveM) {
    elLiveM.addEventListener("click", () => {
      const set = new Set([
        ...state.questions.filter((q) => state.answers[q.id] && q.answer && state.answers[q.id] !== q.answer).map((q) => q.id),
        ...state.questions.filter((q) => state.flaggedIds.has(q.id)).map((q) => q.id),
      ]);
      const qs = state.questions.filter((q) => set.has(q.id));
      if (qs.length) launchQuiz(qs, `Làm lại Sai + 50/50 (${qs.length} câu)`);
    });
  }

  const elRetryFlaggedSession = document.getElementById("btn-retry-flagged-session");
  if (elRetryFlaggedSession) {
    elRetryFlaggedSession.addEventListener("click", () => {
      const qs = state.questions.filter((q) => state.flaggedIds.has(q.id));
      if (qs.length) launchQuiz(qs, `Ôn lại các câu 50/50 (${qs.length} câu)`);
    });
  }

  const elRetryFocusSession = document.getElementById("btn-retry-focus-session");
  if (elRetryFocusSession) {
    elRetryFocusSession.addEventListener("click", () => {
      const set = new Set([
        ...state.questions.filter((q) => state.answers[q.id] && q.answer && state.answers[q.id] !== q.answer).map((q) => q.id),
        ...state.questions.filter((q) => state.flaggedIds.has(q.id)).map((q) => q.id),
      ]);
      const qs = state.questions.filter((q) => set.has(q.id));
      if (qs.length) launchQuiz(qs, `Ôn lại Sai + 50/50 (${qs.length} câu)`);
    });
  }

  document.getElementById("opt-shuffle-options").addEventListener("change", (e) => {
    const lbl = document.getElementById("lbl-shuffle-mode");
    if (lbl) lbl.textContent = e.target.checked ? "🔀 Đang đảo A/B/C/D" : "🔀 Đảo đáp án A/B/C/D";
  });

  if (IS_PRO3) {
    const bindNext = (id) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener("click", () => window.startPro3Round(state.pro3Round + 1));
    };
    bindNext("btn-pro3-next-round");
    bindNext("btn-pro3-study-next");
    bindNext("btn-pro3-finish-next");

    const btnFullReset = document.getElementById("btn-pro3-full-reset");
    if (btnFullReset) {
      btnFullReset.addEventListener("click", () => window.startPro3Round(state.pro3Round, true));
    }
  }

  initHome();
})();
