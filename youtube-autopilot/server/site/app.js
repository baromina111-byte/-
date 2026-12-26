/** The settings page. Everything shown comes from /api/state; every button sends one request and shows what came back. */

/**
 * @typedef {{ id: string, title: string, handle: string | null, picture: string | null, numbers: boolean, trouble: string | null }} Channel
 * @typedef {object} State
 * @property {boolean} signedIn
 * @property {boolean} [canSignIn]
 * @property {string} redirect
 * @property {{ name: string, url: string, connected: boolean }} connector
 * @property {{ ready: boolean, id: string | null }} google
 * @property {Channel[]} channels
 * @property {boolean} paused
 * @property {{ at: number, what: string, channel: string | null, detail: string }[]} log
 */

const page = /** @type {HTMLElement} */ (document.getElementById("page"));
const tools = /** @type {HTMLElement} */ (document.getElementById("tools"));
const say = /** @type {HTMLElement} */ (document.getElementById("say"));

/** What Google's sign-in can come back with, and what to do about it. @type {Record<string, string>} */
const PROBLEMS = {
  "way-over": "로그인 시간이 지났습니다. 한 번 더 눌러 주세요.",
  "said-no": "구글 화면에서 취소하셨습니다. 연결하려면 다시 눌러 주세요.",
  unchecked: "권한 칸이 비어 있었습니다. 다시 연결하면서 권한 칸을 모두 체크해 주세요.",
  "no-channel": "고르신 계정에는 유튜브 채널이 없습니다. 채널 이름이 보이는 계정을 골라 주세요.",
  "other-channel": "여기에 연결된 채널이 아닙니다. 연결된 채널의 계정으로 들어와 주세요.",
  "no-key": "구글이 연결 열쇠를 주지 않았습니다. 한 번 더 연결해 주세요.",
  accessNotConfigured: "YouTube Data API v3가 꺼져 있습니다. 1단계의 ②에서 Enable을 누르고 몇 분 뒤 다시 연결해 주세요.",
  SERVICE_DISABLED: "YouTube Data API v3가 꺼져 있습니다. 1단계의 ②에서 Enable을 누르고 몇 분 뒤 다시 연결해 주세요.",
  "client-refused": "구글이 클라이언트 정보를 받지 않았습니다. 1단계의 파일을 다시 넣어 주세요.",
  "redirect-refused": "리디렉션 주소가 구글에 등록돼 있지 않습니다. 1단계의 ⑤에서 주소를 그대로 넣어 주세요.",
  youtubeSignupRequired: "이 계정에는 유튜브 채널이 없습니다.",
  quotaExceeded: "오늘 쓸 수 있는 유튜브 요청을 다 썼습니다. 오후 5시쯤 다시 해 주세요.",
  google: "구글 연결이 끝나지 않았습니다. 잠시 뒤 다시 해 주세요.",
  "unknown-client": "Claude의 연결 요청을 알아보지 못했습니다. Claude에서 이 연결을 지우고 다시 추가해 주세요.",
};

/**
 * @param {string} tag @param {Record<string, any> | null} [properties]
 * @param {...(Node | string | null | false | undefined)} children
 * @returns {HTMLElement}
 */
function el(tag, properties, ...children) {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(properties ?? {})) {
    if (name.startsWith("on")) element.addEventListener(name.slice(2), value);
    else if (value === true) element.setAttribute(name, "");
    else if (value !== false && value !== null && value !== undefined) element.setAttribute(name, String(value));
  }
  element.append(...children.filter((child) => child !== null && child !== false && child !== undefined));
  return element;
}

/** A name as it stands on Google's or Claude's screen. @param {string} text */
const label = (text) => el("b", { lang: "en" }, text);

/** @type {ReturnType<typeof setTimeout> | undefined} */
let quiet;
/** @param {string} words */
function tell(words) {
  clearTimeout(quiet);
  say.replaceChildren(el("p", null, words));
  quiet = setTimeout(() => say.replaceChildren(), 6000);
}

