/**
 * An invented account that answers like the real connectors: same shapes, same refusals. Used by
 * the unit tests in Node and by the browser tests. Every name, id and number here is made up.
 */
import { createTube } from "./tube.js";

const DAY = 86_400_000;
const HOUR = 3_600_000;
const HEX = /^[a-f\d]{24}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

export const ORGANIZATION = "0a".repeat(12);
export const SHEET = "sheet-of-invented-videos-0001";

/** @param {number} n */
const hex = (n) => n.toString(16).padStart(24, "0");

/** The channels as the page's own settings describe them. */
export const CHANNELS = [
  { id: "history", name: "골목 역사", short: "역사", route: "buffer", bufferId: hex(0xa1), youtubeId: null, order: 1, categoryId: "27", record: { spreadsheetId: SHEET, tab: "역사" }, makerTask: "trig_history", rule: null, voice: "동네 골목에 남은 옛이야기를 또박또박 설명한다." },
  { id: "science", name: "부엌 과학", short: "과학", route: "buffer", bufferId: hex(0xa2), youtubeId: null, order: 2, categoryId: "27", record: { spreadsheetId: SHEET, tab: "과학" }, makerTask: "trig_science", rule: null, voice: "부엌에서 보는 일을 과학으로 푼다." },
  { id: "machine", name: "기계 해부", short: "기계", route: "buffer", bufferId: hex(0xa3), youtubeId: null, order: 3, categoryId: "28", record: { spreadsheetId: SHEET, tab: "기계" }, makerTask: "trig_machine", rule: null, voice: "" },
  { id: "bridge", name: "다리 이야기", short: "다리", route: "studio", bufferId: null, youtubeId: "UCinvented-channel-000001", order: 4, categoryId: "28", record: { spreadsheetId: SHEET, tab: "다리" }, makerTask: "trig_bridge", rule: { days: [1, 3, 5], time: "18:00", minGapHours: 24 }, voice: "" },
];

/** @param {string} code @param {string} message @param {object} [more] */
export const refusal = (code, message, more = {}) => ({ code, message, ...more });

/**
 * @param {object} options
 * @param {() => number} options.now
 * @param {(ms: number) => Promise<void>} [options.pause]  How long an answer takes.
 */
