/* Sudoku, solved three ways.
 * The engine is a port of sudoku.c: same validity check, same unique
 * candidates method, same iterative backtracking, so pass and try counts
 * match the C program exactly. A grid is a flat array of 81 digits,
 * 0 = empty, index = row * 9 + column. */

"use strict";

/* ===================================================================== */
/* Engine                                                                */
/* ===================================================================== */

const GRIDS = [
  { letter: "A", desc: "Medium<br>38 clues", s: "040008005306900820001502009510703406804000100000104200067410080425030061108006000" },
  { letter: "B", desc: "Hard<br>25 clues",   s: "800725000079080005260400070000001900010000040600200000900010000700000004020000036" },
  { letter: "C", desc: "Easy<br>45 clues",   s: "240300705000971804001040609510083496070609050690150208960400302425800000138200040" },
  { letter: "D", desc: "Hard<br>24 clues",   s: "000000715306900000080000030500000006800029000090004008067010300020807000000200000" }
];

function parseGrid(s) {
  return Array.from(s, (ch) => ch.charCodeAt(0) - 48);
}

/* Where digit ch would clash if placed in cell i: "row", "column", "box",
   or null if it fits. Cell i itself is ignored, as in the C version. */
function conflictOf(v, i, ch) {
  const l = Math.floor(i / 9), c = i % 9;
  for (let j = 0; j < 9; j++) if (j !== c && v[l * 9 + j] === ch) return { where: "row", at: l * 9 + j };
  for (let k = 0; k < 9; k++) if (k !== l && v[k * 9 + c] === ch) return { where: "column", at: k * 9 + c };
  const bl = l - (l % 3), bc = c - (c % 3);
  for (let k = bl; k < bl + 3; k++)
    for (let j = bc; j < bc + 3; j++)
      if ((k !== l || j !== c) && v[k * 9 + j] === ch) return { where: "box", at: k * 9 + j };
  return null;
}

function isValid(v, i, ch) {
  return conflictOf(v, i, ch) === null;
}

/* The only digit that fits in empty cell i, or 0. */
function uniqueCandidate(v, i) {
  let nb = 0, last = 0;
  for (let ch = 1; ch <= 9; ch++) if (isValid(v, i, ch)) { nb++; last = ch; }
  return nb === 1 ? last : 0;
}

function countEmpty(v) {
  return v.filter((d) => d === 0).length;
}

function isCorrect(v) {
  return v.every((d, i) => d !== 0 && isValid(v, i, d));
}

/* Method 1: unique candidates, pass after pass, until a pass changes
   nothing. Yields one event per digit written. */
function* solveLogic(v, stats) {
  let changed = true;
  stats.passes = 0;
  while (changed) {
    changed = false;
    stats.passes++;
    for (let i = 0; i < 81; i++) {
      if (v[i] !== 0) continue;
      const d = uniqueCandidate(v, i);
      if (d !== 0) {
        v[i] = d;
        changed = true;
        stats.filled++;
        yield { type: "place", i };
      }
    }
  }
}

/* Method 2: iterative backtracking over the empty cells. Counts every
   digit tested in stats.tries. Yields on every place and every undo. */
function* solveBacktrack(v, stats) {
  const empty = [];
  for (let i = 0; i < 81; i++) if (v[i] === 0) empty.push(i);
  stats.tries = 0;
  let k = 0;
  while (k >= 0 && k < empty.length) {
    const i = empty[k];
    let ch = v[i] + 1;          /* resume after the last digit tried */
    let found = false;
    while (ch <= 9 && !found) {
      stats.tries++;
      if (isValid(v, i, ch)) found = true;
      else ch++;
    }
    if (found) { v[i] = ch; k++; yield { type: "place", i }; }
    else       { v[i] = 0;  k--; yield { type: "undo", i }; }
  }
  stats.solved = k === empty.length;
}

function* solveHybrid(v, stats) {
  yield* solveLogic(v, stats);
  stats.leftAfterLogic = countEmpty(v);
  yield { type: "phase" };
  yield* solveBacktrack(v, stats);
}

const METHODS = {
  logic:     { name: "By logic",                 run: solveLogic },
  backtrack: { name: "By backtracking",          run: solveBacktrack },
  hybrid:    { name: "Logic, then backtracking", run: solveHybrid }
};

function newStats() {
  return { passes: 0, filled: 0, tries: 0, solved: false, leftAfterLogic: null };
}

