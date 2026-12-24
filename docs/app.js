"use strict";
// 종목·투자포인트(data/portfolio.json)와 워드 양식(data/hana_template.docx)은 저장소에 있어 어디서나 자동으로 뜬다.
// 사이트에서 바꾼 내용은 GitHub 토큰이 있으면 저장소에도 저장하고, 없으면 이 브라우저에만 남는다.
const REPO = "smg1127/daily_portfolio";
// KRX 휴장일. 해마다 추가해야 한다.
const HOLIDAYS = new Set(("2026-12-25 2026-12-31 2027-01-01 2027-02-08 2027-02-09 2027-03-01 2027-05-03 2027-05-05 2027-05-13 " +
  "2027-07-19 2027-08-16 2027-09-14 2027-09-15 2027-09-16 2027-10-04 2027-10-11 2027-12-27 2027-12-31").split(" "));
// 미국 휴장일 (NYSE)
const US_HOLIDAYS = new Set(("2026-12-25 2027-01-01 2027-01-18 2027-02-15 2027-03-26 2027-05-31 2027-06-18 " +
  "2027-07-05 2027-09-06 2027-11-25 2027-12-24").split(" "));
// D 직전의 미국 거래일 = D 작성분에 들어가야 하는 날짜
function usDayBefore(D) {
  const d = new Date(D + "T00:00:00Z");
  do d.setUTCDate(d.getUTCDate() - 1);
  while (d.getUTCDay() % 6 === 0 || US_HOLIDAYS.has(d.toISOString().slice(0, 10)));
  return d.toISOString().slice(0, 10);
}
const MK = {kr: "국내 ETF", us: "Global ETF"};
const $ = s => document.querySelector(s);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { alert("브라우저 저장에 실패했습니다. 브라우저의 저장 공간 설정을 확인해 주세요."); } }
};
let pf = store.get("dp.pf", {active: [], history: []});
let data = {kr: null, us: null};
let tab = "now";
const PF_PATH = "docs/data/portfolio.json";
let saving = Promise.resolve();
const gh = (path, opt = {}) => fetch(`https://api.github.com/repos/${REPO}/${path}`, {...opt, cache: "no-store",
  headers: {Authorization: `Bearer ${store.get("dp.token", "")}`, Accept: "application/vnd.github+json", ...opt.headers}});
const b64 = text => btoa(String.fromCharCode(...new TextEncoder().encode(text)));

function save() {
  pf.updated = Date.now();
  pf.dirty = true;            // 저장소에 아직 안 올라간 변경
  store.set("dp.pf", pf);
  push();
}
// 변경 전에 토큰이 있는지 확인하고, 없으면 입력창을 연다
function canEdit() {
  if (store.get("dp.token", "")) return true;
  alert("종목을 바꾸려면 GitHub 토큰이 필요합니다. 설정 창에 입력한 뒤 다시 눌러 주세요.");
  $("#settings").click();
  return false;
}
function push() {
  if (!store.get("dp.token", "")) return;
  saving = saving.then(async () => {
    if (!pf.dirty) return;
    const sent = pf.updated;
    const cur = await gh(`contents/${PF_PATH}`);
    if (!cur.ok && cur.status !== 404) throw new Error(cur.status);
    const body = {message: "portfolio: update", branch: "main",
      content: b64(JSON.stringify({active: pf.active, history: pf.history, updated: sent}, null, 1))};
    if (cur.ok) {
      const file = await cur.json();
      const theirs = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(file.content.replace(/\s/g, "")), c => c.charCodeAt(0))));
      if ((theirs.updated || 0) > (pf.base || 0)) {          // 내가 본 뒤에 다른 사람이 저장함
        pf = {...theirs, base: theirs.updated}; store.set("dp.pf", pf); render();
        return alert("다른 PC에서 먼저 바꾼 내용이 있어 최신 목록을 불러왔습니다.\n방금 하신 변경은 저장되지 않았으니 다시 해 주세요.");
      }
      body.sha = file.sha;
    }
    const r = await gh(`contents/${PF_PATH}`, {method: "PUT", body: JSON.stringify(body)});
    if (!r.ok) throw new Error(r.status);
    pf.base = sent;
    if (pf.updated === sent) pf.dirty = false;
    store.set("dp.pf", pf);
  }).catch(e => alert(`저장소 저장에 실패했습니다 (${e.message}). 변경은 이 브라우저에 남아 있습니다.\n토큰의 Contents 쓰기 권한을 확인해 주세요.`));
}
// 저장소 목록이 더 새것이면 가져온다. 아직 안 올린 내 변경이 있으면 지우지 않는다.
async function syncPortfolio() {
  await saving;
  let remote = null;
  try {
    if (store.get("dp.token", "")) {
      const r = await gh(`contents/${PF_PATH}`, {headers: {Accept: "application/vnd.github.raw+json"}});
      if (r.ok) remote = await r.json();
    }
    if (!remote) {
      const r = await fetch(`data/portfolio.json?t=${Date.now()}`, {cache: "no-store"});
      if (r.ok) remote = await r.json();
    }
  } catch { return; }
  if (!remote) return;
  if (!pf.dirty && (remote.updated || 0) >= (pf.updated || 0)) { pf = {...remote, base: remote.updated}; store.set("dp.pf", pf); }
  else if (pf.dirty) push();
}