export function createWorld({ now, pause = async () => {} }) {
  let counter = 0x1000;
  const nextId = () => hex((counter += 1));
  const start = now();
  /** 19:00 in Seoul, `days` from today. @param {number} days @param {number} [hour] */
  const evening = (days, hour = 19) => {
    const seoul = new Date(start + 9 * HOUR);
    return Date.UTC(seoul.getUTCFullYear(), seoul.getUTCMonth(), seoul.getUTCDate() + days, hour - 9);
  };

  /** @type {any[]} */
  const posts = [];
  /** @type {Map<string, { status: string, checks: number, url: string }>} */
  const assets = new Map();
  /** @type {Map<string, { title: string, mimeType: string, size: number, text?: string, shared: boolean, at: number, picture?: string }>} */
  const files = new Map();

  /** @param {number} channel @param {number} at @param {string} title @param {{ views?: number, status?: string, text?: string, error?: string, durationMs?: number }} [more] */
  const addPost = (channel, at, title, { views, status = views === undefined ? "scheduled" : "sent", text = `${title.replace(/ #Shorts$/, "")}을 3분 안에 쉽게 풀었습니다.\n\n#상식 #쇼츠`, error, durationMs = 41_000 } = {}) => {
    const id = nextId();
    const assetId = nextId();
    assets.set(assetId, { status: "ready", checks: 0, url: "https://example.com/video.mp4" });
    posts.push({ id, channelId: hex(channel), status, at, title, text, assetId, views, error: error ?? null, durationMs, isAiGenerated: false, notifySubscribers: true, categoryId: "27", privacy: "public", madeForKids: false });
    return id;
  };

  addPost(0xa1, evening(-9), "골목마다 우물이 있던 까닭 #Shorts", { views: 412 });
  addPost(0xa1, evening(-7), "한옥 처마가 길게 나온 이유 #Shorts", { views: 655 });
  addPost(0xa1, evening(-5), "담장 돌을 비스듬히 쌓은 까닭 #Shorts", { views: 530 });
  addPost(0xa1, evening(-4), "장독대가 볕 드는 곳에 있는 이유 #Shorts", { views: 1184 });
  addPost(0xa1, evening(-2), "대문 문턱이 높았던 이유 #Shorts", { views: 2316 });
  addPost(0xa1, evening(-1), "온돌방 아랫목이 따뜻한 까닭 #Shorts", { views: 431 });
  addPost(0xa2, evening(-8), "비누 거품은 왜 둥글까 #Shorts", { views: 208 });
  addPost(0xa2, evening(-6), "양파를 썰면 눈물이 나는 이유 #Shorts", { views: 377 });
  addPost(0xa2, evening(-3), "냄비 손잡이가 덜 뜨거운 까닭 #Shorts", { views: 842 });
  addPost(0xa2, evening(-1), "얼음이 물에 뜨는 이유 #Shorts", { views: 96 });
  addPost(0xa3, evening(-1, 20), "지퍼는 어떻게 맞물릴까 #Shorts", { views: 352 });
  const first = addPost(0xa1, evening(0), "지붕 기와를 겹쳐 얹은 이유 #Shorts");
  addPost(0xa1, evening(1), "골목길이 구불구불한 까닭 #Shorts");
  addPost(0xa1, evening(3), "창호지에 구멍이 작았던 이유 #Shorts");
  addPost(0xa1, evening(4), "부뚜막을 낮게 만든 까닭 #Shorts");
  addPost(0xa2, evening(0), "식초로 물때가 지워지는 이유 #Shorts");
  addPost(0xa2, evening(1), "밥솥 추가 흔들리는 까닭 #Shorts");
  addPost(0xa3, evening(2), "볼펜 심 끝에 공이 있는 이유 #Shorts");

  const addFile = (/** @type {string} */ id, /** @type {string} */ title, /** @type {string} */ mimeType, /** @type {object} */ more = {}) =>
    files.set(id, { title, mimeType, size: 6_200_000, shared: false, at: start - HOUR, ...more });
  const link = (/** @type {string} */ id) => `https://drive.google.com/file/d/${id}/view`;
  addFile("video-steam-000001", "과학_005_김서림.mp4", "video/mp4");
  addFile("thumb-steam-000001", "과학_005_썸네일.jpg", "image/svg+xml");
  addFile("words-steam-000001", "과학_005_제목설명태그.txt", "text/plain", {
    text: "[제목]\n주전자 김은 왜 입구에서 안 보일까 #Shorts\n\n[설명]\n주전자 입구 바로 앞은 투명합니다. 조금 떨어진 곳부터 하얗게 보입니다.\n수증기가 식어 작은 물방울이 되어야 눈에 보이기 때문입니다.\n\n※ 영상의 장면은 이해를 돕기 위한 그림입니다.\n\n#김 #수증기 #생활과학\n\n출처\nhttps://example.org/steam\n\n[태그]\n김, 수증기, 생활 과학\n\n[설정]\n카테고리 27",
  });
  addFile("video-stairs-00001", "역사_013_계단.mp4", "video/mp4");
  addFile("video-hinge-000001", "기계_004_경첩.mp4", "video/mp4");
  addFile("video-arch-0000001", "다리_006_무지개다리.mp4", "video/mp4");
  addFile("video-english-0001", "EN_001_stone_steps.mp4", "video/mp4", { size: 7_900_000 });
  addFile("video-big-00000001", "원본_전체.mp4", "video/mp4", { size: 180_000_000 });

  const header = ["번호", "날짜", "주제", "핵심 사실", "제목", "Drive 영상", "게시 ID", "상태", "출처", "구독자/누적조회"];
  /** @type {Record<string, string[][]>} */
  const tabs = {
    역사: [
      header,
      ["12", "2026-12-25", "기와", "기와를 겹쳐 얹어 빗물이 새지 않음", "지붕 기와를 겹쳐 얹은 이유 #Shorts", `영상 ${link("video-old-00000001")}`, `buffer:${first}`, "공개 예약", "example.org/roof", ""],
      ["13", "2026-12-26", "돌계단", "돌계단 가운데가 닳은 까닭은 사람들이 가운데로 다녔기 때문", "돌계단 가운데만 닳은 까닭 #Shorts", `영상 ${link("video-stairs-00001")}`, "", "영상 완성(올려 대기)", "example.org/steps ; example.org/stone", ""],
    ],
    과학: [
      header,
      ["5", "2026-12-26", "주전자 김", "수증기는 투명하고, 식어서 물방울이 되면 하얗게 보임", "주전자 김은 왜 입구에서 안 보일까 #Shorts", `영상 ${link("video-steam-000001")} / 썸네일 ${link("thumb-steam-000001")} / 제목·설명·태그 ${link("words-steam-000001")}`, "", "영상 완성(올려 대기)", "example.org/steam", ""],
    ],
    기계: [header, ["3", "2026-12-20", "지퍼", "맞물리는 이", "지퍼는 어떻게 맞물릴까 #Shorts", "", "", "공개 완료", "", ""]],
    다리: [
      header,
      ["이전", "", "출렁다리", "", "", "", "", "기존 업로드", "", ""],
      ["6", "2026-12-26", "무지개다리", "돌이 서로 밀어 버팀", "못 하나 없이 버티는 돌다리의 비밀 #Shorts", link("video-arch-0000001"), "", "영상 완성(올려 대기)", "example.org/arch", ""],
      ["다음 편 메모", "2026-12-26", "나무다리로 고르기", "", "", "", "", "메모(영상 아님)", "", ""],
    ],
  };

  const taskOf = (/** @type {string} */ id, /** @type {string} */ name, /** @type {string} */ cron, on = true) => ({
    id,
    name,
    cron_expression: `CRON_TZ=Asia/Seoul ${cron}`,
    enabled: on,
    next_run_at: new Date(start + DAY).toISOString(),
    last_fired_at: new Date(start - DAY).toISOString(),
    last_run: { status: "ROUTINE_RUN_STATUS_SUCCEEDED" },
    derived_state: { prompt: "비밀이 아닌 긴 지시문" },
  });
  const tasks = [
    taskOf("trig_other", "날씨 알림", "0 7 * * *"),
    taskOf("trig_history", "골목 역사 만들기", "41 7 * * 2"),
    taskOf("trig_science", "부엌 과학 만들기", "43 7 * * 4"),
    taskOf("trig_machine", "기계 해부 만들기", "47 7 * * 6", false),
    taskOf("trig_bridge", "다리 이야기 만들기", "23 7 * * 1,3,5"),
    taskOf("trig_approve", "하루 한 번 승인 받기", "37 12 * * *"),
  ];

  const channels = [
    [0xa1, "골목 역사"],
    [0xa2, "부엌 과학"],
    [0xa3, "기계 해부"],
  ].map(([id, name]) => ({ id: hex(Number(id)), name, displayName: name, service: "youtube", type: "channel", avatar: "https://example.com/a.png", isDisconnected: false, isLocked: false }));
  channels.push({ id: hex(0xaf), name: "someone", displayName: "사진 계정", service: "instagram", type: "profile", avatar: "", isDisconnected: false, isLocked: false });

  /** @type {{ server: string, tool: string, input: any }[]} */
  const calls = [];
  /** @type {{ server: string, tool: string, error: object, times: number, after: boolean }[]} */
  const faults = [];
  /** What happens before each call, for tests of permission questions. */
  const hooks = { before: /** @type {(server: string) => Promise<void>} */ (async () => {}) };
  /**
   * `largest`: more posts with numbers than this are too much for one answer. `stale`: how many
   * lists still show the calendar as it was. `studio`: whether the person has added the direct
   * connection ("unknown" until the page has been allowed to use it).
   */
  const settings = { limit: 10, perAccount: false, receiveChecks: 2, zone: "Asia/Seoul", taskPage: 4, largest: 100, stale: 0, studio: /** @type {"absent" | "unknown" | "connected"} */ ("absent") };
  const tube = createTube({
    now,
    evening,
    open(address) {
      const file = files.get(new URL(address).searchParams.get("id") ?? "");
      return file?.shared ? file : null;
    },
  });
  /** Buffer's own count of requests, as its free plan has it. */
  const requests = [{ left: 150, every: 15 * 60_000, until: start }, { left: 600, every: DAY, until: start }, { left: 2857, every: 30 * DAY, until: start + 26 * DAY }];
  const countRequest = () => {
    for (const [i, item] of requests.entries()) {
      if (item.until <= now()) Object.assign(item, { left: [150, 600, 3000][i], until: now() + item.every });
      item.left -= 1;
    }
    return requests.map((item) => ({ remaining: item.left, resetSeconds: Math.ceil((item.until - now()) / 1000) }));
  };

  /** @param {any} post @param {boolean} metrics @param {boolean} full */
  const shown = (post, metrics, full) => ({
    id: post.id,
    status: post.status,
    allowedActions: [],
    via: "buffer",
    text: post.text,
    dueAt: new Date(post.at).toISOString(),
    sentAt: post.status === "sent" ? new Date(post.at + 99_000).toISOString() : null,
    createdAt: new Date(post.at - DAY).toISOString(),
    channelId: post.channelId,
    channelService: "youtube",
    shareMode: "customScheduled",
    tags: [],
    error: post.error,
    assets: [{ __typename: "VideoAsset", id: post.assetId, type: "video", mimeType: "video/mp4", video: { durationMs: post.durationMs, title: "Untitled Video" } }],
    ...(metrics && post.views !== undefined
      ? { metrics: [{ type: "reactions", value: 3, unit: "count" }, { type: "comments", value: 0, unit: "count" }, { type: "views", value: post.views, unit: "count" }], metricsUpdatedAt: new Date(start - 2 * HOUR).toISOString() }
      : {}),
    ...(full
      ? {
          metadata: { __typename: "YoutubePostMetadata", type: "short", title: post.title, privacy: post.privacy, license: "youtube", category: { categoryId: post.categoryId, title: "Education" }, notifySubscribers: post.notifySubscribers, madeForKids: post.madeForKids, embeddable: true, isAiGenerated: post.isAiGenerated },
          externalLink: post.status === "sent" ? `https://www.youtube.com/shorts/${post.id.slice(-11)}` : null,
          author: { email: "nobody@example.com", name: "누군가" },
        }
      : {}),
  });

  const need = (/** @type {boolean} */ condition, /** @type {string} */ message) => {
    if (!condition) throw refusal("tool_error", message);
  };
  const needPlace = (/** @type {string} */ channelId) => {
    const held = posts.filter((post) => post.status === "scheduled" && (settings.perAccount || post.channelId === channelId)).length;
    need(held < settings.limit, "You have reached the scheduled post limit");
  };
  const checkDue = (/** @type {any} */ input) => {
    need(ISO.test(input.dueAt ?? ""), "dueAt must be ISO 8601 with an offset");
    need(Date.parse(input.dueAt) > now(), "dueAt must be in the future");
  };
  const YOUTUBE_KEYS = new Set(["type", "title", "categoryId", "privacy", "license", "notifySubscribers", "madeForKids", "embeddable", "isAiGenerated"]);
  const checkYoutube = (/** @type {any} */ metadata) => {
    const youtube = metadata?.youtube;
    need(Boolean(youtube?.type && youtube.title && youtube.categoryId), "YouTube needs type, title and categoryId");
    need(Object.keys(youtube).every((key) => YOUTUBE_KEYS.has(key)), "Unknown YouTube setting");
    need([...youtube.title].length <= 100, "Title is too long");
  };
  const page = (/** @type {any[]} */ list, /** @type {boolean} */ metrics) => ({
    edges: list.map((post) => ({ cursor: post.id, node: shown(post, metrics, false) })),
    pageInfo: { hasNextPage: false, hasPreviousPage: false, startCursor: "", endCursor: "" },
  });
  const rangeOf = (/** @type {string} */ range) => {
    const match = range.match(/^'(.+)'!([A-Z])(\d+)(?::([A-Z])(\d+))?$/);
    if (!match || !tabs[match[1] ?? ""]) throw refusal("tool_error", `Unable to parse range: ${range}`);
    return { tab: /** @type {string[][]} */ (tabs[match[1] ?? ""]), column: (match[2] ?? "A").charCodeAt(0) - 65, row: Number(match[3]) };
  };

  /** The calendar at the last list. @type {any[]} */
  let before = [];
  /** @type {Record<string, (input: any) => unknown>} */
  const buffer = {
    get_account: () => ({ accountId: hex(1), email: "nobody@example.com", timezone: settings.zone, organizations: [{ organizationId: ORGANIZATION, name: "My organization", limits: { channels: 3, members: 0, scheduledPosts: settings.limit } }], currentTime: new Date(now()).toISOString() }),
    list_channels: () => channels,
    list_posts: (input) => {
      need(input.organizationId === ORGANIZATION, "Unknown organization");
      if (input.includeMetrics && input.first > settings.largest) throw refusal("response_too_large", "too large");
      if (settings.stale > 0) settings.stale -= 1;
      else before = posts.map((post) => ({ ...post }));
      const list = before.filter((post) => input.status.includes(post.status === "approval" ? "needs_approval" : post.status)).sort((a, b) => a.at - b.at);
      if (input.sort?.[0]?.direction === "desc") list.reverse();
      return page(list.slice(0, input.first ?? 20), input.includeMetrics === true);
    },
    get_post: (input) => {
      const post = posts.find((item) => item.id === input.postId);
      need(Boolean(post), "Post not found");
      return shown(post, false, true);
    },
    upload_asset: (input) => {
      need(/^https:\/\//.test(input.url ?? "") && /\.\w+$/.test(input.name ?? ""), "url and name are needed");
      const fileId = new URL(input.url).searchParams.get("id") ?? "";
      const id = nextId();
      assets.set(id, { status: files.get(fileId)?.shared ? "processing" : "failed", checks: 0, url: input.url });
      return { id, type: "video", status: "processing", source: null, thumbnail: null };
    },
    list_assets: (input) => {
      const found = [];
      for (const id of input.ids) {
        const asset = assets.get(id);
        if (!asset) continue;
        asset.checks += 1;
        if (asset.status === "processing" && asset.checks >= settings.receiveChecks) asset.status = "ready";
        found.push({ id, type: "video", status: asset.status });
      }
      return { assets: found };
    },
    create_post: (input) => {
      need(HEX.test(input.channelId) && channels.some((channel) => channel.id === input.channelId), "Unknown channel");
      need(input.schedulingType === "automatic" && input.mode === "customScheduled", "Unexpected mode");
      checkDue(input);
      checkYoutube(input.metadata);
      const assetId = input.assets?.[0]?.video?.id;
      need(assets.get(assetId)?.status === "ready", "The video is not ready");
      needPlace(input.channelId);
      const youtube = input.metadata.youtube;
      const post = { ...youtube, id: nextId(), channelId: input.channelId, status: "scheduled", at: Date.parse(input.dueAt), text: input.text, assetId, views: undefined, error: null, durationMs: 40_000 };
      posts.push(post);
      return shown(post, false, true);
    },
    edit_post: (input) => {
      const post = posts.find((item) => item.id === input.postId);
      need(Boolean(post), "Post not found");
      need(post.status !== "sent", "Sent posts can't be edited");
      if (input.dueAt !== undefined || input.mode !== undefined) {
        need(input.mode === "customScheduled", "dueAt is only valid with customScheduled");
        checkDue(input);
        if (post.status !== "scheduled") needPlace(post.channelId);
        post.at = Date.parse(input.dueAt);
        post.status = "scheduled";
      }
      if (input.saveToDraft === true) post.status = "draft";
      if (input.text !== undefined) post.text = input.text;
      if (input.metadata) {
        checkYoutube(input.metadata);
        Object.assign(post, input.metadata.youtube);
      }
      return shown(post, false, true);
    },
  };

  /** @type {Record<string, Record<string, (input: any) => unknown>>} */
  const servers = {
    Buffer: buffer,
    "Google Sheets": {
      get_values: (input) => {
        need(input.spreadsheetId === SHEET, "Requested entity was not found.");
        const { tab, row } = rangeOf(input.range);
        return { range: input.range, values: tab.slice(row - 1).map((cells) => [...cells]) };
      },
      update_values: (input) => {
        const { tab, column, row } = rangeOf(input.range);
        const cells = tab[row - 1];
        need(Boolean(cells), "Row does not exist");
        input.values[0].forEach((/** @type {string} */ value, /** @type {number} */ i) => {
          if (cells) cells[column + i] = value;
        });
        return { updatedCells: input.values[0].length };
      },
      append_values: (input) => {
        rangeOf(input.range).tab.push(...input.values);
        return { updates: { updatedRows: input.values.length } };
      },
    },
    "Google Drive": {
      search_files: (input) => {
        const words = input.query.match(/title contains '([^']*)'/)?.[1] ?? "";
        const list = [...files].filter(([, file]) => file.mimeType.startsWith("video/") && file.title.includes(words));
        return { files: list.map(([id, file]) => ({ id, title: file.title, fileSize: String(file.size), mimeType: file.mimeType, modifiedTime: new Date(file.at).toISOString(), viewUrl: link(id) })) };
      },
      download_file_content: (input) => {
        const file = files.get(input.fileId);
        need(Boolean(file), "File not found");
        const text = file?.text ?? '<svg xmlns="http://www.w3.org/2000/svg" width="90" height="160"><rect width="90" height="160" fill="#27406f"/></svg>';
        return { id: input.fileId, title: file?.title, mimeType: file?.mimeType, content: btoa(String.fromCharCode(...new TextEncoder().encode(text))) };
      },
      read_file_content: (input) => ({ fileContent: files.get(input.fileId)?.text ?? "", title: files.get(input.fileId)?.title }),
      get_file_permissions: (input) => ({
        permissions: [
          { id: "1", role: "owner", type: "user", displayName: "someone", emailAddress: "nobody@example.com" },
          ...(files.get(input.fileId)?.shared ? [{ id: "anyoneWithLink", role: "reader", type: "anyone" }] : []),
        ],
      }),
      share_file: (input) => {
        const file = files.get(input.fileId);
        need(Boolean(file), "File not found");
        need(input.role === "reader" && input.permissionId === "anyoneWithLink", "Unexpected sharing");
        if (file) file.shared = true;
        return { shareableLink: link(input.fileId) };
      },
      create_file: (input) => {
        need(Boolean(input.base64Content?.$file?.data), "content is needed");
        const id = `video-from-phone-${files.size}`;
        addFile(id, input.title, input.contentMimeType, { size: input.base64Content.$file.data.size, at: now() });
        return { id, title: input.title };
      },
    },
    "Claude Code Remote": {
      list_triggers: (input) => {
        const from = Number(input.cursor ?? 0);
        const size = input.limit ?? 20;
        if (size > settings.taskPage) throw refusal("response_too_large", "The answer is larger than 1 MB");
        return { data: tasks.slice(from, from + size), has_more: from + size < tasks.length, next_cursor: from + size < tasks.length ? String(from + size) : "" };
      },
      update_trigger: (input) => {
        const task = tasks.find((item) => item.id === input.trigger_id);
        need(Boolean(task), "not found");
        if (task && typeof input.enabled === "boolean") task.enabled = input.enabled;
        return { trigger: task };
      },
      fire_trigger: (input) => {
        need(tasks.some((item) => item.id === input.trigger_id), "not found");
        return { ok: true };
      },
    },
    "DAYMOV Studio": tube.tools,
  };

  /** @param {string} server @param {string} tool @param {any} input */
  async function callTool(server, tool, input) {
    // Only plain JSON may cross; a file is the one exception.
    if (!JSON.stringify(input ?? null).includes("$file")) structuredClone(input ?? null);
    calls.push({ server, tool, input });
    await hooks.before(server);
    await pause(30);
    if (server === "DAYMOV Studio") {
      if (settings.studio === "absent") throw refusal("server_not_connected", "not added", { server });
      settings.studio = "connected";
    }
    const fault = faults.find((item) => item.server === server && item.tool === tool && item.times > 0);
    if (fault) {
      fault.times -= 1;
      if (fault.after) servers[server]?.[tool]?.(input ?? {});
      throw { ...fault.error, server };
    }
    const work = servers[server]?.[tool];
    if (!work) throw refusal("not_in_manifest", `${server} ${tool} is not declared`, { server });
    let answer;
    try {
      answer = work(input ?? {});
    } catch (error) {
      throw { ...(/** @type {object} */ (error)), server };
    }
    const content = [{ type: "text", text: JSON.stringify(answer) }];
    if (server === "Buffer") content.push({ type: "text", text: JSON.stringify({ rateLimit: countRequest(), credits: { balance: 0 } }) });
    return { content, payload: answer };
  }

  /** @type {Set<{ server: string, tool: string, input: any, handler: (event: any) => void, on: boolean }>} */
  const watchers = new Set();
  const deliver = async (/** @type {any} */ watcher) => {
    try {
      const result = await callTool(watcher.server, watcher.tool, watcher.input);
      if (watcher.on) watcher.handler({ type: "data", result });
    } catch (error) {
      if (watcher.on) watcher.handler({ type: "error", error });
    }
  };
  const mcp = {
    callTool,
    watchTool: (/** @type {string} */ server, /** @type {string} */ tool, /** @type {any} */ input, /** @type {(event: any) => void} */ handler) => {
      const watcher = { server, tool, input, handler, on: true };
      watchers.add(watcher);
      void deliver(watcher);
      return () => {
        watcher.on = false;
        watchers.delete(watcher);
      };
    },
    invalidate: async (/** @type {string | undefined} */ server, /** @type {string | undefined} */ tool) => {
      for (const watcher of watchers) if ((!server || watcher.server === server) && (!tool || watcher.tool === tool)) void deliver(watcher);
    },
    listTools: async () => ({ servers: Object.keys(servers).map((server) => ({ server, authStatus: server === "DAYMOV Studio" ? settings.studio : "connected", tools: [] })).filter((item) => item.authStatus !== "absent"), fileArgs: true }),
  };

  return {
    mcp,
    tube,
    posts,
    tabs,
    files,
    assets,
    tasks,
    channels,
    calls,
    hooks,
    settings,
    requests,
    evening,
    addPost,
    /** Make a tool fail. With `after`, the work is done and only the answer is lost. @param {string} server @param {string} tool @param {object} error @param {{ times?: number, after?: boolean }} [how] */
    fail(server, tool, error, { times = 1, after = false } = {}) {
      faults.push({ server, tool, error, times, after });
    },
    /** @param {string} tool */
    count: (tool) => calls.filter((call) => call.tool === tool).length,
  };
}

