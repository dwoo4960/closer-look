// Closer Look, Mr. Woo's Closet — 매일 만드는 암호화 자료(data.bin)를 열쇠로 풀어 다섯 화면을 그린다.
// 화면 글자는 모두 textContent로만 넣는다(자료에 HTML이 섞여도 실행되지 않게).
import PhotoSwipe from "./vendor/photoswipe/photoswipe.esm.min.js";

const KEY_STORE = "tbh.key";
const LOOKS_STORE = "tbh.looks";
const GH_STORE = "tbh.gh";        // 반응을 보낼 GitHub 토큰(이 휴대폰에만)
const QUEUE_STORE = "tbh.queue";  // 아직 못 보낸 반응
const REACT_STORE = "tbh.react";  // 코디별 내 반응(버튼 상태)
const SHOP_STORE = "tbh.shop";    // 신상품에 누른 관심·관심 없음(Q73)
const REF_STORE = "tbh.refs";     // 참고 룩에 누른 좋아·별로(Q75)
const SIT_STORE = "tbh.sit";      // 휴대폰에서 고친 상황(다음 갱신 전까지 화면에 먼저 보인다)
const PLAN_STORE = "tbh.plan";    // 자기 전에 골라 둔 내일 코디(이 휴대폰에만)
const SIT_ORDER = ["비즈니스 미팅", "이성 만남", "모임", "일상"];  // 하루에 여럿이면 앞쪽 기준(노트북과 같게)
const REPO = "dwoo4960/closer-look";
// 휴대폰이 올리는 커밋의 이름·이메일. 지정하지 않으면 GitHub가 계정 기본 이메일(개인 주소)을 공개 저장소에 남긴다
const WHO = { name: "dwoo4960", email: "367850390+dwoo4960@users.noreply.github.com" };
const BUILD = "202612301842";  // 갱신 때 판 번호로 바뀐다
// 반응의 이유(Q61). ‘주변 반응’은 입었음을 누른 코디에만 나온다(Q65). 그 밖의 이유는 ‘기타’에 직접 적는다
const GOOD_TAGS = ["실루엣", "톤", "질감", "무드", "계절감", "포인트", "주변 반응"];
const BAD_TAGS = ["실루엣", "톤", "질감", "무드", "계절감", "너무 무난"];
const SLOT_KO = { outer: "아우터", top: "상의", bottom: "하의", shoes: "신발", acc: "소품" };
// 코디에 곁들이는 소품의 종류(노트북 pick_extras와 같은 낱말로 가른다). 지갑·목걸이 같은 것은 빈 문자열
const accKind = (i) => (i.slot !== "acc" ? "" : /넥타이/.test(i.name) ? "넥타이" : /belt|벨트/i.test(i.name) ? "벨트" : "");
// 옷장 칸(이 순서로 머리글 아래에 모은다). 정장은 재킷·바지를 한 벌로 Suit 칸에 둔다(2026-12-17 본인 요청)
const CATS = [["outer", "Outer"], ["top", "Top"], ["bottom", "Pants"], ["suit", "Suit"], ["shoes", "Shoes"], ["acc", "Acc"]];
const $ = (s, r = document) => r.querySelector(s);
let D = null;        // 풀린 자료
let KEY = null;      // AES-GCM 열쇠
let ITEMS = {};      // id → 옷

// ── 작은 도우미 ──────────────────────────────────────────────────────────
function el(tag, props = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === "class") node.className = v;
    else if (k === "text") node.textContent = v;
    else if (k === "style") node.style.cssText = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else if (k.startsWith("--")) node.style.setProperty(k, v);
    else node.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    node.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return node;
}
const won = (n) => (n == null ? "" : "₩" + Number(n).toLocaleString("ko-KR"));
const md = (s) => (s || "").slice(5).replace(" ", " ");
const brandOf = (i) => (i ? i.brand : "");
function toast(text) {
  const t = $("#toast");
  t.textContent = text;
  t.classList.add("on");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove("on"), 2200);
}
async function copy(text, done) {
  try {
    await navigator.clipboard.writeText(text);
    toast(done);
  } catch {
    window.prompt("복사해서 Claude에게 붙여 넣으세요", text);
  }
}
function sec(title, ko, italic) {
  return el("div", { class: "sec" }, el("h2", {}, title, italic ? el("i", { text: italic }) : null), el("span", { class: "ko", text: ko }));
}
function sub(text) { return el("div", { class: "sub", text }); }
function empty(big, small) { return el("div", { class: "empty" }, el("b", { text: big }), el("span", { text: small })); }

// ── 암호 ────────────────────────────────────────────────────────────────
const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
function toB64(buf) {
  const bytes = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
async function derive(password, lock) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: b64(lock.salt), iterations: lock.iter },
    base, { name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
}
async function unseal(buf) {
  const bytes = new Uint8Array(buf);
  return crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.slice(0, 12) }, KEY, bytes.slice(12));
}
async function gunzip(buf) {
  const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).text();
}
async function loadData() {
  const res = await fetch("data.bin", { cache: "no-cache" });
  if (!res.ok) throw new Error("data.bin " + res.status);
  return JSON.parse(await gunzip(await unseal(await res.arrayBuffer())));
}

// ── 반응 보내기: 열쇠로 암호화해 closer-look의 inbox 가지에 파일 하나씩 ─────────
// 노트북이 갱신(20:40·07:00) 때 가져가 대장에 기록하고 지운다. 못 보내면 이 휴대폰에 모아 두었다 다시 보낸다.
const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch { return d; } };
const keep = (k, v) => localStorage.setItem(k, JSON.stringify(v));
const nowIso = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 19);
const api = () => localStorage.getItem("tbh.api") || "https://api.github.com";  // 시험 때만 바꾼다
function enqueue(ev) {
  const q = load(QUEUE_STORE, []);
  q.push({ ...ev, at: nowIso() });
  keep(QUEUE_STORE, q.slice(-500));
  syncStatus();
  clearTimeout(enqueue.timer);
  enqueue.timer = setTimeout(flush, 2500);  // 연달아 누른 것은 한 파일로
}
async function seal(obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, KEY, new TextEncoder().encode(JSON.stringify(obj))));
  const out = new Uint8Array(12 + ct.length);
  out.set(iv);
  out.set(ct, 12);
  return out;
}
async function flush() {
  const gh = load(GH_STORE, null), q = load(QUEUE_STORE, []);
  if (!gh || !gh.token || !q.length || flush.busy || !KEY) return syncStatus();
  flush.busy = true;
  let ok = false;
  try {
    const batch = q.slice(0, 200);
    const body = await seal({ v: 1, sent: nowIso(), events: batch });
    const rand = Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => b.toString(16).padStart(2, "0")).join("");
    const name = `r/${nowIso().replace(/[-:T]/g, "")}-${rand}.bin`;
    const res = await fetch(`${api()}/repos/${REPO}/contents/${name}`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${gh.token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
      body: JSON.stringify({ message: `반응 ${batch.length}개`, branch: "inbox", content: toB64(body), author: WHO, committer: WHO }),
    });
    if (!res.ok) throw new Error(res.status === 401 ? "토큰이 맞지 않거나 만료됨(401)" : res.status === 403 || res.status === 404 ? `closer-look에 쓸 권한이 없음(${res.status})` : `보내기 실패(${res.status})`);
    keep(QUEUE_STORE, load(QUEUE_STORE, []).slice(batch.length));
    keep(GH_STORE, { ...load(GH_STORE, {}), last: nowIso(), err: "" });
    ok = true;
  } catch (e) {
    keep(GH_STORE, { ...load(GH_STORE, {}), err: e.message === "Failed to fetch" ? "인터넷 연결 없음" : e.message });
  } finally {
    flush.busy = false;
    syncStatus();
    if (ok && load(QUEUE_STORE, []).length) setTimeout(flush, 500);
  }
  return ok;
}
function connText() {
  const gh = load(GH_STORE, null), n = load(QUEUE_STORE, []).length;
  if (!gh || !gh.token) return n ? `반응 ${n}개가 이 휴대폰에 있어요 · 보낼 곳 연결하기` : "반응 보낼 곳 · 연결하기";
  if (gh.err) return `못 보냄: ${gh.err} · ${n}개 대기`;
  if (n) return `보내는 중 · ${n}개`;
  return gh.last ? `반응 모두 보냄 · 마지막 ${gh.last.slice(5, 16).replace("T", " ")}` : "반응 보낼 곳 연결됨";
}
function syncStatus() { for (const node of document.querySelectorAll(".conn")) node.textContent = connText(); }
function connLine() { return el("button", { class: "conn", text: connText(), onclick: connectSheet }); }
function connectSheet() {
  const gh = load(GH_STORE, {});
  const field = el("input", { class: "namefield", type: "password", autocomplete: "off", spellcheck: "false", placeholder: "github_pat_…" });
  const msg = el("p", { class: "small", text: gh.token ? `연결됨 · ${connText()}` : "" });
  openSheet("반응 보낼 곳", [
    el("p", { class: "lede", style: "margin-top:12px", text: "‘입었음·좋아·별로’와 신상품에 누른 표시는 비밀번호 열쇠로 잠가 closer-look 저장소의 inbox 칸에 올라가고, 노트북이 갱신 때 가져가 기록해요." }),
    el("p", { class: "small", text: "closer-look에만 쓸 수 있게 만든 GitHub 토큰을 한 번 붙여 넣으세요. 이 휴대폰에만 저장돼요." }),
    field,
    el("div", { class: "actions" },
      el("button", { class: "btn fill", text: "저장하고 시험 보내기", onclick: async () => {
        const token = field.value.trim();
        if (!/^(github_pat_|ghp_)[A-Za-z0-9_]{20,}$/.test(token)) return (msg.textContent = "GitHub 토큰 모양이 아니에요(github_pat_로 시작).");
        keep(GH_STORE, { token, err: "" });
        msg.textContent = "보내는 중…";
        enqueue({ t: "ping" });
        clearTimeout(enqueue.timer);
        msg.textContent = (await flush()) ? "연결됐어요. 시험 반응을 보냈어요." : connText();
      } }),
      gh.token ? el("button", { class: "btn ghost", text: "연결 끊기", onclick: () => { localStorage.removeItem(GH_STORE); msg.textContent = "연결을 끊었어요."; syncStatus(); } }) : null),
    msg,
  ]);
}
window.addEventListener("online", () => flush());
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flush(); });

// ── 사진: 화면에 보일 때 풀어서 붙인다 ──────────────────────────────────
const urls = new Map();
async function imageUrl(k) {
  if (!urls.has(k)) {
    urls.set(k, fetch(`i/${k}.bin`).then((r) => r.arrayBuffer()).then(unseal)
      .then((raw) => URL.createObjectURL(new Blob([raw], { type: "image/webp" }))));
  }
  return urls.get(k);
}
const seen = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    seen.unobserve(e.target);
    const img = e.target;
    imageUrl(img.dataset.k).then((u) => { img.src = u; img.onload = () => img.classList.add("on"); });
  }
}, { rootMargin: "300px" });
function photo(item, cls = "", big = false) {
  const box = el("div", { class: "ph " + cls });
  if (item && item.img) {
    const img = el("img", { alt: `${item.brand} ${item.name}`, "data-k": big && item.img.l ? item.img.l : item.img.k });
    box.append(img);
    seen.observe(img);
  } else if (item) {
    box.style.background = item.hex;
    box.append(el("div", { class: "swatch" }, el("span", { text: item.color })));
  }
  return box;
}
async function zoom(list, index = 0) {
  const withImg = list.filter((i) => i && i.img);
  if (!withImg.length) return;
  const start = Math.max(0, withImg.indexOf(list[index]));
  const dataSource = await Promise.all(withImg.map(async (i) => ({ src: await imageUrl(i.img.l || i.img.k), width: i.img.lw || i.img.w, height: i.img.lh || i.img.h, alt: i.name })));
  new PhotoSwipe({ dataSource, index: start, bgOpacity: 0.96, showHideAnimationType: "fade" }).init();
}
// 정장 한 벌: 재킷 기록을 바탕으로 세트 사진·정장 이름을 단 카드 하나
function suitOf(s) {
  const j = ITEMS[s.jacket];
  return { id: s.jacket, suit: s, isSuit: true, brand: j.brand, name: s.name, img: s.img, hex: j.hex, color: j.color, fam: j.fam, L: j.L };
}
// 코디에 한 벌의 재킷과 바지가 함께 들면 세트 사진 한 장으로 바꾼다(재킷만 다른 바지와 입으면 그대로)
function withSuits(items) {
  const ids = new Set(items.map((i) => i.id));
  return items.flatMap((i) => {
    if (!i.suit || !ids.has(i.suit.jacket) || !ids.has(i.suit.pants)) return [i];
    return i.id === i.suit.jacket ? [suitOf(i.suit)] : [];
  });
}
function openItem(i) { if (i.isSuit) showSuit(i.suit.jacket); else showItem(i.id); }

// ── 기록 문장(Claude에 붙여 넣기용) ─────────────────────────────────────
function wornText(ids, label) {
  const day = D.day.when === "Today" ? D.day.date : new Date().toISOString().slice(0, 10);
  const names = ids.map((id) => `${id} ${brandOf(ITEMS[id])}`).join(", ");
  return `${day} 착용 기록: ${names}${label ? ` (${label})` : ""}. 좋았던 점·불편했던 점을 덧붙여 /wear로 남겨 줘.`;
}