const krDay = () => data.kr.dates.at(-1);                 // 국내 최신 거래일
const today = () => new Date().toLocaleDateString("sv", {timeZone: "Asia/Seoul"});   // 돌리는 날(한국시간)
function nextBizDay(iso) {                                 // 주말·국내 휴장일을 건너뛴 다음 날
  const d = new Date(iso + "T00:00:00Z");
  do d.setUTCDate(d.getUTCDate() + 1);
  while (d.getUTCDay() % 6 === 0 || HOLIDAYS.has(d.toISOString().slice(0, 10)));
  return d.toISOString().slice(0, 10);
}
// 파일 이름 = 돌리는 날(한국시간)의 다음 영업일
const fileName = () => "ETF_Portfolio_" + nextBizDay(today()).slice(5).replace("-", "");

// 작성일/편입일 D 에 대응하는 종가: 국내 = D 당일, 미국 = D 전 마지막 거래일
function closeFor(m, ticker, D) {
  const src = data[m]; if (!src) return null;
  const e = src.etf[ticker]; if (!e) return null;
  const i = src.dates.indexOf(m === "kr" ? D : usDayBefore(D));   // 그 날짜가 없으면 옛 값으로 대신하지 않는다
  return i < 0 || e.c[i] == null ? null : {date: src.dates[i], price: e.c[i]};
}
// 편입일의 종가가 확정되면 기준가를 고정한다 (장중 값은 고정하지 않음)
function fixBases() {
  if (!data.kr) return;
  let changed = false;
  for (const it of [...pf.active, ...pf.history]) {
    const fill = (date, key) => {
      if (it[key] != null || !date || date > krDay() || (it.market === "kr" && data.kr.intraday && date === krDay())) return;
      const c = closeFor(it.market, it.ticker, date);
      if (c) { it[key] = c.price; it[key + "Date"] = c.date; changed = true; }
    };
    fill(it.date, "base");
    if (it.out) fill(it.out, "exit");
  }
  if (changed) save();
}

