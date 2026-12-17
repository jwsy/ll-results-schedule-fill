// filename: content.js
(function() {
  "use strict";

  // Gate: only run on profiles.php?<id> or profiles.php?<id>&1 where <id> is a non-zero integer
  const url = new URL(window.location.href);
  const pathname = url.pathname.toLowerCase();
  const isProfiles = pathname.endsWith("/profiles.php") || pathname === "/profiles.php";
  const q = url.search.startsWith("?") ? url.search.slice(1) : url.search;
  const idOnlyMatch = q.match(/^([1-9]\d*)$/);
  const idAndOneMatch = q.match(/^([1-9]\d*)&1$/);
  const allowed = isProfiles && (!!idOnlyMatch || !!idAndOneMatch);
  if (!allowed) return;

  function normalize(text) {
    if (!text) return "";
    return text.replace(/\u00A0/g, " ").trim().replace(/\s+/g, " ");
  }
  function toUpper(text) { return normalize(text).toUpperCase(); }
  function log(...args) { console.log("[LL Autofill]", ...args); }
  function warn(...args) { console.warn("[LL Autofill]", ...args); }
  function error(...args) { console.error("[LL Autofill]", ...args); }

  function findCurrentSeasonTable(doc) {
    const tables = [...doc.querySelectorAll("table.std, table.std.std_bord")];
    for (const tbl of tables) {
      const headerRow = tbl.querySelector("thead tr");
      if (!headerRow) continue;
      const headers = [...headerRow.querySelectorAll("td, th")].map(c => toUpper(c.textContent));
      const hasWLT = headers.includes("W") && headers.includes("L") && headers.includes("T");
      const hasPTS = headers.includes("PTS");
      const hasTMP = headers.includes("TMP");
      const hasTCA = headers.includes("TCA");
      const hasPCAA = headers.includes("PCAA");
      const hasRank = headers.includes("RANK");
      if (hasWLT && hasPTS && hasTMP && hasTCA && hasPCAA && hasRank) return tbl;
    }
    return null;
  }

  // Extract rundle link + player TCA/PCAA from the same row
  function getCurrentSeasonData(doc) {
    const seasonTable = findCurrentSeasonTable(doc);
    if (!seasonTable) return null;
    const headerCells = [...seasonTable.querySelectorAll("thead tr td, thead tr th")].map(c => normalize(c.textContent).toUpperCase());
    const bodyRow = seasonTable.querySelector("tbody tr");
    if (!bodyRow) return null;
    const cells = [...bodyRow.querySelectorAll("td")];
    const idx = {
      rundle: 0,
      tca: headerCells.indexOf("TCA"),
      pcaa: headerCells.indexOf("PCAA")
    };
    if (idx.tca < 0 || idx.pcaa < 0) return null;

    const rundleAnchor = cells[idx.rundle]?.querySelector("a[href*='standings.php']");
    const playerTCA = parseFloat(normalize(cells[idx.tca]?.textContent || ""));
    const playerPCAA = parseFloat(normalize(cells[idx.pcaa]?.textContent || ""));
    if (!rundleAnchor || Number.isNaN(playerTCA) || Number.isNaN(playerPCAA)) return null;

    return {
      rundleHref: rundleAnchor.href,
      playerTCA,
      playerPCAA
    };
  }

  function findResultsTable(doc) {
    const tables = [...doc.querySelectorAll("table.std, table")];
    for (const tbl of tables) {
      const headerRow = tbl.querySelector("thead tr");
      if (!headerRow) continue;
      const headers = [...headerRow.querySelectorAll("td, th")].map(c => toUpper(c.textContent));
      const ok = ["MATCH DAY", "OPPONENT", "RESULT", "RECORD", "RANK"]
        .every(h => headers.some(x => x.includes(h)));
      if (ok) {
        log("Results table found");
        return tbl;
      }
    }
    warn("Results table not found");
    return null;
  }

  function profileId(href) {
    const m = (href || "").match(/profiles\.php\?(\d+)/);
    return m ? m[1] : null;
  }

  // Helper: slice before first dot for truncation-aware comparison
  function sliceBeforeDot(s) {
    const idx = s.indexOf(".");
    return idx > -1 ? s.slice(0, idx) : s;
  }

  // Parse standings and return a map: displayName -> { tca, pcaa, w, l, t, record, rank }
  function parseStandings(htmlText) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(htmlText, "text/html");

    const upper = (s) => (s || "").replace(/\u00A0/g, " ").trim().replace(/\s+/g, " ").toUpperCase();
    const clean = (s) => (s || "").replace(/\u00A0/g, " ").trim().replace(/\s+/g, " ");

    const tables = [...doc.querySelectorAll("table")];
    let table = null;
    let col = null;

    for (const tbl of tables) {
      const headRow = tbl.querySelector("thead tr");
      if (!headRow) continue;
      const headerCells = [...headRow.querySelectorAll("td, th")];
      if (!headerCells.length) continue;

      const headers = headerCells.map(c => upper(c.textContent));
      const idx = {
        rank: headers.indexOf("RANK"),
        player: headers.indexOf("PLAYER"),
        w: headers.indexOf("W"),
        l: headers.indexOf("L"),
        t: headers.indexOf("T"),
        tca: headers.indexOf("TCA"),
        pcaa: headers.indexOf("PCAA"),
        mpd: headers.indexOf("MPD"),
        q: headers.indexOf("Q%")
      };
      const hasEssentials = idx.player >= 0 && idx.w >= 0 && idx.l >= 0 && idx.t >= 0 && idx.tca >= 0 && idx.pcaa >= 0;
      if (!hasEssentials) continue;

      table = tbl;
      col = {
        rank: idx.rank >= 0 ? idx.rank : 0,
        player: idx.player,
        w: idx.w,
        l: idx.l,
        t: idx.t,
        tca: idx.tca,
        pcaa: idx.pcaa,
        mpd: idx.mpd,
        q: idx.q
      };
      break;
    }

    if (!table || !col) {
      warn("Standings table not found: header scan failed");
      return null;
    }

    const map = new Map();
    const rows = [...table.querySelectorAll("tbody tr")];
    rows.forEach((tr, idx) => {
      const cells = [...tr.querySelectorAll("td")];
      if (!cells.length) return;
      const textAny = cells.some(c => clean(c.textContent).length > 0);
      if (!textAny) return;

      const rankText = clean(cells[col.rank]?.textContent ?? String(idx + 1));
      const playerCell = cells[col.player];
      const playerName = clean(playerCell?.textContent || "");
      if (!playerName) return;

      const wStr = clean(cells[col.w]?.textContent || "");
      const lStr = clean(cells[col.l]?.textContent || "");
      const tStr = clean(cells[col.t]?.textContent || "");
      const tcaStr = clean(cells[col.tca]?.textContent || "");
      const pcaaStr = clean(cells[col.pcaa]?.textContent || "");

      const w = parseInt(wStr, 10);
      const l = parseInt(lStr, 10);
      const t = parseInt(tStr, 10);
      const tca = parseFloat(tcaStr);
      const pcaa = parseFloat(pcaaStr);

      if ([w, l, t].some(n => Number.isNaN(n)) || Number.isNaN(tca) || Number.isNaN(pcaa)) return;

      const record = `${w}-${l}-${t}`;
      const mpd = col.mpd >= 0
        ? parseInt(clean(cells[col.mpd]?.textContent || "").replace(/[−–]/g, "-"), 10)
        : NaN;
      const q = col.q >= 0 ? parseFloat(clean(cells[col.q]?.textContent || "")) : NaN;
      const id = profileId(playerCell?.querySelector("a")?.getAttribute("href"));
      const payload = {
        id, name: playerName, flag: playerCell?.querySelector("img")?.getAttribute("src") || null, tca, pcaa, w, l, t, record,
        q: Number.isNaN(q) ? null : q,
        mpd: Number.isNaN(mpd) ? 0 : mpd,
        rank: rankText || String(idx + 1)
      };

      // Store canonical standings display name exactly (case/punctuation preserved)
      map.set(playerName, payload);
    });

    log("Parsed standings entries:", map.size);
    return map.size ? map : null;
  }

  function parseMatchDayNumber(mdText) {
    const m = toUpper(mdText).match(/(?:MATCH\s*DAY|MD)\s*(\d{1,2})/);
    if (!m) return null;
    const num = parseInt(m[1], 10);
    return Number.isFinite(num) ? num : null;
  }

  // Projected score background: dot matrix layered over the favorite's half
  // shading (left red if the opponent is favored, right green if the player is).
  function applyHalfShade(cell, leftRed, rightGreen) {
    cell.style.cssText += DOT_MATRIX;
    cell.style.textAlign = "center";
    if (!leftRed && !rightGreen) return;
    const leftColor = leftRed ? "rgba(255, 0, 0, 0.15)" : "transparent";
    const rightColor = rightGreen ? "rgba(0, 128, 0, 0.15)" : "transparent";
    cell.style.backgroundImage = `${DOT_IMAGE}, linear-gradient(to right, ${leftColor} 50%, ${rightColor} 50%)`;
    cell.style.backgroundSize = "4px 4px, 100% 100%";
    cell.style.backgroundRepeat = "repeat, no-repeat";
  }

  // Matches whose expected scores are within this many points count as ties.
  // Configurable from the projection box and kept in localStorage.
  const TIE_KEY = "llaf-tie-tolerance";
  const DEFAULT_TIE_TOLERANCE = 0.5;
  function readTieTolerance() {
    const v = parseFloat(localStorage.getItem(TIE_KEY));
    return Number.isFinite(v) && v >= 0 ? v : DEFAULT_TIE_TOLERANCE;
  }
  const TIE_TOLERANCE = readTieTolerance();
  const isTie = (edge) => Math.abs(edge) <= TIE_TOLERANCE;

  // Questions per match.
  const QUESTIONS = 6;

  // Expected correct answers per match. Uses question percentage (Q%) from the
  // expanded standings, which excludes forfeited matches; TCA / games played
  // would count a forfeit as a match with no correct answers.
  function correctPerMatch(p) {
    if (p.q != null) return QUESTIONS * p.q;
    const gp = p.w + p.l + p.t;
    return gp > 0 ? p.tca / gp : 0;
  }

  // Typical game-to-game spread of match points; replaced by the calibrated
  // value once the season projection has run.
  const DEFAULT_SD = 1.8;
  const MAX_MATCH_POINTS = 18;

  function normalCdf(z) {
    const x = Math.abs(z) / Math.SQRT2;
    const t = 1 / (1 + 0.3275911 * x);
    const poly = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
    const erf = 1 - poly * Math.exp(-x * x);
    return z < 0 ? (1 - erf) / 2 : (1 + erf) / 2;
  }

  // Exact outcome odds for the distribution samplePoints() draws from.
  function matchOdds(mu, oppMu, sd) {
    const pmf = (m) => Array.from({ length: MAX_MATCH_POINTS + 1 }, (_, k) =>
      (k === MAX_MATCH_POINTS ? 1 : normalCdf((k + 0.5 - m) / sd)) -
      (k === 0 ? 0 : normalCdf((k - 0.5 - m) / sd)));
    const a = pmf(mu), b = pmf(oppMu);
    let win = 0, tie = 0, below = 0;
    a.forEach((p, k) => { win += p * below; tie += p * b[k]; below += b[k]; });
    return { win, tie, loss: Math.max(0, 1 - win - tie) };
  }

  // Our own tooltip, since the delay on native `title` tooltips can't be changed.
  const TOOLTIP_DELAY_MS = 150;

  function setTip(el, text) {
    el.removeAttribute("title");
    el.dataset.llafTip = text;
  }

  function installTooltips(root) {
    const tip = document.createElement("div");
    tip.style.cssText =
      "position:fixed;display:none;z-index:10000;pointer-events:none;" +
      "padding:6px 8px;border-radius:4px;background:#222;color:#fff;" +
      "font:12px/1.4 sans-serif;text-align:left;white-space:pre-line;" +
      "max-width:340px;box-shadow:0 2px 6px rgba(0,0,0,0.25);";
    document.body.appendChild(tip);
    let timer = null, current = null;

    const hide = () => {
      clearTimeout(timer);
      current = null;
      tip.style.display = "none";
    };
    const show = (el) => {
      tip.textContent = el.dataset.llafTip;
      tip.style.left = tip.style.top = "0";
      tip.style.display = "block";
      const r = el.getBoundingClientRect();
      const w = tip.offsetWidth, h = tip.offsetHeight;
      const vw = document.documentElement.clientWidth, vh = document.documentElement.clientHeight;
      const left = Math.max(4, Math.min(r.left + r.width / 2 - w / 2, vw - w - 4));
      const top = r.bottom + 4 + h > vh && r.top - 4 - h >= 0 ? r.top - 4 - h : r.bottom + 4;
      tip.style.left = `${left}px`;
      tip.style.top = `${top}px`;
    };

    root.addEventListener("mouseover", (e) => {
      const el = e.target.closest("[data-llaf-tip]");
      if (el === current) return;
      hide();
      if (!el) return;
      current = el;
      timer = setTimeout(() => show(el), TOOLTIP_DELAY_MS);
    });
    root.addEventListener("mouseleave", hide);
    window.addEventListener("scroll", hide, true);
  }

  // LL's own colors and weights for the W, L and T result letters.
  const OUTCOME_STYLES = {
    W: { color: "rgb(0,100,0)", weight: "700" },
    L: { color: "rgb(153,0,0)", weight: "700" },
    T: { color: "rgb(25,25,112)", weight: "400" }
  };

  // Projected outcome and win % in the W/L column. L red fills from the left
  // for the chance of losing, W green fills from the right for the chance of
  // winning, and the gap between them is the chance of a tie.
  function renderOdds(cell, odds, edge, title) {
    const outcome = isTie(edge) ? "T" : edge > 0 ? "W" : "L";
    const loss = (100 * odds.loss).toFixed(1);
    const win = (100 * (1 - odds.win)).toFixed(1);
    cell.style.backgroundColor = "#f1f1f1";
    cell.style.backgroundImage = `${DOT_IMAGE}, linear-gradient(to right, ` +
      `rgba(153,0,0,0.38), rgba(153,0,0,0.10) ${loss}%, transparent ${loss}%, ` +
      `transparent ${win}%, rgba(0,100,0,0.10) ${win}%, rgba(0,100,0,0.38))`;
    cell.style.backgroundSize = "4px 4px, 100% 100%";
    cell.style.backgroundRepeat = "repeat, no-repeat";
    cell.style.textAlign = "center";
    cell.style.whiteSpace = "nowrap";
    cell.style.fontStyle = "italic";
    cell.style.color = OUTCOME_STYLES[outcome].color;
    cell.style.fontWeight = OUTCOME_STYLES[outcome].weight;
    cell.textContent = `${outcome} ${Math.round(100 * odds.win)}%`;
    setTip(cell, title);
  }

  function renderMatchup(cell, sd) {
    const d = cell.llafMatchup;
    const flag = (side) => {
      if (!side.flag) return document.createTextNode(side.name);
      const img = document.createElement("img");
      img.src = side.flag;
      img.alt = side.name;
      img.style.cssText = "height:14px;width:25px;vertical-align:middle;";
      return img;
    };
    const odds = matchOdds(d.player.mu, d.opp.mu, sd);
    const pct = (x) => `${Math.round(100 * x)}%`;
    cell.replaceChildren(
      flag(d.opp), ` ${d.opp.mu.toFixed(3)}⋅${d.player.mu.toFixed(3)} `, flag(d.player)
    );
    setTip(cell, [...d.details,
      `${d.player.name}: ${pct(odds.win)} win, ${pct(odds.tie)} tie, ${pct(odds.loss)} loss`].join("\n"));
    if (d.oddsCell) renderOdds(d.oddsCell, odds, d.player.mu - d.opp.mu, cell.dataset.llafTip);
  }

  const DOT_IMAGE = "radial-gradient(#d6d6d6 0.9px, transparent 1.2px)";
  const DOT_MATRIX =
    "background-color:#f1f1f1;" +
    `background-image:${DOT_IMAGE};` +
    "background-size:4px 4px;" +
    "font-style:italic;";

  // A future Rank cell shows the profile owner's rank after that match day if
  // every match in the rundle goes to its favorite, so it agrees with the
  // predicted record. The simulated odds of each rank are in the tooltip.
  function renderRank(cell, result) {
    const d = cell.llafRank;
    const opp = `${d.oppName} is currently ranked ${d.oppRank}`;
    cell.style.cssText += DOT_MATRIX;
    const rank = result?.expectedRank.get(d.md);
    if (!rank) {
      cell.textContent = "–";
      setTip(cell, `Expected rank needs everyone's schedules.\n${opp}`);
      return;
    }
    const counts = result.rankAfter.get(d.md);
    const likely = counts
      .map((c, i) => [c / SIMS, i + 1])
      .filter(([p]) => p >= 0.005)
      .sort((x, y) => y[0] - x[0])
      .slice(0, 5)
      .map(([p, r]) => `${ordinal(r)}: ${Math.round(100 * p)}%`);
    cell.textContent = String(rank);
    setTip(cell, [`Expected rank after MD${d.md}, if every favorite wins`, "Simulated odds:", ...likely, opp].join("\n"));
  }

  function fillResults(resultsTable, standingsMap, myId) {
    const me = [...standingsMap.values()].find(p => p.id === myId);
    if (!me) { warn("Profile owner not found in standings"); return; }
    const dataRows = [...resultsTable.querySelectorAll("tbody tr")];
    let filled = 0;
    // [W, L, T], starting from the last real record and advanced by each
    // predicted result. Null once a match can't be predicted.
    let running = [0, 0, 0];

    for (const tr of dataRows) {
      const cells = [...tr.querySelectorAll("td")];
      if (cells.length < 6) continue;

      const mdNum = parseMatchDayNumber(cells[0]?.textContent || "");
      if (mdNum === null || mdNum < 2 || mdNum > 25) continue;

      const actual = normalize(cells[4]?.textContent || "").match(/^(\d+)\D+(\d+)\D+(\d+)$/);
      if (actual) running = actual.slice(1).map(Number);

      const resultBlank = !normalize(cells[3]?.textContent || "");
      const recordBlank = !normalize(cells[4]?.textContent || "");
      const rankBlank = !normalize(cells[5]?.textContent || "");
      if (!(resultBlank || recordBlank || rankBlank)) continue;

      const opponentDisplay = normalize(cells[1]?.textContent || "");
      if (!opponentDisplay) continue;

      // Strict matching: exact, then truncation-aware prefix equality
      let data = standingsMap.get(opponentDisplay);
      if (!data) {
        const oppPrefix = sliceBeforeDot(opponentDisplay);
        for (const [key, val] of standingsMap.entries()) {
          const keyPrefix = sliceBeforeDot(key);
          if (keyPrefix.length > 0) {
            const oppHead = opponentDisplay.slice(0, keyPrefix.length);
            if (keyPrefix === oppHead) { data = val; break; }
            const keyHead = key.slice(0, oppPrefix.length);
            if (oppPrefix === keyHead) { data = val; break; }
          }
        }
      }

      if (!data) {
        warn("Opponent not found in standings:", opponentDisplay);
        running = null;
        continue;
      }

      // Expected points: correct answers per match (from Q%) times the points
      // the other side concedes per correct answer.
      const PEPAA = correctPerMatch(me) * data.pcaa;
      const OEPAA = correctPerMatch(data) * me.pcaa;

      const tooltip = [
        `Opponent: Q%=${data.q ?? "n/a"}, PCAA=${data.pcaa}`,
        `Player: Q%=${me.q ?? "n/a"}, PCAA=${me.pcaa}`,
        `Expected correct per match: ${correctPerMatch(data).toFixed(2)} vs ${correctPerMatch(me).toFixed(2)}`,
        `Tie if within ${TIE_TOLERANCE} pts`
      ].join("\n");

      // Fill cells
      if (resultBlank) {
        // Show "OEPAA / PEPAA" with three decimal places
        cells[3].llafMatchup = {
          oddsCell: normalize(cells[2].textContent) ? null : cells[2],
          opp: { mu: OEPAA, name: opponentDisplay, flag: cells[1].querySelector("img")?.getAttribute("src") || data.flag },
          player: { mu: PEPAA, name: me?.name || "Player", flag: me?.flag },
          details: [tooltip]
        };
        renderMatchup(cells[3], DEFAULT_SD);

        // Shade halves
        const rightGreen = !isTie(PEPAA - OEPAA) && PEPAA > OEPAA;
        const leftRed = !isTie(PEPAA - OEPAA) && OEPAA > PEPAA;
        applyHalfShade(cells[3], leftRed, rightGreen);
      }

      if (recordBlank) {
        if (running) {
          const edge = PEPAA - OEPAA;
          running[isTie(edge) ? 2 : edge > 0 ? 0 : 1]++;
        }
        cells[4].textContent = running ? running.join("-") : "–";
        cells[4].style.cssText += DOT_MATRIX;
        setTip(cells[4], `Expected record after MD${mdNum}\n${opponentDisplay} is currently ${data.record}`);
      }
      if (rankBlank) {
        cells[5].llafRank = { md: mdNum, oppName: opponentDisplay, oppRank: data.rank };
        renderRank(cells[5]);
      }

      // Dot the whole row, with the match day in italics like the projected cells.
      if (resultBlank) {
        for (const c of [cells[0], cells[1]]) {
          c.style.backgroundColor = "#f1f1f1";
          c.style.backgroundImage = DOT_IMAGE;
          c.style.backgroundSize = "4px 4px";
        }
        cells[0].style.fontStyle = "italic";
      }

      filled++;
    }

    log("Rows filled:", filled);
  }

  // ---------------------------------------------------------------------------
  // Season projection: fetch every rundle player's schedule, then Monte Carlo
  // the remaining matches to estimate final record and final standing.
  // ---------------------------------------------------------------------------

  const SCORE_RE = /^(\d+)\((\d+|F)\)-(\d+)\((\d+|F)\)$/i;
  const SIMS = 4000;

  // Parse one player's profile HTML into [{ md, oppId, played, pf, pa }]
  function parseSchedule(htmlText) {
    const doc = new DOMParser().parseFromString(htmlText, "text/html");
    const table = findResultsTable(doc);
    if (!table) return null;
    const out = [];
    for (const tr of table.querySelectorAll("tbody tr")) {
      const cells = [...tr.querySelectorAll("td")];
      if (cells.length < 6) continue;
      const md = parseMatchDayNumber(cells[0].textContent || "");
      const oppId = profileId(cells[1].querySelector("a")?.getAttribute("href"));
      if (md === null || !oppId) continue;
      const scoreText = normalize(cells[3].textContent || "");
      const m = scoreText.match(SCORE_RE);
      out.push({
        md,
        oppId,
        played: scoreText.length > 0,
        pf: m ? parseInt(m[1], 10) : null,
        pa: m ? parseInt(m[3], 10) : null
      });
    }
    return out;
  }

  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const FETCH_GAP_MS = 300;
  const RETRY_DELAYS_MS = [2000, 5000, 10000];

  // LL answers bursts of profile requests with 403, so back off and retry.
  async function fetchSchedule(id) {
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(`${location.origin}/profiles.php?${id}`, { credentials: "include" });
      if (res.ok) return parseSchedule(await res.text());
      if (![403, 429, 503].includes(res.status) || attempt >= RETRY_DELAYS_MS.length) {
        throw new Error(`HTTP ${res.status}`);
      }
      await sleep(RETRY_DELAYS_MS[attempt]);
    }
  }

  async function fetchAll(ids, onProgress) {
    const results = new Map();
    for (const [i, id] of ids.entries()) {
      if (i > 0) await sleep(FETCH_GAP_MS);
      try {
        results.set(id, await fetchSchedule(id));
      } catch (e) {
        warn("Schedule fetch failed for", id, e);
        results.set(id, null);
      }
      onProgress(i + 1, ids.length);
    }
    return results;
  }

  // Expected match points for player a against b.
  function expectedPoints(a, b) {
    return correctPerMatch(a) * b.pcaa;
  }

  function randn() {
    let u = 0;
    while (u === 0) u = Math.random();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * Math.random());
  }

  function samplePoints(mu, sd) {
    const p = Math.round(mu + sd * randn());
    return p < 0 ? 0 : p > MAX_MATCH_POINTS ? MAX_MATCH_POINTS : p;
  }

  function project(standingsMap, schedules, myId) {
    const players = [...standingsMap.values()].filter(p => p.id);
    const byId = new Map(players.map((p, i) => [p.id, { ...p, i }]));

    const future = new Map();  // dedupe: each match appears on both players' pages
    const played = new Map();
    for (const [id, sched] of schedules) {
      if (!sched || !byId.has(id)) continue;
      for (const g of sched) {
        if (!byId.has(g.oppId)) continue;
        const key = `${g.md}:${[id, g.oppId].sort().join("-")}`;
        if (!g.played) {
          if (!future.has(key)) future.set(key, { a: byId.get(id), b: byId.get(g.oppId), md: g.md });
        } else if (g.pf !== null && !played.has(key)) {
          played.set(key, { a: byId.get(id), b: byId.get(g.oppId), pf: g.pf, pa: g.pa });
        }
      }
    }

    // Calibrate noise: spread of actual points around the model's expectation.
    let ss = 0, n = 0;
    for (const g of played.values()) {
      const ra = g.pf - expectedPoints(g.a, g.b);
      const rb = g.pa - expectedPoints(g.b, g.a);
      ss += ra * ra + rb * rb;
      n += 2;
    }
    const sd = n >= 20 ? Math.max(1.5, Math.sqrt(ss / n)) : 2.8;

    const matches = [...future.values()].sort((x, y) => x.md - y.md).map(g => ({
      md: g.md, ai: g.a.i, bi: g.b.i,
      muA: expectedPoints(g.a, g.b),
      muB: expectedPoints(g.b, g.a)
    }));

    const N = players.length;
    const expectedRank = new Map();
    {
      const pts = players.map(p => 2 * p.w + p.t), mpd = players.map(p => p.mpd);
      const me = byId.get(myId)?.i ?? -1;
      for (const [k, m] of matches.entries()) {
        const a = players[m.ai], b = players[m.bi];
        // Same favorite test as the Record column.
        const edge = m.muA - m.muB;
        if (isTie(edge)) { pts[m.ai]++; pts[m.bi]++; }
        else {
          const [win, lose] = edge > 0 ? [m.ai, m.bi] : [m.bi, m.ai];
          const margin = Math.max(1, Math.round(Math.abs(m.muA - m.muB)));
          pts[win] += 2; mpd[win] += margin; mpd[lose] -= margin;
        }
        if (me >= 0 && matches[k + 1]?.md !== m.md) {
          let above = 0;
          for (let j = 0; j < N; j++) {
            if (pts[j] > pts[me] || (pts[j] === pts[me] && mpd[j] > mpd[me])) above++;
          }
          expectedRank.set(m.md, above + 1);
        }
      }
    }
    const me = byId.get(myId)?.i ?? -1;
    const rankAfter = new Map(matches.map(m => [m.md, new Array(N).fill(0)]));
    const basePts = players.map(p => 2 * p.w + p.t);
    const baseMpd = players.map(p => p.mpd);
    const rankCounts = Array.from({ length: N }, () => new Array(N).fill(0));
    const sumW = new Array(N).fill(0), sumL = new Array(N).fill(0), sumT = new Array(N).fill(0);

    for (let s = 0; s < SIMS; s++) {
      const pts = basePts.slice(), mpd = baseMpd.slice();
      const w = new Array(N).fill(0), l = new Array(N).fill(0), t = new Array(N).fill(0);
      for (const [k, m] of matches.entries()) {
        const pa = samplePoints(m.muA, sd), pb = samplePoints(m.muB, sd);
        mpd[m.ai] += pa - pb; mpd[m.bi] += pb - pa;
        if (pa > pb) { pts[m.ai] += 2; w[m.ai]++; l[m.bi]++; }
        else if (pb > pa) { pts[m.bi] += 2; w[m.bi]++; l[m.ai]++; }
        else { pts[m.ai]++; pts[m.bi]++; t[m.ai]++; t[m.bi]++; }
        if (me >= 0 && matches[k + 1]?.md !== m.md) {
          // Last match of this day: record where the profile owner stands.
          let above = 0;
          for (let j = 0; j < N; j++) {
            if (pts[j] > pts[me] || (pts[j] === pts[me] && mpd[j] > mpd[me])) above++;
          }
          rankAfter.get(m.md)[above]++;
        }
      }
      const order = players.map((_, i) => i).sort((x, y) =>
        (pts[y] - pts[x]) || (mpd[y] - mpd[x]) || (Math.random() - 0.5));
      order.forEach((pi, pos) => rankCounts[pi][pos]++);
      for (let i = 0; i < N; i++) { sumW[i] += w[i]; sumL[i] += l[i]; sumT[i] += t[i]; }
    }

    const quantile = (counts, q) => {
      let acc = 0;
      for (let i = 0; i < counts.length; i++) { acc += counts[i]; if (acc / SIMS >= q) return i + 1; }
      return counts.length;
    };

    const rows = players.map((p, i) => {
      const counts = rankCounts[i];
      const meanRank = counts.reduce((a, c, k) => a + c * (k + 1), 0) / SIMS;
      return {
        id: p.id, name: p.name, counts, meanRank,
        median: quantile(counts, 0.5), lo: quantile(counts, 0.1), hi: quantile(counts, 0.9),
        w: p.w + sumW[i] / SIMS, l: p.l + sumL[i] / SIMS, t: p.t + sumT[i] / SIMS
      };
    }).sort((a, b) => a.meanRank - b.meanRank);

    return { rows, rankAfter, expectedRank, sd, remaining: matches.length, calibrationN: n };
  }

  const ordinal = (n) => {
    const v = n % 100;
    return n + (["th", "st", "nd", "rd"][(v - 20) % 10] || ["th", "st", "nd", "rd"][v] || "th");
  };
  const f1 = (x) => x.toFixed(1);

  function renderProjection(box, result, myId) {
    const me = result.rows.find(r => r.id === myId);
    if (!me) { box.textContent = "Could not find this player in the rundle standings."; return; }
    const max = Math.max(...me.counts);
    const bars = me.counts.map((c, i) =>
      `<div title="${ordinal(i + 1)}: ${(100 * c / SIMS).toFixed(1)}%" style="flex:1;display:flex;flex-direction:column;justify-content:flex-end;align-items:stretch;height:48px">` +
      `<div style="height:${Math.round(44 * c / max)}px;background:${i + 1 >= me.lo && i + 1 <= me.hi ? "#4a7" : "#bcd"}"></div>` +
      `<div style="font-size:9px;text-align:center;color:#666">${i + 1}</div></div>`).join("");
    const table = result.rows.map(r =>
      `<tr${r.id === myId ? ' style="font-weight:bold;background:#ffc"' : ""}>` +
      `<td>${f1(r.meanRank)}</td><td style="text-align:left">${r.name}</td>` +
      `<td>${f1(r.w)}-${f1(r.l)}-${f1(r.t)}</td><td>${ordinal(r.lo)}–${ordinal(r.hi)}</td></tr>`).join("");
    box.innerHTML =
      `<div style="font-size:14px"><b>Projected final record:</b> ${f1(me.w)}-${f1(me.l)}-${f1(me.t)} (W-L-T)</div>` +
      `<div style="font-size:14px"><b>Projected final standing:</b> ${ordinal(me.median)} (80% range ${ordinal(me.lo)}–${ordinal(me.hi)}, average ${f1(me.meanRank)})</div>` +
      `<div style="display:flex;gap:1px;margin:8px 0;max-width:520px">${bars}</div>` +
      `<details><summary style="cursor:pointer">Projected rundle (${result.rows.length} players)</summary>` +
      `<table class="std" style="margin-top:6px"><thead><tr><td>Avg rank</td><td>Player</td><td>Final W-L-T</td><td>80% range</td></tr></thead><tbody>${table}</tbody></table></details>` +
      `<div style="font-size:11px;color:#666;margin-top:6px">${result.remaining} remaining matches simulated ${SIMS.toLocaleString()}× ` +
      `(score spread ±${result.sd.toFixed(1)} pts calibrated on ${result.calibrationN / 2} played matches). ` +
      `A projection from current stats, not a prediction of any individual result.</div>`;
  }

  // Schedules only change when a match day is scored, so cache them until the
  // standings move. Keeps auto-loading from hammering LL.
  const CACHE_KEY = "llaf-schedules";

  function cacheStamp(standingsMap) {
    return [...standingsMap.values()]
      .map(p => `${p.id}:${p.w}-${p.l}-${p.t}`).sort().join("|");
  }

  function readCache(stamp) {
    try {
      const c = JSON.parse(localStorage.getItem(CACHE_KEY));
      return c?.stamp === stamp ? new Map(c.schedules) : null;
    } catch { return null; }
  }

  function writeCache(stamp, schedules) {
    if ([...schedules.values()].some(v => !v)) return; // don't keep partial loads
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify({ stamp, schedules: [...schedules] }));
    } catch (e) { warn("Could not cache schedules:", e); }
  }

  function addProjectionUI(resultsTable, standingsMap, myId) {
    if (!myId || document.getElementById("llaf-projection")) return;
    const wrap = document.createElement("div");
    wrap.id = "llaf-projection";
    wrap.style.cssText = "margin:8px 0;padding:8px;border:1px solid #ccc;border-radius:4px;";
    const btn = document.createElement("button");
    btn.textContent = "Project final record & standing";
    btn.title = "Fetches every player's profile in this rundle (~25 requests) and simulates the rest of the season";
    const out = document.createElement("div");
    out.style.marginTop = "6px";
    wrap.append(btn);
    // Only shown if the LL Best Ball extension is installed; it handles the click.
    if (document.documentElement.dataset.llBestBall) {
      const bestBall = document.createElement("a");
      bestBall.href = "#";
      bestBall.textContent = "⛳ Best Ball";
      bestBall.dataset.llBestBallOpen = "";
      bestBall.style.marginLeft = "12px";
      wrap.append(bestBall);
    }
    const tol = document.createElement("label");
    tol.style.cssText = "margin-left:12px;font-size:12px";
    tol.title = "Matches whose expected scores are this close count as ties in the projected record and rank. Reloads the page.";
    tol.append("Tie tolerance (pts) ");
    const tolInput = document.createElement("input");
    tolInput.type = "number";
    tolInput.min = "0";
    tolInput.step = "0.1";
    tolInput.value = String(TIE_TOLERANCE);
    tolInput.style.width = "4em";
    tolInput.addEventListener("change", () => {
      const v = parseFloat(tolInput.value);
      if (!Number.isFinite(v) || v < 0) { tolInput.value = String(TIE_TOLERANCE); return; }
      localStorage.setItem(TIE_KEY, String(v));
      location.reload();
    });
    tol.append(tolInput);
    wrap.append(tol);
    wrap.append(out);
    resultsTable.parentNode.insertBefore(wrap, resultsTable);

    btn.addEventListener("click", async () => {
      btn.disabled = true;
      try {
        const ids = [...standingsMap.values()].map(p => p.id).filter(Boolean);
        const stamp = cacheStamp(standingsMap);
        let schedules = readCache(stamp);
        if (!schedules) {
          schedules = await fetchAll(ids, (d, t) => { out.textContent = `Fetching schedules… ${d}/${t}`; });
          writeCache(stamp, schedules);
        }
        out.textContent = "Simulating…";
        await new Promise(r => setTimeout(r)); // let the message paint
        const result = project(standingsMap, schedules, myId);
        renderProjection(out, result, myId);
        for (const cell of resultsTable.querySelectorAll("td")) {
          if (cell.llafMatchup) renderMatchup(cell, result.sd);
          if (cell.llafRank) renderRank(cell, result);
        }
        const missing = [...standingsMap.values()].filter(p => p.id && !schedules.get(p.id));
        if (missing.length) {
          const note = document.createElement("div");
          note.style.cssText = "margin-top:6px;color:#a00";
          note.textContent = `Couldn't load ${missing.length} schedule(s): ${missing.map(p => p.name).join(", ")}. The projection may be missing matches; try re-running in a minute.`;
          out.prepend(note);
        }
      } catch (e) {
        error("Projection failed:", e);
        out.textContent = "Projection failed — see console.";
      } finally {
        btn.disabled = false;
        btn.textContent = "Re-run projection";
      }
    });

    // Expected ranks need the projection, so run it if anything is upcoming.
    if ([...resultsTable.querySelectorAll("td")].some(c => c.llafRank)) btn.click();
  }

  async function run() {
    try {
      const doc = document;
      const resultsTable = findResultsTable(doc);
      const seasonData = getCurrentSeasonData(doc);

      if (!resultsTable) { warn("Results table not found"); return; }
      if (!seasonData?.rundleHref) { warn("Rundle link not found"); return; }

      // Expanded standings carry Q% (and exclude forfeits), unlike the plain page.
      const rundleHref = seasonData.rundleHref.replace("standings.php", "standings_ex.php");

      const res = await fetch(rundleHref, { credentials: "include" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const htmlText = await res.text();
      console.log("[LL Autofill] Standings HTML size:", htmlText.length);

      const standingsMap = parseStandings(htmlText);
      if (!standingsMap) return;

      fillResults(resultsTable, standingsMap, (q.match(/^(\d+)/) || [])[1]);
      installTooltips(resultsTable);
      addProjectionUI(resultsTable, standingsMap, (q.match(/^(\d+)/) || [])[1]);
    } catch (e) {
      error("Failed:", e);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", run);
  } else {
    run();
  }
})();