// ── 오늘 ────────────────────────────────────────────────────────────────
function cover(look = D.looks[0], live = null) {
  const w = D.weather;
  const p = w.periods || {};
  const feels = ["아침", "낮", "저녁"].filter((k) => p[k]).map((k) => `${k} ${Math.round(p[k].feels)}°`).join(" ");
  const rain = w.kinds && w.kinds.length ? `${w.kinds.join("·")} ${w.pop}%` : w.pop >= 30 ? `비 ${w.pop}%` : "";
  const line = [`${w.sky} ${Math.round(w.low)}~${Math.round(w.high)}°`, feels && `체감 ${feels}`, rain, w.rule].filter(Boolean).join(" · ");
  const h1 = look ? el("h1", {}, look.head[0], el("br"), look.head[1]) : el("h1", { text: "오늘은 코디 자료가 없어요." });
  if (live) {  // ‘입었음’을 누르면 제목이 그 코디로 바뀐다(Q78)
    const onWorn = () => {
      if (!h1.isConnected) return document.removeEventListener("wornchange", onWorn);
      const now = live();
      if (now) h1.replaceChildren(now.head[0], el("br"), now.head[1]);
    };
    document.addEventListener("wornchange", onWorn);
  }
  return el("section", { class: "cover" },
    el("div", { class: "dateline" }, el("span", { class: "date", text: D.day.label }), el("span", { class: "day", text: D.day.dow }),
      el("span", { class: "when", text: D.day.ko })),
    h1,
    el("p", { class: "wx-line", text: line }),
    D.old ? el("p", { class: "old-note", text: D.old.last ? `${D.old.age}일 전에 만든 마지막 코디예요. 노트북을 켜면 새로 만들어요.`
      : `${D.old.age === 1 ? "어제" : D.old.age + "일 전"} 예보로 미리 만든 코디예요.` }) : null,
    sitStrip());
}
// 상황: 노트북이 캘린더 일정으로 정한 것. 제목은 노트북에만 있고 여기엔 시각·분류·제목 해시만 온다.
function sitState() {
  const s = D.day.sit;
  if (!s) return null;
  const mine = load(SIT_STORE, {});
  for (const k of Object.keys(mine)) if (Date.now() - mine[k].at > 3 * 864e5) delete mine[k];
  keep(SIT_STORE, mine);
  const pick = (id, server) => (id in mine ? mine[id].v : server);
  const events = s.events.map((e) => ({ ...e, sit: pick(`e:${e.key}`, e.sit) }));
  const dayFix = pick(`d:${D.day.date}`, s.auto ? "자동" : s.main);
  const fromEvents = SIT_ORDER.find((k) => events.some((e) => e.sit === k && !e.online)) || "일상";
  const pending = Object.keys(mine).some((k) => k === `d:${D.day.date}` || events.some((e) => k === `e:${e.key}`));
  return { ...s, events, dayFix, main: dayFix !== "자동" ? dayFix : fromEvents, pending };
}
function sitStrip() {
  const s = sitState();
  if (!s) return null;
  const ev = s.events.find((e) => e.sit === s.main && !e.online);
  const when = s.dayFix !== "자동" ? "하루 전체" : ev ? ev.time : s.events.length ? "" : "일정 없음";
  const calendar = s.status === "캘린더 읽음" ? "" : ` · 캘린더: ${s.status}`;
  const small = [s.pending ? "다음 갱신부터 반영돼요" : "", calendar.replace(/^ · /, "")].filter(Boolean).join(" · ");
  return el("button", { class: "sit", onclick: sitSheet },
    el("span", { class: "sit-k", text: "Occasion" }),
    el("span", { class: "sit-v" }, el("b", { text: s.main }), when ? ` · ${when}` : ""),
    el("i", { text: "바꾸기" }),
    small ? el("small", { text: small }) : null);
}
function sitSheet() {
  const s = sitState();
  const set = (id, v) => {
    const all = load(SIT_STORE, {});
    all[id] = { v, at: Date.now() };
    keep(SIT_STORE, all);
    enqueue({ t: "situation", id, v });
    toast("다음 갱신부터 코디에 반영돼요.");
    const strip = $(".sit");
    if (strip) strip.replaceWith(sitStrip());
    sitSheet();
  };
  const opts = (id, cur) => el("div", { class: "rb-tags" }, [...D.day.sits.map(([k]) => k), "자동"].map((k) =>
    el("button", { class: "rtag" + (k === cur ? " on" : ""), text: k, onclick: () => set(id, k) })));
  openSheet("상황 바꾸기", [
    el("p", { class: "lede", style: "margin-top:12px", text: "일정 제목은 노트북에만 있어요. 여기엔 시각과 분류만 보여요. 고친 것은 다음 갱신(저녁 8:40·아침 7:00)부터 코디에 반영돼요." }),
    el("div", { class: "sit-row" }, el("b", { text: "하루 전체" }), el("small", { text: "‘자동’이면 일정대로 정해요. 고르면 일정과 상관없이 이 날은 그 상황이에요." }), opts(`d:${D.day.date}`, s.dayFix)),
    ...s.events.map((e) => el("div", { class: "sit-row" },
      el("b", { text: e.time === "종일" ? "종일 일정" : `${e.time}–${e.end}` }),
      el("small", { text: e.online ? "온라인 일정이라 옷차림 판단에서는 빼요." : "같은 제목의 반복 일정은 한 번 고치면 계속 적용돼요." }),
      opts(`e:${e.key}`, e.sit))),
    s.events.length ? null : el("p", { class: "small", style: "margin-top:12px", text: s.status === "캘린더 읽음" ? "이 날은 캘린더 일정이 없어요." : `캘린더: ${s.status}` }),
  ].filter(Boolean));
}
// 코디 한 벌에 남긴 내 반응(이 휴대폰에 기억). swap은 추천과 다르게 입은 옷 {추천 옷: 실제 입은 옷}(Q51)
// acc는 바꾼 벨트·넥타이 {추천 소품: 바꾼 소품}. 소품은 pieces 밖이라 그림만 바뀌고 착용 일지와 배우는 짝에는 들어가지 않는다
// 내일 코디 정해 두기(docs/plan.md Q52): 자기 전에 한 벌을 골라 두면 아침에 그 코디를 맨 위에 보인다.
// 아침 갱신으로 코디가 바뀌어도 보이게 코디를 통째로 적어 두고, 고를 때의 예보도 같이 적어 밤사이 바뀐 것을 알린다.
const planKey = (look) => look.pieces.join(" ");
function planOf(date) {
  const p = load(PLAN_STORE, {})[date];
  return p && p.look && p.look.pieces.every((id) => ITEMS[id]) ? p : null;  // 그사이 처분한 옷이 있으면 쓰지 않는다
}
function setPlan(date, look) {
  const all = load(PLAN_STORE, {}), w = D.weather, old = new Date(Date.now() - 3 * 864e5).toISOString().slice(0, 10);
  for (const k of Object.keys(all)) if (k < old) delete all[k];
  if (look) all[date] = { look, wx: { low: w.low, high: w.high, rule: w.rule, kinds: w.kinds || [], feels: ((w.periods || {})["아침"] || {}).feels } };
  else delete all[date];
  keep(PLAN_STORE, all);
}
const WET_SHY = /suede|스웨이드|nubuck|누벅|canvas|캔버스|reverse|리버스/i;  // 노트북의 RAIN_SHY와 같은 뜻
function planNote(plan, look) {
  const a = plan.wx || {}, w = D.weather, now = ((w.periods || {})["아침"] || {}).feels, out = [];
  if (a.feels != null && now != null && Math.abs(Math.round(now) - Math.round(a.feels)) >= 3) out.push(`아침 체감 ${Math.round(a.feels)}° → ${Math.round(now)}°`);
  const wet = (w.kinds || []).filter((k) => !(a.kinds || []).includes(k));
  if (wet.length) out.push(`${wet.join("·")} 소식이 생겼어요`);
  if (!out.length && a.rule && w.rule && a.rule !== w.rule) out.push(`옷차림 기준 ‘${a.rule}’ → ‘${w.rule}’`);
  if (!out.length) return null;
  const st = reactState(look, D.day.date, ""), shy = wet.length && st.actual().some((id) => ITEMS[id] && ITEMS[id].slot === "shoes" && WET_SHY.test(`${ITEMS[id].name} ${ITEMS[id].mat}`));
  return el("p", { class: "old-note", text: `밤사이 예보가 바뀌었어요: ${out.join(", ")}.` + (shy ? " 고른 신발은 젖으면 안 좋은 소재예요." : "") });
}
function reactState(look, day, wx) {
  const key = `${day}|${look.pieces.join(" ")}`;  // 아침 갱신으로 코디가 바뀌어도 반응이 다른 코디로 옮겨 붙지 않게
  const get = () => load(REACT_STORE, {})[key] || {};
  const actual = (s = get()) => look.pieces.map((id) => (s.swap || {})[id] || id);
  const extras = (s = get()) => (look.extras || []).map((id) => (ITEMS[(s.acc || {})[id]] ? s.acc[id] : id));
  const set = (patch, send = true) => {
    const all = load(REACT_STORE, {});
    const cur = { ...(all[key] || {}), ...patch };
    const ids = actual(cur), swapped = ids.some((id, k) => id !== look.pieces[k]);
    cur.blame = (cur.blame || []).filter((id) => ids.includes(id));
    cur.title = lookName(look); cur.ids = ids;  // 옷장 › 입은 코디에서 갱신 전에도 보이게
    all[key] = cur;
    const old = new Date(Date.now() - 40 * 864e5).toISOString().slice(0, 10);
    for (const k of Object.keys(all)) if (k.slice(0, 10) < old) delete all[k];
    keep(REACT_STORE, all);
    if (!send) return cur;  // 소품만 바꿨을 때: 노트북에 보낼 것이 없다
    // pieces는 실제로 입은 조합, from은 추천했던 조합(바꿔 입었을 때만)
    enqueue({ t: "look", day, n: look.n, title: lookName(look), pieces: ids, ...(swapped ? { from: look.pieces } : {}), worn: !!cur.worn, verdict: cur.verdict || null,
      tags: cur.tags || [], blame: cur.verdict === "bad" ? cur.blame : [], memo: cur.verdict ? cur.memo || "" : "", wx });
    return cur;
  };
  return { get, set, actual, extras, swapped: (s = get()) => actual(s).some((id, k) => id !== look.pieces[k]) };
}
// 코디 반응: 입었음(그날 코디만)·좋아·별로와 이유. 누르면 바로 저장되고 잠시 뒤 한 번에 보낸다.
// 별로일 때는 그림(boardEl)의 옷을 눌러 어긋난 옷을 한두 벌 표시한다. 표시가 없으면 이 코디만 덜 보여 준다(Q61)
function reactBar(look, day, canWear, wx, boardEl, st = reactState(look, day, wx)) {
  const root = el("div", { class: "react" });
  const canPlan = !canWear && D.day.when === "Tomorrow" && day === D.day.date;  // 내일 코디에서만 ‘내일 이걸로’(Q52)
  const draw = () => {
    const s = st.get(), ids = st.actual(s), swapped = st.swapped(s);
    const set = (patch) => {
      st.set(patch);
      if (patch.worn) toast(swapped ? "바꿔 입은 대로 남겼어요." : "입었음으로 남겼어요.");
      if ("worn" in patch) document.dispatchEvent(new Event("wornchange"));
      draw();
    };
    const tog = (label, on, fn, cls = "rb") => el("button", { class: cls + (on ? " on" : ""), text: label, onclick: fn, "aria-pressed": on ? "true" : "false" });
    const plan = canPlan && planOf(day), planned = !!plan && planKey(plan.look) === planKey(look);
    const verdict = (v) => () => set({ verdict: s.verdict === v ? null : v, tags: [], blame: [], memo: "", other: false });
    const tags = (s.verdict === "good" ? GOOD_TAGS : BAD_TAGS).filter((t) => t !== "주변 반응" || s.worn);
    const praised = s.verdict === "good" && (s.tags || []).includes("주변 반응");  // 누가 뭐라고 했는지 적는 칸을 바로 연다(Q65)
    const blame = s.blame || [], marking = s.verdict === "bad", other = !!(s.other || s.memo);
    if (boardEl) {
      // 벨트·타이 같은 소품은 표시하지 않는다(배우는 것은 겉옷·상의·하의·신발의 짝). 소품이 문제면 ‘기타’에 적는다
      boardEl.pick = marking ? (id) => (ids.includes(id) ? set({ blame: blame.includes(id) ? blame.filter((x) => x !== id) : [...blame, id].slice(-2) }) : showItem(id)) : null;
      boardEl.classList.toggle("marking", marking);
      boardEl.classList.toggle("has-blame", marking && blame.length > 0);
      for (const node of boardEl.querySelectorAll("[data-id]")) node.classList.toggle("blamed", marking && blame.includes(node.dataset.id));
    }
    const piece = (id) => (ITEMS[id] ? `${ITEMS[id].brand} ${ITEMS[id].cat || ITEMS[id].short}` : id);
    const memo = el("input", { class: "rb-memo", type: "text", maxlength: "80", placeholder: praised ? "누가 뭐라고 했나요? (안 적어도 돼요)" : "직접 적기", value: s.memo || "", "aria-label": "이유 직접 적기" });
    memo.onchange = () => set({ memo: memo.value.trim() });
    const flip = (t) => () => set({ tags: (s.tags || []).includes(t) ? s.tags.filter((x) => x !== t) : [...(s.tags || []), t] });
    root.replaceChildren(...[
      el("div", { class: "rb-row" },
        canWear ? tog(swapped ? "이렇게 입었어요" : "입었음", s.worn, () => set({ worn: !s.worn, tags: (s.tags || []).filter((t) => t !== "주변 반응" || !s.worn) })) : null,
        canPlan ? tog(planned ? "✓ 내일 이걸로" : "내일 이걸로", planned, () => {
          setPlan(day, planned ? null : look);
          toast(planned ? "골라 둔 것을 풀었어요." : "내일 아침 맨 위에 보여 드릴게요.");
          document.dispatchEvent(new Event("planchange"));
        }, "rb rb-plan") : null,
        tog("좋아", s.verdict === "good", verdict("good")),
        tog("별로", s.verdict === "bad", verdict("bad")),
        el("button", { class: "rb rb-more-b", text: "⋯", "aria-label": "더 보기", onclick: () => openSheet("이 코디로", el("div", { class: "menu" },
          el("button", { text: "내 코디로 담기", onclick: () => { saveLook(lookName(look), ids); closeSheet(); toast("옷장 › 입은 코디 아래에 담았어요."); } }),
          el("button", { text: "Claude에게 자세히 묻기 · 문장 복사", onclick: () => { closeSheet(); copy(wornText(ids, lookName(look)) + (s.verdict ? ` 반응: ${s.verdict === "good" ? "좋아" : "별로"} ${(s.tags || []).join("·")}` : ""), "복사했어요. Claude에게 붙여 넣으세요."); } }))) })),
      s.verdict ? el("div", { class: "rb-tags" }, el("span", { class: "rb-q", text: s.verdict === "good" ? "좋았던 점" : "아쉬운 점" }),
        tags.map((t) => tog(t, (s.tags || []).includes(t), flip(t), "rtag")),
        tog("기타", other, () => set({ other: !other, memo: "" }), "rtag")) : null,
      s.verdict && (other || praised) ? memo : null,
      marking && boardEl ? el("p", { class: "rb-hint", text: blame.length ? `어긋난 옷: ${blame.map(piece).join(", ")}. 다시 누르면 풀려요.`
        : "어긋난 옷이 있으면 위 그림에서 한두 벌 눌러 주세요. 안 누르면 이 코디만 덜 보여 드려요." }) : null].filter(Boolean));
  };
  draw();
  if (canPlan) {  // 다른 코디를 고르면 이 코디의 표시도 풀리게
    const onPlan = () => (root.isConnected ? draw() : document.removeEventListener("planchange", onPlan));
    document.addEventListener("planchange", onPlan);
  }
  return root;
}
const wxText = () => `${D.weather.sky} ${Math.round(D.weather.low)}~${Math.round(D.weather.high)}°`;
// 코디 한 판: 옷 다섯 벌을 흰 판 하나에 함께 펼친다(2026-12-17 본인 선택, docs/plan.md Q43).
// 자리마다 [가운데 x, 위 y, 최대 너비, 최대 높이](%). 사진의 여백은 잘라 내고 옷만 자리에 맞춘다.
// 코디 판: 오린 옷을 겹쳐 놓고 점선으로 브랜드·이름을 잇는다(docs/plan.md Q43, 본인이 보낸 참고 양식).
// 좌표는 모두 판 너비의 %다. 판은 4:5라 높이가 125. 옷 크기는 대장의 총장에 맞춰 코트가 니트보다 실제만큼 길다.
const BOARD_H = 125;
const lengthOf = (i, fallback) => +(/총장\s*([\d.]+)/.exec(i.meas || "") || [0, fallback])[1];
function layout(items, extras) {
  const wear = items.filter((i) => i.slot === "outer" || i.slot === "top");  // 겉에서 안쪽 순서: 코트, 재킷, 니트
  const bottom = items.find((i) => i.slot === "bottom"), shoes = items.find((i) => i.slot === "shoes");
  const tie = extras.find((i) => /넥타이/.test(i.name)), belt = extras.find((i) => i !== tie);
  const out = [];
  const tall = (i, fb) => Math.max(38, Math.min(66, lengthOf(i, fb) * 0.62));
  // p: 옷, cx/left/right: 가로 자리, y: 위, h·w: 최대 크기, z: 앞뒤, side·line: 이름표 쪽과 점선 높이
  const put = (p, o) => { if (p && p.cut) out.push({ p, ...o }); };
  if (wear.length >= 3 && tie) {  // 코트·정장·셔츠: 셔츠 앞여밈과 넥타이가 재킷에 가리지 않게 벌린다
    put(wear[0], { left: 21, y: 8, h: tall(wear[0], 95), w: 30, z: 5, side: "l", line: 36 });
    put(wear[1], { cx: 46, y: 12, h: tall(wear[1], 70), w: 29, z: 4, side: "r", line: 19 });
    put(wear[2], { right: 79, y: 20, h: 42, w: 31, z: 3, side: "r", line: 35 });
  } else if (wear.length >= 3) {
    put(wear[0], { left: 23, y: 8, h: tall(wear[0], 95), w: 32, z: 5, side: "l", line: 36 });
    put(wear[1], { cx: 51, y: 12, h: tall(wear[1], 70), w: 34, z: 4, side: "r", line: 19 });
    put(wear[2], { right: 77.5, y: 21, h: tall(wear[2], 68) * 0.94, w: 31, z: 3, side: "r", line: 35 });
  } else if (wear.length === 2) {
    put(wear[0], { left: 21.5, y: 8, h: tall(wear[0], 95), w: 34, z: 5, side: "l", line: 36 });
    put(wear[1], { right: 77.5, y: 13, h: tall(wear[1], 68), w: 33, z: 4, side: "r", line: 30 });
  } else put(wear[0], { left: 21.5, y: 10, h: 50, w: 40, z: 5, side: "l", line: 36 });
  put(tie, { cx: 66, y: 26, h: 27, w: 8, z: 4, side: "r", line: 49, slim: true });
  const alone = wear.length === 1;
  // 벨트와 신발은 겉옷 아래 빈 왼쪽에 놓아 바지와 겹치지 않게 한다(어두운 옷끼리 겹치면 경계가 뭉개진다)
  put(bottom, { cx: alone ? 62.5 : 62, y: alone ? 48 : 56, h: alone ? 64 : 58, w: 30, z: 6, side: "r", line: 84, slim: alone });
  put(belt, { cx: 35, y: 79, h: 12, w: 16, z: 7, side: "l", line: 86 });
  put(shoes, { cx: 34, y: 94, h: 19, w: 25.5, z: 8, side: "l", line: 108, floor: 116 });
  for (const o of out) {
    const ratio = o.p.cut.w / o.p.cut.h;
    o.w = Math.min(o.w, o.h * ratio); o.h = o.w / ratio;
    o.x = o.left ?? (o.right != null ? o.right - o.w : o.cx - o.w / 2);
    if (o.floor) { o.y = o.floor - o.h; if (o.h < 12) o.line = o.y + o.h * 0.65; }  // 납작한 샌들은 점선을 바닥 쪽으로 내린다
    if (o.p === wear[0]) o.slim = true;  // 겉옷 소매와 셔츠 소매 옆 이름표는 좁혀 글자가 옷에 닿지 않게
    if (o.line > o.y + o.h - 3) o.line = o.y + o.h * 0.6;  // 반바지처럼 짧은 옷은 점선도 올린다
  }
  const tied = out.find((o) => o.p === tie), shirt = out.find((o) => o.p.cat === "셔츠");
  if (tied && shirt) { tied.x = shirt.x + shirt.w / 2 - tied.w / 2; tied.y = shirt.y + shirt.h * 0.12; }  // 셔츠 가운데에
  return out;
}
function board(look) {
  const find = (ids) => (ids || []).map((id) => ITEMS[id]).filter(Boolean);
  const items = find(look.pieces), extras = find(look.extras).filter((i) => i.cut), wake = look.wake && look.wake.id;
  if (items.some((i) => !i.cut)) {
    const list = withSuits(items);
    const grid = el("div", { class: "pieces" }, list.map((i, n) => { const b = photo(i); b.dataset.id = i.id;
      b.onclick = () => (grid.pick ? grid.pick(i.id) : grid.menu && !i.isSuit ? grid.menu(i.id, () => zoom(list, n)) : zoom(list, n)); return b; }));
    return grid;
  }
  const spots = layout(items, extras), pc = (v) => `${v}%`, ph = (v) => `${(v / BOARD_H) * 100}%`;
  // 별로를 누른 동안에는 어긋난 옷 표시(reactBar의 pick), 평소에는 보기·바꿔 입기 메뉴(lookCard의 menu)
  const tap = (id) => () => (root.pick ? root.pick(id) : root.menu ? root.menu(id) : showItem(id));
  const root = el("div", { class: "board" },
    spots.map((o) => {
      const to = o.x + o.w * (o.floor ? 0.25 : o.side === "l" ? 0.35 : 0.72);  // 점선은 옷 뒤로 숨는다. 바지 다리 사이로 비치지 않게 바깥쪽에서 끝낸다
      return el("i", { class: "lead", style: `top:${ph(o.line)};` + (o.side === "l" ? `left:10px;right:${pc(100 - to)}` : `left:${pc(to)};right:10px`) });
    }),
    spots.map((o) => {
      const img = el("img", { class: "cut", alt: `${o.p.brand} ${o.p.short}`, "data-k": o.p.cut.k, "data-id": o.p.id, onclick: tap(o.p.id),
        style: `left:${pc(o.x)};top:${ph(o.y)};width:${pc(o.w)};z-index:${o.z}` });
      seen.observe(img);
      return img;
    }),
    spots.map((o) => el("a", { class: `tagline ${o.side}${o.slim ? " slim" : ""}`, style: `bottom:${ph(BOARD_H - o.line)}`, "data-id": o.p.id, onclick: tap(o.p.id) },
      el("b", { text: o.p.brand }), el("span", { text: o.p.short }), o.p.id === wake ? el("em", { text: look.wake.tag || "Wake" }) : null)));
  return root;
}
// 무드 이름을 크게, 색 조합은 작게(docs/plan.md Q47)
const lookName = (look) => (look.mood ? `${look.mood} · ${look.title}` : look.title);
function lookHead(look) {
  const wake = look.wake && ITEMS[look.wake.id];
  return el("div", { class: "mood" },
    el("h3", {}, look.mood || look.title, look.mood ? el("small", { text: look.title }) : null),
    look.line ? el("p", { text: look.line }) : null,
    wake ? el("p", { class: "wake", text: look.wake.say || `잠든 옷 깨우기: ${wake.brand} ${wake.short} (${look.wake.why})` }) : null,
    look.praised ? el("p", { class: "wake", text: `주변 반응이 좋았던 코디예요(${look.praised.date.slice(5).replace("-", ".")}).${look.praised.memo ? " “" + look.praised.memo + "”" : ""}` }) : null);
}
// 왜 이렇게 골랐는지: 참고 룩에서 뽑은 방식 이름과 색·실루엣 한 줄씩(docs/plan.md Q47)
function lookHow(look) {
  if (!look.how || !look.how.length) return null;
  return el("div", { class: "how" }, look.method ? el("p", { class: "way", text: look.method }) : null,
    el("dl", {}, look.how.flatMap(([k, v]) => [el("dt", { text: k }), el("dd", { text: v })])));
}
// 코디 그림의 옷을 눌렀을 때: 보기, 다른 옷으로 바꿔 입기(Q51). 벨트·넥타이도 같은 종류끼리 바꾼다(그림만, 2026-12-23 본인 요청)
const pieceName = (id) => (ITEMS[id] ? `${ITEMS[id].brand} ${accKind(ITEMS[id]) || ITEMS[id].cat || ITEMS[id].short}` : id);
function pieceMenu(look, st, id, view, redraw, past) {
  const s = st.get(), item = ITEMS[id], kind = item ? accKind(item) : "";
  const key = kind ? "acc" : "swap", swap = s[key] || {};
  const orig = (kind ? look.extras || [] : look.pieces).find((p) => (swap[p] || p) === id);
  const open = () => (view ? view() : showItem(id));
  if (!orig || !item) return open();
  const change = (to) => { const next = { ...swap }; if (to === orig) delete next[orig]; else next[orig] = to; st.set({ [key]: next }, !kind); closeSheet(); redraw(); };
  const pick = () => {
    const worn = [...st.actual(s), ...st.extras(s)];
    const list = D.items.filter((i) => i.slot === item.slot && (!kind || (accKind(i) === kind && i.cut)) && i.status === "보유" && !i.twin && i.id !== id && (i.id === orig || !worn.includes(i.id)))
      .sort((a, b) => (b.id === orig) - (a.id === orig) || FAM_ORDER.indexOf(a.fam) - FAM_ORDER.indexOf(b.fam) || a.L - b.L);
    const say = !list.length ? `바꿀 수 있는 다른 ${kind || "옷"}${kind ? "가" : "이"} 없어요.`
      : kind ? `바꿀 ${kind}를 골라 주세요. 그림이 그 ${kind}로 바뀌어요. 소품은 착용 기록에는 남지 않아요.`
        : past ? "실제로 입은 옷을 골라 주세요. 그림이 바뀌고 ‘이렇게 입었어요’를 누르면 그 조합으로 기록돼요." : "바꿔 볼 옷을 골라 주세요. 그림이 그 옷으로 바뀌어요.";
    openSheet(`${kind || SLOT_KO[item.slot]} 바꾸기`, [
      el("p", { class: "small", style: "margin-top:12px", text: say }),
      el("div", { class: "pick-grid" }, list.map((i) => cell(i, () => change(i.id)))),
    ]);
  };
  openSheet(pieceName(id), el("div", { class: "menu" },
    el("button", { text: `이 ${kind || "옷"} 보기`, onclick: () => { closeSheet(); open(); } }),
    el("button", { text: kind ? `다른 ${kind}로 바꾸기` : past ? "다른 옷으로 바꿔 입었어요" : "다른 옷으로 바꿔 보기", onclick: pick }),
    orig !== id && ITEMS[orig] ? el("button", { text: `추천대로 되돌리기 · ${pieceName(orig)}`, onclick: () => change(orig) }) : null));
}
// 코디 카드. 바꿔 입은 옷이 있으면 그 조합으로 그리고, 추천 설명 대신 무엇을 바꿨는지 적는다
function lookCard(look, day = D.day.date, canWear = D.day.when === "Today", wx = wxText()) {
  const st = reactState(look, day, wx), card = el("div", { class: "look" });
  const draw = () => {
    const s = st.get(), ids = st.actual(s), swapped = st.swapped(s), acc = st.extras(s);
    // 바꾼 것: 옷이 바뀌면 추천 설명이 맞지 않아 빼고, 벨트·넥타이만 바뀌면 설명은 그대로 둔다
    const moved = [...look.pieces.map((id, k) => [id, ids[k]]), ...(look.extras || []).map((id, k) => [id, acc[k]])].filter(([was, now]) => was !== now);
    const pieces = board({ ...look, pieces: ids, extras: acc });
    pieces.menu = (id, view) => pieceMenu(look, st, id, view, draw, canWear);
    card.replaceChildren(...[lookHead(look), pieces,
      moved.length ? el("p", { class: "note swapped", text: (canWear ? "바꿔 입음 · " : "바꿔 봄 · ") + moved.map(([was, now]) => `${pieceName(was)} → ${pieceName(now)}`).join(", ") }) : null,
      swapped ? null : lookHow(look),
      !swapped && look.note ? el("p", { class: "note", text: look.note }) : null,
      reactBar(look, day, canWear, wx, pieces, st)].filter(Boolean));
  };
  draw();
  return card;
}
// 나머지 무드: 이름을 누르면 그 무드의 코디 한 벌이 열린다
function moreMoods() {
  if (!D.more || !D.more.length) return null;
  const row = el("div", { class: "moods" }), box = el("div", {});
  const draw = (open) => {
    row.replaceChildren(...D.more.map((l) => el("button", { class: l === open ? "on" : "", text: l.mood, "aria-pressed": l === open ? "true" : "false",
      onclick: () => draw(l === open ? null : l) })));
    box.replaceChildren(...(open ? [lookCard(open)] : []));
  };
  draw(null);
  return el("section", {}, sec("More Moods", "다른 무드로 입고 싶다면"), row, box);
}
function fold(title, kids) { return el("details", { class: "fold" }, el("summary", { text: title }), kids); }
// 신상품에 누른 표시(Q73): 관심은 구매 › 관심 목록에 모이고, 관심 없음은 다음 갱신부터 목록에서 빠진다
const PASS_WHY = ["취향 아님", "비슷한 옷 있음", "가격", "지금은 필요 없음"];
function shopMark(p) {
  return load(SHOP_STORE, {})[p.url] || { v: (D.newin.wish || []).some((w) => w.url === p.url) ? "관심" : "", why: "" };
}
function setShopMark(p, v, why = "") {
  const all = load(SHOP_STORE, {});
  all[p.url] = { v, why, at: nowIso(), card: { shop: p.shop, brand: p.brand, name: p.name, price: p.price, url: p.url, img: p.img || "" } };
  const old = new Date(Date.now() - 90 * 864e5).toISOString();  // 푼 표시도 노트북 갱신이 따라올 때까지는 남겨 둔다
  for (const k of Object.keys(all)) if (all[k].at < old) delete all[k];
  keep(SHOP_STORE, all);
  enqueue({ t: "shop", id: p.url, v, why, shop: p.shop, brand: p.brand, name: p.name, price: p.price });
  document.dispatchEvent(new Event("shopchange"));
}
function wishList() {
  const local = load(SHOP_STORE, {}), seen = new Set(), out = [];
  for (const w of D.newin.wish || []) {
    seen.add(w.url);
    if (!local[w.url] || local[w.url].v === "관심") out.push(w);
  }
  for (const [url, m] of Object.entries(local)) if (m.v === "관심" && !seen.has(url) && m.card) out.push({ ...m.card, note: "방금 담음" });
  return out;
}
function newRow(p) {
  const box = el("div", { class: "ph contain" });
  if (p.img) {
    const img = el("img", { alt: p.name, loading: "lazy", referrerpolicy: "no-referrer", src: p.img });
    img.onload = () => img.classList.add("on");
    box.append(img);
  }
  const marks = [];
  if (p.fit && p.fit.size) marks.push(el("span", { class: "mark" + (p.soldout ? " out" : ""), text: `추정 ${p.fit.size}` }));
  if (p.tag) marks.push(el("span", { class: "mark soft", text: p.tag }));
  if (p.standing) marks.push(el("span", { class: "mark soft", text: p.standing }));
  if (p.colors > 1) marks.push(el("span", { class: "mark soft", text: `색 ${p.colors}가지` }));
  if (p.gap) marks.push(el("span", { class: "mark fill", text: `빈자리 · ${p.gap}` }));
  if (p.tone) marks.push(el("span", { class: "mark soft", text: p.tone }));
  if (p.change) marks.push(el("span", { class: "mark", text: p.change }));
  if (p.note) marks.push(el("span", { class: "mark soft", text: p.note }));
  const open = (...kids) => el("a", { href: p.url, target: "_blank", rel: "noopener noreferrer" }, kids);
  const chip = (label, on, fn) => el("button", { class: "rtag" + (on ? " on" : ""), type: "button", text: label, onclick: fn, "aria-pressed": on ? "true" : "false" });
  const root = el("div", { class: "row" + (p.why ? " pick" : "") });
  const draw = () => {
    const m = shopMark(p), like = m.v === "관심", pass = m.v === "관심 없음";
    root.classList.toggle("passed", pass);
    root.replaceChildren(open(box), el("div", {},
      open(el("div", { class: "meta", text: `${p.shop} · ${p.brand}` }), el("div", { class: "title", text: p.name }), el("div", { class: "price", text: won(p.price) })),
      marks.length ? el("div", { class: "marks" }, marks) : null,
      p.why ? el("div", { class: "why", text: p.why }) : null,
      el("div", { class: "nb-row" },
        chip(like ? "✓ 관심" : "관심", like, () => { setShopMark(p, like ? "" : "관심"); if (!like) toast("구매 › 관심 목록에 담았어요."); draw(); }),
        chip("관심 없음", pass, () => { setShopMark(p, pass ? "" : "관심 없음"); draw(); })),
      pass ? el("div", { class: "rb-tags nb-why" }, el("span", { class: "rb-q", text: "이유" }),
        PASS_WHY.map((w) => chip(w, m.why === w, () => { setShopMark(p, "관심 없음", m.why === w ? "" : w); draw(); }))) : null));
  };
  draw();
  return root;
}
function today() {
  const fresh = D.newin.picks.filter((p) => p.img && shopMark(p).v !== "관심 없음");
  // 어젯밤 골라 둔 코디(Q52): 아침 갱신에 같은 조합이 있으면 그것을, 없으면 골라 둘 때 적어 둔 것을 맨 위에
  const plan = D.day.when === "Today" ? planOf(D.day.date) : null;
  const picked = plan ? D.looks.find((l) => planKey(l) === planKey(plan.look)) || plan.look : null;
  const rest = picked ? D.looks.filter((l) => l !== picked) : D.looks;
  // 표지의 제목은 실제로 입은 코디를 따른다(Q78): ‘입었음’을 누른 코디 > 어젯밤 골라 둔 코디 > 첫 코디
  const headLook = () => (D.day.when === "Today" ? [...D.looks, ...(D.more || [])].find((l) => reactState(l, D.day.date, "").get().worn) : null) || picked || D.looks[0];
  return [
    cover(headLook(), headLook),
    tripSection(),
    earlierSection(),
    picked ? el("section", {}, sec("Picked", "어젯밤 골라 둔 코디"), planNote(plan, picked), lookCard(picked)) : null,
    rest[0] ? el("section", {}, sec("The Look", picked ? "오늘의 다른 코디" : D.day.when === "Today" ? "오늘의 코디" : "내일의 코디"), rest.map((look) => lookCard(look)),
      el("p", { class: "cap2 after", text: D.day.when === "Today" ? "한두 벌을 다르게 입었다면 그림에서 그 옷을 눌러 바꿔 주세요. 바꾼 조합으로 기록하고 다음 추천에 반영해요."
        : "그림에서 옷을 누르면 다른 옷으로 바꿔 볼 수 있어요. ‘내일 이걸로’를 눌러 두면 내일 아침 맨 위에 보여요." })) : null,
    moreMoods(),
    fresh.length ? el("section", {}, sec("New In", "볼 만한 신상품", String(D.newin.picks.length)),
      el("div", { class: "newstrip" }, fresh.slice(0, 3).map((p) => el("a", { href: p.url, target: "_blank", rel: "noopener noreferrer" },
        (() => { const box = el("div", { class: "ph" }); if (p.img) { const img = el("img", { alt: p.name, loading: "lazy", referrerpolicy: "no-referrer", src: p.img }); img.onload = () => img.classList.add("on"); box.append(img); } return box; })(),
        el("div", { class: "brand", text: p.brand }), el("div", { class: "price", text: won(p.price) })))),
      el("a", { class: "more", href: "#buy/new", text: "신상품 전체 →" })) : null,
    colophon(),
  ];
}
// 출장·여행 카드(Q55): Claude에게 말한 여행의 날짜별 코디와 짐. 노트북이 꺼져 있어도 여행 내내 보이게 한 번에 싣는다.
// 날짜별 코디는 오늘의 코디와 같은 카드라 옷을 눌러 바꿀 수 있고, 그날부터 ‘입었음’을 누를 수 있다.
function tripSection() {
  const t = D.trip;
  if (!t) return null;
  const real = nowIso().slice(0, 10), row = el("div", { class: "moods" }), box = el("div", {});
  const draw = (open) => {
    row.replaceChildren(...t.days.map((d) => el("button", { class: d === open ? "on" : "", text: d.tab, "aria-pressed": d === open ? "true" : "false",
      onclick: () => draw(d === open ? null : d) })));
    box.replaceChildren(...(open ? [lookCard(open.look, open.date, open.date <= real, open.wx)] : []));
  };
  draw(t.days.find((d) => d.date === real) || t.days.find((d) => d.date === D.day.date) || null);
  const pack = fold(`챙길 것 ${t.pack.length}가지`, el("div", { class: "pieces" }, t.pack.map((id) => el("div", {}, tastePhoto(id),
    el("div", { class: "cap" }, el("div", { class: "brand", text: ITEMS[id].brand }), el("div", { class: "name", text: accKind(ITEMS[id]) || ITEMS[id].cat }))))));
  pack.open = real < t.start;  // 떠나기 전에는 짐 목록을 펴 둔다
  return el("section", { class: "trip" }, sec("Trip", t.title), el("p", { class: "note", text: t.lead }), row, box, pack, four(t.notes),
    el("p", { class: "cap2 after", text: `날씨: ${t.source}` }));
}
// 자기 전(내일 코디가 뜬 뒤) 맨 위에서 묻는다: 오늘 아침 코디 가운데 입은 것을 고르고, 다르게 입은 옷은 바꾼다(Q51)
function earlierSection() {
  const e = D.earlier;
  if (!e || !e.looks || !e.looks.length) return null;
  const plan = planOf(e.date);
  const looks = plan && !e.looks.some((l) => planKey(l) === planKey(plan.look)) ? [plan.look, ...e.looks] : e.looks;
  const row = el("div", { class: "moods" }), box = el("div", {});
  const worn = (look) => !!reactState(look, e.date, e.wx || "").get().worn;
  const draw = (open) => {
    row.replaceChildren(...looks.map((l) => el("button", { class: l === open ? "on" : "", text: (worn(l) ? "✓ " : "") + (l.mood || l.title), "aria-pressed": l === open ? "true" : "false",
      onclick: () => draw(l === open ? null : l) })));
    box.replaceChildren(...(open ? [lookCard(open, e.date, true, e.wx || ""),
      el("p", { class: "cap2 after", text: "다르게 입은 옷은 그림에서 눌러 바꾼 뒤 ‘이렇게 입었어요’를 눌러 주세요." })] : []));
  };
  draw(null);
  return el("section", {}, sec("Worn Today?", `오늘(${e.label})은 이렇게 입으셨나요?`), row, box);
}
function colophon() {
  return el("p", { class: "colophon" }, `${D.built} 갱신 · 날씨 ${D.weather.source} · 화면 ${BUILD}`, el("br"), connLine());
}