const fmt = (m, v) => v == null ? "-" : m === "kr" ? Math.round(v).toLocaleString("en-US") : v.toFixed(2);
const dot = d => d.replaceAll("-", ".");
function pct(base, last) {
  if (base == null || last == null) return "-";
  const r = (last / base - 1) * 100;
  return (Math.abs(r) < 0.05 ? 0 : r).toFixed(1) + "%";
}
// 표 한 줄에 들어갈 값 (화면과 워드가 같이 사용)
function rowOf(it) {
  // 국내 = 최신 거래일 종가, 미국 = 오늘 전 마지막 미국 거래일 종가
  const prev = closeFor(it.market, it.ticker, it.market === "kr" ? krDay() : today());
  // 편입일 종가가 아직 없으면(당일 장중 편입 등) 현재 값을 임시 기준가로 보여 준다
  const pending = it.base == null;
  const base = pending ? closeFor(it.market, it.ticker, it.date > krDay() ? krDay() : it.date)?.price ?? null : it.base;
  // 기준가 날짜와 전일종가 날짜가 같으면 신규편입
  const baseDay = it.baseDate || (it.market === "kr" ? it.date : usDayBefore(it.date));
  const isNew = !!prev && baseDay >= prev.date;
  const e = data[it.market]?.etf[it.ticker];
  let warn = "";
  if (!prev) warn = !e ? "시세 없음: 티커를 확인하세요"
    : `${dot(it.market === "kr" ? krDay() : usDayBefore(today()))} 종가가 아직 없습니다`;
  else if (it.baseDate) {
    const i = data[it.market].dates.indexOf(it.baseDate);
    const now = i >= 0 ? e.c[i] : null;
    if (now && Math.abs(now / it.base - 1) > 0.2) warn = "분할·병합 가능성: 기준가 확인";
  }
  let name = it.name?.trim();
  if (!name) name = it.market === "kr" ? (e?.n ?? it.ticker).replace(/ /, "\n") : it.ticker;
  if (!name.includes(it.ticker)) name += `\n(${it.ticker})`;
  return {name, date: dot(it.date), base: fmt(it.market, base), prev: fmt(it.market, prev?.price),
          ret: isNew ? "신규편입" : pct(base, prev?.price), points: (it.point || "").split("\n").map(s => s.replace(/^\s*[•·\-]\s*/, "").trim()).filter(Boolean), warn};
}

function render() {
  const view = $("#view"); view.replaceChildren();
  if (!data.kr) { view.textContent = "시세 데이터가 아직 없습니다. GitHub의 Actions 탭에서 Update prices를 all로 한 번 실행해 주세요."; return; }
  const usDay = usDayBefore(today());
  const usLast = data.us?.dates.includes(usDay) ? usDay : `${usDay} (누락)`;
  $("#status").textContent = `파일명 ${fileName()} · 국내 ${krDay()} ${data.kr.intraday ? "장중 현재가" : "종가"} · 미국 ${usLast} 종가 · 수집 ${data.kr.generated_at.slice(5, 16).replace("T", " ")}`;
  if (tab === "hist") return renderHist(view);
  const cols = el("div", {className: "cols"});
  for (const m of ["kr", "us"]) {
    const t = el("table");
    t.append(el("tr", {}, ...["종목", "편입일", "기준가", "전일종가", "수익률", "투자 포인트", ""].map(h => el("th", {textContent: h}))));
    for (const it of pf.active.filter(x => x.market === m)) {
      const r = rowOf(it);
      const pt = el("div", {className: "clamp", textContent: r.points.map(p => "• " + p).join("\n"), title: "눌러서 펼치기"});
      pt.onclick = () => pt.classList.toggle("clamp");
      const cls = r.ret === "신규편입" ? "new" : r.ret.startsWith("-") ? (r.ret === "-" ? "" : "down") : "up";
      t.append(el("tr", {pfItem: it},
        el("td", {className: "name"}, r.name, ...(r.warn ? [el("div", {className: "warn", textContent: r.warn})] : [])),
        el("td", {className: "num", textContent: r.date}), el("td", {className: "num", textContent: r.base}),
        el("td", {className: "num", textContent: r.prev}), el("td", {className: "num " + cls, textContent: r.ret}),
        el("td", {className: "pt"}, pt),
        el("td", {className: "tools"},
                     el("div", {className: "grip", textContent: "☰", title: "끌어서 순서 바꾸기", onpointerdown: e => drag(e, it.market)}),
                     el("button", {className: "small", textContent: "수정", onclick: () => openEdit(m, it)}),
                     el("button", {className: "small", textContent: "편출", onclick: () => remove(it)}))));
    }
    cols.append(el("section", {}, el("h2", {}, MK[m], el("button", {textContent: "+ 종목 편입", onclick: () => openEdit(m)})), t));
  }
  view.append(cols);
}

