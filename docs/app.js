"use strict";
// 종목·투자포인트(data/portfolio.json)와 워드 양식(data/hana_template.docx)은 저장소에 있어 어디서나 자동으로 뜬다.
// 종목 변경은 '변경내용 저장'을 눌러야 저장소에 올라간다. 저장하지 않고 나가면 사라진다.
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
const NOTES = [
  "주1) 기준가는 편입일 기준 최신 마감 종가(한·중·일 ETF: 편입 당일 종가, 미국 ETF: 편입 전영업일 현지 종가) 기준",
  "주2) 전일종가는 작성일 기준 최신 마감 종가(한·중·일 ETF: 작성 당일 종가, 미국 ETF: 작성 전영업일 현지 종가) 기준",
];
const NOTE3 = {kr: "주3) 국내 ETF의 기준가 및 종가 통화: 원(KRW)", us: "주3) Global ETF의 기준가 및 종가 통화: 달러(USD)"};
const $ = s => document.querySelector(s);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { alert("브라우저 저장에 실패했습니다. 브라우저의 저장 공간 설정을 확인해 주세요."); } }
};
let pf = {active: [], history: []};          // 화면에서 편집 중인 목록
let saved = {active: [], history: []};       // 저장소에 저장돼 있는 목록
let data = {kr: null, us: null};
let tab = "now";
const PF_PATH = "docs/data/portfolio.json";
let busy = false;
const gh = (path, opt = {}) => fetch(`https://api.github.com/repos/${REPO}/${path}`, {...opt, cache: "no-store",
  headers: {Authorization: `Bearer ${store.get("dp.token", "")}`, Accept: "application/vnd.github+json", ...opt.headers}});
const b64 = text => btoa(String.fromCharCode(...new TextEncoder().encode(text)));

const copy = x => JSON.parse(JSON.stringify(x));
const FIELDS = ["market", "ticker", "date", "name", "point", "base", "out", "exit"];
const essence = x => JSON.stringify([x.active, x.history].map(list => list.map(it => FIELDS.map(k => it[k] ?? null))));
const isDirty = () => essence(pf) !== essence(saved);
function updateSave() {
  const btn = $("#save"), dirty = isDirty();
  btn.disabled = !dirty || busy;
  $("#unsaved").hidden = !dirty;
  btn.textContent = busy ? "저장 중…" : "현재 변경내용 저장";
}
// 종목을 바꿀 권한 확인: 이 브라우저에서 처음이면 비밀번호를 묻는다
function canEdit() {
  if (store.get("dp.token", "")) return true;
  $("#pw").value = ""; $("#pwDlg").showModal();
  return false;
}
const fromB64 = s => Uint8Array.from(atob(s.replace(/\s/g, "")), c => c.charCodeAt(0));
async function putFile(path, text, sha, message) {
  const r = await gh(`contents/${path}`, {method: "PUT", body: JSON.stringify({message, branch: "main", content: b64(text), ...(sha && {sha})})});
  if (!r.ok) throw new Error(r.status);
}
async function getFile(path) {
  const r = await gh(`contents/${path}`);
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(r.status);
  return r.json();
}
async function push() {
  if (busy || !isDirty() || !canEdit()) return;
  busy = true; updateSave();
  try {
    const file = await getFile(PF_PATH);
    if (file) {
      const theirs = JSON.parse(new TextDecoder().decode(fromB64(file.content)));
      if ((theirs.updated || 0) > (saved.updated || 0)) {     // 내가 본 뒤에 다른 사람이 저장함
        if (confirm("다른 사람이 먼저 저장한 내용이 있어 저장하지 않았습니다.\n\n[확인] 그 내용을 불러오기 (내 변경은 버림)\n[취소] 내 화면 그대로 두기")) {
          saved = theirs; pf = copy(theirs);
        }
        return;
      }
    }
    const next = {active: copy(pf.active), history: copy(pf.history), updated: Date.now()};
    await putFile(PF_PATH, JSON.stringify(next, null, 1), file?.sha, "portfolio: update");
    saved = next; pf.updated = next.updated;
    toast("저장했습니다");
  } catch (e) {
    alert(`저장하지 못했습니다 (${e.message}). 변경은 화면에 남아 있습니다.\n설정의 토큰이 만료되지 않았는지 확인해 주세요.`);
  } finally { busy = false; render(); }
}
// 저장소 목록이 더 새것이면 가져온다. 저장 안 한 변경이 있으면 건드리지 않는다.
async function syncPortfolio() {
  if (busy || isDirty()) return;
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
  if (remote && !isDirty() && (remote.updated || 0) >= (saved.updated || 0)) { saved = remote; pf = copy(remote); }
}