// ── 신상품 ──────────────────────────────────────────────────────────────
function newView() {
  const n = D.newin;
  const shops = Object.entries(n.checked).map(([s, t]) => `${s} ${md(t)}`).join(" · ");
  const shelfByShop = {};
  for (const p of n.shelf) (shelfByShop[p.shop] ||= []).push(p);
  return [
    sec("New In", "매장 4곳 · 지난 7일", n.picks.length ? String(n.picks.length) : null), buySeg("#buy/new"),
    el("p", { class: "small", text: `마지막 확인 ${shops}` }),
    el("p", { class: "small", text: "이번 주 새 상품 · " + Object.entries(n.week).map(([shop, count]) => `${shop} ${count}`).join(" · ") }),
    sub("볼 만한 것"),
    n.picks.length ? n.picks.map(newRow) : empty("Nothing to pick yet.", "이번 주에는 볼 만한 새 상품이 없어요. 매일 20시에 매장 4곳을 확인해요."),
    el("p", { class: "cap2 after", text: "자주 사는 매장(어드레서·샌프란시스코마켓·아티지)을 먼저 보고, 관심 브랜드와 가진 브랜드, 요즘 사는 색을 골랐어요. 내 사이즈가 품절인 것과 튀는 색은 뺐고, 같은 색 옷을 몇 벌 가졌는지 적었어요. 색만 다른 상품은 한 장으로 묶었어요. ‘관심’은 관심 목록에 모이고, ‘관심 없음’은 다음 갱신부터 빠져요." }),
    n.rest.length ? fold(`나머지 새 상품 · ${n.rest_total}`, [n.rest.map(newRow),
      n.rest_total > n.rest.length ? el("p", { class: "cap2 after", text: `${n.rest_total}개 가운데 ${n.rest.length}개만 보여요.` }) : null]) : null,
    n.standing && n.standing.length ? fold(`새 상품은 아니지만 신상품 칸에 있는 것 · ${n.standing.length}`, n.standing.map(newRow)) : null,
    sub("내 옷장과 맞는 것"),
    n.matches.length ? n.matches.map(newRow) : empty("No match today.", `빈자리(${D.gaps.holes.map((h) => h.what || `${h.ko} ${h.row}`).join(", ") || "없음"})와 맞는 상품이 아직 없어요.`),
    n.changes.length ? [sub("재입고 · 가격 변화"), n.changes.map(newRow)] : null,
    n.out.length ? fold(`걸러낸 것 · ${n.out_total}`, n.out.map(newRow)) : null,
    sub(`관심 브랜드 진열 중 · ${n.shelf_total}`),
    Object.entries(shelfByShop).map(([shop, rows]) => [
      el("div", { class: "small", style: "margin-top:10px", text: shop }),
      el("ul", { class: "shelf" }, rows.map((p) => el("li", {},
        el("a", { href: p.url, target: "_blank", rel: "noopener noreferrer" }, el("div", { class: "b", text: p.brand }), el("div", { class: "n", text: p.name })),
        el("span", { class: "p", text: won(p.price) })))),
    ]),
    colophon(),
  ];
}