function renderHist(view) {
  const events = [...pf.active, ...pf.history].flatMap(it =>
    [{d: it.date, type: "편입", it}, ...(it.out ? [{d: it.out, type: "편출", it}] : [])]).sort((a, b) => b.d.localeCompare(a.d));
  const table = (heads, rows) => el("table", {}, el("tr", {}, ...heads.map(h => el("th", {textContent: h}))), ...rows);
  view.append(el("section", {}, el("h2", {textContent: "편출 종목 (투자 포인트 보관)"}),
    table(["시장", "종목", "편입일", "편출일", "기준가", "편출가", "수익률", "투자 포인트", ""], pf.history.map(it => {
      const name = rowOf(it).name;
      return el("tr", {}, ...[MK[it.market]].map(x => el("td", {textContent: x})), el("td", {className: "name", textContent: name}),
        ...[dot(it.date), dot(it.out), fmt(it.market, it.base), fmt(it.market, it.exit), pct(it.base, it.exit)].map(x => el("td", {className: "num", textContent: x})),
        el("td", {className: "pt", textContent: it.point}),
        el("td", {className: "tools"}, el("button", {className: "small", textContent: "재편입", onclick: () => openEdit(it.market, null, it)}),
                     el("button", {className: "small", textContent: "삭제", onclick: () => purge(it)})));
    }))),
    el("br"), el("section", {}, el("h2", {textContent: "변경 기록"}), table(["날짜", "구분", "시장", "종목"],
      events.map(e => el("tr", {}, ...[dot(e.d), e.type, MK[e.it.market], e.it.ticker].map(x => el("td", {textContent: x})))))));
}

// 티커나 종목명 일부를 넣으면 후보를 보여준다
function suggest(market) {
  const q = $("#fTicker").value.trim().toUpperCase().replace(/\s/g, ""), box = $("#sug"), info = $("#info");
  box.replaceChildren(); info.textContent = "";
  const all = data[market]?.etf;
  if (!q || !all) return;
  if (all[q]) info.textContent = "✓ " + all[q].n;
  else {
    const other = market === "kr" ? "us" : "kr";
    if (data[other]?.etf[q]) info.textContent = `이 종목은 ${MK[other]}입니다. 창을 닫고 그쪽의 '+ 종목 편입'을 눌러 주세요.`;
  }
  const rank = ([t, v]) => t === q ? 0 : t.startsWith(q) ? 1 : v.n.toUpperCase().replace(/\s/g, "").includes(q) ? 2 : 3;
  const hits = Object.entries(all).map(x => [rank(x), x]).filter(x => x[0] < 3).sort((a, b) => a[0] - b[0] || a[1][0].localeCompare(b[1][0])).slice(0, 8);
  if (hits.length === 1 && hits[0][1][0] === q) return;
  for (const [, [t, v]] of hits)
    box.append(el("button", {type: "button", className: "hit", onclick: () => { $("#fTicker").value = t; suggest(market); }},
      el("b", {textContent: t}), " " + v.n));
  if (!hits.length && !info.textContent) info.textContent = "검색 결과가 없습니다.";
}