/** @param {string} path @param {unknown} [body] @returns {Promise<any>} */
async function ask(path, body) {
  const response = await fetch(`/api/${path}`, body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const answer = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(answer.message ?? "서버가 답하지 않습니다. 잠시 뒤 다시 해 주세요.");
  return answer;
}

/**
 * A button that waits for its work and says when it failed.
 * @param {string} words @param {() => Promise<unknown>} work @param {string} [kind]
 */
function button(words, work, kind = "button") {
  const element = /** @type {HTMLButtonElement} */ (
    el(
      "button",
      {
        type: "button",
        class: kind,
        onclick: async () => {
          element.disabled = true;
          element.setAttribute("aria-busy", "true");
          try {
            await work();
          } catch (error) {
            tell(error instanceof Error ? error.message : String(error));
          } finally {
            element.disabled = false;
            element.removeAttribute("aria-busy");
          }
        },
      },
      words,
    )
  );
  return element;
}

/** @param {string} text @param {string} what */
function copyRow(text, what) {
  return el(
    "div",
    { class: "copy" },
    el("code", null, text),
    button(
      "복사",
      async () => {
        await navigator.clipboard.writeText(text);
        tell(`${what} 복사했습니다.`);
      },
      "button small",
    ),
  );
}

/** @param {string} href @param {string} words */
const link = (href, words) => el("a", { class: "button small", href, target: "_blank", rel: "noreferrer" }, words);

/** @param {string} path */
const console_ = (path) => `https://console.cloud.google.com${path}?hl=en`;

/** @param {...(Node | string)} words */
const line = (...words) => el("li", null, ...words);

/** What to do, folded away once it is done. @param {string} title @param {boolean} over @param {Node[]} lines @param {...Node} after */
function howTo(title, over, lines, ...after) {
  const inside = [el("ul", { class: "how" }, ...lines), ...after];
  return over ? el("details", null, el("summary", null, title), el("div", { class: "folded" }, ...inside)) : el("div", { class: "folded" }, ...inside);
}

/** @param {string} title @param {(Node | string)[]} lines @param {...Node} after */
const task = (title, lines, ...after) => el("li", { class: "task" }, el("h3", null, title), el("ul", null, ...lines), ...after);

/** @param {string} id @param {string} secret @param {(state: State) => void} show */
async function saveClient(id, secret, show) {
  show(await ask("google", { id, secret }));
  tell("구글 연결 정보를 저장했습니다. 이제 채널을 연결하세요.");
}

/** The file Google offers when a client is made. @param {File} file @param {string} redirect @param {(state: State) => void} show */
async function readClientFile(file, redirect, show) {
  /** @type {any} */
  let content;
  try {
    content = file.size < 20_000 ? JSON.parse(await file.text()) : null;
  } catch {
    content = null;
  }
  const web = content?.web;
  if (content?.installed) throw new Error("종류가 다른 클라이언트입니다. ⑤에서 Application type을 Web application으로 골라 다시 만들어 주세요.");
  if (typeof web?.client_id !== "string" || typeof web?.client_secret !== "string") throw new Error("구글에서 받은 JSON 파일이 아닙니다. 이름이 client_secret으로 시작하는 파일을 넣어 주세요.");
  if (!web.redirect_uris?.includes(redirect)) throw new Error("이 클라이언트에 리디렉션 주소가 없습니다. ⑤의 주소를 Authorized redirect URIs에 넣고 저장한 뒤, 파일을 다시 넣어 주세요.");
  await saveClient(web.client_id, web.client_secret, show);
}

/** @param {State} state @param {(state: State) => void} show */
function googleSteps(state, show) {
  const input = /** @type {HTMLInputElement} */ (el("input", { type: "file", accept: ".json,application/json", "aria-label": "구글에서 받은 JSON 파일 고르기" }));
  const take = async (/** @type {File | undefined} */ file) => {
    if (!file) return;
    try {
      await readClientFile(file, state.redirect, show);
    } catch (error) {
      tell(error instanceof Error ? error.message : String(error));
    }
    input.value = "";
  };
  input.addEventListener("change", () => take(input.files?.[0]));
  const drop = el("label", { class: "file" }, el("b", null, "받은 JSON 파일을 여기에 넣기"), el("small", null, "눌러서 고르거나 끌어다 놓으세요"), input);
  drop.addEventListener("dragover", (event) => {
    event.preventDefault();
    drop.classList.add("over");
  });
  drop.addEventListener("dragleave", () => drop.classList.remove("over"));
  drop.addEventListener("drop", (event) => {
    event.preventDefault();
    drop.classList.remove("over");
    void take(event.dataTransfer?.files[0]);
  });

  const id = /** @type {HTMLInputElement} */ (el("input", { name: "id", autocomplete: "off", spellcheck: "false" }));
  const secret = /** @type {HTMLInputElement} */ (el("input", { name: "secret", type: "password", autocomplete: "off" }));
  const byHand = el(
    "details",
    null,
    el("summary", null, "파일 대신 직접 붙여 넣기"),
    el("form", { onsubmit: (/** @type {Event} */ event) => event.preventDefault() }, el("label", { class: "field" }, "Client ID", id), el("label", { class: "field" }, "Client secret", secret), el("div", { class: "buttons" }, button("저장", () => saveClient(id.value, secret.value, show)))),
  );

  return [
    el("p", { class: "hint" }, "컴퓨터에서 하시면 편합니다. 채널 주인이 아닌 구글 계정으로 하셔도 됩니다. 굵은 영어는 구글 화면에 적힌 이름이고, 화면이 한국어로 나오면 같은 자리의 버튼을 누르세요. 카드 등록이나 무료 체험은 필요 없습니다. 처음이면 약관 동의 창이 먼저 나옵니다."),
    el(
      "ol",
      null,
      task("① 프로젝트 만들기", [line(label("Project name"), "에 DAYMOV Studio를 넣고 ", label("Create"), "를 누릅니다.")], el("div", { class: "buttons" }, link(console_("/projectcreate"), "프로젝트 만들기 열기"))),
      task(
        "② 유튜브 기능 두 개 켜기",
        [line("두 페이지를 하나씩 열어 ", label("Enable"), "을 누릅니다."), line("위쪽 프로젝트 이름이 DAYMOV Studio인지 확인하세요.")],
        el("div", { class: "buttons" }, link(console_("/apis/library/youtube.googleapis.com"), "YouTube Data API v3 열기"), link(console_("/apis/library/youtubeanalytics.googleapis.com"), "YouTube Analytics API 열기")),
      ),
      task(
        "③ 앱 정보 넣기",
        [
          line(label("Get started"), "를 누르고 ", label("App name"), "에 DAYMOV Studio, ", label("User support email"), "에 회원님 이메일을 넣습니다."),
          line(label("Audience"), "는 ", label("External"), "을 고릅니다."),
          line(label("Contact information"), "에 회원님 이메일을 넣고, 동의 칸을 체크한 뒤 ", label("Create"), "를 누릅니다."),
        ],
        el("div", { class: "buttons" }, link(console_("/auth/overview"), "앱 정보 열기")),
      ),
      task("④ 앱 게시하기", [line(label("Publish app"), "을 누르고 확인합니다."), line("이걸 빼먹으면 7일마다 연결이 끊어집니다.")], el("div", { class: "buttons" }, link(console_("/auth/audience"), "Audience 열기"))),
      task(
        "⑤ 클라이언트 만들기",
        [
          line(label("Create client"), "를 누르고 ", label("Application type"), "에서 ", label("Web application"), "을 고릅니다."),
          line(label("Authorized redirect URIs"), " 아래에서 주소 칸을 추가하고 이 주소를 그대로 붙여 넣습니다."),
        ],
        copyRow(state.redirect, "주소를"),
        el("ul", null, line(label("Create"), "를 누르고, 나온 창에서 ", label("Download JSON"), "을 누릅니다. 이 창은 한 번만 나옵니다.")),
        el("div", { class: "buttons" }, link(console_("/auth/clients"), "Clients 열기")),
      ),
      task("⑥ 받은 파일 넣기", [line("파일 내용은 암호로 잠가 이 서버에만 보관합니다.")], drop, byHand),
    ),
  ];
}

/** @param {State} state @param {(state: State) => void} show */
function channelList(state, show) {
  return el(
    "ul",
    { class: "channels" },
    ...state.channels.map((channel) =>
      el(
        "li",
        null,
        channel.picture ? el("img", { src: channel.picture, alt: "", width: 44, height: 44, referrerpolicy: "no-referrer" }) : el("span", { class: "blank", "aria-hidden": "true" }, channel.title.slice(0, 1)),
        el("div", null, el("b", null, channel.title), " ", el("small", null, channel.handle ?? ""), channel.trouble ? el("p", { class: "wrong" }, channel.trouble) : !channel.numbers && el("p", { class: "wrong" }, "통계 권한이 빠졌습니다. 다시 연결하면서 모두 체크해 주세요.")),
        button(
          "빼기",
          async () => {
            if (!confirm(`${channel.title} 채널의 연결을 끊을까요? 유튜브의 영상과 예약은 그대로 남습니다.`)) return;
            show(await ask("disconnect", { channel: channel.id }));
          },
          "plain",
        ),
      ),
    ),
  );
}

/** @param {number} number @param {string} title @param {"done" | "now" | "later"} stage @param {(Node | null | false)[]} inside */
function step(number, title, stage, inside) {
  return el("section", { class: `step ${stage}` }, el("span", { class: "number", "aria-hidden": "true" }, stage === "done" ? "✓" : String(number)), el("div", { class: "inside" }, el("h2", null, title, stage === "done" && el("span", { class: "unseen" }, " 끝남")), ...inside.filter((node) => node !== null && node !== false)));
}

/** @param {Date} date */
const moment = (date) => new Intl.DateTimeFormat("ko-KR", { month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" }).format(date);

/** @param {string} title @param {string | null} words @param {(Node | null | false)[]} [more] @param {Node[]} [below] */
function draw(title, words, more = [], below = []) {
  const heading = el("h1", { tabindex: "-1" }, title);
  page.replaceChildren(el("div", { class: "band" }, el("div", { class: "wide" }, heading, words && el("p", null, words), ...more)), ...(below.length ? [el("div", { class: "wide body" }, ...below)] : []));
  return heading;
}

/** Everything, for the person who is signed in. @param {State} state */
function showState(state) {
  const show = showState;
  const connected = state.channels.length > 0;
  const all = state.google.ready && connected && state.connector.connected;
  tools.replaceChildren(
    button(
      "로그아웃",
      async () => {
        await ask("leave", {});
        location.assign("/");
      },
      "plain",
    ),
  );

  const connect = button(connected ? "다른 채널 연결하기" : "채널 연결하기", async () => location.assign((await ask("connect", {})).location), connected ? "button" : "button primary");
  const title = all ? (state.paused ? "잠시 멈춰 두었습니다" : "모두 연결됐습니다") : !state.google.ready ? "유튜브를 직접 연결합니다" : !connected ? "이제 채널을 연결하세요" : "마지막으로 Claude에 붙이세요";
  const words = all ? (state.paused ? "Claude는 채널을 볼 수만 있고, 올리거나 바꾸지 못합니다." : "이 창은 닫아도 됩니다. 예약한 영상은 유튜브가 시각에 맞춰 공개합니다.") : "세 단계를 한 번만 하면 됩니다. 중간에 닫아도 여기서 이어집니다.";

  const guide = googleSteps(state, show);
  const redo = el("details", null, el("summary", null, "구글 연결 정보 바꾸기"), ...guide);
  draw(title, words, [], [
    step(1, "구글에서 연결 정보 만들기", state.google.ready ? "done" : "now", state.google.ready ? [redo] : guide),
    step(
      2,
      "유튜브 채널 연결하기",
      connected ? "done" : state.google.ready ? "now" : "later",
      !state.google.ready
        ? [el("p", null, "1단계가 끝나면 열립니다.")]
        : [
            connected && channelList(state, show),
            howTo("연결할 때 누를 곳 보기", connected, [
              line("계정을 고른 뒤 ", el("b", null, "연결할 채널 이름"), "을 누르세요."),
              line("'확인되지 않은 앱' 안내가 나오면 ", label("Advanced"), "(고급)를 누르고 ", label("Go to DAYMOV Studio"), "를 누르세요. 회원님이 방금 만든 앱이라 나오는 안내입니다."),
              line("권한 칸은 ", el("b", null, "모두 체크"), "하세요."),
            ]),
            el("div", { class: "buttons" }, connect),
          ],
    ),
    step(
      3,
      "Claude에 붙이기",
      state.connector.connected ? "done" : connected ? "now" : "later",
      !connected
        ? [el("p", null, "2단계가 끝나면 열립니다.")]
        : [
            howTo(
              "연결 방법 다시 보기",
              state.connector.connected,
              [
                line("Claude의 연결 화면에서 ", label("+ Add"), "를 누르고 ", label("Add custom connector"), "를 고릅니다."),
                line("주소와 이름을 아래 그대로 넣습니다. 이름이 다르면 관리 앱이 찾지 못합니다."),
                line("연결을 누르면 이 페이지가 다시 열립니다. ", el("b", null, "허용"), "을 누르면 끝입니다."),
              ],
              copyRow(state.connector.url, "주소를"),
              copyRow(state.connector.name, "이름을"),
              el("div", { class: "buttons" }, el("a", { class: state.connector.connected ? "button" : "button primary", href: "https://claude.ai/customize/connectors", target: "_blank", rel: "noreferrer" }, "Claude 연결 화면 열기")),
            ),
          ],
    ),
    connected &&
      el(
        "section",
        { class: "part" },
        el("h2", null, state.paused ? "다시 시작하기" : "잠시 멈추기"),
        el("p", { class: "hint" }, "멈추면 Claude와 관리 앱이 아무것도 올리거나 바꾸지 못합니다. 유튜브에 이미 예약된 영상은 그대로 공개됩니다."),
        el(
          "div",
          { class: "buttons" },
          button(state.paused ? "다시 시작" : "잠시 멈춤", async () => show(await ask("pause", { paused: !state.paused }))),
          state.connector.connected &&
            button(
              "Claude 연결 끊기",
              async () => {
                if (confirm("Claude의 연결을 끊을까요? 다시 쓰려면 Claude에서 연결을 눌러야 합니다.")) show(await ask("forget-claude", {}));
              },
              "plain",
            ),
        ),
      ),
    state.log.length > 0 &&
      el("section", { class: "part" }, el("h2", null, "최근에 한 일"), el("ul", { class: "log" }, ...state.log.map((entry) => el("li", null, el("time", { datetime: new Date(entry.at).toISOString() }, moment(new Date(entry.at))), el("span", null, [entry.what, entry.channel, entry.detail].filter(Boolean).join(" · ")))))),
  ].filter((node) => node !== false));
}

/** @param {State} state @param {string | null} question */
function showDoor(state, question) {
  tools.replaceChildren();
  const enter = button("구글로 들어가기", async () => location.assign((await ask("sign-in", question ? { ask: question } : {})).location), "button primary");
  if (state.canSignIn) draw(question ? "먼저 회원님인지 확인합니다" : "DAYMOV Studio", "여기에 연결된 유튜브 채널의 구글 계정으로 들어오세요.", [el("div", { class: "buttons" }, enter)]);
  else draw("받은 링크로 들어와 주세요", "Claude가 드린 설정 링크를 누르면 이 페이지가 열립니다. 링크는 한 번만 쓸 수 있으니, 이미 썼다면 Claude에게 새 링크를 달라고 해 주세요.");
}

/** Claude has asked to be let in. @param {State} state @param {string} question */
function showQuestion(state, question) {
  const answer = async (/** @type {boolean} */ allow) => location.assign((await ask("consent", { ask: question, allow })).location);
  draw("Claude가 연결하려고 합니다", "방금 Claude에서 연결을 누르셨나요? 누른 적이 없다면 거절하세요.", [el("div", { class: "buttons" }, button("허용", () => answer(true), "button primary"), button("거절", () => answer(false)))], [
    el(
      "section",
      { class: "part" },
      el("h2", null, "허용하면 할 수 있는 일"),
      el(
        "ul",
        { class: "can" },
        el("li", null, state.channels.length ? `${state.channels.map((channel) => channel.title).join(", ")} 채널에 영상을 올리고 예약하기` : "연결한 채널에 영상을 올리고 예약하기"),
        el("li", null, "제목, 설명, 번역, 썸네일, 공개 시각 바꾸기"),
        el("li", null, "조회수와 나라별 시청 보기"),
        el("li", { class: "not" }, "영상 지우기는 할 수 없습니다"),
        el("li", { class: "not" }, "구글 계정의 다른 내용은 볼 수 없습니다"),
      ),
    ),
  ]).focus();
}

async function start() {
  const fragment = new URLSearchParams(location.hash.slice(1));
  if (location.hash) history.replaceState(null, "", location.pathname);
  const [key, question, problem, connected] = ["k", "ask", "problem", "connected"].map((name) => fragment.get(name));

  /** @type {State} */
  let state = key ? await ask("enter", { key }).catch(async (error) => (tell(error.message), ask("state"))) : await ask("state");
  // A link that was already used may be opened again in a browser that is signed in.
  if (key && !state.signedIn) state = await ask("state");
  if (!state.signedIn) showDoor(state, question ?? null);
  else if (question) showQuestion(state, question);
  else showState(state);
  if (problem) tell(PROBLEMS[problem] ?? /** @type {string} */ (PROBLEMS["google"]));
  if (connected) tell(`${state.channels?.find((channel) => channel.id === connected)?.title ?? "채널"} 채널을 연결했습니다.`);
}

start().catch((error) => {
  draw("설정을 열지 못했습니다", error instanceof Error ? error.message : String(error), [el("div", { class: "buttons" }, button("다시 열기", async () => location.reload(), "button primary"))]);
});