// ── 트렌드 ──────────────────────────────────────────────────────────────
// 트렌드 탭 안의 두 화면: 소식 / 참고 룩
const dots = (s) => s.split("-").map(Number).join(".");
function readsSeg(on) {
  const link = (h, t, i) => el("a", { href: h, class: on === h ? "on" : "" }, t, i ? el("i", { text: i }) : null);
  const now = (D.refs || [])[0];
  return el("nav", { class: "seg" }, link("#reads", "소식"), link("#reads/looks", "참고 룩", now ? String(now.items.length) : ""));
}
// 참고 룩(Q75): 바깥에서 찾은 코디를 가진 옷으로 옮긴 것. 남의 사진은 싣지 않고 원본 링크와 글만 둔다.
// ‘이거 좋아’를 누른 룩만 다음 갱신부터 오늘 탭의 새 시도에 들어간다
function refMark(l) {
  const m = load(REF_STORE, {})[l.id];
  return m ? m.v : l.mark || "";
}
function setRefMark(l, v) {
  const all = load(REF_STORE, {});
  all[l.id] = { v, at: nowIso() };
  keep(REF_STORE, all);
  enqueue({ t: "ref", id: l.id, v, title: l.title });
}
function refCard(l) {
  const box = el("article", { class: "news ref" });
  const draw = () => {
    const mark = refMark(l);
    const btn = (v, text) => el("button", { class: "btn " + (mark === v ? "fill" : "ghost"), type: "button", text,
      "aria-pressed": String(mark === v), onclick: () => { setRefMark(l, mark === v ? "" : v); draw(); } });
    box.replaceChildren(...[
      el("div", { class: "news-k" }, el("span", { text: l.mood }), mark ? el("b", { text: mark }) : null),
      el("h3", { text: l.title }),
      el("div", { class: "how" }, l.way ? el("p", { class: "way", text: l.way }) : null,
        el("dl", {}, [["입은 것", l.wear], ["색", l.color], ["실루엣", l.shape], ["고른 이유", l.why]]
          .flatMap(([k, v]) => [el("dt", { text: k }), el("dd", { text: v })]))),
      el("ul", { class: "news-src" }, el("li", {}, el("a", { href: l.source.url, target: "_blank", rel: "noopener noreferrer" },
        el("span", { text: `원본 보기: ${l.source.title} · ${l.source.where}` }),
        el("small", { text: `${l.source.name} · ${dots(l.source.date)}` })))),
      el("div", { class: "news-mine" }, el("h4", { text: "내 옷으로 옮기면" }), el("p", { text: l.mine_note }),
        l.mine.length ? tastePics(l.mine) : null,
        l.missing.length ? el("p", { class: "ref-miss", text: "없는 옷: " + l.missing.map((m) => m.what).join(", ") }) : null),
      el("div", { class: "nb-row" }, btn("좋아", "이거 좋아"), btn("별로", "별로")),
      mark === "좋아" ? el("p", { class: "small ref-next", text: "다음 갱신부터 오늘 탭의 새 시도에 넣어 볼게요." })
        : mark === "별로" ? el("p", { class: "small ref-next", text: "이 룩은 빈자리 계산에서도 빼 둘게요." }) : null].filter(Boolean));
  };
  draw();
  return box;
}
function refsView() {
  const [now, ...past] = D.refs || [];
  if (!now) return [sec("Looks", "참고 룩"), readsSeg("#reads/looks"), empty("Nothing yet.", "아직 찾아 둔 참고 룩이 없어요."), colophon()];
  return [
    sec("Looks", `참고 룩 · ${dots(now.asof)}`, String(now.items.length)), readsSeg("#reads/looks"),
    el("section", {}, el("p", { class: "lede", text: now.base }), now.note ? el("p", { class: "small", text: now.note }) : null,
      now.items.map(refCard)),
    past.length ? el("section", {}, sec("Before", "지난 참고 룩"), past.map((b) => el("details", { class: "nb-more" },
      el("summary", {}, el("div", { class: "nm", text: b.items.map((l) => l.title).join(" · ") }), el("span", { text: dots(b.asof) })),
      b.items.map(refCard)))) : null,
    colophon(),
  ];
}
function readsView() {
  const [week, ...past] = D.trends;
  if (!week) return [sec("Trend", "이번 주 트렌드"), readsSeg("#reads"), empty("Quiet week.", "아직 정리한 소식이 없어요."), colophon()];
  const day = dots;
  const news = (n) => el("article", { class: "news" },
    el("div", { class: "news-k" }, el("span", { text: n.kind }), el("b", { text: n.take })),
    el("h3", { text: n.title }),
    el("p", { class: "note", text: n.change }),
    el("div", { class: "news-mine" }, el("h4", { text: "내 옷장에서는" }), el("p", { text: n.mine }), n.picks.length ? tastePics(n.picks) : null),
    el("ul", { class: "news-src" }, n.sources.map((s) => el("li", {}, el("a", { href: s.url, target: "_blank", rel: "noopener noreferrer" },
      el("span", { text: s.title }), el("small", { text: `${s.name} · ${day(s.date)}` }))))));
  return [
    sec("Trend", `이번 주 트렌드 · ${day(week.asof)}`), readsSeg("#reads"),
    el("section", {}, week.note ? el("p", { class: "lede", text: week.note }) : null,
      week.items.length ? week.items.map(news) : empty("Quiet week.", "이번 주에는 남길 만한 소식이 없었어요.")),
    past.length ? el("section", {}, sec("Before", "지난 소식"), past.map((w) => el("details", { class: "nb-more" },
      el("summary", {}, el("div", { class: "nm", text: w.items.map((n) => n.title).join(" · ") || "남길 소식이 없던 주" }), el("span", { text: day(w.asof) })),
      w.items.map(news)))) : null,
    colophon(),
  ];
}

