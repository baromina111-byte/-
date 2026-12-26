/** What Claude can do here. Each tool is described once: for Claude, for the check of its input, and for the person who allows it. */
import { Problem } from "./http.js";
import { uploadShape } from "./uploads.js";
import { amend } from "./videos.js";
import { addressOf, pictureOf } from "./source.js";
import { shapeOf } from "./youtube.js";
import { SCOPE } from "./google.js";

/** @import { Channels } from "./channels.js" */
/** @import { Fetch } from "./google.js" */
/** @import { ChannelRow, Store } from "./store.js" */
/** @import { Uploads } from "./uploads.js" */

/**
 * @typedef {object} Tool
 * @property {string} title
 * @property {string} description
 * @property {any} inputSchema
 * @property {boolean} changes    It writes, so it stops while the person has paused everything.
 * @property {(input: any) => Promise<any>} run
 */

const DAY = 86_400_000;

const text = (/** @type {string} */ description, /** @type {number} */ maxLength = 200) => ({ type: "string", description, maxLength });
const yes = (/** @type {string} */ description) => ({ type: "boolean", description });
const object = (/** @type {Record<string, any>} */ properties, /** @type {string[]} */ required = []) => ({ type: "object", properties, required, additionalProperties: false });

const CHANNEL = text("The channel's id, @handle or exact name, as list_channels gives it.", 100);
const WORDS = {
  title: text("At most 100 characters, without < and >.", 200),
  description: text("At most 5,000 characters, without < and >.", 6000),
  tags: { type: "array", items: { type: "string", maxLength: 100 }, maxItems: 60, description: "At most 500 characters together." },
  category_id: { type: "string", pattern: "^\\d{1,3}$", description: "YouTube's category number: 22 people and blogs, 24 entertainment, 27 education, 28 science and technology, 26 how-to and style, 20 gaming." },
  language: text("The language of title and description, such as ko, en or pt-BR. Needed for translations.", 20),
  translations: {
    type: "object",
    maxProperties: 80,
    description: "Titles and descriptions viewers in other languages see, by language code.",
    additionalProperties: { type: ["object", "null"], properties: { title: text("The title in that language.", 200), description: text("The description in that language.", 6000) }, required: ["title"], additionalProperties: false },
  },
};
const TERMS = {
  publish_at: text("When YouTube makes the video public by itself: ISO 8601 with the time zone, such as 2027-01-04T10:00:00+09:00. Until then it is private.", 40),
  visibility: { type: "string", enum: ["private", "unlisted", "public"], description: "Without publish_at. \"public\" is seen by everyone at once." },
  made_for_kids: yes("The video is made for children. YouTube then turns comments and notifications off."),
  ai_generated: yes("The video shows realistic scenes, people or voices that were made or changed with AI."),
};

/** @param {any} schema @param {any} value @param {string} name @returns {string | null} What is wrong with the value. */
export function wrong(schema, value, name = "input") {
  const types = [schema.type].flat();
  const kind = value === null ? "null" : Array.isArray(value) ? "array" : Number.isInteger(value) ? "integer" : typeof value;
  if (!types.includes(kind)) return `${name} must be ${types.join(" or ")}`;
  if (schema.enum && !schema.enum.includes(value)) return `${name} must be one of ${schema.enum.join(", ")}`;
  if (kind === "string") {
    if (value.length > (schema.maxLength ?? Infinity)) return `${name} is longer than ${schema.maxLength} characters`;
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) return `${name} does not look right`;
  }
  if (kind === "integer" && (value < schema.minimum || value > schema.maximum)) return `${name} must be from ${schema.minimum} to ${schema.maximum}`;
  if (kind === "array") {
    if (value.length > schema.maxItems) return `${name} has more than ${schema.maxItems} entries`;
    for (const [i, item] of value.entries()) {
      const fault = wrong(schema.items, item, `${name}[${i}]`);
      if (fault) return fault;
    }
  }
  if (kind === "object") {
    for (const key of schema.required ?? []) if (value[key] === undefined) return `${name}.${key} is missing`;
    const entries = Object.entries(value).filter(([, item]) => item !== undefined);
    if (entries.length > (schema.maxProperties ?? Infinity)) return `${name} has more than ${schema.maxProperties} entries`;
    for (const [key, item] of entries) {
      const own = Object.hasOwn(schema.properties ?? {}, key) ? schema.properties[key] : schema.additionalProperties;
      if (!own) return `${name}.${key} is not known here`;
      const fault = wrong(own, item, `${name}.${key}`);
      if (fault) return fault;
    }
  }
  return null;
}