function openEdit(market, item, from) {
  if (!canEdit()) return;
  const src = item || from;
  $("#editTitle").textContent = `${MK[market]} ${item ? "수정" : from ? "재편입" : "편입"}`;
  $("#fTicker").value = src?.ticker ?? ""; $("#fName").value = src?.name ?? ""; $("#fPoint").value = src?.point ?? "";
  $("#fDate").value = item?.date ?? (data.kr ? krDay() : new Date().toLocaleDateString("sv"));
  $("#fBase").value = item?.base ?? "";
  const dlg = $("#edit"); dlg.returnValue = "";
  $("#fTicker").oninput = () => suggest(market);
  suggest(market);
  dlg.onclose = () => {
    if (dlg.returnValue !== "ok") return;
    const ticker = $("#fTicker").value.trim().toUpperCase(), date = $("#fDate").value;
    const now = item && pf.active.find(x => x.market === market && x.ticker === item.ticker);
    if (item && !now) return alert("그 사이 목록이 바뀌었습니다. 다시 시도해 주세요.");
    if (pf.active.some(x => x !== now && x.market === market && x.ticker === ticker)) return alert("이미 편입된 종목입니다.");
    const next = {market, ticker, date, name: $("#fName").value.trim(), point: $("#fPoint").value.trim()};
    const base = $("#fBase").value;
    const same = item && item.ticker === ticker && item.date === date && String(item.base ?? "") === base;
    if (same) Object.assign(next, {base: item.base, baseDate: item.baseDate});
    else if (base && !(item && (item.ticker !== ticker || item.date !== date) && String(item.base) === base)) next.base = Number(base);
    if (item) pf.active[pf.active.indexOf(now)] = next; else pf.active.push(next);
    save(); fixBases(); render();
  };
  dlg.showModal();
}

// ☰ 를 끌어 같은 시장 안에서 순서를 바꾼다(마우스·터치 공용). 워드에도 이 순서로 들어간다
function drag(e, market) {
  if (e.button !== 0 || !canEdit()) return;
  e.preventDefault();
  const row = e.target.closest("tr"), body = row.parentNode;
  const rows = () => [...body.children].filter(r => r.pfItem);
  const before = rows().map(r => r.pfItem);
  row.classList.add("dragging"); document.body.classList.add("sorting");
  const onMove = ev => {
    const others = rows().filter(r => r !== row);
    const next = others.find(r => { const b = r.getBoundingClientRect(); return ev.clientY < b.top + b.height / 2; });
    if (next) { if (row.nextSibling !== next) body.insertBefore(row, next); }
    else if (body.lastElementChild !== row) body.append(row);
    if (ev.clientY < 60) scrollBy(0, -15); else if (ev.clientY > innerHeight - 60) scrollBy(0, 15);
  };
  const end = ev => {
    removeEventListener("pointermove", onMove); removeEventListener("pointerup", end); removeEventListener("pointercancel", end);
    row.classList.remove("dragging"); document.body.classList.remove("sorting");
    const after = rows().map(r => r.pfItem);
    if (ev.type === "pointerup" && after.some((x, i) => x !== before[i])) {
      // 끄는 사이에 목록이 다시 읽혔으면 반영하지 않는다
      if (after.every(x => pf.active.includes(x))) {
        let n = 0;
        pf.active = pf.active.map(x => x.market === market ? after[n++] : x);
        save();
      }
    }
    render();
  };
  addEventListener("pointermove", onMove); addEventListener("pointerup", end); addEventListener("pointercancel", end);
}
function purge(it) {
  if (!canEdit()) return;
  if (!confirm(`${it.ticker} 편출 기록을 삭제할까요?\n투자 포인트와 변경 기록도 함께 지워지며 재편입에 불러올 수 없습니다.`)) return;
  pf.history.splice(pf.history.indexOf(it), 1);
  save(); render();
}

function remove(it) {
  if (!canEdit()) return;
  const d = prompt(`${it.ticker} 편출일 (YYYY-MM-DD)\n투자 포인트는 이력에 보관됩니다.`, krDay());
  if (d === null) return;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d < it.date) return alert("날짜를 확인해 주세요.");
  pf.active.splice(pf.active.indexOf(it), 1);
  pf.history.unshift({...it, out: d});
  save(); fixBases(); render();
}

// ---------------- 워드(하나형식) ----------------
const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const kids = (n, name) => [...n.childNodes].filter(c => c.namespaceURI === W && c.localName === name);
const textOf = n => [...n.getElementsByTagNameNS(W, "t")].map(t => t.textContent).join("");