// ── 취향 ────────────────────────────────────────────────────────────────
// 숫자는 노트북이 대장에서 세고, 글은 옷을 등록할 때 Claude가 쓴다(stylist/taste.json)
const anyItem = (id) => ITEMS[id] || D.buying.pending.find((p) => p.id === id);
const month = (w) => (w || "").split("-").map((v, k) => +v + (k ? "월" : "년")).join(" ");
function tastePhoto(id) {
  const i = anyItem(id), box = photo(i);
  box.onclick = () => (ITEMS[id] ? showItem(id) : i.img && zoom([i]));  // 아직 안 온 옷은 자세히 볼 기록이 없어 사진만 키운다
  return box;
}
const tastePics = (ids) => el("div", { class: "pieces" }, ids.map((id) => el("div", {}, tastePhoto(id),
  el("div", { class: "cap" }, el("div", { class: "brand", text: anyItem(id).brand })))));
// 프로필 탭 안의 세 화면: 몸 / 사이즈 / 색
function profileSeg(on) {
  const link = (h, t) => el("a", { href: h, class: on === h ? "on" : "" }, t);
  return el("nav", { class: "seg" }, link("#profile", "몸"), link("#profile/size", "사이즈"), link("#profile/colour", "색"));
}
const palBar = (label, g) => [el("p", {}, label, el("span", { text: `${g.n}벌` })),
  el("div", { class: "palette", role: "img", "aria-label": g.colors.map((c) => `${c.ko} ${c.n}벌`).join(", ") },
    g.colors.map((c) => el("span", { style: `flex:${c.n};background:${c.hex}`, title: `${c.ko} ${c.n}벌` })))];
const four = (lines) => el("dl", { class: "four" }, lines.map(([k, v]) => el("div", {}, el("dt", { text: k }), el("dd", { text: v }))));

// 점 띠: 점 하나가 옷 한 벌. 같은 값은 위로 쌓고, 누르면 그 옷이 열린다. ref는 몸 치수를 긋는 세로 선.
function dotStrip(dots, axis, ref, unit) {
  const pos = (v) => `${((v - axis[0]) / (axis[1] - axis[0])) * 100}%`;
  const seen = {};
  const marks = dots.map(([v, id]) => {
    const k = (seen[v] = (seen[v] || 0) + 1), i = ITEMS[id], name = i ? `${i.brand} ${i.name}` : id;
    return el("button", { class: "dot", type: "button", style: `left:${pos(v)};bottom:${5 + (k - 1) * 13}px`,
      title: `${name} · ${unit} ${v}`, "aria-label": `${name}, ${unit} ${v}`, onclick: () => ITEMS[id] && showItem(id) });
  });
  const ticks = [];
  for (let v = axis[0]; v <= axis[1]; v += axis[2] || 5) ticks.push(el("span", { style: `left:${pos(v)}`, text: String(v) }));
  return [el("div", { class: "strip", style: `height:${14 + Math.max(...Object.values(seen)) * 13}px` },
    ref != null ? el("i", { class: "ref", style: `left:${pos(ref)}` }) : null, marks),
    el("div", { class: "axis", "aria-hidden": "true" }, ticks)];
}
function svg(tag, attrs = {}, ...kids) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) node.setAttribute(k, v);
  for (const kid of kids.flat()) if (kid != null) node.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return node;
}
// 치수 도식: 실제 몸 모양이 아니라 어디를 잰 값인지 보여 주는 표준 도식. 굵은 선이 잰 자리다.
const FIGURE = {
  body: "M162,62 L126,74 L116,150 L108,228 L120,230 L130,152 L138,98 L140,168 L134,214 L140,300 L146,384 L160,384 L170,232 "
    + "L180,384 L194,384 L200,300 L206,214 L200,168 L202,98 L210,152 L220,230 L232,228 L224,150 L214,74 L178,62 M163,62 L163,53 M177,62 L177,53",
  // 부위: [잰 자리(선), 점선인지, 이름표를 둘 쪽, 이름표 높이]
  marks: {
    "화장": ["M170,58 L122,70 L112,150 L104,228", true, "l", 62],
    "가슴둘레": ["M138,104 L202,104", false, "l", 104],
    "배둘레": ["M140,160 L200,160", false, "l", 160],
    "힙둘레": ["M134,212 L206,212", false, "l", 212],
    "아웃심": ["M132,168 L126,214 L132,300 L138,384", false, "l", 300],
    "목둘레": ["M161,57 L179,57", false, "r", 38],
    "어깨너비": ["M127,80 L213,80", false, "r", 84],
    "소매기장": ["M222,72 L232,150 L240,226", false, "r", 150],
    "안기장": ["M176,238 L185,384", false, "r", 300],
  },
};
function bodyFigure(tiles) {
  const drawn = tiles.filter((t) => FIGURE.marks[t.k]);
  const parts = drawn.flatMap((t) => {
    const [d, dash, side, y] = FIGURE.marks[t.k], left = side === "l";
    const at = d.match(/(-?[\d.]+),(-?[\d.]+)/g).map((pair) => pair.split(",").map(Number));
    // 이음선: 잰 선이 이름표 높이를 지나면 그 자리로 곧게, 아니면 이름표 쪽 끝으로
    let end = at.reduce((a, b) => (left ? b[0] < a[0] : b[0] > a[0]) ? b : a);
    for (let k = 1; k < at.length; k++) {
      const [x1, y1] = at[k - 1], [x2, y2] = at[k];
      if (y1 !== y2 && (y - y1) * (y - y2) <= 0) end = [x1 + ((x2 - x1) * (y - y1)) / (y2 - y1), y];
    }
    return [svg("path", { d, class: "mk" + (dash ? " dash" : "") }),
      svg("path", { d: `M${left ? 70 : 270},${y} L${end[0].toFixed(1)},${end[1]}`, class: "ld" }),
      svg("text", { x: left ? 6 : 334, y: y - 5, class: "k", "text-anchor": left ? "start" : "end" }, t.k),
      svg("text", { x: left ? 6 : 334, y: y + 17, class: "n", "text-anchor": left ? "start" : "end" }, t.v)];
  });
  return el("div", { class: "figure" }, svg("svg", { viewBox: "0 0 340 400", role: "img",
    "aria-label": "신체 치수 도식. " + tiles.map((t) => `${t.k} ${t.v}`).join(", ") },
    svg("circle", { cx: 170, cy: 36, r: 17, class: "out" }), svg("path", { d: FIGURE.body, class: "out" }), parts),
    tiles.length > drawn.length ? el("p", { class: "cap2", text: tiles.filter((t) => !FIGURE.marks[t.k]).map((t) => `${t.k} ${t.v}`).join(" · ") }) : null);
}
const meNum = (v) => String(v).replace(/\.0$/, "");
const twoLines = (a) => a.map((line, k) => [k ? el("br") : null, line]).flat();
// 원칙 하나: 무엇을 위한 것인지, 원칙, 내 옷으로 만든 예시 한 벌
const fixRow = (r, k) => el("article", { class: "stage fix" },
  el("div", { class: "lab", text: r.aim ? `${k + 1} · ${r.aim}` : String(k + 1) }), el("h3", { text: r.title }),
  el("p", { class: "rd", text: r.text }), lookRow(r.look),
  r.line ? el("p", { class: "cap2 after", text: "이 예시: " + r.line }) : null);

