/**
 * The owner's own server as far as the page uses it, with one invented channel behind it. It gives
 * the same shapes as ../../server: tests/unit/direct.test.js holds the two side by side.
 */
const DAY = 86_400_000;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(Z|[+-]\d{2}:\d{2})$/;

export const TUBE_CHANNEL = "UCinvented-channel-000001";

/** @param {string} error @param {string} message @param {object} [facts] */
const refuse = (error, message, facts) => {
  throw { code: "tool_error", message: JSON.stringify({ error, message, ...facts }) };
};

/**
 * @param {object} world
 * @param {() => number} world.now
 * @param {(days: number, hour?: number) => number} world.evening
 * @param {(link: string) => { size: number } | null} world.open  The file behind a link, where anyone may read it.
 */
export function createTube({ now, evening, open }) {
  let serial = 0;
  /** @type {any[]} */
  const videos = [];
  /** @type {Map<string, any>} */
  const uploads = new Map();
  /** `calls`: how many calls one film takes. `others`: further channels, by name. */
  const settings = { paused: false, calls: 1, trouble: /** @type {string | null} */ (null), gone: false, others: /** @type {string[]} */ ([]) };

  /** @param {number} at @param {string} title @param {object} [more] */
  function add(at, title, more = {}) {
    const video = { id: `tube-${String((serial += 1)).padStart(6, "0")}`, title, text: `${title.replace(/ #Shorts$/, "")}, 짧게 봅니다.\n\n#다리 #쇼츠`, language: null, translations: {}, category: "28", privacy: "public", publishAt: null, uploadedAt: at, seconds: 38, views: 0, kids: false, note: null, trouble: null, working: false, ...more };
    videos.push(video);
    return video;
  }
  add(evening(-40, 18), "연결을 시험한 영상", { privacy: "private" });
  add(evening(-20, 18), "친구에게만 보인 영상", { privacy: "unlisted" });
  add(evening(-9, 18), "출렁다리가 흔들려도 안전한 이유 #Shorts", { views: 640 });
  add(evening(-6, 18), "다리에 틈을 남겨 두는 까닭 #Shorts", { views: 1180 });
  add(evening(-2, 18), "강물 속에 기둥을 세우는 방법 #Shorts", { views: 905 });
  add(now() - DAY, "물에 뜬 다리의 비밀 #Shorts", { privacy: "private", publishAt: evening(2, 18) });

  const isAhead = (/** @type {any} */ video) => video.publishAt !== null && video.publishAt > now();
  /** @param {any} video */
  function statusOf(video) {
    if (video.trouble) return "failed";
    if (isAhead(video)) return "scheduled";
    if (video.working) return "processing";
    return video.publishAt !== null ? "public" : video.privacy;
  }
  const iso = (/** @type {number | null} */ at) => (at === null ? null : new Date(at).toISOString());

  /** @param {any} video */
  function shapeOf(video) {
    const status = statusOf(video);
    const out = status === "public" || status === "unlisted";
    return {
      video_id: video.id,
      channel_id: TUBE_CHANNEL,
      title: video.title,
      description: video.text,
      tags: [],
      category_id: video.category,
      language: video.language,
      status,
      trouble: video.trouble,
      publish_at: isAhead(video) ? iso(video.publishAt) : null,
      published_at: out ? iso(video.publishAt ?? video.uploadedAt) : null,
      uploaded_at: iso(video.uploadedAt),
      duration_seconds: video.seconds,
      views: video.views,
      likes: 4,
      comments: 1,
      made_for_kids: video.kids,
      thumbnail_url: null,
      url: `https://www.youtube.com/watch?v=${video.id}`,
      note: video.note,
    };
  }
  const detailed = (/** @type {any} */ video) => ({ ...shapeOf(video), translations: structuredClone(video.translations) });

  /** @param {any} upload */
  const uploadShape = (upload) => ({
    upload_id: upload.id,
    channel_id: TUBE_CHANNEL,
    title: upload.order.title,
    state: upload.state,
    percent: upload.video ? 100 : Math.floor((upload.moved / settings.calls) * 100),
    publish_at: iso(Date.parse(upload.order.publish_at)),
    video_id: upload.video?.id ?? null,
    url: upload.video ? `https://www.youtube.com/watch?v=${upload.video.id}` : null,
    note: upload.note,
  });

  /** @param {string} channel */
  function needChannel(channel) {
    if (settings.gone || channel !== TUBE_CHANNEL) refuse("no-such-channel", "연결된 채널이 아닙니다.");
    if (settings.trouble) refuse("signed-out", settings.trouble);
  }
  const needWork = () => settings.paused && refuse("paused", "설정 페이지에서 '잠시 멈춤'을 켜 두어 아무것도 올리거나 바꾸지 않았습니다.");
  /** @param {any} words */
  function checkWords({ title, description = "", translations = {}, language }) {
    if (title !== undefined && (!title.trim() || title.length > 100)) refuse("too-long", "제목은 100자 이내여야 합니다.");
    if (/[<>]/.test(`${title}${description}`)) refuse("angle-brackets", "< 와 > 기호는 쓸 수 없습니다.");
    if (Object.keys(translations).length && !language) refuse("no-language", "번역을 넣으려면 원래 제목의 언어(language)를 함께 알려 주세요. 예: ko");
    for (const words of Object.values(translations)) checkWords({ title: words.title, description: words.description });
  }
  /** @param {string} text */
  function timeOf(text) {
    if (!ISO.test(text)) refuse("bad-time", "공개 시각은 시간대까지 적어 주세요.");
    const at = Date.parse(text);
    if (at < now() + 5 * 60_000) refuse("too-soon", "공개 시각은 지금부터 5분 뒤보다 늦어야 합니다.");
    return at;
  }

  /** One call's worth of sending. @param {any} upload */
  function carry(upload) {
    if (upload.video || upload.state === "failed") return uploadShape(upload);
    if (!open(upload.order.video_link)) {
      Object.assign(upload, { state: "failed", note: "파일을 내려받지 못했습니다. 드라이브 파일이라면 '링크가 있는 모든 사용자'가 볼 수 있게 공유했는지 확인해 주세요." });
      return uploadShape(upload);
    }
    upload.moved += 1;
    upload.state = upload.moved < settings.calls ? "uploading" : "processing";
    if (upload.state === "processing") {
      const { order } = upload;
      const pictureLost = order.thumbnail_link && !open(order.thumbnail_link);
      upload.video = add(now(), order.title, { text: order.description, language: order.language ?? null, translations: order.translations ?? {}, category: order.category_id, privacy: "private", publishAt: Date.parse(order.publish_at), kids: order.made_for_kids, working: true, order, note: pictureLost ? "썸네일은 넣지 못했습니다." : null });
    }
    return uploadShape(upload);
  }

  /** @type {Record<string, (input: any) => unknown>} */
  const tools = {
    list_channels: () => ({
      channels: settings.gone ? [] : ["다리 이야기", ...settings.others].map((title, i) => ({ channel_id: i ? `UCinvented-channel-other-${i}` : TUBE_CHANNEL, title, handle: null, subscribers: 210, views: 9000, videos: videos.length, audience_numbers: true, trouble: i ? null : settings.trouble })),
      paused: settings.paused,
      settings_url: "https://studio.example/",
    }),

    list_videos({ channel, limit = 25, video_ids }) {
      if (/-other-\d$/.test(channel)) return { channel_id: channel, videos: [], uploads: [] };
      needChannel(channel);
      if (video_ids) return { channel_id: TUBE_CHANNEL, videos: videos.filter((video) => video_ids.includes(video.id)).map(detailed) };
      const newest = [...videos].sort((a, b) => b.uploadedAt - a.uploadedAt).slice(0, limit).map(shapeOf);
      return { channel_id: TUBE_CHANNEL, videos: newest, uploads: [...uploads.values()].filter((upload) => !upload.video && upload.state !== "failed").map(uploadShape) };
    },

    schedule_video(order) {
      needWork();
      needChannel(order.channel);
      checkWords(order);
      if (!/^[\w.:-]{6,80}$/.test(order.upload_id)) refuse("bad-id", "upload_id가 맞지 않습니다.");
      const [before, wish] = [uploads.get(order.upload_id), JSON.stringify(order)];
      if (before?.wish === wish && before.state !== "failed") return carry(before);
      const at = timeOf(order.publish_at);
      if (before?.video) refuse("already-up", "이 이름(upload_id)으로 주문한 영상이 이미 유튜브에 있어, 바뀐 주문은 반영하지 않았습니다.", { upload_id: before.id, channel_id: TUBE_CHANNEL, video_id: before.video.id });
      if (videos.some((video) => video.title === order.title && video.publishAt === at)) refuse("twin", "같은 제목과 시각의 영상이 이미 있습니다. 두 번 올리지 않았습니다.");
      const upload = { id: order.upload_id, order, wish, state: "waiting", moved: 0, video: null, note: null };
      uploads.set(upload.id, upload);
      return carry(upload);
    },

    get_upload({ upload_id }) {
      needWork();
      return uploads.has(upload_id) ? carry(uploads.get(upload_id)) : refuse("no-such-upload", "그 업로드를 찾지 못했습니다.");
    },

    update_video({ channel, video_id, ...change }) {
      needWork();
      needChannel(channel);
      const video = videos.find((item) => item.id === video_id) ?? refuse("videoNotFound", "이 채널에서 그 영상을 찾지 못했습니다.");
      const language = change.language ?? video.language;
      checkWords({ ...change, language });
      if (change.publish_at !== undefined) {
        if (statusOf(video) === "public") refuse("already-out", "이미 공개된 영상은 예약할 수 없습니다.");
        Object.assign(video, { publishAt: timeOf(change.publish_at), privacy: "private" });
      } else if (change.visibility) Object.assign(video, { publishAt: null, privacy: change.visibility });
      Object.assign(video, { title: change.title ?? video.title, text: change.description ?? video.text, language, translations: { ...video.translations, ...change.translations } });
      return detailed(video);
    },

    get_audience({ channel, days = 28 }) {
      needChannel(channel);
      const countries = [["KR", 1190], ["US", 640], ["JP", 420], ["BR", 260], ["IN", 130], ["ID", 60], ["MX", 18], ["DE", 5], ["ZZ", 2]].map(([country, views]) => ({ country, views, minutes_watched: Number(views) / 4, share: Math.round((Number(views) / 2725) * 1000) / 10 }));
      return { channel_id: TUBE_CHANNEL, from: iso(now() - days * DAY)?.slice(0, 10), to: iso(now())?.slice(0, 10), views: 2725, minutes_watched: 681, subscribers_gained: 12, countries, days: [] };
    },
  };

  return { tools, videos, uploads, settings, add };
}