// ---------- 이전 저장본으로 복구: 저장할 때마다 남는 GitHub 기록에서 고른다 ----------
let picked = null;                              // 미리보기 중인 저장본
const when = iso => new Date(iso).toLocaleString("ko-KR", {timeZone: "Asia/Seoul", month: "long", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23"});
const kind = msg => msg.startsWith("portfolio: update") ? "저장" : msg.startsWith("portfolio: base") ? "기준가 자동 입력" : "파일 직접 올림";
async function openRestore() {
  if (!canEdit()) return;
  const list = $("#versions"), view = $("#preview"), ok = $("#restoreOk");
  list.replaceChildren(); view.textContent = "저장 기록을 불러오는 중…"; ok.disabled = true; picked = null;
  $("#restoreDlg").showModal();
  try {
    const r = await gh(`commits?path=${PF_PATH}&sha=main&per_page=50`);
    if (!r.ok) throw new Error(r.status);
    (await r.json()).forEach((c, i) => list.append(el("option", {value: c.sha,
      textContent: `${when(c.commit.committer.date)} · ${kind(c.commit.message)}${i ? "" : " (지금 저장돼 있는 것)"}`})));
    view.textContent = list.length ? "위에서 시점을 누르면 그때의 내용이 보입니다." : "저장 기록이 없습니다.";
  } catch (e) { view.textContent = `저장 기록을 불러오지 못했습니다 (${e.message}). 설정의 토큰을 확인해 주세요.`; }
}
async function preview() {
  const sha = $("#versions").value, view = $("#preview"), ok = $("#restoreOk");
  ok.disabled = true; picked = null; view.textContent = "불러오는 중…";
  try {
    const r = await gh(`contents/${PF_PATH}?ref=${sha}`, {headers: {Accept: "application/vnd.github.raw+json"}});
    if (!r.ok) throw new Error(r.status);
    const old = await r.json();
    if ($("#versions").value !== sha) return;      // 그 사이 다른 시점을 눌렀음
    picked = old;
    view.replaceChildren(...["kr", "us"].map(m => {
      const was = old.active.filter(x => x.market === m), now = pf.active.filter(x => x.market === m);
      const only = (a, b) => a.filter(x => !b.some(y => y.ticker === x.ticker)).map(x => x.ticker);
      const changed = was.filter(x => now.some(y => y.ticker === x.ticker && essence({active: [x], history: []}) !== essence({active: [y], history: []}))).map(x => x.ticker);
      const moved = was.map(x => x.ticker).filter(t => now.some(y => y.ticker === t)).join() !== now.map(x => x.ticker).filter(t => was.some(y => y.ticker === t)).join();
      const notes = [["다시 생기는 종목", only(was, now)], ["없어지는 종목", only(now, was)], ["내용이 바뀌는 종목", changed]]
        .filter(x => x[1].length).map(x => `${x[0]}: ${x[1].join(", ")}`);
      if (moved) notes.push("순서가 바뀜");
      return el("p", {}, el("b", {textContent: `${MK[m]} ${was.length}개`}), el("div", {textContent: was.map(x => x.ticker).join(" → ")}),
        el("div", {className: "warn", textContent: notes.join(" / ") || "지금 화면과 같음"}));
    }));
    ok.disabled = essence(old) === essence(pf);
  } catch (e) { view.textContent = `불러오지 못했습니다 (${e.message}).`; }
}
// 화면에만 되살린다. '현재 변경내용 저장'을 눌러야 확정된다
function restore() {
  if (!picked) return;
  if (isDirty() && !confirm("저장하지 않은 변경이 있습니다. 버리고 선택한 시점을 불러올까요?")) return;
  pf = {active: copy(picked.active), history: copy(picked.history), updated: saved.updated};
  $("#restoreDlg").close();
  fixBases(); render();
  toast("불러왔습니다. 확인한 뒤 '현재 변경내용 저장'을 눌러 주세요");
}

// ---------- 비밀번호: 토큰을 비밀번호로 암호화해 data/lock.json 에 둔다 ----------
const LOCK_PATH = "docs/data/lock.json", ITER = 600000;
const toB64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)));
async function keyFrom(password, salt, iterations) {
  const raw = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({name: "PBKDF2", hash: "SHA-256", salt, iterations}, raw, {name: "AES-GCM", length: 256}, false, ["encrypt", "decrypt"]);
}
async function unlock() {
  const password = $("#pw").value;
  if (!password) return;
  const r = await fetch(`data/lock.json?t=${Date.now()}`, {cache: "no-store"});
  if (!r.ok) return alert("아직 비밀번호가 만들어지지 않았습니다. 오른쪽 위 설정에서 먼저 만들어 주세요.\n(방금 만들었다면 1~2분 뒤 다시 시도)");
  const box = await r.json();
  let token;
  try {
    const key = await keyFrom(password, fromB64(box.salt), box.iter);
    token = new TextDecoder().decode(await crypto.subtle.decrypt({name: "AES-GCM", iv: fromB64(box.iv)}, key, fromB64(box.data)));
  } catch { return alert("비밀번호가 맞지 않습니다."); }
  store.set("dp.token", token);
  $("#pwDlg").close();
  await load(); toast("확인됐습니다. 이어서 변경하세요");
}
async function makePassword() {
  const token = $("#token").value.trim(), pw = $("#pw1").value;
  if (!token) return alert("토큰을 입력해 주세요.");
  if (pw.length < 4) return alert("비밀번호는 4자 이상으로 정해 주세요.");
  if (pw !== $("#pw2").value) return alert("비밀번호 두 칸이 다릅니다.");
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const data_ = await crypto.subtle.encrypt({name: "AES-GCM", iv}, await keyFrom(pw, salt, ITER), new TextEncoder().encode(token));
  const before = store.get("dp.token", "");
  store.set("dp.token", token);
  try {
    const file = await getFile(LOCK_PATH);
    await putFile(LOCK_PATH, JSON.stringify({iter: ITER, salt: toB64(salt), iv: toB64(iv), data: toB64(data_)}), file?.sha, "password: update");
  } catch (e) { store.set("dp.token", before); return alert(`만들지 못했습니다 (${e.message}). 토큰의 Contents 쓰기 권한을 확인해 주세요.`); }
  $("#token").value = $("#pw1").value = $("#pw2").value = "";
  $("#conf").close(); updateSave();
  alert("비밀번호를 만들었습니다. 1~2분 뒤부터 다른 PC에서도 이 비밀번호를 쓸 수 있습니다.");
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
const fileName = () => "ETF_Portfolio_" + nextBizDay(viewDate || today()).slice(5).replace("-", "");
// 지난 날짜 보기: viewDate 가 있으면 그 날 국내 마감 기준(미국은 그 전 거래일)
let viewDate = null;
const refKr = () => viewDate || krDay(), refToday = () => viewDate || today();
const intradayNow = () => data.kr.intraday && refKr() === krDay();
function itemsFor(m) {
  if (!viewDate) return pf.active.filter(x => x.market === m);
  // 그 날 보유 중이던 종목 = 편입일이 지났고 아직 편출되지 않은 것
  return [...pf.active, ...pf.history].filter(x => x.market === m && x.date <= viewDate && (!x.out || x.out > viewDate));
}

// 작성일/편입일 D 에 대응하는 종가: 국내 = D 당일, 미국 = D 전 마지막 거래일
function closeFor(m, ticker, D) {
  const src = data[m]; if (!src) return null;
  const e = src.etf[ticker]; if (!e) return null;
  const i = src.dates.indexOf(m === "kr" ? D : usDayBefore(D));   // 그 날짜가 없으면 옛 값으로 대신하지 않는다
  return i < 0 || e.c[i] == null ? null : {date: src.dates[i], price: e.c[i]};
}
// 편입일의 종가가 확정되면 기준가를 고정한다 (장중 값은 고정하지 않음)
function fill_(book) {
  let changed = false;
  for (const it of [...book.active, ...book.history]) {
    const fill = (date, key) => {
      if (it[key] != null || !date || date > krDay() || (it.market === "kr" && data.kr.intraday && date === krDay())) return;
      const c = closeFor(it.market, it.ticker, date);
      if (c) { it[key] = c.price; it[key + "Date"] = c.date; changed = true; }
    };
    fill(it.date, "base");
    if (it.out) fill(it.out, "exit");
  }
  return changed;
}
// 자동으로 채운 기준가는 '변경'으로 치지 않는다. 사용자의 변경이 없을 때만 조용히 저장한다.
function fixBases() {
  if (!data.kr) return;
  const dirty = isDirty(), filled = fill_(saved);
  fill_(pf);
  if (filled && !dirty && store.get("dp.token", "")) {
    getFile(PF_PATH).then(async file => {
      const theirs = file && JSON.parse(new TextDecoder().decode(fromB64(file.content)));
      if (theirs && (theirs.updated || 0) > (saved.updated || 0)) return;
      const next = {...saved, updated: Date.now()};
      await putFile(PF_PATH, JSON.stringify(next, null, 1), file?.sha, "portfolio: base price");
      saved.updated = next.updated;
    }).catch(() => {});
  }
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
  const prev = closeFor(it.market, it.ticker, it.market === "kr" ? refKr() : refToday());
  // 편입일 종가가 아직 없으면(당일 장중 편입 등) 현재 값을 임시 기준가로 보여 준다
  const pending = it.base == null;
  const base = pending ? closeFor(it.market, it.ticker, it.date > refKr() ? refKr() : it.date)?.price ?? null : it.base;
  // 기준가 날짜와 전일종가 날짜가 같으면 신규편입
  const baseDay = it.baseDate || (it.market === "kr" ? it.date : usDayBefore(it.date));
  const isNew = !!prev && baseDay >= prev.date;
  const e = data[it.market]?.etf[it.ticker];
  let warn = "";
  if (!prev) warn = !e ? "시세 없음: 티커를 확인하세요"
    : `${dot(it.market === "kr" ? refKr() : usDayBefore(refToday()))} 종가가 ${viewDate ? "데이터에 없습니다" : "아직 없습니다"}`;
  else if (it.baseDate) {
    const i = data[it.market].dates.indexOf(it.baseDate);
    const now = i >= 0 ? e.c[i] : null;
    if (now && Math.abs(now / it.base - 1) > 0.2) warn = "분할·병합 가능성: 기준가 확인";
  }
  let name = it.name?.trim();
  if (!name) name = it.market === "kr" ? (e?.n ?? it.ticker).replace(/ /, "\n") : it.ticker;
  // 옮겨 온 편출 기록처럼 한 줄로 된 국내 종목명은 '운용사 (미국·글로벌) / 이름' 으로 나눈다
  else if (it.out && it.market === "kr" && !name.includes("\n")) name = name.replace(/^(\S+(?: (?:미국|글로벌|코리아))?) ?/, "$1\n");
  if (!name.includes(it.ticker)) name += `\n(${it.ticker})`;
  return {name, date: dot(it.date), base: fmt(it.market, base), prev: fmt(it.market, prev?.price),
          ret: isNew ? "신규편입" : pct(base, prev?.price), points: (it.point || "").split("\n").map(s => s.replace(/^\s*[•·\-]\s*/, "").trim()).filter(Boolean), warn};
}

const WEEK = "일월화수목금토";
const pretty = d => `${dot(d)} (${WEEK[new Date(d + "T00:00:00Z").getUTCDay()]})`;
function fillDates() {
  const box = $("#date"), past = data.kr.dates.filter(d => d < today()).reverse();
  if (viewDate && !past.includes(viewDate)) viewDate = null;
  box.replaceChildren(el("option", {value: "", textContent: "최신"}), ...past.map(d => el("option", {value: d, textContent: pretty(d) + " 마감"})));
  box.value = viewDate || "";
}
const line = (name, date, state) => el("div", {className: "mkt"}, el("span", {className: "tag", textContent: name}), pretty(date), el("span", {className: "state", textContent: state}));
function render() {
  updateSave();
  const view = $("#view"); view.replaceChildren();
  if (!data.kr) { view.textContent = "시세 데이터가 아직 없습니다. GitHub의 Actions 탭에서 Update prices를 all로 한 번 실행해 주세요."; return; }
  fillDates();
  const usDay = usDayBefore(refToday());
  $("#status").replaceChildren(line("국내", refKr(), intradayNow() ? "장중 현재가" : "종가"),
    line("미국", usDay, data.us?.dates.includes(usDay) ? "종가" : "종가 누락"));
  const at = [data.kr.generated_at, data.us?.generated_at].filter(Boolean).sort().at(-1);   // 가장 최근에 값이 바뀐 시각
  $("#stamp").textContent = `갱신 ${at.slice(0, 10).replaceAll("-", ".")} ${at.slice(11, 16)} (KST)`;
  if (tab === "hist") return renderHist(view);
  if (viewDate) view.append(el("div", {className: "past"},
    el("b", {textContent: `${pretty(viewDate)} 마감 기준 지난 자료`}), " · 보기 전용. ‘하나형식(워드)’로 이 날짜 파일을 받을 수 있습니다. 투자 포인트와 순서는 현재 저장된 내용입니다.",
    el("button", {textContent: "최신으로 돌아가기", onclick: () => { viewDate = null; render(); }})));
  const cols = el("div", {className: "cols"});
  for (const m of ["kr", "us"]) {
    const t = el("table", {className: "main-table cards now"});
    t.append(el("tr", {}, ...["종목", "편입일", "기준가", "전일종가", "수익률", "투자 포인트", ...(viewDate ? [] : [""])].map(h => el("th", {textContent: h}))));
    const items = itemsFor(m);
    for (const it of items) {
      const r = rowOf(it);
      const pt = el("div", {className: "clamp", title: "눌러서 펼치기"}, ...r.points.map(p => el("div", {className: "bl", textContent: "• " + p})));
      pt.onclick = () => pt.classList.toggle("clamp");
      const cls = r.ret === "신규편입" ? "new" : r.ret.startsWith("-") ? (r.ret === "-" ? "" : "down") : "up";
      t.append(el("tr", {pfItem: it},
        el("td", {className: "name"}, r.name, ...(r.warn ? [el("div", {className: "warn", textContent: r.warn})] : [])),
        el("td", {className: "num date", textContent: r.date}), el("td", {className: "num", textContent: r.base}),
        el("td", {className: "num", textContent: r.prev}), el("td", {className: "num ret " + cls, textContent: r.ret}),
        el("td", {className: "pt"}, pt),
        ...(viewDate ? [] : [el("td", {className: "tools"},
          el("div", {className: "grip", textContent: "☰", title: "끌어서 순서 바꾸기", onpointerdown: e => drag(e, it.market)}),
          el("button", {className: "small", textContent: "수정", onclick: () => openEdit(m, it)}),
          el("button", {className: "small", textContent: "편출", onclick: () => remove(it)}))])));
    }
    cols.append(el("section", {}, el("h2", {}, MK[m], viewDate ? "" : el("button", {className: "add", textContent: "+ 종목 편입", onclick: () => openEdit(m)})), t,
      el("div", {className: "notes"}, ...[...NOTES, NOTE3[m]].map(n => el("div", {textContent: n}))),
      ...(items.length ? [] : [el("p", {className: "hint", textContent: "이 날짜에는 편입된 종목이 없습니다."})])));
  }
  view.append(cols);
}

// 두 번 이상 편출된 종목: 'N회' 표시, 누르면 지난 기간을 펼친다 (사이트에만 보임)
function outBadge(it) {
  const all = pf.history.filter(x => x.market === it.market && x.ticker === it.ticker).sort((a, b) => b.out.localeCompare(a.out));
  if (all.length < 2) return [];
  const lines = all.map(x => `${dot(x.date)} ~ ${dot(x.out)}`);
  const list = el("div", {className: "periods", hidden: true}, ...lines.map(t => el("div", {textContent: t})));
  const badge = el("button", {type: "button", className: "badge", textContent: `편출 ${all.length}회`, title: lines.join("\n"), onclick: () => list.hidden = !list.hidden});
  return [el("div", {}, badge), list];
}
function renderHist(view) {
  const table = (heads, rows, cls = "") => el("table", {className: "main-table " + cls}, el("tr", {}, ...heads.map(h => el("th", {textContent: h}))), ...rows);
  for (const m of ["kr", "us"]) {
    const rows = pf.history.filter(x => x.market === m).sort((a, b) => b.out.localeCompare(a.out)).map(it => {
      const pt = el("div", {className: "clamp", title: "눌러서 펼치기"}, ...rowOf(it).points.map(p => el("div", {className: "bl", textContent: "• " + p})));
      pt.onclick = () => pt.classList.toggle("clamp");
      return el("tr", {}, el("td", {className: "name"}, rowOf(it).name, ...outBadge(it)),
        el("td", {className: "num date", textContent: dot(it.date)}), el("td", {className: "num out", textContent: dot(it.out)}),
        el("td", {className: "pt"}, pt),
        el("td", {className: "tools"}, el("button", {className: "small", textContent: "재편입", onclick: () => openEdit(m, null, it)}),
          el("button", {className: "small", textContent: "삭제", onclick: () => purge(it)})));
    });
    view.append(el("section", {className: "gap"}, el("h2", {textContent: `${MK[m]} 편출 종목 (${rows.length})`}),
      table(["종목", "편입일", "편출일", "투자 포인트", ""], rows, "cards old")));
  }
  const events = [...pf.active, ...pf.history].flatMap(it =>
    [{d: it.date, type: "편입", it}, ...(it.out ? [{d: it.out, type: "편출", it}] : [])]).sort((a, b) => b.d.localeCompare(a.d));
  view.append(el("details", {}, el("summary", {textContent: "전체 변경 기록 보기"}), el("section", {}, table(["날짜", "구분", "시장", "티커"],
    events.map(e => el("tr", {}, ...[dot(e.d), e.type, MK[e.it.market], e.it.ticker].map(x => el("td", {textContent: x}))))))));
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
  $("#fTicker").value = src?.ticker ?? ""; $("#fName").value = from ? rowOf(from).name : item?.name ?? ""; $("#fPoint").value = src?.point ?? "";
  $("#fDate").value = item?.date ?? (data.kr ? krDay() : new Date().toLocaleDateString("sv"));
  $("#fBase").value = item?.base ?? "";
  const dlg = $("#edit"); dlg.returnValue = "";
  $("#fTicker").oninput = () => suggest(market);
  suggest(market);
  // 국내·미국 모두 종목 표시명(티커 말고 이름·기초자산)을 적어야 저장된다
  const box = $("#fName");
  box.setCustomValidity("");
  box.oninput = () => box.setCustomValidity("");
  $("#edit button.main").onclick = () => {
    const desc = box.value.toUpperCase().replace($("#fTicker").value.trim().toUpperCase(), "").replace(/[()\s]/g, "");
    box.setCustomValidity(desc ? "" : "종목 표시명을 적어 주세요. 예) " + (market === "us" ? "MAGS / (미국 매그니피센트7)" : "PLUS 태양광&ESS / (457990)"));
  };
  dlg.onclose = () => {
    if (dlg.returnValue !== "ok") return;
    const ticker = $("#fTicker").value.trim().toUpperCase(), date = $("#fDate").value;
    const now = item && pf.active.find(x => x.market === market && x.ticker === item.ticker);
    if (item && !now) return alert("그 사이 목록이 바뀌었습니다. 다시 시도해 주세요.");
    if (pf.active.some(x => x !== now && x.market === market && x.ticker === ticker)) return alert("이미 편입된 종목입니다.");
    const next = {market, ticker, date, name: $("#fName").value.trim(), point: $("#fPoint").value.trim()};
    if (market === "us" && !next.name.toUpperCase().includes(ticker)) next.name = `${ticker}\n${next.name}`;   // 설명만 적었으면 티커를 첫 줄에 붙인다
    const base = $("#fBase").value;
    const same = item && item.ticker === ticker && item.date === date && String(item.base ?? "") === base;
    if (same) Object.assign(next, {base: item.base, baseDate: item.baseDate});
    else if (base && !(item && (item.ticker !== ticker || item.date !== date) && String(item.base) === base)) next.base = Number(base);
    if (item) pf.active[pf.active.indexOf(now)] = next; else pf.active.push(next);
    fixBases(); render();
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
  render();
}

function remove(it) {
  if (!canEdit()) return;
  const d = prompt(`${it.ticker} 편출일 (YYYY-MM-DD)\n투자 포인트는 이력에 보관됩니다.`, krDay());
  if (d === null) return;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d < it.date) return alert("날짜를 확인해 주세요.");
  pf.active.splice(pf.active.indexOf(it), 1);
  pf.history.unshift({...it, out: d});
  fixBases(); render();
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
  ["kr", "us"].forEach((m, n) => fillTable(tables[n], itemsFor(m)));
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
  const stamp = () => [data.kr?.generated_at, data.us?.generated_at, saved.updated].join("|");
  const btn = $("#reload"), before = stamp();
  btn.disabled = true;
  const ok = await load();
  btn.disabled = false;
  if (!ok || !data.kr || !data.us) return toast("데이터를 불러오지 못했습니다");
  if (stamp() !== before) toast("새 데이터를 반영했습니다");
  else if (behind()) toast(`아직 새 데이터가 없습니다 (마지막 갱신 ${data.kr.generated_at.slice(5, 16).replace("T", " ")})`);
  else toast("이미 최신 데이터입니다");
}

$("#reload").onclick = refresh;
document.querySelectorAll("nav button").forEach(b => b.onclick = () => {
  tab = b.dataset.tab; document.querySelectorAll("nav button").forEach(x => x.classList.toggle("on", x === b)); render();
});
$("#word").onclick = async () => {
    if (!data.kr || !data.us) return alert("시세 데이터가 없습니다.");
  const issues = [...itemsFor("kr"), ...itemsFor("us")].filter(it => rowOf(it).warn).map(it => `${it.ticker}: ${rowOf(it).warn}`);
  if (isDirty()) issues.push("저장하지 않은 변경이 워드에 반영됩니다.");
  if (intradayNow()) issues.push("국내는 장중 현재가입니다 (확정 종가 아님).");
  if (issues.length && !confirm(issues.join("\n") + "\n\n그래도 내려받을까요?")) return;
  try { download(await buildWord(), fileName() + ".docx"); } catch (e) { alert(e.message); }
};
$("#save").onclick = push;
$("#date").onchange = e => { viewDate = e.target.value || null; render(); };
$("#restore").onclick = openRestore;
$("#versions").onchange = preview;
$("#restoreOk").onclick = restore;
$("#settings").onclick = () => $("#conf").showModal();
$("#pwOk").onclick = unlock;
$("#pw").onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); unlock(); } };
$("#forget").onclick = () => {
  if (isDirty() && !confirm("저장하지 않은 변경이 있습니다. 버리고 권한을 지울까요?")) return;
  localStorage.removeItem("dp.token"); pf = copy(saved); $("#conf").close(); render(); toast("이 PC의 권한을 지웠습니다");
};
$("#makePw").onclick = makePassword;
// 저장하지 않고 창을 닫거나 다시 읽으려 하면 브라우저가 경고창을 띄운다
addEventListener("beforeunload", e => { if (isDirty()) { e.preventDefault(); e.returnValue = ""; } });
// 다른 탭에 갔다 돌아오면 최신 내용을 다시 읽는다
window.addEventListener("focus", () => { if (!document.querySelector("dialog[open]")) load(); });
load();