// 내 생각 한 가지: 본인이 말한 것, 그것을 기준과 평균에 대어 본 판단, 수치가 뒷받침하는지
const viewRow = (r) => el("article", { class: "view" },
  el("div", { class: "view-h" }, el("h4", { text: r.k }), el("span", { class: "verdict " + r.kind, text: r.verdict })),
  el("div", { class: "said" }, el("div", { class: "lab", text: "내 생각" }), el("p", { text: r.said })),
  el("div", { class: "fact" }, el("div", { class: "lab", text: "수치로 보면" }), el("p", { class: "rd", text: r.fact })));

function profileView() {
  const m = D.taste.me, b = m.body, sh = m.shape, pt = m.points, fx = m.fixes, vw = m.views;
  const points = (rows) => el("dl", { class: "four pts" }, rows.map(([k, v, src]) =>
    el("div", {}, el("dt", { text: k }), el("dd", {}, v, el("small", { text: src })))));
  return [profileSeg("#profile"),
    el("section", { class: "diag" }, sec("Body", "내 몸"),
      el("h1", { text: `${b.height}cm, ${b.weight}kg.` }),
      el("p", { class: "note", text: b.note }),
      el("p", { class: "cap2 after", text: b.note_from }),
      bodyFigure(b.tiles),
      el("p", { class: "cap2 after", text: `${b.asof.replaceAll("-", ".")} · ${b.source} 단위는 cm예요. 그림은 어디를 잰 값인지 보여 주는 도식이에요.` }),
      el("p", { class: "cap2", text: "아직 없는 치수: " + b.missing.join(", ") }),
      b.inbody ? [sub(b.inbody.title), points(b.inbody.rows), el("p", { class: "cap2 after", text: b.inbody.source })] : null,
      b.alert ? el("p", { class: "rd me-alert", text: b.alert }) : null,
      b.history.length ? [sub("변화 기록"), el("dl", { class: "four" }, b.history.map((h) => el("div", {}, el("dt", { text: h.k }),
        el("dd", { text: h.rows.map(([day, v]) => `${day.replaceAll("-", ".")} ${v}${h.unit}`).join(" → ") }))))]
        : el("p", { class: "cap2", text: b.history_note })),
    vw ? el("section", {}, sec("Check", "내 생각을 수치로"),
      el("p", { class: "lede", text: vw.text }),
      el("div", { class: "views" }, vw.rows.map(viewRow)),
      el("p", { class: "cap2 after", text: vw.source })) : null,
    el("section", { class: "diag" }, sec("Shape", "장점과 단점"),
      el("h1", {}, twoLines(sh.title)),
      el("p", { class: "note", text: sh.text }),
      sub(pt.good_title), points(pt.good),
      sub(pt.care_title), points(pt.care)),
    el("section", {}, sec("Balance", "보완하는 법"),
      el("p", { class: "lede", text: fx.text }),
      fx.rows.map(fixRow)),
    el("section", { class: "diag" }, sec("Reading", "숫자로 본 체형"),
      fold("숫자와 근거 펼쳐 보기", [  // 위의 판단을 받치는 숫자라 접어 둔다(Q77)
        four(sh.rows),
        sub(sh.proof_title),
        el("ul", { class: "me-list" }, sh.proof.map((line) => el("li", { text: line }))),
        sub(sh.tips_title),
        four(sh.tips),
        el("p", { class: "cap2 after", text: sh.source })]))];
}
function sizeView() {
  const m = D.taste.me, s = m.sizes, f = m.fit, n = meNum;
  const fitRow = (r, axis, ref, small) => el("div", { class: "fitrow" },
    el("div", { class: "fit-h" }, el("h4", { text: r.label }), el("span", { text: `잘 맞는 옷 ${r.n}벌` })),
    el("p", { class: "fit-n" }, el("b", { text: r.lo === r.hi ? n(r.lo) : `${n(r.lo)}~${n(r.hi)}` }), el("small", { text: small })),
    dotStrip(r.dots, axis, ref, ref != null ? "가슴 단면" : "허리 단면"));
  const plus = (v) => (v > 0 ? "+" : "") + n(v);
  const open = (b) => openSheet(b.brand, el("div", { class: "pick-grid" }, b.ids.map((id) => ITEMS[id]).filter(Boolean).map((i) => cell(i))));
  return [profileSeg("#profile/size"),
    s ? el("section", {}, sec("Sizes", "브랜드별 내 사이즈"),
      el("p", { class: "lede", text: s.lede }),
      el("p", { class: "cap2 legend", text: s.legend }),
      el("div", { class: "brands" }, s.brands.map((b) => el("button", { class: "brow", type: "button", onclick: () => open(b) },
        el("span", { class: "brow-h" }, el("b", { text: b.brand }), el("i", { text: `${b.n}개` })),
        b.rows.map(([slot, sizes]) => el("span", { class: "brow-l" }, el("em", { text: slot }),
          el("span", {}, sizes.map(([size, marks]) => el("span", { class: "sz" }, size, el("i", { text: marks }))))))))),
      el("details", { class: "fold" }, el("summary", { text: `한 개뿐인 브랜드 ${s.singles.length}곳` }),
        el("div", { class: "singles" }, s.singles.map((x) => el("button", { type: "button", onclick: () => ITEMS[x.id] && showItem(x.id) },
          el("b", { text: x.brand }), el("span", {}, `${x.slot} ${x.size}`, el("i", { text: x.mark })))))),
      el("p", { class: "cap2 after", text: s.caption })) : null,
    el("section", {}, sec("Fit", "잘 맞는 옷의 실측"),
      el("p", { class: "lede", text: f.lede }),
      f.rows.map((r) => fitRow(r, f.axis, f.half, `가운데 ${n(r.mid)} · 가슴둘레 ${n(f.chest)}보다 ${plus(r.ease[0])}~${plus(r.ease[1])}`)),
      el("p", { class: "cap2 after", text: f.caption }),
      f.pants ? [
        fitRow(f.pants, f.pants.axis.concat(1), null, `허리 단면 · 가운데 ${n(f.pants.mid)}`),
        el("p", { class: "rd", text: `길이를 맞춘 슬랙스 ${f.pants.inseam[2]}벌의 인심은 ${n(f.pants.inseam[0])}~${n(f.pants.inseam[1])}이고, 내 안기장은 ${n(f.pants.leg)}예요.` }),
        el("p", { class: "cap2 after", text: f.pants.note })] : null)];
}
function colourView() {
  const c = D.taste.me.colour, t = c.tone;
  const thumbs = (ids) => el("div", { class: "row6" }, ids.map((id) => ITEMS[id]).filter(Boolean).map((i) => {
    const box = photo(i); box.onclick = () => showItem(i.id); return box; }));
  const have = (w) => (w.ids.length ? `겉옷·상의 ${w.ids.length}벌` : t.wish_none) + (w.acc ? ` · 소품 ${w.acc}개` : "");
  return [profileSeg("#profile/colour"),
    el("section", { class: "diag" }, sec("Colour", "퍼스널 컬러"),
      el("h1", {}, twoLines(c.title)),
      el("p", { class: "note", text: c.text }),
      c.groups.map((g) => el("div", { class: "chipg" }, el("p", {}, g.name, el("span", { text: g.mark })),
        el("div", { class: "swatches", role: "img", "aria-label": `${g.name} 견본 ${g.chips.length}칸` }, g.chips.map((hex) => el("i", { style: `background:${hex}` }))))),
      el("p", { class: "cap2 after", text: c.chips_note }),
      four(c.rows),
      el("p", { class: "cap2 after", text: c.source })),
    t ? el("section", {}, sec("Tone", "내 옷에 대어 보면"),
      el("p", { class: "lede", text: t.lede }),
      t.groups.map((g) => el("div", { class: "tone" },
        el("div", { class: "fit-h" }, el("h4", { text: g.label }), el("span", { text: `${g.n}벌` })),
        el("p", { class: "cap2", text: g.text }),
        g.n ? el("div", { class: "palette", role: "img", "aria-label": g.colors.map((x) => `${x.ko} ${x.n}벌`).join(", ") },
          g.colors.map((x) => el("span", { style: `flex:${x.n};background:${x.hex}`, title: `${x.ko} ${x.n}벌` }))) : null,
        g.ids.length ? thumbs(g.ids) : null,
        g.key === "far" && t.far_note ? el("p", { class: "rd", text: t.far_note }) : null)),
      el("p", { class: "cap2 after", text: t.note })) : null,
    t ? el("section", {}, sec("Missing", t.wish_title),
      el("div", { class: "wish" }, t.wish.map((w) => el("button", { type: "button", disabled: !w.ids.length,
        onclick: () => w.ids.length && (w.ids.length === 1 ? showItem(w.ids[0]) : openSheet(w.name, el("div", { class: "pick-grid" }, w.ids.map((id) => cell(ITEMS[id]))))) },
        el("i", { style: `background:${w.chip}` }), el("b", { text: w.name }), el("span", { text: have(w) })))),
      el("p", { class: "cap2 after", text: t.wish_note })) : null,
    t ? el("section", {}, sec("Wear", t.wear_title), t.wear.map(fixRow)) : null,
    el("section", {}, sec("Closet", "진단과 내 옷장"),
      el("div", { class: "pal me-pal" }, palBar("최근 1년에 산 옷", D.taste.recent)),
      el("p", { class: "rd", text: c.closet }))];
}
function tasteView() {
  const t = D.taste, h = t.hits, s = t.style, colors = palBar;
  const body = (n) => four(n.lines);
  const lines = (a) => a.map((line, k) => [k ? el("br") : null, line]).flat();
  const [first, ...rest] = t.notes;
  return [
    el("section", { class: "diag style" }, sec("Style", "내가 추구하는 스타일"),
      el("h1", {}, lines(s.title)),
      el("p", { class: "note", text: s.text }),
      el("p", { class: "cap2 after", text: s.proof }),
      s.parts.map((p) => el("article", { class: "stage" },
        el("div", { class: "lab", text: p.label }), el("h3", { text: p.title }),
        el("p", { class: "cnt", text: p.count }),
        el("p", { class: "rd", text: p.text }), tastePics(p.picks))),
      four(s.rows)),
    el("section", { class: "diag" }, sec("Now", `지금 취향 · ${t.asof}`),
      el("h2", {}, lines(t.title)),
      t.text.map((p) => el("p", { class: "note", text: p })),
      el("div", { class: "pal" }, colors("최근 1년", t.recent), colors("그 전까지", t.before)),
      sub("지금을 보여 주는 옷"), tastePics(t.picks)),
    el("section", {}, sec("So far", "여기까지 온 과정"),
      el("p", { class: "cap2", text: "한 칸이 옷 한 벌이고, 색은 그 옷의 색이에요. 긴 칸은 자주 입는 옷, 중간은 가진 옷, 짧은 칸은 떠나보낸 옷이에요." }),
      t.stages.map((s) => el("article", { class: "stage" },
        el("div", { class: "stage-h" }, el("span", { class: "yr", text: s.label }), el("h3", { text: s.title })),
        el("div", { class: "sliv", "aria-hidden": "true" }, s.bars.map(([hex, use]) => el("i", { class: use, style: `background:${hex}` }))),
        el("p", { class: "cnt", text: `산 옷 ${s.n} · 자주 입는 옷 ${s.often} · 떠나보낸 옷 ${s.gone}` }),
        el("p", { class: "rd", text: s.text }), tastePics(s.picks)))),
    el("section", {}, sec("Hits & misses", "잘 산 옷과 안 입는 옷"),
      el("p", { class: "lede", text: h.lede }),
      h.rows.map((r) => el("div", { class: "cmp" }, el("h4", { text: r.label }),
        ["자주 입음", "거의 안 입음", "떠나보냄"].map((name, k) => el("div", { class: "cr " + "abc"[k] },
          el("span", { text: name }), el("b", { style: `width:${r.v[k] * 0.62}%` }), el("em", { text: `${r.v[k]}%` }))))),
      el("p", { class: "cap2 after", text: `자주 입음 ${h.n[0]}벌, 거의 안 입음 ${h.n[1]}벌, 떠나보냄 ${h.n[2]}벌` }),
      el("div", { class: "two" }, el("h4", { text: "자주 입는 옷" }), tastePics(h.often), el("h4", { text: "거의 안 입는 옷" }), tastePics(h.rare)),
      sub("손이 안 가는 이유"),
      el("ul", { class: "why-list" }, h.why.map((w) => el("li", {}, el("span", { class: "n", text: w.n }),
        el("div", {}, el("b", { text: w.label }), el("small", { text: `“${w.quote}”` }))))),
      el("p", { class: "cap2 after", text: "이유가 둘인 옷은 두 번 셌어요." + (h.hold ? ` 수선 전이거나 아직 안 입어 본 ${h.hold}벌은 판단을 미뤘어요.` : "") })),
    first ? el("section", {}, sec("New notes", "새로 산 옷 읽기"),
      el("div", { class: "nb" }, tastePhoto(first.id), el("div", {}, el("div", { class: "brand", text: anyItem(first.id).brand }),
        el("h3", { text: first.title }), el("div", { class: "small", text: month(first.when) }))),
      body(first),
      rest.map((n) => el("details", { class: "nb-more" },
        el("summary", {}, el("div", {}, el("div", { class: "brand", text: anyItem(n.id).brand }), el("div", { class: "nm", text: n.title })),
          el("span", { text: month(n.when) })),
        el("div", { class: "nb" }, tastePhoto(n.id), body(n))))) : null,
    colophon(),
  ];
}