/** A document store with the parts of the real one that the page uses. */
export function createDocuments(clock = Date.now) {
  /** @type {Map<string, object>} */
  const store = new Map();
  /** @type {Map<string, { holder: string, until: number }>} */
  const leases = new Map();
  /** @type {Set<() => void>} */
  const listeners = new Set();
  const tellAll = () => {
    for (const listener of [...listeners]) queueMicrotask(listener);
  };
  const snapshot = (/** @type {string} */ path) => ({
    id: path.split("/").at(-1) ?? "",
    exists: store.has(path),
    data: () => (store.has(path) ? structuredClone(store.get(path)) : undefined),
    metadata: { fromCache: false, hasPendingWrites: false },
  });
  const segments = (/** @type {string} */ path, /** @type {number} */ parity) => {
    if (path.split("/").length % 2 !== parity) throw new TypeError(`bad path ${path}`);
  };
  const doc = (/** @type {string} */ path) => {
    segments(path, 0);
    return {
      id: path.split("/").at(-1),
      path,
      get: async () => snapshot(path),
      set: async (/** @type {object} */ data) => {
        if (JSON.stringify(data).length > 256 * 1024) throw refusal("invalid_argument", "too large");
        store.set(path, structuredClone(data));
        tellAll();
      },
      update: async (/** @type {object} */ data) => {
        if (!store.has(path)) throw refusal("invalid_argument", "missing");
        store.set(path, { ...store.get(path), ...structuredClone(data) });
        tellAll();
      },
      delete: async () => {
        store.delete(path);
        tellAll();
      },
      acquire: async (/** @type {{ holder: string, ttlMs?: number }} */ { holder, ttlMs = 30_000 }) => {
        const lease = leases.get(path);
        if (lease && lease.holder !== holder && lease.until > clock()) return { acquired: false };
        leases.set(path, { holder, until: clock() + ttlMs });
        return { acquired: true, holder };
      },
    };
  };
  const collection = (/** @type {string} */ path) => {
    segments(path, 1);
    const read = () => {
      const docs = [...store.keys()].filter((key) => key.startsWith(`${path}/`) && key.split("/").length === path.split("/").length + 1).sort().map(snapshot);
      return { docs, size: docs.length, empty: docs.length === 0, metadata: { fromCache: false, hasPendingWrites: false } };
    };
    return {
      path,
      doc: (/** @type {string} */ id) => doc(`${path}/${id}`),
      get: async () => read(),
      onSnapshot: (/** @type {(snap: any) => void} */ next) => {
        const listener = () => next(read());
        listeners.add(listener);
        queueMicrotask(listener);
        return () => listeners.delete(listener);
      },
    };
  };
  return { doc, collection, store, leases };
}
