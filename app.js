// TBH DY's Choice — 매일 만드는 암호화 자료(data.bin)를 열쇠로 풀어 다섯 화면을 그린다.
// 화면 글자는 모두 textContent로만 넣는다(자료에 HTML이 섞여도 실행되지 않게).
import PhotoSwipe from "./vendor/photoswipe/photoswipe.esm.min.js";

const KEY_STORE = "tbh.key";
const DRAFT_STORE = "tbh.draft";
const LOOKS_STORE = "tbh.looks";
const SLOTS = [["outer", "아우터"], ["top", "상의"], ["bottom", "하의"], ["shoes", "신발"]];
const SLOT_KO = { outer: "아우터", top: "상의", bottom: "하의", shoes: "신발", acc: "소품" };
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
const toB64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
async function derive(password, lock) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: b64(lock.salt), iterations: lock.iter },
    base, { name: "AES-GCM", length: 256 }, true, ["decrypt"]);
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
function photo(item, cls = "") {
  const box = el("div", { class: "ph " + cls });
  if (item && item.img) {
    const img = el("img", { alt: `${item.brand} ${item.name}`, "data-k": item.img.k });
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
  const dataSource = await Promise.all(withImg.map(async (i) => ({ src: await imageUrl(i.img.k), width: i.img.w, height: i.img.h, alt: i.name })));
  new PhotoSwipe({ dataSource, index: start, bgOpacity: 0.96, showHideAnimationType: "fade" }).init();
}

// ── 기록 문장(Claude에 붙여 넣기용) ─────────────────────────────────────
function wornText(ids, label) {
  const day = D.day.when === "Today" ? D.day.date : new Date().toISOString().slice(0, 10);
  const names = ids.map((id) => `${id} ${brandOf(ITEMS[id])}`).join(", ");
  return `${day} 착용 기록: ${names}${label ? ` (${label})` : ""}. 좋았던 점·불편했던 점을 덧붙여 /wear로 남겨 줘.`;
}

// ── 오늘 ────────────────────────────────────────────────────────────────
function cover() {
  const w = D.weather, look = D.looks[0];
  const p = w.periods || {};
  const cell = (k) => el("div", {}, k, el("b", { text: p[k] ? `${Math.round(p[k].temp)}°` : "–" }),
    el("small", { text: p[k] ? `체감 ${Math.round(p[k].feels)}°` : "" }));
  const rain = w.kinds && w.kinds.length ? `${w.kinds.join("·")} ${w.rain ? w.rain + "mm" : ""}` : "강수 없음";
  return el("section", { class: "cover" },
    el("div", { class: "dateline" }, el("span", { class: "date", text: D.day.label }), el("span", { class: "day", text: D.day.dow })),
    el("div", { class: "kicker", text: `${D.day.when} · ${D.day.ko} · 서울 ${w.sky} ${Math.round(w.low)}–${Math.round(w.high)}°` }),
    look ? el("h1", {}, look.head[0], el("br"), look.head[1]) : el("h1", { text: "오늘은 코디 자료가 없어요." }),
    el("div", { class: "wx" }, cell("아침"), cell("낮"), cell("저녁")),
    el("p", { class: "wx-note", text: `${rain} · 강수 확률 ${w.pop}% · 바람 최대 ${w.wind}m/s` }));
}
function pieceCap(item, n) {
  return el("div", { class: "cap" }, el("div", { class: "no", text: String(n).padStart(2, "0") }),
    el("div", { class: "brand", text: item.brand }), el("div", { class: "name", text: item.name }));
}
function chips(items) {
  return el("div", { class: "chips" }, items.map((i) => el("span", { style: `background:${i.hex}`, title: i.color })));
}
function lookActions(look, items) {
  return el("div", { class: "actions" },
    el("button", { class: "btn fill", text: "입었음 · 기록 문장 복사", onclick: () => copy(wornText(look.pieces, look.title), "복사했어요. Claude에게 붙여 넣으세요.") }),
    el("button", { class: "btn", text: "내 코디로 담기", onclick: () => { saveLook(look.title, look.pieces); toast("옷장 › My Looks에 담았어요."); } }));
}
function bigLook(look) {
  const items = look.pieces.map((id) => ITEMS[id]).filter(Boolean);
  const hero = items[0], rest = items.slice(1);
  const heroBox = photo(hero, "hero");
  heroBox.append(el("span", { class: "tag", text: `01 ${hero.brand} — ${SLOT_KO[hero.slot]}` }));
  heroBox.addEventListener("click", () => zoom(items, 0));
  return el("section", {},
    sec("The Look", D.day.when === "Today" ? "오늘의 코디" : "내일의 코디"),
    el("h3", { class: "look-title", text: `Look 0${look.n} — ${look.title}` }),
    heroBox,
    el("div", { class: "pieces" }, rest.map((i, n) => {
      const box = photo(i);
      box.addEventListener("click", () => zoom(items, n + 1));
      return el("div", {}, box, el("a", { onclick: () => showItem(i.id), style: "cursor:pointer;text-decoration:none" }, pieceCap(i, n + 2)));
    })),
    chips(items),
    el("p", { class: "note", text: look.note }),
    lookActions(look, items));
}
function altLook(look) {
  const items = look.pieces.map((id) => ITEMS[id]).filter(Boolean);
  return el("div", { class: "alt-look" },
    el("h3", {}, el("span", { class: "no", text: `Look 0${look.n}` }), look.title),
    el("div", { class: "row4" }, items.map((i) => { const b = photo(i); b.onclick = () => showItem(i.id); return b; })),
    el("p", { text: look.note }),
    lookActions(look, items));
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
  if (p.score != null) marks.push(el("span", { class: "mark soft", text: `점수 ${p.score > 0 ? "+" : ""}${p.score}` }));
  if (p.gap) marks.push(el("span", { class: "mark fill", text: `빈자리 · ${p.gap}` }));
  if (p.change) marks.push(el("span", { class: "mark", text: p.change }));
  return el("a", { class: "row", href: p.url, target: "_blank", rel: "noopener noreferrer" }, box,
    el("div", {}, el("div", { class: "meta", text: `${p.shop} · ${p.brand}` }), el("div", { class: "title", text: p.name }),
      el("div", { class: "price", text: won(p.price) }), marks.length ? el("div", { class: "marks" }, marks) : null,
      p.reasons && p.reasons.length ? el("div", { class: "why", text: p.reasons.join(" · ") }) : null));
}
function readList(rows, plain) {
  return el("ol", { class: "reads" + (plain ? " plain" : "") }, rows.map((r) => el("li", {},
    el("a", { href: r.url, target: "_blank", rel: "noopener noreferrer" }, r.title,
      el("span", { class: "src", text: [r.source, md(r.date).replace("-", "."), ...(r.tags || []).slice(0, 3)].join(" · ") })))));
}
function today() {
  const n = D.newin, t = D.trends;
  const fresh = n.fresh.filter((p) => !p.excluded);
  return [
    cover(),
    D.looks[0] ? bigLook(D.looks[0]) : null,
    D.looks.length > 1 ? el("section", {}, sec("Also", "다른 두 가지"), D.looks.slice(1).map(altLook)) : null,
    el("section", {}, sec("New In", "매장 신상품 · 점수순", fresh.length ? String(fresh.length) : null),
      fresh.length ? fresh.slice(0, 3).map(newRow) : empty("Nothing new yet.", `지난 7일 새로 올라온 상품이 없어요. 마지막 확인 ${Object.values(n.checked).map(md).sort().pop() || "-"}`),
      el("a", { class: "more", href: "#new", text: "신상품 전체 →" })),
    el("section", {}, sec("Reading", "내 취향이 걸린 기사"), readList(t.picks.slice(0, 3)),
      el("a", { class: "more", href: "#reads", text: "트렌드 전체 →" })),
    colophon(),
  ];
}
function colophon() {
  return el("p", { class: "colophon" }, `TBH DY's Choice · ${D.issue} · ${D.built} 갱신`, el("br"),
    "코디는 날씨·보유·핏·색 규칙으로 고른 제안입니다. 깊은 판단은 Claude에게.", el("br"),
    `날씨: ${D.weather.source}`);
}

// ── 신상품 ──────────────────────────────────────────────────────────────
function newView() {
  const n = D.newin;
  const fresh = n.fresh.filter((p) => !p.excluded), out = n.fresh.filter((p) => p.excluded);
  const shops = Object.entries(n.checked).map(([s, t]) => `${s} ${md(t)}`).join(" · ");
  const shelfByShop = {};
  for (const p of n.shelf) (shelfByShop[p.shop] ||= []).push(p);
  return [
    sec("New In", "매장 4곳 · 지난 7일", fresh.length ? String(fresh.length) : null),
    el("p", { class: "small", text: `마지막 확인 ${shops}` }),
    sub("새로 들어온 것"),
    fresh.length ? fresh.map(newRow) : empty("Nothing new yet.", "매일 20시에 매장 4곳을 확인해 새 상품이 생기면 여기에 사이즈 추정·점수와 함께 올라와요."),
    sub("내 옷장과 맞는 것"),
    n.matches.length ? n.matches.map(newRow) : empty("No match today.", `빈자리(${D.gaps.holes.map((h) => `${h.ko} ${h.row}`).join(", ") || "없음"})와 맞는 상품이 아직 없어요.`),
    n.changes.length ? [sub("재입고 · 가격 변화"), n.changes.map(newRow)] : null,
    out.length ? [sub("걸러낸 것"), out.map(newRow)] : null,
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
function readsView() {
  const t = D.trends;
  const by = {};
  for (const r of t.rest) (by[r.source] ||= []).push(r);
  return [
    sec("Reading", "매체 6곳 · 최근 2주"),
    el("p", { class: "lede", text: "관심 브랜드나 취향 단어(코트·니트·울·데님 등)가 제목에 걸린 기사를 먼저 모았어요. 요약이 아닌 원문 링크입니다." }),
    sub(`내 취향이 걸린 기사 · ${t.picks.length}`),
    t.picks.length ? readList(t.picks) : empty("Quiet week.", "걸린 기사가 없어요."),
    Object.entries(by).map(([src, rows]) => [sub(`${src} · ${rows.length}`), readList(rows, true)]),
    el("p", { class: "small", style: "margin-top:16px", text: `마지막 수집 ${t.checked || "-"} · 트렌드 해석은 Claude에게 /trend로 물어보세요.` }),
    colophon(),
  ];
}

// ── 옷장 ────────────────────────────────────────────────────────────────
const closetState = { slot: "all", only: "" };
function closetSeg(on) {
  const link = (h, t, i) => el("a", { href: h, class: on === h ? "on" : "" }, t, i ? el("i", { text: i }) : null);
  return el("nav", { class: "seg" }, link("#closet", "Pieces", String(D.taste.count)), link("#closet/taste", "Taste"),
    link("#closet/gaps", "빈자리"), link("#closet/looks", "My Looks", String(savedLooks().length || "")));
}
const FAM_ORDER = ["black", "charcoal", "grey", "navy", "indigo", "denim", "blue", "brown", "beige", "white", "olive", "violet", "yellow", "other"];
function cell(i, onclick) {
  return el("div", { class: "cell", onclick: onclick || (() => showItem(i.id)) }, photo(i),
    el("div", { class: "cap" }, el("div", { class: "brand", text: i.brand }), el("div", { class: "name", text: i.name })));
}
function closetView() {
  const root = el("div");
  const draw = () => {
    const owned = D.items.filter((i) => i.status === "보유" || closetState.only === "unknown");
    let list = owned.filter((i) => closetState.slot === "all" || i.slot === closetState.slot);
    if (closetState.only === "often") list = list.filter((i) => i.freq === "자주");
    if (closetState.only === "fit") list = list.filter((i) => i.fit === "좋음");
    if (closetState.only === "unknown") list = list.filter((i) => i.status !== "보유");
    list.sort((a, b) => ["outer", "top", "bottom", "shoes", "acc"].indexOf(a.slot) - ["outer", "top", "bottom", "shoes", "acc"].indexOf(b.slot)
      || FAM_ORDER.indexOf(a.fam) - FAM_ORDER.indexOf(b.fam) || a.L - b.L);
    const btn = (key, val, label) => el("button", { class: closetState[key] === val ? "on" : "", text: label,
      onclick: () => { closetState[key] = closetState[key] === val && key === "only" ? "" : val; draw(); } });
    root.replaceChildren(
      sec("Wardrobe", "지금 가진 옷"), closetSeg("#closet"),
      el("div", { class: "filters" }, btn("slot", "all", "전체"), SLOTS.map(([k, t]) => btn("slot", k, t)), btn("slot", "acc", "소품")),
      el("div", { class: "filters", style: "margin-top:-6px" }, btn("only", "often", "자주 입음"), btn("only", "fit", "핏 좋음"), btn("only", "unknown", "보유 확인 필요")),
      el("p", { class: "count", text: `${list.length} pieces · 색 순서` }),
      el("div", { class: "grid" }, list.map((i) => cell(i))),
      colophon());
  };
  draw();
  return root;
}
function tasteView() {
  const t = D.taste;
  const total = t.palette.reduce((s, p) => s + p.n, 0);
  const maxCat = Math.max(...t.cats.map((c) => c.n));
  const maxBrand = Math.max(...t.brands.map((b) => b.n));
  const maxYear = Math.max(...t.years.map((y) => y.n));
  const tones = (list) => el("div", { class: "tones" }, list.map((c) => el("span", { "--c": colorOf(c), text: c })));
  return [
    sec("Taste", "취향 한눈에"), closetSeg("#closet/taste"),
    t.quote ? el("blockquote", { class: "quote" }, el("p", { text: t.quote + "”" }), el("cite", { text: "— 내가 말한 지향점 · 프로필 §3" })) : null,
    el("p", { class: "lede", text: t.style }),
    sub(`팔레트 · 입는 옷 ${total}벌의 대표색`),
    el("div", { class: "palette" }, t.palette.map((p) => el("span", { style: `flex:${p.n};background:${p.hex}`, title: `${p.ko} ${p.n}` }))),
    el("div", { class: "legend" }, t.palette.map((p) => el("em", { "--c": p.hex, text: `${p.ko} ${Math.round(p.n * 100 / total)}%` }))),
    el("div", { style: "display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-top:16px" },
      el("div", {}, el("div", { class: "small", text: "좋아하는 색" }), tones(t.likes)),
      el("div", {}, el("div", { class: "small", text: "더 늘리고 싶은 색" }), tones(t.explore))),
    sub("자주 손이 가는 옷"),
    el("div", { class: "strip" }, t.often.map((id) => ITEMS[id]).filter(Boolean).map((i) => cell(i))),
    sub("품목"),
    el("ul", { class: "bars" }, t.cats.map((c) => el("li", {}, el("span", { class: "t", text: c.k }),
      el("span", { class: "bar", style: `width:${(c.n / maxCat) * 100}%` }), el("span", { class: "v", text: c.n })))),
    sub("브랜드 · 검은 부분은 핏 좋음"),
    el("ul", { class: "bars" }, t.brands.map((b) => el("li", {}, el("span", { class: "t", text: b.b }),
      el("span", { class: "bar liked", style: `width:${(b.n / maxBrand) * 100}%`, "--p": `${(b.liked / b.n) * 100}%` }), el("span", { class: "v", text: b.n })))),
    sub("연도별 구매 기록 · 지금 보유 수가 아님"),
    el("div", { class: "years" }, t.years.map((y) => el("div", {}, el("b", { text: y.n }),
      el("span", { style: `height:${Math.max(2, (y.n / maxYear) * 80)}px` }), el("small", { text: "’" + String(y.year).slice(2) })))),
    sub(`사이즈 기준이 되는 옷 · 핏 좋음 ${t.refs.length}`),
    el("div", { class: "strip" }, t.refs.map((id) => ITEMS[id]).filter(Boolean).map((i) => cell(i))),
    colophon(),
  ];
}
function colorOf(word) {
  const hit = D.items.find((i) => i.color.includes(word.replace("다크 ", "")) || i.color === word);
  const fam = { "다크 차콜": "#2d2e30", 블랙: "#151515", "짙은 네이비": "#1c2232", "다크 브라운": "#3c2b23" }[word];
  return fam || (hit ? hit.hex : "#8a8580");
}
function gapsView() {
  const g = D.gaps;
  const max = Math.max(...g.grid.flatMap((r) => r.cells));
  const holes = new Set(g.holes.map((h) => `${h.row}|${h.fam}`));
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
    g.holes.length ? el("ul", { class: "shelf" }, g.holes.map((h) => el("li", {}, el("div", {}, el("div", { class: "n", text: `${h.ko} ${h.row}` }), el("div", { class: "small", text: h.why })), el("span", { class: "p", text: `${h.n}벌` }))))
      : empty("Well stocked.", "좋아하는 색 기준으로 빈칸이 없어요."),
    g.notes ? [sub(`스타일리스트 노트 · ${g.notes.date}`),
      el("ol", { class: "notes" }, g.notes.items.map((n) => el("li", {}, el("b", { text: n.title }), el("p", { text: n.body })))),
      el("p", { class: "small", style: "margin-top:8px", text: `출처 ${g.notes.file} · Claude가 쓴 판단이라 날짜가 지나면 다시 묻기(/add).` })] : null,
    el("a", { class: "more", href: "#new", text: "빈자리와 맞는 신상품 →" }),
    colophon(),
  ];
}

// ── 내 코디(이 휴대폰에만 저장) ─────────────────────────────────────────
const savedLooks = () => JSON.parse(localStorage.getItem(LOOKS_STORE) || "[]");
const draft = () => JSON.parse(localStorage.getItem(DRAFT_STORE) || "{}");
function saveLook(name, ids) {
  const list = savedLooks();
  list.unshift({ name, ids, at: new Date().toISOString().slice(0, 10) });
  localStorage.setItem(LOOKS_STORE, JSON.stringify(list.slice(0, 60)));
}
function setDraft(slot, id) {
  const d = draft();
  if (id) d[slot] = id; else delete d[slot];
  localStorage.setItem(DRAFT_STORE, JSON.stringify(d));
}
function pickFor(slot) {
  const list = D.items.filter((i) => i.slot === slot && i.status === "보유")
    .sort((a, b) => FAM_ORDER.indexOf(a.fam) - FAM_ORDER.indexOf(b.fam) || a.L - b.L);
  openSheet(`${SLOT_KO[slot]} 고르기`, [
    el("button", { class: "btn ghost", style: "margin-top:12px", text: "이 칸 비우기", onclick: () => { setDraft(slot, null); closeSheet(); route(); } }),
    el("div", { class: "pick-grid" }, list.map((i) => cell(i, () => { setDraft(slot, i.id); closeSheet(); route(); }))),
  ]);
}
function looksView() {
  const d = draft();
  const chosen = SLOTS.map(([k]) => ITEMS[d[k]]).filter(Boolean);
  const name = el("input", { class: "namefield", placeholder: "코디 이름 (예: 금요일 미팅)", maxlength: "30" });
  return [
    sec("My Looks", "직접 맞춰 보기"), closetSeg("#closet/looks"),
    el("p", { class: "lede", text: "칸을 눌러 옷을 고르면 색 띠로 바로 맞춰 볼 수 있어요. 저장은 이 휴대폰에만 됩니다." }),
    el("div", { class: "slots" }, SLOTS.map(([k, t]) => {
      const item = ITEMS[d[k]];
      return el("div", { class: "slot", onclick: () => pickFor(k) },
        item ? photo(item) : el("div", { class: "ph empty", text: "+ " + t }),
        el("span", { class: "no", text: item ? item.brand : t }));
    })),
    chosen.length ? chips(chosen) : null,
    name,
    el("div", { class: "actions" },
      el("button", { class: "btn fill", text: "저장", onclick: () => {
        if (!chosen.length) return toast("옷을 하나 이상 골라 주세요.");
        saveLook(name.value.trim() || "내 코디", chosen.map((i) => i.id));
        localStorage.removeItem(DRAFT_STORE);
        toast("저장했어요.");
        route();
      } }),
      el("button", { class: "btn", text: "Claude에게 물어보기", onclick: () => chosen.length ? copy(`이 조합 어때? ${chosen.map((i) => `${i.id} ${i.brand} ${i.name}`).join(" / ")}. 날씨와 내 기준으로 봐 줘(/outfit).`, "복사했어요. Claude에게 붙여 넣으세요.") : toast("옷을 먼저 골라 주세요.") })),
    sub(`저장한 코디 · ${savedLooks().length}`),
    savedLooks().length ? savedLooks().map((l, k) => {
      const items = l.ids.map((id) => ITEMS[id]).filter(Boolean);
      return el("div", { class: "saved" },
        el("h3", {}, el("span", { class: "no", style: "margin-right:8px", text: l.at.slice(5) }), l.name),
        el("div", { class: "row4" }, items.map((i) => { const b = photo(i); b.onclick = () => showItem(i.id); return b; })),
        chips(items),
        el("div", { class: "actions" },
          el("button", { class: "btn", text: "입었음 · 문장 복사", onclick: () => copy(wornText(l.ids, l.name), "복사했어요.") }),
          el("button", { class: "btn ghost", text: "지우기", onclick: () => {
            const list = savedLooks(); list.splice(k, 1); localStorage.setItem(LOOKS_STORE, JSON.stringify(list)); route();
          } })));
    }) : empty("No looks yet.", "오늘 탭의 ‘내 코디로 담기’나 위 칸에서 만들어 보세요."),
    colophon(),
  ];
}

// ── 구매 ────────────────────────────────────────────────────────────────
function buyView() {
  const b = D.buying, t = D.taste;
  const strong = (v) => /살 만|시착|구매/.test(v);
  const limitKo = { coat: "코트", trousers: "슬랙스", denim: "데님", knit: "니트" };
  return [
    sec("Buying", "살까 말까 기록"),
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
    el("ul", { class: "shelf" }, b.pending.map((p) => el("li", {},
      el("div", {}, el("div", { class: "b", text: p.brand }), el("div", { class: "n", text: p.name }), el("div", { class: "small", text: `${p.cat} · ${p.color} · ${p.size || "-"}` })),
      el("span", { class: "p", style: `width:14px;height:14px;background:${p.hex};align-self:center` })))),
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
function showItem(id) {
  const i = ITEMS[id];
  if (!i) return;
  const inLooks = [
    ...D.looks.filter((l) => l.pieces.includes(id)).map((l) => `${D.day.when === "Today" ? "오늘" : "내일"} Look 0${l.n} · ${l.title}`),
    ...D.plan.filter((l) => l.items.includes(id)).map((l) => `스타일리스트 예시 · ${l.name}`),
    ...savedLooks().filter((l) => l.ids.includes(id)).map((l) => `내 코디 · ${l.name}`),
  ];
  const box = photo(i);
  box.onclick = () => zoom([i]);
  const row = (k, v) => (v ? [el("dt", { text: k }), el("dd", {}, v)] : null);
  openSheet(`${i.id} · ${i.cat}`, el("div", { class: "detail" },
    box,
    el("div", { class: "brand", style: "margin-top:14px", text: i.brand }),
    el("h3", { text: i.name }),
    el("dl", { class: "spec" },
      row("색", el("span", {}, el("span", { class: "dot", style: `background:${i.hex}` }), i.color)),
      row("사이즈", i.size), row("핏", i.fit), row("손이 감", i.freq), row("상태", i.status === "보유" ? "보유" : "보유 여부 확인 필요"),
      row("소재", i.mat), row("실측 cm", i.meas), row("착용감", i.memo), row("메모", i.note)),
    inLooks.length ? [sub("이 옷이 들어간 코디"), el("ul", { class: "shelf" }, inLooks.map((t) => el("li", {}, el("span", { class: "n", text: t }))))] : null,
    el("div", { class: "actions" },
      el("button", { class: "btn fill", text: "입었음 · 문장 복사", onclick: () => copy(wornText([id]), "복사했어요. Claude에게 붙여 넣으세요.") }),
      i.slot !== "acc" ? el("button", { class: "btn", text: "코디 칸에 넣기", onclick: () => { setDraft(i.slot, id); closeSheet(); location.hash = "#closet/looks"; } }) : null)));
}

// ── 길 찾기 ─────────────────────────────────────────────────────────────
const VIEWS = { today, new: newView, reads: readsView, closet: closetView, "closet/taste": tasteView,
  "closet/gaps": gapsView, "closet/looks": looksView, buy: buyView };
function route() {
  const hash = location.hash.slice(1) || "today";
  const view = VIEWS[hash] || today;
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
      KEY = await crypto.subtle.importKey("raw", b64(stored.raw), "AES-GCM", true, ["decrypt"]);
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
function show(data) {
  D = data;
  ITEMS = Object.fromEntries(D.items.map((i) => [i.id, i]));
  $("#issue").textContent = `${D.issue} · ${md(D.built)} 갱신`;
  $("#top").hidden = $("#tabs").hidden = false;
  window.addEventListener("hashchange", route);
  route();
}
document.addEventListener("click", (e) => { if (e.target.closest("[data-close]")) closeSheet(); });
if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js");
start().catch((err) => { $("#app").replaceChildren(empty("Can't open.", "자료를 읽지 못했어요: " + err.message)); });
