(() => {
  const DATA = window.EXAM_DATA;
  const SETS = ["A", "B", "C", "D", "E", "F"];
  const STORAGE_KEY = "wu_exit_physics_2569_v1";

  const state = {
    view: "home", // home | exam | result
    set: "A",
    mode: "exam", // exam | practice | review
    questions: [],
    currentIdx: 0,
    answers: {}, // q_num -> 1..4
    flags: {}, // q_num -> true
    revealed: {}, // q_num -> true (in practice mode)
    autoReveal: true,
    secondsLeft: DATA.duration_seconds,
    timerId: null,
    submitted: false,
    filter: "all",
  };

  const $ = (id) => document.getElementById(id);

  function loadStore() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    } catch {
      return {};
    }
  }

  function saveStore(store) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    } catch {}
  }

  function saveSetProgress() {
    const store = loadStore();
    store[state.set] = {
      mode: state.mode,
      answers: state.answers,
      flags: state.flags,
      revealed: state.revealed,
      secondsLeft: state.secondsLeft,
      submitted: state.submitted,
      score: state.submitted ? computeScore() : null,
      updatedAt: Date.now(),
    };
    saveStore(store);
  }

  function computeScore() {
    let score = 0;
    for (const q of state.questions) {
      if (state.answers[q.q_num] === q.answer) score++;
    }
    return score;
  }

  function renderMath(el) {
    if (!el || typeof renderMathInElement !== "function") return;
    renderMathInElement(el, {
      delimiters: [
        { left: "$$", right: "$$", display: true },
        { left: "$", right: "$", display: false },
        { left: "\\(", right: "\\)", display: false },
        { left: "\\[", right: "\\]", display: true },
      ],
      throwOnError: false,
      strict: false,
    });
  }

  function readBraced(str, pos) {
    if (str[pos] !== "{") return [str[pos] || "", pos + 1];
    let depth = 0;
    let i = pos;
    while (i < str.length) {
      if (str[i] === "{") depth++;
      else if (str[i] === "}") {
        depth--;
        if (depth === 0) return [str.slice(pos + 1, i), i + 1];
      }
      i++;
    }
    return [str.slice(pos + 1), str.length];
  }

  function convertMathInner(expr) {
    let s = expr;
    // Strip \left, \right, \displaystyle, \limits
    s = s.replace(/\\(left|right|displaystyle|limits)\b/g, "");
    // Handle \begin{pmatrix}...\end{pmatrix} or \begin{bmatrix}...\end{bmatrix}
    s = s.replace(/\\begin\{[pb]?matrix\}([\s\S]*?)\\end\{[pb]?matrix\}/g, (_, body) => {
      const rows = body.trim().split(/\\\\/).map((r) =>
        `<tr>${r.split("&").map((c) => `<td style="padding:1px 5px;text-align:center;">${convertMathInner(c.trim())}</td>`).join("")}</tr>`
      ).join("");
      return `<span style="display:inline-flex;align-items:center;vertical-align:middle;">(<table style="display:inline-table;border-collapse:collapse;vertical-align:middle;">${rows}</table>)</span>`;
    });
    // Handle \text{...}, \mathrm{...}, \textbf{...}, \mathbf{...}, \mathcal{...}, \texttt{...}
    s = s.replace(/\\(text|mathrm|textbf|mathbf|mathcal|texttt)\{([^}]*)\}/g, '<span style="font-style:normal;">$2</span>');
    // Handle accents: \vec, \bar, \overline, \hat, \dot, \ddot, \tilde
    s = s.replace(/\\vec\{([^}]*)\}/g, '<span class="math-vec">$1</span>');
    s = s.replace(/\\(?:bar|overline)\{([^}]*)\}/g, '<span class="math-bar">$1</span>');
    s = s.replace(/\\hat\{([^}]*)\}/g, (_, x) => `${x}\u0302`);
    s = s.replace(/\\ddot\{([^}]*)\}/g, (_, x) => `${x}\u0308`);
    s = s.replace(/\\dot\{([^}]*)\}/g, (_, x) => `${x}\u0307`);
    s = s.replace(/\\tilde\{([^}]*)\}/g, (_, x) => `${x}\u0303`);
    // Handle \xrightarrow{...}
    s = s.replace(/\\xrightarrow\{([^}]*)\}/g, (_, x) => ` →<sup>${convertMathInner(x)}</sup> `);
    // Handle \binom{n}{k}
    while (/\\binom\s*\{/.test(s)) {
      const m = /\\binom\s*/.exec(s);
      const start = m.index;
      const [num, p1] = readBraced(s, start + m[0].length);
      const [den, p2] = readBraced(s, p1);
      const rep = `(<span class="math-frac"><span class="math-frac-num" style="border:none;">${convertMathInner(num)}</span><span class="math-frac-den">${convertMathInner(den)}</span></span>)`;
      s = s.slice(0, start) + rep + s.slice(p2);
    }
    // Handle \frac and \dfrac (nested-safe)
    while (/\\d?frac\s*\{/.test(s)) {
      const m = /\\d?frac\s*/.exec(s);
      const start = m.index;
      const [num, p1] = readBraced(s, start + m[0].length);
      const [den, p2] = readBraced(s, p1);
      const rep = `<span class="math-frac"><span class="math-frac-num">${convertMathInner(num)}</span><span class="math-frac-den">${convertMathInner(den)}</span></span>`;
      s = s.slice(0, start) + rep + s.slice(p2);
    }
    // Handle \sqrt{...}
    while (/\\sqrt\s*\{/.test(s)) {
      const m = /\\sqrt\s*/.exec(s);
      const start = m.index;
      const [inner, p1] = readBraced(s, start + m[0].length);
      s = s.slice(0, start) + `&radic;<span style="border-top:1px solid currentColor;padding:0 2px;">${convertMathInner(inner)}</span>` + s.slice(p1);
    }
    const symMap = {
      "\\leftrightarrow": "↔", "\\Rightarrow": "⇒", "\\rightarrow": "→", "\\leftarrow": "←",
      "\\varepsilon": "ε", "\\downarrow": "↓", "\\uparrow": "↑", "\\parallel": "∥",
      "\\implies": "⇒", "\\partial": "∂", "\\lesssim": "≲", "\\gtrsim": "≳",
      "\\arctan": "arctan", "\\approx": "≈", "\\propto": "∝", "\\langle": "⟨", "\\rangle": "⟩",
      "\\dagger": "†", "\\degree": "°", "\\lambda": "λ", "\\Lambda": "Λ",
      "\\epsilon": "ε", "\\alpha": "α", "\\gamma": "γ", "\\delta": "δ", "\\Delta": "Δ",
      "\\theta": "θ", "\\Theta": "Θ", "\\omega": "ω", "\\Omega": "Ω", "\\sigma": "σ", "\\Sigma": "Σ",
      "\\times": "×", "\\equiv": "≡", "\\infty": "∞", "\\nabla": "∇", "\\iiint": "∭",
      "\\kappa": "κ", "\\const": "const", "\\qquad": "    ", "\\cdots": "⋯", "\\ldots": "…",
      "\\beta": "β", "\\zeta": "ζ", "\\hbar": "ℏ", "\\cdot": "·", "\\circ": "°",
      "\\dots": "…", "\\odot": "⊙", "\\oint": "∮", "\\perp": "⊥", "\\prod": "∏",
      "\\quad": "  ", "\\sqrt": "√", "\\neq": "≠", "\\leq": "≤", "\\geq": "≥",
      "\\div": "÷", "\\eta": "η", "\\rho": "ρ", "\\tau": "τ", "\\phi": "φ", "\\Phi": "Φ",
      "\\psi": "ψ", "\\chi": "χ", "\\ell": "ℓ", "\\int": "∫", "\\sum": "∑",
      "\\sim": "~", "\\iff": "⇔", "\\max": "max", "\\min": "min", "\\lim": "lim",
      "\\det": "det", "\\sin": "sin", "\\cos": "cos", "\\tan": "tan", "\\cot": "cot",
      "\\log": "log", "\\exp": "exp",
      "\\mu": "μ", "\\nu": "ν", "\\xi": "ξ", "\\pi": "π", "\\pm": "±", "\\mp": "∓",
      "\\le": "≤", "\\ge": "≥", "\\ne": "≠", "\\to": "→", "\\ll": "≪", "\\gg": "≫",
      "\\in": "∈", "\\ln": "ln", "\\AA": "Å",
      "\\;": " ", "\\,": " ", "\\:": " ", "\\%": "%"
    };
    const sortedSyms = Object.entries(symMap).sort((a, b) => b[0].length - a[0].length);
    for (const [k, v] of sortedSyms) {
      s = s.split(k).join(v);
    }
    // Superscripts & Subscripts
    s = s.replace(/\^\{([^}]*)\}/g, "<sup>$1</sup>");
    s = s.replace(/_\{([^}]*)\}/g, "<sub>$1</sub>");
    s = s.replace(/\^([A-Za-z0-9+\-†°])/g, "<sup>$1</sup>");
    s = s.replace(/_([A-Za-z0-9+\-])/g, "<sub>$1</sub>");
    return s;
  }

  function formatLatexToHtml(text) {
    if (!text) return "";
    let s = String(text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
    s = s.replace(/\\textbf\{([^}]*)\}/g, "<strong>$1</strong>");
    s = s.replace(/\\textit\{([^}]*)\}/g, "<em>$1</em>");
    s = s.replace(/\\rightarrow/g, "$\\rightarrow$");
    s = s.replace(/--/g, "–");
    // Render $$...$$ display math and $...$ inline math
    s = s.replace(/\$\$([\s\S]+?)\$\$/g, (_, inner) => `<span class="math-block">${convertMathInner(inner)}</span>`);
    s = s.replace(/\$([^$]+?)\$/g, (_, inner) => `<span class="math-inline">${convertMathInner(inner)}</span>`);
    s = s.replace(/\n/g, "<br>");
    return s;
  }


  function splitOutsideMath(text, regex) {
    // Split text on regex matches that occur outside $...$ math spans
    const parts = [];
    let inMath = false;
    let buf = "";
    let i = 0;
    while (i < text.length) {
      if (text[i] === "$") {
        inMath = !inMath;
        buf += "$";
        i++;
        continue;
      }
      if (!inMath) {
        const sub = text.slice(i);
        const m = regex.exec(sub);
        if (m && m.index === 0) {
          if (buf.trim()) parts.push(buf.trim());
          buf = m[1] || "";
          i += m[0].length;
          continue;
        }
      }
      buf += text[i];
      i++;
    }
    if (buf.trim()) parts.push(buf.trim());
    return parts;
  }

  function formatStepsToHtml(stepsText) {
    if (!stepsText) return "";
    let s = String(stepsText).trim();
    // 1. Split explicit numbered markers 1) 2) 3) ... or newlines outside math
    let chunks = [];
    if (/\n/.test(s)) {
      // Group lines by numbered prefix if present, else each non-empty line
      const rawLines = s.split(/\n+/).map((x) => x.trim()).filter(Boolean);
      let current = "";
      for (const line of rawLines) {
        if (/^\d+\)\s*/.test(line)) {
          if (current) chunks.push(current);
          current = line.replace(/^\d+\)\s*/, "");
        } else if (current) {
          current += "\n" + line;
        } else {
          chunks.push(line);
        }
      }
      if (current) chunks.push(current);
    } else if (/(?:^|\s)1\)\s/.test(s) && /\s2\)\s/.test(s)) {
      chunks = splitOutsideMath(s, /(?:^|\s)\d+\)\s*/).filter(Boolean);
    } else {
      // Split at semicolons or Thai calculation transitions outside math
      chunks = splitOutsideMath(
        s,
        /\s*(?:;\s*|(?=\s(?:แทนค่า|แทนใน|คำนวณ|แก้สมการ|ดุลสมการ|ดังนั้น|จึงได้|สรุป|สำหรับ|ส่วน|จากนั้น|จะได้|นั่นคือ|และเมื่อ)\s*))/
      );
    }

    if (chunks.length <= 1) {
      // Still split on \implies inside long expressions for readability
      const lines = formatLatexToHtml(s).replace(/⇒/g, '<span class="sol-eq-line">⇒').replace(/<br>/g, "</span><br>");
      return `<div class="sol-substeps"><div class="sol-substep"><span class="sol-substep-num">1</span><div class="sol-substep-body">${lines}</div></div></div>`;
    }

    const itemsHtml = chunks.map((chunk, idx) => {
      // Format each line; put pure-equation lines or \implies chains nicely
      const subLines = chunk.split(/\n+/).map((ln) => {
        let html = formatLatexToHtml(ln);
        // Break multiple ⇒ onto separate clean lines
        html = html.replace(/\s*⇒\s*/g, '<br><span class="sol-eq-line">⇒ ');
        const eqBreaks = (html.match(/sol-eq-line/g) || []).length;
        for (let k = 0; k < eqBreaks; k++) html += "</span>";
        if (/^\s*<span class="math-inline">/.test(html) && !html.includes("sol-eq-line")) {
          return `<span class="sol-eq-line">${html}</span>`;
        }
        return html;
      });
      return `
        <div class="sol-substep">
          <span class="sol-substep-num">${idx + 1}</span>
          <div class="sol-substep-body">${subLines.join("<br>")}</div>
        </div>
      `;
    });
    return `<div class="sol-substeps">${itemsHtml.join("")}</div>`;
  }

  function formatTime(sec) {
    const s = Math.max(0, sec);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    return [h, m, r].map((v) => String(v).padStart(2, "0")).join(":");
  }

  function stopTimer() {
    if (state.timerId) {
      clearInterval(state.timerId);
      state.timerId = null;
    }
  }

  function startTimer() {
    stopTimer();
    if (state.mode !== "exam" || state.submitted) return;
    state.timerId = setInterval(() => {
      state.secondsLeft--;
      updateTimerUI();
      if (state.secondsLeft % 10 === 0) saveSetProgress();
      if (state.secondsLeft <= 0) {
        stopTimer();
        submitExam(true);
      }
    }, 1000);
  }

  function updateTimerUI() {
    const box = $("timer-box");
    const lbl = $("lbl-timer");
    if (state.mode === "exam" && !state.submitted) {
      box.classList.remove("hidden");
      lbl.textContent = formatTime(state.secondsLeft);
      box.classList.toggle("warn", state.secondsLeft <= 900);
    } else if (state.mode === "practice") {
      box.classList.remove("hidden", "warn");
      lbl.textContent = "ไม่จำกัดเวลา";
    } else {
      box.classList.add("hidden");
    }
  }

  function showView(viewName) {
    state.view = viewName;
    $("view-home").classList.toggle("hidden", viewName !== "home");
    $("view-exam").classList.toggle("hidden", viewName !== "exam");
    $("view-result").classList.toggle("hidden", viewName !== "result");
    $("btn-back-home").classList.toggle("hidden", viewName === "home");
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function renderHome() {
    stopTimer();
    showView("home");
    const store = loadStore();
    const grid = $("set-grid");
    grid.innerHTML = "";

    for (const s of SETS) {
      const saved = store[s];
      let pillHtml = `<span class="set-status-pill">ยังไม่เริ่ม</span>`;
      if (saved && saved.submitted) {
        const sc = saved.score ?? 0;
        const pass = sc >= DATA.pass_score;
        pillHtml = `<span class="set-status-pill ${pass ? "pass" : "fail"}">${pass ? "ผ่าน" : "ไม่ผ่าน"} ${sc}/73</span>`;
      } else if (saved && Object.keys(saved.answers || {}).length > 0) {
        const cnt = Object.keys(saved.answers).length;
        pillHtml = `<span class="set-status-pill inprog">ทำค้างไว้ ${cnt}/73</span>`;
      }

      const card = document.createElement("div");
      card.className = "set-card";
      card.innerHTML = `
        <div class="set-card-top">
          <div>
            <div class="set-title">ข้อสอบจำลอง ชุด ${s} (Set ${s})</div>
            <div class="set-sub">73 ข้อ • 6 หมวดตามเกณฑ์ปี 2569 • เฉลยละเอียดครบ 4 ขั้น</div>
          </div>
          ${pillHtml}
        </div>
        <div class="set-card-actions">
          <button class="btn btn-primary btn-sm" data-start-set="${s}" data-mode="exam">โหมดสอบจริง (180 นาที)</button>
          <button class="btn btn-outline btn-sm" data-start-set="${s}" data-mode="practice">โหมดฝึกฝน + เฉลยทันที</button>
        </div>
      `;
      grid.appendChild(card);
    }

    const bp = $("blueprint-tbody");
    bp.innerHTML = "";
    for (let cat = 1; cat <= 6; cat++) {
      const m = DATA.categories[String(cat)];
      const pct = ((m.count / 73) * 100).toFixed(1);
      bp.innerHTML += `
        <tr>
          <td><strong>หมวดที่ ${cat}</strong></td>
          <td>${m.name}</td>
          <td class="tc">ข้อ ${m.range}</td>
          <td class="tr">${m.count}</td>
          <td class="tr">${pct}%</td>
        </tr>
      `;
    }
    bp.innerHTML += `
      <tr>
        <td colspan="3"><strong>รวมต่อชุด (ชุด A – ชุด F รวม 438 ข้อไม่ซ้ำ)</strong></td>
        <td class="tr"><strong>73</strong></td>
        <td class="tr"><strong>100.0%</strong></td>
      </tr>
    `;
  }

  function startSet(setName, mode, resumeIfAvailable = true) {
    const store = loadStore();
    const saved = store[setName];

    state.set = setName;
    state.questions = DATA.questions
      .filter((q) => q.set === setName)
      .sort((a, b) => a.q_num - b.q_num);
    state.currentIdx = 0;
    state.filter = "all";
    $("nav-filter").value = "all";

    if (resumeIfAvailable && saved && !saved.submitted && mode === saved.mode && Object.keys(saved.answers || {}).length > 0) {
      state.mode = saved.mode;
      state.answers = saved.answers || {};
      state.flags = saved.flags || {};
      state.revealed = saved.revealed || {};
      state.secondsLeft = typeof saved.secondsLeft === "number" ? saved.secondsLeft : DATA.duration_seconds;
      state.submitted = false;
    } else if (resumeIfAvailable && saved && saved.submitted && mode === "review") {
      state.mode = "review";
      state.answers = saved.answers || {};
      state.flags = saved.flags || {};
      state.revealed = {};
      state.submitted = true;
    } else {
      state.mode = mode;
      state.answers = {};
      state.flags = {};
      state.revealed = {};
      state.secondsLeft = DATA.duration_seconds;
      state.submitted = false;
      saveSetProgress();
    }

    showView("exam");
    renderExamShell();
    renderQuestion();
    renderNavGrid();
    startTimer();
  }

  function renderExamShell() {
    $("lbl-set-name").textContent = `ชุด ${state.set}`;
    const modeMap = {
      exam: "โหมดสอบจริง (180 นาที)",
      practice: "โหมดฝึกฝน + เฉลยทันที",
      review: "โหมดทบทวนและเฉลยละเอียด",
    };
    $("lbl-mode").textContent = modeMap[state.mode];
    $("btn-submit-exam").classList.toggle("hidden", state.mode === "review");
    $("btn-view-result").classList.toggle("hidden", state.mode !== "review");

    document.querySelectorAll(".review-only").forEach((el) => {
      el.classList.toggle("hidden", state.mode !== "review");
    });

    updateProgressUI();
    updateTimerUI();
  }

  function updateProgressUI() {
    const answeredCount = Object.keys(state.answers).length;
    $("lbl-progress").textContent = `ทำแล้ว ${answeredCount} / ${state.questions.length} ข้อ`;
  }

  function renderQuestion() {
    const q = state.questions[state.currentIdx];
    const userAns = state.answers[q.q_num];
    const isFlagged = !!state.flags[q.q_num];
    const showSol = state.mode === "review" || (state.mode === "practice" && !!state.revealed[q.q_num]);

    const catInfo = DATA.categories[String(q.category)];
    $("q-cat-tag").textContent = `หมวดที่ ${q.category}: ${catInfo.name} (ข้อ ${catInfo.range})`;
    $("q-number").textContent = `ข้อที่ ${q.q_num} / 73`;

    const flagBtn = $("btn-flag-q");
    flagBtn.classList.toggle("active", isFlagged);
    $("lbl-flag-text").textContent = isFlagged ? "ปักธงแล้ว" : "ปักธงทบทวน";

    const showMeta = state.mode !== "exam";
    $("q-source-tag").classList.toggle("hidden", !showMeta);
    $("q-topic-pill").classList.toggle("hidden", !showMeta || !q.topic);
    if (showMeta) {
      $("q-source-tag").textContent = `${q.source_id} | ${q.source_type}`;
      $("q-topic-pill").textContent = q.topic || "";
    }

    $("q-stem").innerHTML = formatLatexToHtml(q.stem);
    renderMath($("q-stem"));

    const figBox = $("q-figure");
    if (q.figure_svg) {
      figBox.classList.remove("hidden");
      figBox.innerHTML = `<img src="${q.figure_svg}" alt="ภาพประกอบข้อที่ ${q.q_num}" />`;
    } else {
      figBox.classList.add("hidden");
      figBox.innerHTML = "";
    }

    const choicesList = $("choices-list");
    choicesList.innerHTML = "";
    q.choices.forEach((ch, idx) => {
      const optNum = idx + 1;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "choice-btn";
      if (userAns === optNum) btn.classList.add("selected");

      if (showSol) {
        if (optNum === q.answer) btn.classList.add("correct");
        else if (userAns === optNum && userAns !== q.answer) btn.classList.add("wrong");
      }

      if (state.mode === "review") btn.disabled = true;

      btn.innerHTML = `
        <span class="choice-num">${optNum}</span>
        <span class="choice-text">${formatLatexToHtml(ch)}</span>
      `;
      btn.addEventListener("click", () => selectChoice(optNum));
      choicesList.appendChild(btn);
      renderMath(btn);
    });

    // Practice controls
    const practiceBar = $("practice-bar");
    practiceBar.classList.toggle("hidden", state.mode !== "practice");
    $("chk-auto-reveal").checked = state.autoReveal;
    $("btn-reveal-sol").textContent = showSol ? "ซ่อนเฉลยละเอียด" : "ตรวจคำตอบ & ดูเฉลยละเอียด 4 ขั้นตอน";

    // Solution panel
    const solPanel = $("solution-panel");
    if (showSol) {
      solPanel.classList.remove("hidden");
      const banner = $("sol-banner");
      banner.className = "sol-banner";
      if (!userAns) {
        banner.classList.add("neutral");
        banner.innerHTML = `เฉลยคำตอบที่ถูกต้อง: ตัวเลือก (${q.answer}) — ${formatLatexToHtml(q.choices[q.answer - 1])}`;
      } else if (userAns === q.answer) {
        banner.classList.add("ok");
        banner.innerHTML = `✓ ถูกต้อง! คุณเลือกตัวเลือก (${userAns}) — ${formatLatexToHtml(q.choices[q.answer - 1])}`;
      } else {
        banner.classList.add("bad");
        banner.innerHTML = `✕ ยังไม่ถูก (คุณเลือกข้อ ${userAns}) • เฉลยที่ถูกคือตัวเลือก (${q.answer}) — ${formatLatexToHtml(q.choices[q.answer - 1])}`;
      }
      renderMath(banner);

      $("sol-foundation").innerHTML = formatLatexToHtml(q.solution.foundation);
      renderMath($("sol-foundation"));

      const solFig = $("sol-figure");
      if (q.solution.figure_svg) {
        solFig.classList.remove("hidden");
        solFig.innerHTML = `
          <img src="${q.solution.figure_svg}" alt="แผนภาพประกอบเฉลยข้อที่ ${q.q_num}" />
          <div class="sol-fig-caption">${formatLatexToHtml(q.solution.figure_caption || "")}</div>
        `;
        renderMath(solFig);
      } else {
        solFig.classList.add("hidden");
        solFig.innerHTML = "";
      }

      $("sol-steps").innerHTML = formatStepsToHtml(q.solution.steps);
      renderMath($("sol-steps"));

      const caGrid = $("sol-choices-grid");
      caGrid.innerHTML = "";
      for (let i = 1; i <= 4; i++) {
        const isRight = i === q.answer;
        const div = document.createElement("div");
        div.className = `sol-choice-item ${isRight ? "is-right" : "is-wrong"}`;
        div.innerHTML = `<strong>(${i}) ${formatLatexToHtml(q.choices[i - 1])}</strong> — ${formatLatexToHtml(q.solution.choice_analysis[String(i)])}`;
        caGrid.appendChild(div);
        renderMath(div);
      }

      $("sol-exam-tip").innerHTML = formatLatexToHtml(q.solution.exam_tip);
      renderMath($("sol-exam-tip"));

      const corrBox = $("sol-corr-box");
      if (q.correction_note) {
        corrBox.classList.remove("hidden");
        corrBox.innerHTML = `<strong>หมายเหตุการแก้ไขต้นฉบับ:</strong> ${formatLatexToHtml(q.correction_note)}`;
        renderMath(corrBox);
      } else {
        corrBox.classList.add("hidden");
        corrBox.innerHTML = "";
      }
    } else {
      solPanel.classList.add("hidden");
    }

    $("btn-prev-q").disabled = state.currentIdx === 0;
    $("btn-next-q").disabled = state.currentIdx === state.questions.length - 1;
  }

  function scrollToEl(el, block = "start") {
    if (!el || el.classList.contains("hidden")) return;
    requestAnimationFrame(() => {
      el.scrollIntoView({ behavior: "smooth", block });
    });
  }

  function selectChoice(optNum) {
    if (state.mode === "review") return;
    const q = state.questions[state.currentIdx];
    state.answers[q.q_num] = optNum;
    if (state.mode === "practice" && state.autoReveal) {
      state.revealed[q.q_num] = true;
    }
    saveSetProgress();
    updateProgressUI();
    renderQuestion();
    renderNavGrid();

    if (state.mode === "practice" && state.revealed[q.q_num]) {
      scrollToEl($("solution-panel"), "start");
    } else {
      scrollToEl(document.querySelector(".q-nav-footer"), "nearest");
    }
  }

  function renderNavGrid() {
    const grid = $("q-grid");
    grid.innerHTML = "";
    const f = state.filter;

    state.questions.forEach((q, idx) => {
      const ans = state.answers[q.q_num];
      const flagged = !!state.flags[q.q_num];

      if (f === "unanswered" && ans) return;
      if (f === "flagged" && !flagged) return;
      if (f.startsWith("cat-") && q.category !== Number(f.split("-")[1])) return;
      if (f === "wrong" && ans === q.answer) return;
      if (f === "correct" && ans !== q.answer) return;

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "q-dot";
      btn.textContent = q.q_num;
      if (idx === state.currentIdx) btn.classList.add("current");
      if (flagged) btn.classList.add("flagged");

      if (state.mode === "review") {
        btn.classList.add(ans === q.answer ? "correct" : "wrong");
      } else if (ans) {
        btn.classList.add("answered");
      }

      btn.addEventListener("click", () => {
        state.currentIdx = idx;
        renderQuestion();
        renderNavGrid();
      });
      grid.appendChild(btn);
    });
  }

  function openSubmitModal() {
    const answered = Object.keys(state.answers).length;
    const unanswered = state.questions.length - answered;
    const flagged = Object.values(state.flags).filter(Boolean).length;
    $("submit-summary-body").innerHTML = `
      <p>คุณกำลังจะส่งกระดาษคำตอบ <strong>ชุด ${state.set}</strong></p>
      <ul>
        <li>ตอบแล้ว: <strong>${answered}</strong> / 73 ข้อ</li>
        <li>ยังไม่ตอบ: <strong>${unanswered}</strong> ข้อ</li>
        <li>ปักธงทบทวนไว้: <strong>${flagged}</strong> ข้อ</li>
      </ul>
      ${unanswered > 0 ? '<p style="color:#b45309;font-size:14px;">ยังมีข้อที่ไม่ได้เลือกคำตอบ คุณต้องการส่งเลยหรือไม่?</p>' : ""}
    `;
    $("modal-submit").classList.remove("hidden");
  }

  function submitExam(autoTimeout = false) {
    stopTimer();
    $("modal-submit").classList.add("hidden");
    state.submitted = true;
    state.mode = "review";
    saveSetProgress();
    renderResult(autoTimeout);
  }

  function renderResult(autoTimeout = false) {
    showView("result");
    const score = computeScore();
    const pct = ((score / 73) * 100).toFixed(1);
    const pass = score >= DATA.pass_score;
    const usedSec = DATA.duration_seconds - state.secondsLeft;

    $("result-hero").innerHTML = `
      <div>
        <div class="result-badge ${pass ? "pass" : "fail"}">
          ${pass ? "✓ ผ่านเกณฑ์มาตรฐาน (≥ 60%)" : "✕ ยังไม่ผ่านเกณฑ์ (ต้องได้ ≥ 44/73 ข้อ)"}
        </div>
        <h1 style="margin:4px 0 6px;font-size:24px;color:var(--navy-dark);">
          ผลคะแนนสอบจำลอง ชุด ${state.set} ${autoTimeout ? "(หมดเวลาสอบ)" : ""}
        </h1>
        <div style="color:var(--muted);font-size:15px;">
          เวลาที่ใช้: ${formatTime(usedSec)} • เกณฑ์ผ่าน: 44 / 73 คะแนน
        </div>
      </div>
      <div style="text-align:right;">
        <div class="result-score-big">${score} <span style="font-size:20px;color:var(--muted);">/ 73</span></div>
        <div style="font-size:18px;font-weight:700;color:${pass ? "var(--success)" : "var(--danger)"};">${pct}%</div>
      </div>
    `;

    const tbody = $("result-cat-tbody");
    tbody.innerHTML = "";
    for (let cat = 1; cat <= 6; cat++) {
      const m = DATA.categories[String(cat)];
      const qs = state.questions.filter((q) => q.category === cat);
      const cScore = qs.filter((q) => state.answers[q.q_num] === q.answer).length;
      const cPct = ((cScore / qs.length) * 100).toFixed(1);
      const cPass = Number(cPct) >= 60;
      tbody.innerHTML += `
        <tr>
          <td><strong>หมวดที่ ${cat}</strong></td>
          <td>${m.name}</td>
          <td class="tc">ข้อ ${m.range}</td>
          <td class="tr"><strong>${cScore} / ${qs.length}</strong></td>
          <td class="tr">${cPct}%</td>
          <td>
            <div class="prog-bar-bg">
              <div class="prog-bar-fill ${cPass ? "pass" : "fail"}" style="width:${cPct}%"></div>
            </div>
          </td>
        </tr>
      `;
    }
  }

  function renderConstantsModal() {
    const grid = $("constants-grid");
    grid.innerHTML = "";
    for (const c of DATA.constants) {
      const row = document.createElement("div");
      row.className = "const-row";
      row.innerHTML = `<span>${c.name}</span><strong>${c.value}</strong>`;
      grid.appendChild(row);
    }
    renderMath(grid);
  }

  // Event Bindings
  document.addEventListener("click", (e) => {
    const startBtn = e.target.closest("[data-start-set]");
    if (startBtn) {
      startSet(startBtn.dataset.startSet, startBtn.dataset.mode, true);
      return;
    }
    const closeId = e.target.closest("[data-close]")?.dataset.close;
    if (closeId) {
      $(closeId).classList.add("hidden");
    }
  });

  $("brand-home").addEventListener("click", renderHome);
  $("btn-back-home").addEventListener("click", renderHome);
  $("btn-result-home").addEventListener("click", renderHome);

  $("btn-open-constants").addEventListener("click", () => {
    $("modal-constants").classList.remove("hidden");
  });

  $("btn-flag-q").addEventListener("click", () => {
    const q = state.questions[state.currentIdx];
    state.flags[q.q_num] = !state.flags[q.q_num];
    saveSetProgress();
    renderQuestion();
    renderNavGrid();
  });

  $("btn-reveal-sol").addEventListener("click", () => {
    const q = state.questions[state.currentIdx];
    state.revealed[q.q_num] = !state.revealed[q.q_num];
    saveSetProgress();
    renderQuestion();
    if (state.revealed[q.q_num]) {
      scrollToEl($("solution-panel"), "start");
    }
  });

  $("chk-auto-reveal").addEventListener("change", (e) => {
    state.autoReveal = e.target.checked;
  });

  $("btn-prev-q").addEventListener("click", () => {
    if (state.currentIdx > 0) {
      state.currentIdx--;
      renderQuestion();
      renderNavGrid();
      scrollToEl(document.querySelector(".q-card"), "start");
    }
  });

  $("btn-next-q").addEventListener("click", () => {
    if (state.currentIdx < state.questions.length - 1) {
      state.currentIdx++;
      renderQuestion();
      renderNavGrid();
      scrollToEl(document.querySelector(".q-card"), "start");
    }
  });

  $("nav-filter").addEventListener("change", (e) => {
    state.filter = e.target.value;
    renderNavGrid();
  });

  $("btn-submit-exam").addEventListener("click", openSubmitModal);
  $("btn-confirm-submit").addEventListener("click", () => submitExam(false));
  $("btn-view-result").addEventListener("click", () => renderResult(false));

  $("btn-review-all").addEventListener("click", () => {
    state.mode = "review";
    state.filter = "all";
    $("nav-filter").value = "all";
    state.currentIdx = 0;
    showView("exam");
    renderExamShell();
    renderQuestion();
    renderNavGrid();
  });

  $("btn-review-wrong").addEventListener("click", () => {
    state.mode = "review";
    state.filter = "wrong";
    $("nav-filter").value = "wrong";
    const firstWrong = state.questions.findIndex((q) => state.answers[q.q_num] !== q.answer);
    state.currentIdx = firstWrong >= 0 ? firstWrong : 0;
    showView("exam");
    renderExamShell();
    renderQuestion();
    renderNavGrid();
  });

  $("btn-retake-set").addEventListener("click", () => {
    startSet(state.set, "exam", false);
  });

  // Keyboard shortcuts in Exam View
  document.addEventListener("keydown", (e) => {
    if (state.view !== "exam") return;
    if (!$("modal-constants").classList.contains("hidden") || !$("modal-submit").classList.contains("hidden")) {
      if (e.key === "Escape") {
        $("modal-constants").classList.add("hidden");
        $("modal-submit").classList.add("hidden");
      }
      return;
    }
    if (e.key >= "1" && e.key <= "4") {
      selectChoice(Number(e.key));
    } else if (e.key === "ArrowLeft" && state.currentIdx > 0) {
      state.currentIdx--;
      renderQuestion();
      renderNavGrid();
    } else if (e.key === "ArrowRight" && state.currentIdx < state.questions.length - 1) {
      state.currentIdx++;
      renderQuestion();
      renderNavGrid();
    } else if (e.key.toLowerCase() === "f") {
      $("btn-flag-q").click();
    }
  });

  // Init
  renderConstantsModal();
  renderHome();
})();