// ── 옷장 ────────────────────────────────────────────────────────────────
const closetState = { slot: "all", only: "" };
function closetSeg(on) {
  const link = (h, t, i) => el("a", { href: h, class: on === h ? "on" : "" }, t, i ? el("i", { text: i }) : null);
  return el("nav", { class: "seg" }, link("#closet", "Pieces", String(D.taste.count)),
    link("#closet/gaps", "빈자리"), link("#closet/looks", "입은 코디", String(wornList().length || "")));
}

const FAM_ORDER = ["black", "charcoal", "grey", "navy", "indigo", "denim", "blue", "brown", "beige", "white", "olive", "violet", "yellow", "other"];
function cell(i, onclick) {
  return el("div", { class: "cell", onclick: onclick || (() => showItem(i.id)) }, photo(i),
    el("div", { class: "cap" }, el("div", { class: "brand", text: i.brand }), el("div", { class: "name", text: i.name })));
}
function closetView() {
  const root = el("div");
  const draw = () => {
    const pass = (i) => (closetState.only === "unknown" ? i.status !== "보유" : i.status === "보유")
      && (closetState.only !== "often" || i.freq === "자주") && (closetState.only !== "fit" || i.fit === "좋음");
    // 정장은 재킷·바지 중 하나라도 조건에 맞으면 한 벌 카드 하나로
    const entries = D.items.flatMap((i) => {
      if (i.twin) return [];  // 사이즈만 다른 같은 옷은 앞 카드의 상세에 함께 보인다
      if (!i.suit) return pass(i) ? [i] : [];
      if (i.id !== i.suit.jacket) return [];
      return [ITEMS[i.suit.jacket], ITEMS[i.suit.pants]].some((x) => x && pass(x)) ? [suitOf(i.suit)] : [];
    });
    const order = (a, b) => FAM_ORDER.indexOf(a.fam) - FAM_ORDER.indexOf(b.fam) || a.L - b.L;
    const shelves = CATS.filter(([k]) => closetState.slot === "all" || closetState.slot === k)
      .map(([k, t]) => [t, entries.filter((e) => (e.isSuit ? "suit" : e.slot) === k).sort(order)])
      .filter(([, list]) => list.length);
    const total = shelves.reduce((n, [, list]) => n + list.length, 0);
    const btn = (key, val, label) => el("button", { class: closetState[key] === val ? "on" : "", text: label,
      onclick: () => { closetState[key] = closetState[key] === val && key === "only" ? "" : val; draw(); } });
    root.replaceChildren(...[
      sec("Wardrobe", "지금 가진 옷"), closetSeg("#closet"),
      el("div", { class: "filters" }, btn("slot", "all", "All"), CATS.map(([k, t]) => btn("slot", k, t))),
      el("div", { class: "filters", style: "margin-top:-6px" }, btn("only", "often", "자주 입음"), btn("only", "fit", "핏 좋음"), btn("only", "unknown", "보유 확인 필요")),
      el("p", { class: "count", text: `${total} pieces · 칸마다 색 순서` }),
      shelves.length ? el("div", { class: "cats" }, shelves.map(([t, list]) => el("section", { class: "cat" },
        el("div", { class: "cat-head" }, el("h3", { text: t }), el("span", { text: String(list.length) })),
        el("div", { class: "grid" }, list.map((e) => (e.isSuit ? cell(e, () => showSuit(e.suit.jacket)) : cell(e)))))))
        : empty("Nothing here.", "조건에 맞는 옷이 없어요."),
      colophon()].filter(Boolean));
  };
  draw();
  return root;
}
function gapsView() {
  const g = D.gaps;
  const max = Math.max(...g.grid.flatMap((r) => r.cells));
  const holes = new Set(g.holes.filter((h) => !h.what).map((h) => `${h.row}|${h.fam}`));  // what: 참고 룩에서 겹친 옷(Q76). 표의 빈칸이 아니다
  return [
    sec("Gaps", "옷장의 빈자리"), closetSeg("#closet/gaps"),
    el("p", { class: "lede", text: "품목과 대표색으로 지금 가진 옷을 펼친 지도예요. 점이 클수록 많이 가진 칸, 빗금은 채울 만한 빈칸입니다." }),
    el("table", { class: "map" },
      el("thead", {}, el("tr", {}, el("th"), g.cols.map((c) => el("th", { class: c.want ? "want" : c.explore ? "explore" : "", title: c.ko }, el("span", { "--c": c.hex }))))),
      el("tbody", {}, g.grid.map((r) => el("tr", {}, el("th", { text: r.row }), r.cells.map((n, k) => {
        const hole = holes.has(`${r.row}|${g.cols[k].fam}`);
        const size = n ? 6 + Math.round((n / max) * 16) : 0;
        return el("td", { class: (n ? "" : "zero ") + (hole ? "hole" : ""), title: `${r.row} ${g.cols[k].ko} ${n}` },
          n ? el("i", { style: `width:${size}px;height:${size}px` }) : "·");
      }))))),
    el("p", { class: "map-key", text: `색 순서: ${g.cols.map((c) => c.ko).join(" · ")}. 실선 테두리는 좋아하는 색, 점선은 늘리고 싶은 색.` }),
    sub("규칙으로 찾은 빈자리"),
    g.holes.length ? el("ul", { class: "shelf" }, g.holes.map((h) => el("li", {}, el("div", {}, el("div", { class: "n", text: h.what || `${h.ko} ${h.row}` }), el("div", { class: "small", text: h.why })), h.what ? null : el("span", { class: "p", text: `${h.n}벌` }))))
      : empty("Well stocked.", "좋아하는 색 기준으로 빈칸이 없어요."),
    g.notes ? [sub(`스타일리스트 노트 · ${g.notes.date}`),
      el("ol", { class: "notes" }, g.notes.items.map((n) => el("li", {}, el("b", { text: n.title }), el("p", { text: n.body })))),
      el("p", { class: "small", style: "margin-top:8px", text: `출처 ${g.notes.file} · Claude가 쓴 판단이라 날짜가 지나면 다시 묻기(/add).` })] : null,
    el("a", { class: "more", href: "#buy/new", text: "빈자리와 맞는 신상품 →" }),
    colophon(),
  ];
}

// ── 입은 코디(Q65): 착용 일지에 쌓인 코디. 주변 반응이 좋았던 것을 맨 위에 모은다 ─────────
const savedLooks = () => JSON.parse(localStorage.getItem(LOOKS_STORE) || "[]");
function saveLook(name, ids) {
  const list = savedLooks();
  list.unshift({ name, ids, at: new Date().toISOString().slice(0, 10) });
  localStorage.setItem(LOOKS_STORE, JSON.stringify(list.slice(0, 60)));
}
// 노트북이 대장에 적은 것(D.worn)에, 이 휴대폰에서 방금 눌러 아직 대장에 안 들어간 것을 더한다
function wornList() {
  const done = new Set((D.worn || []).map((w) => `${w.date}|${w.ids.join(" ")}`));
  const mine = Object.entries(load(REACT_STORE, {})).filter(([, s]) => s.worn && s.ids).map(([k, s]) => ({
    date: k.slice(0, 10), ids: s.ids, title: s.title || "", verdict: { good: "좋아", bad: "별로" }[s.verdict] || "", tags: s.tags || [], memo: s.memo || "",
    praised: s.verdict === "good" && (s.tags || []).includes("주변 반응"), swapped: !!(s.swap && Object.keys(s.swap).length), wait: true }))
    .filter((w) => !done.has(`${w.date}|${w.ids.join(" ")}`));
  return [...mine, ...(D.worn || [])].sort((a, b) => b.date.localeCompare(a.date));
}
function lookRow(ids) {
  const items = withSuits(ids.map((id) => ITEMS[id]).filter(Boolean));
  return el("div", { class: "row4 n" + items.length }, items.map((i) => { const b = photo(i); b.onclick = () => openItem(i); return b; }));
}
function wornRow(w) {
  const marks = [
    w.praised ? el("span", { class: "mark fill", text: "주변 반응" }) : null,
    w.verdict ? el("span", { class: "mark", text: w.verdict }) : null,
    w.tags.filter((t) => t !== "주변 반응").map((t) => el("span", { class: "mark soft", text: t })),
    w.swapped ? el("span", { class: "mark soft", text: "바꿔 입음" }) : null,
    w.wait ? el("span", { class: "mark soft", text: "다음 갱신 때 기록" }) : null].flat().filter(Boolean);
  return el("div", { class: "saved" },
    el("h3", {}, el("span", { class: "no", style: "margin-right:8px", text: w.date.slice(5).replace("-", ".") }), w.title || "직접 기록한 코디"),
    lookRow(w.ids),
    marks.length ? el("div", { class: "marks" }, marks) : null,
    w.memo ? el("p", { class: "worn-memo", text: w.memo }) : null,
    w.wx ? el("p", { class: "small", style: "margin-top:6px", text: w.wx }) : null);
}
function wornView() {
  const all = wornList(), praised = all.filter((w) => w.praised), rest = all.filter((w) => !w.praised), saved = savedLooks();
  return [
    sec("Worn", "입은 코디", all.length ? String(all.length) : null), closetSeg("#closet/looks"),
    el("p", { class: "lede", text: "오늘 탭에서 ‘입었음’이나 ‘이렇게 입었어요’를 누른 코디가 여기에 쌓여요. 좋아에서 ‘주변 반응’을 누른 코디는 맨 위에 따로 모아요." }),
    praised.length ? [sub(`주변 반응이 좋았던 코디 · ${praised.length}`), praised.map(wornRow)] : null,
    praised.length ? sub(`그 밖의 입은 코디 · ${rest.length}`) : null,
    rest.length ? rest.map(wornRow) : praised.length ? null : empty("Nothing worn yet.", "아직 기록한 코디가 없어요. 오늘 탭에서 입은 코디에 ‘입었음’을 눌러 보세요."),
    saved.length ? fold(`담아 둔 코디 · ${saved.length}`, saved.map((l, k) => el("div", { class: "saved" },
      el("h3", {}, el("span", { class: "no", style: "margin-right:8px", text: l.at.slice(5).replace("-", ".") }), l.name),
      lookRow(l.ids),
      el("div", { class: "actions" },
        el("button", { class: "btn", text: "입었음 · 문장 복사", onclick: () => copy(wornText(l.ids, l.name), "복사했어요.") }),
        el("button", { class: "btn ghost", text: "지우기", onclick: () => { const list = savedLooks(); list.splice(k, 1); localStorage.setItem(LOOKS_STORE, JSON.stringify(list)); route(); } }))))) : null,
    colophon(),
  ];
}

// ── 구매 ────────────────────────────────────────────────────────────────
function buySeg(on) {
  const link = (h, t, i) => el("a", { href: h, class: on === h ? "on" : "" }, t, i ? el("i", { text: i }) : null);
  return el("nav", { class: "seg" }, link("#buy", "구매 기록"), link("#buy/new", "신상품", String(D.newin.picks.length || "")),
    link("#buy/wish", "관심", String(wishList().length || "")));
}
// 관심 목록(Q73): 신상품에서 ‘관심’을 누른 것. 노트북이 매장을 확인할 때마다 가격·품절·재입고를 적는다
function wishView() {
  const root = el("div");
  const draw = () => {
    const list = wishList();
    root.replaceChildren(...[sec("Wish List", "관심 목록", list.length ? String(list.length) : null), buySeg("#buy/wish"),
      el("p", { class: "small", text: "신상품에서 ‘관심’을 누른 것이에요. 매일 매장을 확인할 때 가격 변동·품절·재입고를 적어 둬요." }),
      list.length ? list.map(newRow) : empty("Nothing saved yet.", "신상품에서 ‘관심’을 누르면 여기에 모여요."),
      colophon()].flat(2).filter(Boolean));
  };
  const onChange = () => (root.isConnected ? draw() : document.removeEventListener("shopchange", onChange));
  document.addEventListener("shopchange", onChange);
  draw();
  return root;
}
function buyView() {
  const b = D.buying, t = D.taste;
  const strong = (v) => /살 만|시착|구매/.test(v);
  const limitKo = { coat: "코트", trousers: "슬랙스", denim: "데님", knit: "니트", shoes: "구두·부츠" };
  return [
    sec("Buying", "살까 말까 기록"), buySeg("#buy"),
    el("p", { class: "lede", text: "Claude와 나눈 구매 상담의 결론이 여기에 쌓여요. 새 상품은 링크를 Claude에게 보내 사이즈와 중복을 함께 봅니다." }),
    el("div", { class: "actions" }, el("button", { class: "btn fill", text: "Claude에게 물어볼 문장 복사",
      onclick: () => copy("이 상품 살까? 링크: (여기에 붙여 넣기)\n내 옷장과 겹치는지, 몇 사이즈인지 /size로 봐 줘.", "복사했어요. 링크를 붙여 Claude에게 보내세요.") })),
    sub(`상담 기록 · ${b.records.length}`),
    b.records.length ? b.records.map((r) => el("div", { class: "rec" },
      el("div", { class: "meta", text: `${md(r.date)} · ${r.shop} · ${r.brand}` }),
      el("h3", {}, r.url ? el("a", { href: r.url, target: "_blank", rel: "noopener noreferrer", text: r.name }) : r.name),
      el("div", { class: "marks" }, el("span", { class: "mark" + (strong(r.verdict) ? " fill" : " soft"), text: r.verdict }),
        r.size ? el("span", { class: "mark", text: r.size }) : null, r.price ? el("span", { class: "mark soft", text: won(r.price) }) : null),
      el("p", { text: r.summary }))) : empty("No records.", "아직 상담 기록이 없어요."),
    sub(`도착을 기다리는 옷 · ${b.pending.length}`),
    el("ul", { class: "shelf wait" }, b.pending.map((p) => {
      const box = photo(p);
      if (p.img) box.onclick = () => zoom(b.pending, b.pending.indexOf(p));
      return el("li", {}, box,
        el("div", {}, el("div", { class: "b", text: p.brand }), el("div", { class: "n", text: p.name }),
          el("div", { class: "small", text: `${p.cat} · ${p.color} · ${p.size || "-"}` }),
          p.cap ? el("div", { class: "cap", text: p.cap }) : null));
    })),
    sub("살 때 보는 순서"),
    el("ol", { class: "steps" }, t.priorities.map((p) => el("li", { text: p }))),
    sub("마음속 가격 선 · 엄격한 예산은 아님"),
    el("div", { class: "limits" }, Object.entries(t.limits).map(([k, v]) => el("div", {}, el("small", { text: limitKo[k] || k }), el("b", { text: `${Math.round(v / 10000).toLocaleString()}만` })))),
    colophon(),
  ];
}

