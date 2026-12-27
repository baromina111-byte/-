/**
 * Shared shapes. This file has no code: every other module imports these types in JSDoc.
 *
 * @typedef {"buffer" | "youtube" | "studio"} Route
 *   How a channel publishes: through Buffer, straight to YouTube, or by hand in YouTube Studio.
 *
 * @typedef {object} Rule
 * @property {number[]} days        Weekdays a video should go out, 0 = Sunday.
 * @property {string} time          Wall clock time in the account's zone, "19:00".
 * @property {number} minGapHours   Shortest distance between two videos of the channel.
 *
 * @typedef {object} RecordRef
 * @property {string} spreadsheetId
 * @property {string} tab
 *
 * @typedef {object} Channel
 * @property {string} id
 * @property {string} name
 * @property {string} short         Label for narrow columns, at most five characters.
 * @property {Route} route
 * @property {string | null} bufferId
 * @property {string | null} youtubeId
 * @property {number} order
 * @property {string} categoryId    YouTube category, "27" = education.
 * @property {RecordRef | null} record   Sheet tab where finished videos wait.
 * @property {string | null} makerTask   Scheduled task that makes the videos.
 * @property {Rule | null} rule     null = follow the channel's own habit.
 * @property {string} voice         Notes on the channel's style, used when Claude writes.
 * @property {boolean} [hidden]     The person took it out of this page after its connection had gone.
 * @property {boolean} [problem]    The connection is reported as lost or locked.
 * @property {boolean} [gone]       Its connection no longer lists it at all.
 * @property {string | null} [trouble]  What is wrong with a direct connection, in words.
 *
 * @typedef {"scheduled" | "sending" | "sent" | "error" | "draft" | "approval"} PostStatus
 *
 * @typedef {object} PostSettings
 * @property {"short" | "regularVideo"} type
 * @property {string} categoryId
 * @property {string} privacy
 * @property {string} license
 * @property {boolean} notifySubscribers
 * @property {boolean} madeForKids
 * @property {boolean} embeddable
 * @property {boolean} isAiGenerated
 *
 * @typedef {{ code: string, title: string, description: string }} Translation
 *
 * @typedef {object} Post
 * @property {string} id
 * @property {string} channelId     Our channel id, not Buffer's.
 * @property {"buffer" | "youtube"} via  Where it is kept, and so where it is changed.
 * @property {PostStatus} status
 * @property {number} at            When it goes out or went out, epoch ms.
 * @property {string} text
 * @property {string | null} title
 * @property {string | null} link
 * @property {string | null} assetId
 * @property {number | null} durationMs
 * @property {number | null} views
 * @property {number | null} likes
 * @property {number | null} comments
 * @property {number | null} countedAt
 * @property {string | null} error
 * @property {PostSettings | null} settings
 * @property {string | null} [note]          Something that went wrong beside the video, such as its thumbnail.
 * @property {string | null} [language]      What YouTube knows about the language of the title.
 * @property {Translation[]} [translations]  The words viewers in other countries see.
 *
 * @typedef {"waiting" | "working" | "scheduled" | "published" | "held" | "other"} VideoState
 *
 * @typedef {object} Video          One row of a record sheet.
 * @property {string} key           channel id + number, stable across moved rows.
 * @property {string} channelId
 * @property {number} row           1-based sheet row at the time of reading.
 * @property {string} number
 * @property {string} date
 * @property {string} topic
 * @property {string} facts
 * @property {string} title
 * @property {string | null} fileId
 * @property {string | null} thumbId
 * @property {string | null} kitId  Text file with title, description and tags.
 * @property {{ kind: "buffer" | "youtube", id: string } | null} posted
 * @property {string} status        The sheet's own words.
 * @property {VideoState} state
 * @property {string} sources
 *
 * @typedef {"stop" | "warn" | "note"} IssueLevel
 * @typedef {object} Issue
 * @property {string} id
 * @property {IssueLevel} level
 * @property {"title" | "text" | "time" | "video" | "channel"} field
 * @property {string} message
 */

export {};