// 첫 문단의 서식(글꼴·글머리)을 그대로 두고 글자만 바꾼다
// 워드는 원본 양식을 그대로 두고 글자만 바꾼다. 내용이 같은 칸은 손대지 않는다.
const bare = s => s.replace(/\s+/g, "");
function setText(p, text) {                       // 문단 서식과 글꼴은 두고 글자만 교체
  const runs = [...p.getElementsByTagNameNS(W, "r")];
  const first = runs.find(r => r.getElementsByTagNameNS(W, "t").length) ?? runs[0];
  const r = first ? first.cloneNode(true) : p.ownerDocument.createElementNS(W, "w:r");
  [...r.children].filter(x => x.localName !== "rPr").forEach(x => x.remove());
  text.split("\n").forEach((line, i) => {
    if (i) r.appendChild(p.ownerDocument.createElementNS(W, "w:br"));
    const t = p.ownerDocument.createElementNS(W, "w:t");
    t.setAttributeNS("http://www.w3.org/XML/1998/namespace", "xml:space", "preserve");
    t.textContent = line; r.appendChild(t);
  });
  [...p.children].filter(x => x.localName !== "pPr").forEach(x => x.remove());
  p.appendChild(r);
}
function setCell(tc, texts) {                     // texts: 문단별 글자
  if (bare(textOf(tc)) === bare(texts.join(""))) return;
  let ps = kids(tc, "p");
  while (ps.length < texts.length) { tc.appendChild(ps.at(-1).cloneNode(true)); ps = kids(tc, "p"); }
  ps.slice(Math.max(texts.length, 1)).forEach(p => p.remove());
  kids(tc, "p").forEach((p, i) => {
    const old = textOf(p), text = texts[i] ?? "";
    if (bare(old) !== bare(text)) setText(p, text + (texts.length === 1 ? old.match(/ *$/)[0] : ""));
  });
}
function fillTable(tbl, items) {
  const rows = kids(tbl, "tr"), data = rows.slice(2, -1), foot = rows.at(-1);
  const proto = data[1] ?? data[0];               // 새 종목은 중간 줄의 서식을 사용
  const used = new Set();
  const out = items.map((it, i) => {
    const r = rowOf(it);
    const found = data.find(row => {
      const s = bare(textOf(kids(row, "tc")[0]));
      return !used.has(row) && (s.includes(`(${it.ticker})`) || s.startsWith(`${it.ticker}(`));
    });
    if (found) used.add(found);
    // 테두리·높이는 '몇 번째 줄인가'를 따르고, 글자 모양은 그 종목의 원래 줄을 따른다
    const shell = i === items.length - 1 ? data.at(-1) : i < data.length - 1 ? data[i] : proto;
    const row = shell.cloneNode(true), cells = kids(row, "tc"), source = kids(found ?? proto, "tc");
    cells.forEach((c, n) => {
      kids(c, "p").forEach(p => p.remove());
      kids(source[n], "p").forEach(p => c.appendChild(p.cloneNode(true)));
    });
    const lines = r.name.split("\n");
    const name = lines.length > 2 ? [lines[0], lines.slice(1).join("\n")] : lines;
    [name, [r.date], [r.base], [r.prev], [r.ret], r.points].forEach((v, n) => setCell(cells[n], v));
    return row;
  });
  data.forEach(row => row.remove());
  out.forEach(row => tbl.insertBefore(row, foot));
}

