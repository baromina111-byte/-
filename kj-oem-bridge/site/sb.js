// SCENT BRIDGE 공용 스크립트. 언어는 주소가 정한다(/find = 일본어, /ko/find = 한국어).
window.SB = (function () {
  const MAIL = "baromina111@gmail.com";
  const lang = document.documentElement.lang === "ko" ? "ko" : "ja";
  const path = p => lang === "ko" ? "/ko" + (p === "/" ? "" : p) : p;
  const store = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} } };

  async function api(p, opt = {}) {
    const init = { method: opt.method || (opt.body ? "POST" : "GET"), headers: {}, credentials: "same-origin" };
    if (opt.body) { init.headers["Content-Type"] = "application/json"; init.body = JSON.stringify(opt.body); }
    let res;
    try { res = await fetch("/api/" + p, init); } catch (e) { const er = new Error("network"); er.code = 0; throw er; }
    const data = await res.json().catch(() => null);
    if (!res.ok || !data) { const er = new Error(data?.error || "error"); er.code = res.ok ? 0 : res.status; throw er; } // 응답이 JSON이 아니면 접수된 것이 아니다
    return data;
  }
  // 로그인한 적이 있는 브라우저에서만 회원 정보를 묻는다. 처음 온 사람은 서버를 부르지 않는다.
  let meP = null;
  const member = on => store.set("sb-m", on ? "1" : null);
  const me = fresh => {
    if (!fresh && !meP && store.get("sb-m") !== "1") return Promise.resolve(null);
    if (fresh || !meP) meP = api("auth/me").then(d => { member(!!d.user); return d.user; }).catch(() => null);
    return meP;
  };
  const el = (tag, attrs, ...kids) => {
    const e = document.createElement(tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === "class") e.className = v; else if (k.startsWith("on")) e.addEventListener(k.slice(2), v); else if (k === "text") e.textContent = v; else e.setAttribute(k, v === true ? "" : v);
    }
    for (const k of kids.flat()) if (k != null && k !== false) e.append(k instanceof Node ? k : String(k));
    return e;
  };
  const isEmail = v => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v || "").trim());
  // "３００", "1,000", "1万2千", "5백개", "300〜500" → 첫 수량. 읽지 못하면 null
  const num = v => {
    const m = /(?=\d)(?:(\d+(?:\.\d+)?)[万만])?(?:(\d+(?:\.\d+)?)[千천])?(?:(\d+)[百백])?(\d+(?:\.\d+)?)?/.exec(String(v == null ? "" : v).normalize("NFKC").replace(/[,\s]/g, ""));
    return m && Math.round((m[1] || 0) * 1e4 + (m[2] || 0) * 1e3 + (m[3] || 0) * 100 + Number(m[4] || 0));
  };

  // 공개 목록. 페이지에 든 목록(data.js)과 실서버 목록 가운데 확인일이 늦은 쪽을 쓴다. 관리자에서 숨긴 공장은 빠진다.
  const makers = () => api("public/makers").then(r => {
    const own = Object.fromEntries((window.SB_MAKERS || []).map(m => [m.id, m]));
    return { ...r, makers: r.makers.map(m => (own[m.id]?.checked > m.checked ? own[m.id] : m)) };
  });

  // 고른 조건(품목·수량·공장 번호)을 페이지 사이로 넘긴다. 주소가 먼저이고, 없으면 이 탭에서 마지막에 고른 값을 쓴다.
  //   /find?item=diffuser,candle&qty=300   /start?item=diffuser&qty=300&makers=M-02,M-03
  const cond = {
    get() {
      const q = new URLSearchParams(location.search), ids = (window.SB_TAGS || []).map(t => t.id);
      let c = {};
      if (["item", "qty", "makers"].some(k => q.has(k))) c = { items: (q.get("item") || "").split(","), qty: q.get("qty"), makers: (q.get("makers") || "").split(",") };
      else try { c = JSON.parse(sessionStorage.getItem("sb-cond")) || {}; } catch (e) {}
      const items = [...new Set(c.items || [])].filter(x => ids.includes(x));
      return { items, item: items[0] || "", qty: num(c.qty), makers: [...new Set(c.makers || [])].filter(x => /^M-\d+$/.test(x)).slice(0, 3) };
    },
    set(c) { try { sessionStorage.setItem("sb-cond", JSON.stringify({ items: c.items || (c.item ? [c.item] : []), qty: c.qty || null, makers: c.makers || [] })); } catch (e) {} },
    url(p, c) {
      const q = [["item", (c.items || (c.item ? [c.item] : [])).join(",")], ["qty", c.qty || ""], ["makers", (c.makers || []).join(",")]].filter(x => x[1]).map(x => x[0] + "=" + x[1]).join("&");
      return path(p) + (q ? "?" + q : "");
    },
  };

  const F = {
    ja: { sending: "送信しています…", ok: "受け付けました", no: "受付番号", steps: ["当方が内容を確認します", "2営業日以内にメールでご連絡します", "条件に合う候補をまとめてお送りします"], spam: "メールが届かない場合は、迷惑メールフォルダもご確認ください。",
      bad: "送信できませんでした", badD: `入力内容は残っています。もう一度お試しいただくか、内容をコピーして ${MAIL} へお送りください。`, many: `短い時間に続けて送信されたため、受付を止めています。10分ほどおいてからお試しいただくか、${MAIL} へお送りください。`,
      check: "入力内容をご確認ください", retry: "もう一度送信", mail: "メールで送る", copy: "内容をコピー", copied: "コピーしました" },
    ko: { sending: "보내는 중입니다…", ok: "접수했습니다", no: "접수번호", steps: ["저희가 내용을 확인합니다", "영업일 2일 안에 메일로 연락드립니다", "조건에 맞는 후보를 정리해 보내 드립니다"], spam: "메일이 오지 않으면 스팸함도 확인해 주세요.",
      bad: "보내지 못했습니다", badD: `입력한 내용은 그대로 있습니다. 다시 보내시거나, 내용을 복사해 ${MAIL}로 보내 주세요.`, many: `짧은 시간에 여러 번 보내져 접수를 잠시 막았습니다. 10분쯤 뒤에 다시 보내시거나 ${MAIL}로 보내 주세요.`,
      check: "입력 내용을 확인해 주세요", retry: "다시 보내기", mail: "메일로 보내기", copy: "내용 복사", copied: "복사했습니다" },
  }[lang];

  // 폼 공용 처리. o = { path, check(): [[칸, 안내문구], …], body(): 보낼 값, mail(): { subject, text }, steps?: […], done?(응답) }
  // 성공: 폼 자리에 접수 완료 상자 / 실패: 입력은 남기고 다시 보내기·메일·복사 단추를 보인다.
  function form(f, o) {
    f.noValidate = true;
    const btn = f.querySelector("[type=submit]"), label = btn.innerHTML;
    let busy = false, box = null;
    const clear = () => { if (box) box.remove(); box = null; f.querySelectorAll(".ferr").forEach(e => e.remove()); f.querySelectorAll("[aria-invalid]").forEach(e => { e.removeAttribute("aria-invalid"); e.removeAttribute("aria-describedby"); }); };
    const mark = (input, msg, i) => {
      const id = "ferr-" + (input.id || input.name || "x") + "-" + i;
      input.setAttribute("aria-invalid", "true"); input.setAttribute("aria-describedby", id);
      (input.closest("label") || input).insertAdjacentElement(input.closest("label") ? "beforeend" : "afterend", el("span", { class: "ferr", id }, msg));
    };
    const show = (title, text) => {
      const m = o.mail(), copyBtn = el("button", { type: "button", class: "sb-btn sb-line" }, F.copy);
      copyBtn.onclick = async () => { try { await navigator.clipboard.writeText(m.subject + "\n\n" + m.text); copyBtn.textContent = F.copied; } catch (e) { const ta = el("textarea", { readonly: true, rows: 8 }); ta.value = m.text; copyBtn.replaceWith(ta); ta.select(); } };
      box = el("div", { class: "failbox", role: "alert" }, el("b", null, title), el("p", null, text), el("div", null,
        el("button", { type: "button", class: "sb-btn", onclick: send }, F.retry),
        el("a", { class: "sb-btn sb-line", href: `mailto:${MAIL}?subject=${encodeURIComponent(m.subject)}&body=${encodeURIComponent(m.text)}` }, F.mail), copyBtn));
      btn.insertAdjacentElement("afterend", box);
    };
    async function send() {
      if (busy) return;
      clear();
      const errs = (o.check ? o.check() : []).filter(Boolean);
      if (errs.length) { errs.forEach(([input, msg], i) => mark(input, msg, i)); errs[0][0].focus(); return; }
      busy = true; btn.disabled = true; btn.textContent = F.sending;
      try {
        const r = await api(o.path, { body: { ...o.body(), lang } });
        if (!r.id && r.saved !== false) throw new Error("no id"); // 접수번호가 없으면 저장되지 않은 것이다. 접수했다고 말하지 않는다
        const rc = el("div", { class: "receipt", tabindex: "-1", role: "status" }, el("h3", null, F.ok), r.id && el("p", { class: "rno" }, F.no + " ", el("b", null, r.id)), el("ol", null, (o.steps || F.steps).map(s => el("li", null, s))), el("p", { class: "consent" }, F.spam));
        f.hidden = true; f.insertAdjacentElement("afterend", rc); rc.focus({ preventScroll: true }); rc.scrollIntoView({ block: "center" });
        if (o.done) o.done(r, rc);
      } catch (e) {
        if (e.code === 400) show(F.check, F.badD); else if (e.code === 429) show(F.bad, F.many); else show(F.bad, F.badD);
      } finally { busy = false; btn.disabled = false; btn.innerHTML = label; }
    }
    // 틀린 칸을 고치기 시작하면 그 칸의 안내문구만 지운다
    f.addEventListener("input", e => {
      const x = e.target.closest("[aria-invalid]"); if (!x) return;
      document.getElementById(x.getAttribute("aria-describedby"))?.remove();
      x.removeAttribute("aria-invalid"); x.removeAttribute("aria-describedby");
    });
    f.addEventListener("submit", e => { e.preventDefault(); send(); });
  }

  // 머리글: 휴대폰 메뉴와 로그인 표시
  function head() {
    const h = document.querySelector(".sb-head"); if (!h) return;
    const b = h.querySelector(".sb-menu"), open = on => { h.toggleAttribute("data-open", on); b.setAttribute("aria-expanded", String(on)); };
    if (b) {
      b.onclick = () => { const on = !h.hasAttribute("data-open"); open(on); if (on) h.querySelector(".sb-nav a").focus({ preventScroll: true }); };
      h.addEventListener("focusout", e => { if (e.relatedTarget && !h.contains(e.relatedTarget)) open(false); }); // 키보드로 메뉴를 벗어나면 닫는다
      h.addEventListener("click", e => { if (e.target.closest(".sb-nav a")) open(false); });
      document.addEventListener("keydown", e => { if (e.key === "Escape" && h.hasAttribute("data-open")) { open(false); b.focus(); } });
      document.addEventListener("click", e => { if (!h.contains(e.target)) open(false); });
    }
    const a = h.querySelector("[data-acct]");
    if (a) me().then(u => { if (!u) return; a.textContent = a.dataset.my; if (u.role === "admin") a.href = "/admin"; });
  }
  store.set("sb-lang", lang);
  // 연락 메일은 위의 MAIL 한 곳에서만 정한다. 페이지에는 <a data-mail></a> 만 둔다.
  document.querySelectorAll("a[data-mail]").forEach(a => { a.href = "mailto:" + MAIL; if (!a.textContent.trim()) a.textContent = MAIL; });
  head();
  return { MAIL, lang, path, store, api, me, member, el, isEmail, num, makers, cond, form };
})();