/** @param {{ fetch: Fetch, store: Store, channels: Channels, uploads: Uploads, paused: () => Promise<boolean>, now: () => number, timeout: (ms: number) => AbortSignal, origin: string, later: (work: Promise<unknown>) => void }} tools @returns {Record<string, Tool>} */
export function createTools({ fetch, store, channels, uploads, paused, now, timeout, origin, later }) {
  /** @param {string} what @param {ChannelRow} channel @param {string} detail */
  const note = (what, channel, detail) => store.log.add(now(), what, channel.id, detail);

  /** @param {{ row: import("./store.js").UploadRow, put?: string }} begun */
  const answer = ({ row, put }) => ({
    ...uploadShape(row),
    ...(put ? { put_file_to: put, how: "PUT the film's bytes to this address within two hours, at most 96 MB in one request. For a larger film send pieces with Content-Range (all but the last a multiple of 256 KiB); each answer says next_byte." } : {}),
  });

  /** One video with everything about it. @param {ChannelRow} channel @param {string} id */
  async function whole(channel, id) {
    const [video] = await channels.youtube(channel).videos([id]);
    if (!video || video.snippet?.channelId !== channel.id) throw new Problem("videoNotFound", "이 채널에서 그 영상을 찾지 못했습니다.", 404);
    return video;
  }

  /** Adds what only this server knows: what went wrong beside the video itself, such as its thumbnail. @param {any[]} videos */
  async function told(videos) {
    const sent = await store.uploads.ofVideos(videos.map((video) => String(video.id)));
    return videos.map((video) => ({ ...shapeOf(video), note: sent.find((row) => row.video === video.id)?.note ?? null }));
  }

  /** One video with its words in every language. @param {any} video */
  async function detailed(video) {
    const [shape] = await told([video]);
    return { ...shape, translations: video.localizations ?? {} };
  }

  return {
    list_channels: {
      title: "연결된 채널 보기",
      description: "The YouTube channels connected here, with their size and whether the connection works.",
      inputSchema: object({}),
      changes: false,
      async run() {
        const [rows, isPaused] = await Promise.all([store.channels.list(), paused()]);
        const list = await Promise.all(
          rows.map(async (row) => {
            /** @type {any} */
            let me = null;
            let trouble = row.trouble;
            try {
              me = await channels.youtube(row).me();
              if (me) await channels.rename(row, me);
              trouble = null;
            } catch (error) {
              trouble = error instanceof Problem ? error.message : "유튜브가 답하지 않습니다.";
            }
            const statistics = me?.statistics ?? {};
            return {
              channel_id: row.id,
              title: row.title,
              handle: row.handle,
              subscribers: statistics.subscriberCount === undefined ? null : Number(statistics.subscriberCount),
              views: statistics.viewCount === undefined ? null : Number(statistics.viewCount),
              videos: statistics.videoCount === undefined ? null : Number(statistics.videoCount),
              audience_numbers: row.scopes.split(" ").includes(SCOPE.numbers),
              trouble,
            };
          }),
        );
        return { channels: list, paused: isPaused, settings_url: `${origin}/` };
      },
    },

    list_videos: {
      title: "영상과 예약 보기",
      description: "A channel's newest videos, scheduled and private ones included, with title, status, times and counts. With video_ids: exactly these, with their translations too.",
      inputSchema: object({ channel: CHANNEL, limit: { type: "integer", minimum: 1, maximum: 50, description: "How many of the newest uploads to look at. 25 if left out." }, video_ids: { type: "array", items: text("", 20), maxItems: 10, description: "Only these videos." } }, ["channel"]),
      changes: false,
      async run({ channel: wanted, limit = 25, video_ids }) {
        const channel = await channels.find(wanted);
        const youtube = channels.youtube(channel);
        if (video_ids) {
          const videos = await youtube.videos(video_ids);
          return { channel_id: channel.id, videos: await Promise.all(videos.filter((video) => video.snippet?.channelId === channel.id).map(detailed)) };
        }
        const [newest, ahead] = await Promise.all([youtube.newest(channel.playlist, limit), store.uploads.ahead(channel.id, now())]);
        // What was sent from here is asked for by name: YouTube's list can be a few minutes behind.
        const videos = await youtube.videos([...newest, ...ahead.map((row) => String(row.video))], "snippet,status,statistics,contentDetails,processingDetails");
        const shapes = await told(videos);
        // Thumbnails wait until YouTube has worked on a film. Looking at the list is a good moment for them.
        later(uploads.tidy(2));
        const time = (/** @type {import("./youtube.js").VideoShape} */ shape) => Date.parse(shape.publish_at ?? shape.uploaded_at ?? "") || 0;
        const open = (await store.uploads.open(now())).filter((row) => row.channel === channel.id && !row.video);
        return { channel_id: channel.id, videos: shapes.sort((a, b) => time(b) - time(a)), uploads: open.map(uploadShape) };
      },
    },

    schedule_video: {
      title: "영상 올리고 예약하기",
      description:
        "Puts a film on a channel and lets YouTube publish it at publish_at. Without publish_at it stays private unless visibility says otherwise. Give video_link (a file in Google Drive that anyone with the link can open, or any https address of a video file), or leave it out and send the file to the address in the answer. The film may need several calls: while state is \"uploading\", call get_upload. The same order again, or under the same upload_id, never uploads twice. A changed order under the same upload_id replaces one whose film has not arrived; afterwards it is refused with \"already-up\" and update_video is the way.",
      inputSchema: object(
        {
          channel: CHANNEL,
          ...WORDS,
          ...TERMS,
          video_link: text("Where the film is.", 2000),
          thumbnail_link: text("A JPG or PNG under 10 MB that is set once YouTube has worked on the film. 9:16 for a Short, 16:9 otherwise.", 2000),
          notify_subscribers: yes("false: subscribers are not told. true if left out."),
          upload_id: { type: "string", pattern: "^[\\w.:-]{6,80}$", description: "Your own name for this one video. Another video needs another name." },
        },
        ["channel", "title"],
      ),
      changes: true,
      run: async (order) => answer(await uploads.begin(order)),
    },

    get_upload: {
      title: "업로드 이어서 하기",
      description: "How far an upload is. Goes on with it when it is not finished. State \"processing\" means that the film is on YouTube and its schedule holds; \"ready\" that YouTube has finished working on it.",
      inputSchema: object({ upload_id: text("From schedule_video.", 80) }, ["upload_id"]),
      changes: true,
      run: async ({ upload_id }) => answer(await uploads.goOn(await uploads.one(upload_id))),
    },

    update_video: {
      title: "영상 정보와 시각 바꾸기",
      description:
        "Changes a video that is on YouTube: words, translations, publishing time or visibility. Only what is given changes. translations are added to those that exist; null takes a language away. visibility \"private\" takes a scheduled video off the schedule and keeps it. This server cannot delete videos.",
      inputSchema: object({ channel: CHANNEL, video_id: text("From list_videos.", 20), ...WORDS, ...TERMS }, ["channel", "video_id"]),
      changes: true,
      async run({ channel: wanted, video_id, ...change }) {
        const channel = await channels.find(wanted);
        const [current, [sent]] = await Promise.all([whole(channel, video_id), store.uploads.ofVideos([video_id])]);
        const synthetic = sent ? (JSON.parse(sent.body).status?.containsSyntheticMedia ?? null) : null;
        const { part, resource, at } = amend(current, change, now(), synthetic);
        await channels.youtube(channel).replace(part, resource);
        // A note about the time is over once the time has been set by hand.
        if (sent) await store.uploads.learn(sent.id, { ...(at === undefined ? {} : { publish_at: at, note: null }), ...(resource.snippet ? { title: resource.snippet.title } : {}) });
        const after = await whole(channel, video_id);
        await note(at === undefined ? "내용 변경" : at === null ? "공개 설정 변경" : "시각 변경", channel, after.snippet.title);
        return detailed(after);
      },
    },

    set_thumbnail: {
      title: "썸네일 바꾸기",
      description: "Sets a video's thumbnail from a JPG or PNG under 10 MB: 9:16 for a Short, 16:9 otherwise. The video must have finished processing. YouTube allows this only for channels with a verified phone number.",
      inputSchema: object({ channel: CHANNEL, video_id: text("From list_videos.", 20), picture_link: text("A picture in Google Drive that anyone with the link can open, or any https address of a picture.", 2000) }, ["channel", "video_id", "picture_link"]),
      changes: true,
      async run({ channel: wanted, video_id, picture_link }) {
        const channel = await channels.find(wanted);
        const video = await whole(channel, video_id);
        if (shapeOf(video).status === "failed") throw new Problem("failed-video", "유튜브가 받지 않은 영상입니다.");
        if (video.status?.uploadStatus === "uploaded" && video.processingDetails?.processingStatus !== "succeeded") throw new Problem("still-processing", "유튜브가 아직 영상을 처리하고 있습니다. 몇 분 뒤 다시 시도해 주세요.", 409);
        const { bytes, type } = await pictureOf(fetch, addressOf(picture_link), timeout(30_000));
        await channels.youtube(channel).setPicture(video_id, bytes, type);
        const [sent] = await store.uploads.ofVideos([video_id]);
        if (sent) await store.uploads.learn(sent.id, { picture: null, note: null });
        await note("썸네일 변경", channel, video.snippet.title);
        return { video_id, thumbnail: "set" };
      },
    },

    get_audience: {
      title: "나라별 시청 보기",
      description: "Views by country and by day, for a channel or one of its videos. YouTube's numbers are two to three days behind.",
      inputSchema: object({ channel: CHANNEL, days: { type: "integer", minimum: 7, maximum: 365, description: "28 if left out." }, video_id: text("Only this video.", 20) }, ["channel"]),
      changes: false,
      async run({ channel: wanted, days = 28, video_id }) {
        const channel = await channels.find(wanted);
        if (!channel.scopes.split(" ").includes(SCOPE.numbers)) throw new Problem("no-numbers", "이 채널은 통계 권한 없이 연결됐습니다. 설정 페이지에서 다시 연결하고 권한을 모두 체크해 주세요.", 409);
        const day = (/** @type {number} */ at) => new Date(at).toISOString().slice(0, 10);
        const [endDate, startDate] = [day(now()), day(now() - days * DAY)];
        const base = { startDate, endDate, ...(video_id ? { filters: `video==${video_id}` } : {}) };
        const youtube = channels.youtube(channel);
        const [countries, daily] = await Promise.all([
          youtube.report({ ...base, dimensions: "country", metrics: "views,estimatedMinutesWatched", sort: "-views", maxResults: "50" }),
          youtube.report({ ...base, dimensions: "day", metrics: "views,estimatedMinutesWatched,subscribersGained", sort: "day" }),
        ]);
        const views = daily.reduce((sum, row) => sum + Number(row[1]), 0);
        return {
          channel_id: channel.id,
          from: startDate,
          to: endDate,
          views,
          minutes_watched: daily.reduce((sum, row) => sum + Number(row[2]), 0),
          subscribers_gained: daily.reduce((sum, row) => sum + Number(row[3] ?? 0), 0),
          countries: countries.map(([country, seen, minutes]) => ({ country, views: Number(seen), minutes_watched: Number(minutes), share: views ? Math.round((Number(seen) / views) * 1000) / 10 : 0 })),
          days: daily.map(([date, seen]) => ({ date, views: Number(seen) })),
        };
      },
    },
  };
}