// ── 옷 자세히 ───────────────────────────────────────────────────────────
function openSheet(title, body) {
  $("#sheet-in").replaceChildren(el("div", { class: "sheet-bar" }, el("span", { class: "no", text: title }),
    el("button", { "data-close": "", text: "Close", "aria-label": "닫기" })), ...[body].flat());
  $("#sheet").hidden = false;
  document.body.style.overflow = "hidden";
}
function closeSheet() { $("#sheet").hidden = true; document.body.style.overflow = ""; }
function looksWith(ids) {
  const has = (list) => ids.some((id) => list.includes(id));
  return [
    ...D.looks.filter((l) => has(l.pieces)).map((l) => `${D.day.when === "Today" ? "오늘" : "내일"} ${lookName(l)}`),
    ...D.plan.filter((l) => has(l.items)).map((l) => `스타일리스트 예시 · ${l.name}`),
    ...savedLooks().filter((l) => has(l.ids)).map((l) => `내 코디 · ${l.name}`),
  ];
}
function seasonText(i) {
  return i.season ? `${i.season}${i.season !== "사계절" && i.season_why && i.season_why.length ? " · " + i.season_why.join(", ") : ""}` : "";
}
function showSuit(id) {
  const j = ITEMS[id];
  if (!j || !j.suit) return showItem(id);
  const s = j.suit, p = ITEMS[s.pants], v = suitOf(s), ids = [j.id, p.id];
  const inLooks = looksWith(ids);
  const box = photo(v, "", true);
  box.onclick = () => zoom([v, j, p]);
  const row = (k, val) => (val ? [el("dt", { text: k }), el("dd", {}, val)] : null);
  const piece = (i, label) => [sub(`${label} · ${i.id}`),
    el("dl", { class: "spec" }, row("사이즈", i.size), row("핏", i.fit), row("손이 감", i.freq),
      row("상태", i.status === "보유" ? "보유" : "보유 여부 확인 필요"), row("실측 cm", i.meas), row("착용감", i.memo), row("메모", i.note))];
  openSheet(`${j.id} · ${p.id} · 수트`, el("div", { class: "detail" },
    box,
    el("div", { class: "brand", style: "margin-top:14px", text: j.brand }),
    el("h3", { text: s.name }),
    el("dl", { class: "spec" },
      row("색", el("span", {}, el("span", { class: "dot", style: `background:${j.hex}` }), j.color)),
      row("계절", seasonText(j)), row("소재", j.mat)),
    piece(j, "재킷"), piece(p, "바지"),
    inLooks.length ? [sub("이 정장이 들어간 코디"), el("ul", { class: "shelf" }, inLooks.map((t) => el("li", {}, el("span", { class: "n", text: t }))))] : null,
    el("div", { class: "actions" },
      el("button", { class: "btn fill", text: "입었음 · 문장 복사", onclick: () => copy(wornText(ids), "복사했어요. Claude에게 붙여 넣으세요.") }))));
}
// "어깨 51 / 가슴 59" 꼴의 실측을 부위별 줄로(두 사이즈 나란히)
function measRows(sizes) {
  const read = (s) => Object.fromEntries((s.meas || "").split("/").map((p) => p.trim().match(/^(.+?)\s+([\d.~]+)$/)).filter(Boolean).map((m) => [m[1], m[2]]));
  const all = sizes.map(read);
  return Object.keys(Object.assign({}, ...all)).map((k) => el("tr", {}, el("th", { text: k }), all.map((m) => el("td", { text: m[k] || "-" }))));
}
function showItem(id) {
  const i = ITEMS[id];
  if (!i) return;
  if (i.twin) return showItem(i.twin);
  const inLooks = looksWith([id]);
  const box = photo(i, "", true);
  box.onclick = () => zoom([i]);
  const row = (k, v) => (v ? [el("dt", { text: k }), el("dd", {}, v)] : null);
  const sizes = i.sizes && el("table", { class: "sizes" },
    el("thead", {}, el("tr", {}, el("th", { text: "cm" }), i.sizes.map((s) => el("th", { text: `${s.size} 사이즈` })))),
    el("tbody", {}, measRows(i.sizes), el("tr", {}, el("th", { text: "핏" }), i.sizes.map((s) => el("td", { text: s.fit })))));
  openSheet(`${i.sizes ? i.sizes.map((s) => s.id).join(" · ") : i.id} · ${i.cat}`, el("div", { class: "detail" },
    box,
    el("div", { class: "brand", style: "margin-top:14px", text: i.brand }),
    el("h3", { text: i.name }),
    el("dl", { class: "spec" },
      row("색", el("span", {}, el("span", { class: "dot", style: `background:${i.hex}` }), i.color)),
      row("계절", seasonText(i)),
      row("사이즈", i.sizes ? `${i.sizes.map((s) => s.size).join("·")} 두 벌` : i.size), i.sizes ? null : row("핏", i.fit), row("손이 감", i.freq), row("상태", i.status === "보유" ? "보유" : "보유 여부 확인 필요"),
      row("소재", i.mat), i.sizes ? row("실측", sizes) : row("실측 cm", i.meas), row("착용감", i.memo), row("메모", i.note)),
    inLooks.length ? [sub("이 옷이 들어간 코디"), el("ul", { class: "shelf" }, inLooks.map((t) => el("li", {}, el("span", { class: "n", text: t }))))] : null,
    el("div", { class: "actions" },
      el("button", { class: "btn fill", text: "입었음 · 문장 복사", onclick: () => copy(wornText([id]), "복사했어요. Claude에게 붙여 넣으세요.") }),
      i.suit ? el("button", { class: "btn ghost", text: "정장 한 벌로 보기", onclick: () => showSuit(i.suit.jacket) }) : null)));
}

// ── 길 찾기 ─────────────────────────────────────────────────────────────
const VIEWS = { today, reads: readsView, "reads/looks": refsView, taste: tasteView, profile: profileView, "profile/size": sizeView, "profile/colour": colourView, closet: closetView,
  "closet/gaps": gapsView, "closet/looks": wornView, buy: buyView, "buy/new": newView, "buy/wish": wishView };
const MOVED = { new: "buy/new", "closet/taste": "taste", "taste/me": "profile", "closet/cards": "closet" };  // 자리를 옮기거나 없앤 화면(2026-12-17, 12-23, 12-24: 빈칸 화면은 대화로 옮김, Q72)
function route() {
  let hash = location.hash.slice(1) || "today";
  if (MOVED[hash]) history.replaceState(null, "", "#" + (hash = MOVED[hash]));
  const view = VIEWS[hash] || today;
  closeSheet();  // 다른 화면으로 가면 열린 창을 닫는다
  $("#app").replaceChildren(...[view()].flat(3).filter(Boolean));
  const tab = hash.split("/")[0];
  for (const a of document.querySelectorAll(".tabs a")) a.classList.toggle("on", a.dataset.tab === tab);
  if (route.last !== hash) window.scrollTo(0, 0);
  route.last = hash;
}

// ── 시작: 저장된 열쇠가 있으면 바로, 없으면 잠금 화면 ─────────────────────
async function start() {
  const lock = await fetch("lock.json", { cache: "no-cache" }).then((r) => r.json());
  const stored = JSON.parse(localStorage.getItem(KEY_STORE) || "null");
  if (stored && stored.salt === lock.salt) {
    try {
      KEY = await crypto.subtle.importKey("raw", b64(stored.raw), "AES-GCM", true, ["encrypt", "decrypt"]);
      return show(await loadData());
    } catch { localStorage.removeItem(KEY_STORE); }
  }
  $("#lock").hidden = false;
  $("#lock-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const button = $("#lock button"), msg = $("#lock-msg");
    button.disabled = true;
    msg.textContent = "여는 중…";
    try {
      KEY = await derive($("#pw").value, lock);
      const data = await loadData();
      localStorage.setItem(KEY_STORE, JSON.stringify({ salt: lock.salt, raw: toB64(await crypto.subtle.exportKey("raw", KEY)) }));
      $("#lock").hidden = true;
      show(data);
    } catch {
      msg.textContent = "비밀번호가 맞지 않아요.";
      button.disabled = false;
    }
  });
}
// 노트북이 며칠 닫혀 있어도 그날 코디가 보이게(docs/plan.md Q54): 미리 만든 날들(ahead) 가운데 지금 날짜에 맞는 것을 고른다.
// 오후 3시 전에는 오늘 것, 그 뒤에는 내일 것. 노트북이 갱신할 때 쓰는 기준과 같다.
function pickDay(data, now = new Date()) {
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const today = iso(now), tomorrow = iso(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
  const want = now.getHours() < 15 ? today : tomorrow;
  if (!data.days) {  // 처음 한 번: 받은 그대로 적어 둔다
    data.days = [{ day: data.day, weather: data.weather, looks: data.looks, more: data.more }, ...(data.ahead || [])];
    data.sent = data.earlier;
  }
  const days = data.days;
  const got = days.find((x) => x.day.date === want) || days.filter((x) => x.day.date < want).pop() || days[0];
  const isToday = got.day.date <= today;  // 미리 만든 날이 다 지났으면 마지막 것을 오늘 것으로 보인다
  const mine = days.find((x) => x.day.date === today);
  const age = Math.round((Date.parse(today) - Date.parse(data.built.slice(0, 10))) / 864e5);
  Object.assign(data, {
    day: Object.assign({}, got.day, { sits: days[0].day.sits, when: isToday ? "Today" : "Tomorrow", ko: isToday ? "오늘 입을 옷" : "내일 입을 옷" }),
    weather: got.weather, looks: got.looks, more: got.more || [], issue: `No. ${got.day.date.slice(5).replace("-", "")}`,
    earlier: isToday ? null : data.sent && data.sent.date === today ? data.sent
      : mine ? { date: today, label: mine.day.label, looks: mine.looks, wx: `${mine.weather.sky} ${Math.round(mine.weather.low)}–${Math.round(mine.weather.high)}°` } : null,
    old: got !== days[0] || age >= 2 ? { age, last: got.day.date < want } : null,
  });
  return data;
}
function show(data) {
  D = pickDay(data);
  ITEMS = Object.fromEntries(D.items.map((i) => [i.id, i]));
  $("#issue").textContent = `${D.issue} · ${md(D.built)} 갱신`;
  $("#top").hidden = $("#tabs").hidden = false;
  window.addEventListener("hashchange", route);
  route();
  flush();  // 지난번에 못 보낸 반응이 있으면 지금
}
document.addEventListener("click", (e) => { if (e.target.closest("[data-close]")) closeSheet(); });
document.addEventListener("visibilitychange", () => {  // 열어 둔 채 날이 바뀌었으면 그날 코디로
  if (document.hidden || !D) return;
  const was = D.day.date + D.day.when;  // 같은 날짜라도 ‘내일 입을 옷’이 ‘오늘 입을 옷’으로 바뀌면 다시 그린다
  pickDay(D);
  if (D.day.date + D.day.when !== was) { $("#issue").textContent = `${D.issue} · ${md(D.built)} 갱신`; route(); }
});
if ("serviceWorker" in navigator && location.protocol === "https:") {
  // 새 판의 서비스 워커가 자리를 잡으면 한 번 다시 열어 새 화면을 쓴다(처음 설치 때는 그대로)
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (had && !sessionStorage.getItem("tbh.reloaded")) { sessionStorage.setItem("tbh.reloaded", "1"); location.reload(); }
  });
  navigator.serviceWorker.register("sw.js", { updateViaCache: "none" });
  // 홈 화면 앱은 다시 열어도 새로 읽지 않고 이어서 켜질 때가 많다: 돌아오면 새 판을 확인하고, 30분 넘게 두었으면 새로 연다
  let hiddenAt = 0;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") { hiddenAt = Date.now(); return; }
    if (hiddenAt && Date.now() - hiddenAt > 30 * 60 * 1000) location.reload();
    else navigator.serviceWorker.getRegistration().then((r) => r && r.update()).catch(() => {});
  });
}
start().catch((err) => { $("#app").replaceChildren(empty("Can't open.", "자료를 읽지 못했어요: " + err.message)); });