async function repoTemplate() {
  const r = await fetch(`data/hana_template.docx?t=${Date.now()}`, {cache: "no-store"});
  if (!r.ok) throw new Error("워드 양식(docs/data/hana_template.docx)을 찾지 못했습니다.");
  return r.arrayBuffer();
}
async function buildWord() {
  const zip = await JSZip.loadAsync(await repoTemplate());
  const xml = new DOMParser().parseFromString(await zip.file("word/document.xml").async("string"), "application/xml");
  const tables = [...xml.getElementsByTagNameNS(W, "tbl")].filter(t => {
    const row = kids(t, "tr")[1]; return row && textOf(kids(row, "tc")[0]).trim() === "종목";
  });
  if (tables.length !== 2) throw new Error("양식에서 국내·Global 표를 찾지 못했습니다.");
  ["kr", "us"].forEach((m, n) => fillTable(tables[n], pf.active.filter(x => x.market === m)));
  zip.file("word/document.xml", new XMLSerializer().serializeToString(xml));
  return zip.generateAsync({type: "blob", compression: "DEFLATE", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document"});
}

function download(blob, name) {
  const a = el("a", {href: URL.createObjectURL(blob), download: name});
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

// ---------------- 데이터 ----------------
async function load() {
  const get = async m => { const r = await fetch(`data/${m}.json?t=${Date.now()}`, {cache: "no-store"}); return r.ok ? r.json() : null; };
  try {
    [data.kr, data.us] = await Promise.all([get("kr"), get("us"), syncPortfolio()]);
    fixBases(); render();
    return true;
  } catch (e) { $("#status").textContent = "데이터를 불러오지 못했습니다. 잠시 후 새로고침해 주세요."; return false; }
}

function toast(text) {
  document.querySelector("#toast")?.remove();
  const box = el("div", {id: "toast", textContent: text});
  document.body.append(box); setTimeout(() => box.remove(), 3500);
}
// 국내 장이 열린 날인데 게시된 값이 오래됐으면 true (자동 갱신이 늦어지는 경우)
function behind() {
  const day = today(), dow = new Date(day + "T00:00:00Z").getUTCDay();
  if (dow % 6 === 0 || HOLIDAYS.has(day)) return false;
  const hm = new Date().toLocaleTimeString("en-GB", {timeZone: "Asia/Seoul"}).slice(0, 5);
  if (hm < "09:15") return false;
  if (krDay() < day) return true;
  return data.kr.intraday && (hm >= "15:45" || Date.now() - Date.parse(data.kr.generated_at) > 25 * 60000);
}
// 새로고침 = GitHub에 이미 게시된 데이터를 다시 읽는다
async function refresh() {
  const stamp = () => [data.kr?.generated_at, data.us?.generated_at, pf.updated].join("|");
  const btn = $("#reload"), before = stamp();
  btn.disabled = true;
  const ok = await load();
  btn.disabled = false;
  if (!ok || !data.kr || !data.us) return toast("데이터를 불러오지 못했습니다");
  if (stamp() !== before) toast("새 데이터를 반영했습니다");
  else if (behind()) toast(`아직 새 데이터가 없습니다 (마지막 수집 ${data.kr.generated_at.slice(5, 16).replace("T", " ")})`);
  else toast("이미 최신 데이터입니다");
}

$("#reload").onclick = refresh;
document.querySelectorAll("nav button").forEach(b => b.onclick = () => {
  tab = b.dataset.tab; document.querySelectorAll("nav button").forEach(x => x.classList.toggle("on", x === b)); render();
});
$("#word").onclick = async () => {
    if (!data.kr || !data.us) return alert("시세 데이터가 없습니다.");
  const issues = pf.active.filter(it => rowOf(it).warn).map(it => `${it.ticker}: ${rowOf(it).warn}`);
  if (data.kr.intraday) issues.push("국내는 장중 현재가입니다 (확정 종가 아님).");
  if (issues.length && !confirm(issues.join("\n") + "\n\n그래도 내려받을까요?")) return;
  try { download(await buildWord(), fileName() + ".docx"); } catch (e) { alert(e.message); }
};
$("#settings").onclick = () => {
  $("#token").value = store.get("dp.token", "");
  $("#conf").showModal();
};
$("#token").onchange = e => { store.set("dp.token", e.target.value.trim()); if (e.target.value.trim()) push(); };
// 다른 탭에 갔다 돌아오면 최신 내용을 다시 읽는다
window.addEventListener("focus", () => { if (!document.querySelector("dialog[open]")) load(); });
load();