/* Run a method to the end with no animation. */
function runInstant(method, start) {
  const v = start.slice(), stats = newStats();
  const t0 = performance.now();
  for (const _ of METHODS[method].run(v, stats)) { /* drain */ }
  stats.ms = performance.now() - t0;
  if (method === "logic") stats.solved = countEmpty(v) === 0;
  return { v, stats };
}

if (typeof module !== "undefined") {
  module.exports = { GRIDS, parseGrid, isValid, conflictOf, uniqueCandidate, countEmpty, isCorrect, runInstant };
}

/* ===================================================================== */
/* Interface                                                             */
/* ===================================================================== */

if (typeof document !== "undefined") (function () {
  const $ = (sel) => document.querySelector(sel);
  const board = $("#board"), statusEl = $("#status"), statsEl = $("#stats");
  const cells = [];

  const state = {
    grid: 0,
    start: [],          /* clues of the current grid             */
    player: [],         /* player's grid, saved per grid         */
    moves: 0,
    view: "play",       /* "play" or "solve"                     */
    solveV: null,       /* grid shown while/after solving        */
    selected: -1,
    notes: new Array(81).fill(0),   /* pencil marks, bit d = digit d */
    notesMode: false,
    hint: -1,
    current: -1,        /* cell the solver is working on          */
    run: null           /* active animation                       */
  };

  /* ---------- storage ---------- */

  const key = (g) => "sudoku-progress-" + GRIDS[g].letter;

  function saveProgress() {
    try {
      localStorage.setItem(key(state.grid), JSON.stringify({ v: state.player, moves: state.moves, notes: state.notes }));
      localStorage.setItem("sudoku-grid", String(state.grid));
    } catch (e) { /* storage unavailable: progress lasts for this visit */ }
  }

  function loadProgress(g) {
    try {
      const saved = JSON.parse(localStorage.getItem(key(g)));
      if (saved && Array.isArray(saved.v) && saved.v.length === 81) return saved;
    } catch (e) { /* ignore */ }
    return null;
  }

  /* ---------- rendering ---------- */

  function buildBoard() {
    for (let i = 0; i < 81; i++) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "cell";
      b.tabIndex = -1;
      b.dataset.i = i;
      b.setAttribute("role", "gridcell");
      cells.push(b);
      board.appendChild(b);
    }
    cells[0].tabIndex = 0;
  }

  function buildGridChoice() {
    const wrap = $("#grid-choice");
    GRIDS.forEach((g, n) => {
      const label = document.createElement("label");
      label.innerHTML =
        '<input type="radio" name="grid" value="' + n + '">' +
        '<span class="letter">' + g.letter + "</span>" +
        '<span class="desc">' + g.desc + "</span>";
      wrap.appendChild(label);
    });
    wrap.addEventListener("change", (e) => loadGrid(Number(e.target.value)));
  }

  function shown() {
    return state.view === "solve" ? state.solveV : state.player;
  }

  function render() {
    const v = shown();
    const sel = state.selected;
    const selDigit = sel >= 0 ? v[sel] : 0;
    const sl = Math.floor(sel / 9), sc = sel % 9;

    for (let i = 0; i < 81; i++) {
      const cell = cells[i], d = v[i];
      const l = Math.floor(i / 9), c = i % 9;
      const kind = state.start[i] ? "ink" : state.view === "solve" ? "pen" : "pencil";
      const peer = sel >= 0 && state.view === "play" &&
        (l === sl || c === sc || (Math.floor(l / 3) === Math.floor(sl / 3) && Math.floor(c / 3) === Math.floor(sc / 3)));

      const marks = d === 0 && state.view === "play" ? state.notes[i] : 0;
      const html = marks ? marksHtml(marks) : d ? String(d) : "";
      if (cell.dataset.html !== html) { cell.innerHTML = html; cell.dataset.html = html; }
      cell.classList.toggle("pencil", d !== 0 && kind === "pencil");
      cell.classList.toggle("pen", d !== 0 && kind === "pen");
      cell.classList.toggle("selected", i === sel && state.view === "play");
      cell.classList.toggle("peer", peer && i !== sel);
      cell.classList.toggle("same", state.view === "play" && selDigit !== 0 && d === selDigit && i !== sel);
      cell.classList.toggle("hint", i === state.hint);
      cell.classList.toggle("current", i === state.current);
      cell.setAttribute("aria-label",
        "Row " + (l + 1) + ", column " + (c + 1) + ", " +
        (d ? d + (state.start[i] ? ", clue" : "") : "empty") +
        (marks ? ", pencil marks " + digitsOf(marks).join(" ") : ""));
    }
    $("#stamp").hidden = !(state.view === "play" && isCorrect(state.player));
  }

  function digitsOf(mask) {
    const out = [];
    for (let n = 1; n <= 9; n++) if (mask & (1 << n)) out.push(n);
    return out;
  }

  function marksHtml(mask) {
    let h = '<span class="marks" aria-hidden="true">';
    for (let n = 1; n <= 9; n++) h += "<i>" + (mask & (1 << n) ? n : "") + "</i>";
    return h + "</span>";
  }

  function setNotesMode(on) {
    state.notesMode = on;
    const b = $("#notes");
    b.setAttribute("aria-pressed", String(on));
    b.textContent = "Pencil marks: " + (on ? "on" : "off");
    document.querySelector(".pad").classList.toggle("notes-on", on);
  }

  function say(text, tone) {
    statusEl.textContent = text;
    statusEl.className = "status" + (tone ? " " + tone : "");
  }

  function flash(i) {
    const cell = cells[i];
    cell.classList.remove("conflict");
    void cell.offsetWidth;                /* restart the animation */
    cell.classList.add("conflict");
  }

  function setControls() {
    const running = state.run !== null;
    document.querySelectorAll("[data-method], #hint, #clear, .pad button, .grid-choice input")
      .forEach((el) => { el.disabled = running; });
    $("#hint").disabled = running || state.view !== "play";
    $("#clear").disabled = running || state.view !== "play";
    document.querySelectorAll(".pad button").forEach((el) => { el.disabled = running || state.view !== "play"; });
    $("#back").hidden = state.view !== "solve" || running;
    $("#stop").hidden = !running;
    $("#lock").hidden = !running;
  }

  /* ---------- grid loading ---------- */

  function loadGrid(g) {
    state.grid = g;
    state.start = parseGrid(GRIDS[g].s);
    const saved = loadProgress(g);
    state.player = saved ? saved.v : state.start.slice();
    state.moves = saved ? saved.moves : 0;
    state.notes = saved && Array.isArray(saved.notes) && saved.notes.length === 81
      ? saved.notes : new Array(81).fill(0);
    /* never trust stored data over the clues */
    state.start.forEach((d, i) => { if (d) state.player[i] = d; });
    state.view = "play";
    state.hint = -1;
    state.current = -1;
    statsEl.hidden = true;
    document.querySelector('.grid-choice input[value="' + g + '"]').checked = true;
    saveProgress();
    setControls();
    render();
    say(saved && state.moves > 0
      ? "Grid " + GRIDS[g].letter + " loaded with your saved progress."
      : "Grid " + GRIDS[g].letter + " loaded. Pick a cell and type a digit.");
  }

  /* ---------- playing ---------- */

  function select(i) {
    if (i < 0 || i > 80) return;
    if (state.selected >= 0) cells[state.selected].tabIndex = -1;
    else cells[0].tabIndex = -1;
    state.selected = i;
    cells[i].tabIndex = 0;
    cells[i].focus();
    render();
  }

  function enter(d) {
    if (state.run || state.view !== "play") return;
    const i = state.selected;
    if (i < 0) { say("Pick a cell first."); return; }
    const pos = "Row " + (Math.floor(i / 9) + 1) + ", column " + (i % 9 + 1);

    if (state.start[i]) { say("That's a starting clue, so it can't be changed.", "bad"); flash(i); return; }

    if (d === 0) {
      if (state.player[i] === 0) {
        if (!state.notes[i]) return;
        state.notes[i] = 0;
        saveProgress();
        render();
        say(pos + ": pencil marks erased.");
        return;
      }
      state.player[i] = 0;
      state.moves++;
      state.hint = -1;
      saveProgress();
      render();
      say(pos + " erased.");
      return;
    }

    if (state.notesMode) {
      if (state.player[i] !== 0) { say("Pencil marks go in empty cells. Erase the digit first.", "bad"); return; }
      state.notes[i] ^= 1 << d;
      saveProgress();
      render();
      say(pos + ": pencil mark " + d + (state.notes[i] & (1 << d) ? " added." : " removed."));
      return;
    }

    const clash = conflictOf(state.player, i, d);
    if (clash) {
      flash(clash.at);
      say(d + " is already in this " + clash.where + ".", "bad");
      return;
    }

    state.player[i] = d;
    state.moves++;
    state.notes[i] = 0;
    for (let k = 0; k < 81; k++) {
      const kl = Math.floor(k / 9), kc = k % 9, il = Math.floor(i / 9), ic = i % 9;
      if (kl === il || kc === ic || (Math.floor(kl / 3) === Math.floor(il / 3) && Math.floor(kc / 3) === Math.floor(ic / 3)))
        state.notes[k] &= ~(1 << d);
    }
    if (state.hint === i) state.hint = -1;
    saveProgress();
    render();

    if (countEmpty(state.player) === 0) {
      if (isCorrect(state.player)) say("Solved in " + state.moves + " moves. Well done.", "good");
      else say("The grid is full but something is wrong.", "bad");
    } else {
      say(pos + ": " + d + ".");
    }
  }

  function hint() {
    for (let i = 0; i < 81; i++) {
      if (state.player[i] !== 0) continue;
      const d = uniqueCandidate(state.player, i);
      if (d) {
        state.hint = i;
        select(i);
        say("Row " + (Math.floor(i / 9) + 1) + ", column " + (i % 9 + 1) + ": only " + d + " fits here.");
        return;
      }
    }
    state.hint = -1;
    render();
    say("No cell has a single possible digit right now. You'll have to try one.");
  }

  function clearEntries() {
    if (state.moves > 0 && !window.confirm("Clear all your digits from grid " + GRIDS[state.grid].letter + "?")) return;
    state.player = state.start.slice();
    state.notes = new Array(81).fill(0);
    state.moves = 0;
    state.hint = -1;
    saveProgress();
    render();
    say("Your entries are cleared.");
  }

  /* ---------- solving ---------- */

  function speed() {
    return document.querySelector('input[name="speed"]:checked').value;
  }

  function showStats(method, stats, extra) {
    const rows = [];
    const add = (dt, dd) => rows.push("<dt>" + dt + "</dt><dd>" + dd + "</dd>");
    const n = (x) => x.toLocaleString("en-US");

    if (method === "logic") {
      add("Cells filled", n(stats.filled));
      add("Passes", n(stats.passes) + (stats.passes > 0 ? " (the last one only confirms the stop)" : ""));
      add("Cells still empty", n(countEmpty(state.solveV)));
    } else if (method === "backtrack") {
      add("Tries", n(stats.tries));
    } else {
      add("Left after logic", stats.leftAfterLogic === null ? "…" : n(stats.leftAfterLogic) + " cells");
      add("Backtracking tries", n(stats.tries));
    }
    if (extra) {
      add("Time", extra.ms < 1 ? "under 1 ms" : extra.ms.toFixed(1) + " ms");
      if (method === "hybrid") {
        const gain = extra.alone > 0 ? (100 * (extra.alone - stats.tries)) / extra.alone : 0;
        add("Backtracking alone", n(extra.alone) + " tries, so " + gain.toFixed(1) + "% fewer");
      }
    }
    statsEl.innerHTML = '<p class="title">' + METHODS[method].name + "</p>" + rows.join("");
    statsEl.hidden = false;
  }

  function finishSolve(method, stats) {
    const timed = runInstant(method, state.start);
    const extra = { ms: timed.stats.ms };
    if (method === "hybrid") extra.alone = runInstant("backtrack", state.start).stats.tries;
    state.run = null;
    state.current = -1;
    showStats(method, stats, extra);
    setControls();
    render();

    const solved = countEmpty(state.solveV) === 0;
    if (solved) say("Solved. Every row, column and box checks out.", "good");
    else say("Logic is stuck: no empty cell has only one possible digit. Try backtracking.", "bad");
    $("#back").focus();
  }

  function startSolve(method) {
    if (state.run) return;
    state.view = "solve";
    state.solveV = state.start.slice();
    state.hint = -1;
    const stats = newStats();
    const gen = METHODS[method].run(state.solveV, stats);
    state.run = { method, stats, gen, last: 0 };
    setControls();
    showStats(method, stats);
    say("Solving " + METHODS[method].name.toLowerCase() + "…");
    $("#stop").focus();
    requestAnimationFrame(step);
  }

  function step(now) {
    const run = state.run;
    if (!run) return;
    const sp = speed();
    let budget;
    if (sp === "instant") budget = Infinity;
    else if (sp === "fast") budget = 60;
    else {                                  /* slow: one move every 90 ms */
      if (now - run.last < 90) { requestAnimationFrame(step); return; }
      run.last = now;
      budget = 1;
    }

    let res;
    while (budget-- > 0) {
      res = run.gen.next();
      if (res.done) break;
      if (res.value.i !== undefined) state.current = res.value.i;
    }
    if (res && res.done) { finishSolve(run.method, run.stats); return; }
    showStats(run.method, run.stats);
    render();
    requestAnimationFrame(step);
  }

  function stopSolve() {
    if (!state.run) return;
    state.run = null;
    state.current = -1;
    setControls();
    render();
    say("Stopped. Pick a method to start again, or go back to your game.");
    $("#back").focus();
  }

  function backToGame() {
    state.view = "play";
    state.current = -1;
    statsEl.hidden = true;
    setControls();
    render();
    say("Back to your game.");
    select(state.selected >= 0 ? state.selected : 0);
  }

  /* ---------- events ---------- */

  board.addEventListener("click", (e) => {
    const cell = e.target.closest(".cell");
    if (!cell) return;
    if (state.view !== "play") {
      if (!state.run) say("Press “Back to my game” to keep playing.");
      return;
    }
    select(Number(cell.dataset.i));
  });

  board.addEventListener("keydown", (e) => {
    const i = state.selected >= 0 ? state.selected : 0;
    const moves = { ArrowUp: -9, ArrowDown: 9, ArrowLeft: -1, ArrowRight: 1 };
    if (moves[e.key] !== undefined) {
      e.preventDefault();
      const l = Math.floor(i / 9), c = i % 9;
      if (e.key === "ArrowLeft" && c === 0) return;
      if (e.key === "ArrowRight" && c === 8) return;
      if (e.key === "ArrowUp" && l === 0) return;
      if (e.key === "ArrowDown" && l === 8) return;
      if (state.view === "play") select(i + moves[e.key]);
      return;
    }
    if (e.key === "n" || e.key === "N") { e.preventDefault(); setNotesMode(!state.notesMode); return; }
    if (/^[0-9]$/.test(e.key)) { e.preventDefault(); if (state.selected < 0) select(i); enter(Number(e.key)); return; }
    if (e.key === "Backspace" || e.key === "Delete") { e.preventDefault(); enter(0); }
  });

  document.querySelector(".pad").addEventListener("click", (e) => {
    const b = e.target.closest("[data-digit]");
    if (!b) return;
    enter(Number(b.dataset.digit));
    if (state.selected >= 0) cells[state.selected].focus();
  });

  document.querySelectorAll("[data-method]").forEach((b) =>
    b.addEventListener("click", () => startSolve(b.dataset.method)));

  $("#notes").addEventListener("click", () => {
    setNotesMode(!state.notesMode);
    if (state.selected >= 0) cells[state.selected].focus();
  });

  /* Theme: follows the system until the reader picks one */
  const themeBtn = $("#theme");
  const isDark = () => {
    const t = document.documentElement.dataset.theme;
    return t ? t === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches;
  };
  const showTheme = () => themeBtn.setAttribute("aria-pressed", String(isDark()));
  themeBtn.addEventListener("click", () => {
    const next = isDark() ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem("sudoku-theme", next); } catch (e) { /* ignore */ }
    showTheme();
  });
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", showTheme);
  showTheme();

  $("#hint").addEventListener("click", hint);
  $("#clear").addEventListener("click", clearEntries);
  $("#back").addEventListener("click", backToGame);
  $("#stop").addEventListener("click", stopSolve);

  /* ---------- start ---------- */

  /* Keep the workspace a whole number of ruled lines tall, so the text
     below it still sits on the lines. */
  const workspace = $(".workspace");
  const snap = () => {
    workspace.style.minHeight = "";
    workspace.style.minHeight = Math.ceil(workspace.offsetHeight / 32) * 32 + "px";
  };
  if (window.ResizeObserver) {
    const ro = new ResizeObserver(snap);
    workspace.querySelectorAll(".board-col, .panel > *").forEach((el) => ro.observe(el));
  }
  window.addEventListener("resize", snap);

  buildBoard();
  buildGridChoice();
  let first = 0;
  try { first = Number(localStorage.getItem("sudoku-grid")) || 0; } catch (e) { /* ignore */ }
  loadGrid(first >= 0 && first < GRIDS.length ? first : 0);
})();
