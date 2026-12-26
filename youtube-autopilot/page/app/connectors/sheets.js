/** Google Sheets: the record sheets that the scheduled tasks and this page both keep. */
import { readRows } from "../domain/record.js";
import { ConnectorError, pick } from "./call.js";

/** @import { Caller, ReadOptions } from "./call.js" */
/** @import { RecordRef } from "../domain/types.js" */

const SERVER = "Google Sheets";

/** @param {string} tab @param {string} cells */
const rangeIn = (tab, cells) => `'${tab.replaceAll("'", "''")}'!${cells}`;

/** @typedef {ReturnType<typeof createSheets>} Sheets */

/** @param {Caller} call */
export function createSheets(call) {
  /** Every row that a record sheet may use. @param {string} tab */
  const range = (tab) => rangeIn(tab, "A1:J500");

  /** @param {unknown} result @returns {unknown} */
  const rowsIn = (result) =>
    /** @type {{ values?: unknown }} */ (pick(result, (value) => typeof value === "object" && ("values" in value || "range" in value), SERVER)).values ?? [];

  /** @param {RecordRef} record @param {string} channelId @param {ReadOptions} [options] */
  async function videos(record, channelId, options) {
    const result = await call.read(SERVER, "get_values", { spreadsheetId: record.spreadsheetId, range: range(record.tab) }, options);
    return readRows(rowsIn(result), channelId);
  }

  return {
    server: SERVER,
    range,
    rowsIn,
    videos,

    /**
     * The video's row as it is now. Other tasks add rows, so the row is found by its number and
     * title, never by position alone.
     * @param {RecordRef} record @param {{ channelId: string, number: string, titles: string[] }} video
     */
    async find(record, { channelId, number, titles }) {
      const rows = await videos(record, channelId, { refresh: true });
      const row = rows.find((item) => item.number === number && titles.includes(item.title));
      if (!row) throw new ConnectorError("row_moved", SERVER, "기록 시트에서 이 영상의 줄을 찾지 못했습니다.");
      return row;
    },

    /**
     * Writes the post id and the status, columns G and H, or the status alone.
     * @param {RecordRef} record @param {number} row @param {{ posted?: string, status: string }} change
     */
    async mark(record, row, { posted, status }) {
      const input =
        posted === undefined
          ? { range: rangeIn(record.tab, `H${row}`), values: [[status]] }
          : { range: rangeIn(record.tab, `G${row}:H${row}`), values: [[posted, status]] };
      await call.write(SERVER, "update_values", { spreadsheetId: record.spreadsheetId, ...input });
      await call.forget(SERVER, "get_values");
    },

    /** Column E, when a video goes out under another title. @param {RecordRef} record @param {number} row @param {string} title */
    async retitle(record, row, title) {
      await call.write(SERVER, "update_values", { spreadsheetId: record.spreadsheetId, range: rangeIn(record.tab, `E${row}`), values: [[title]] });
      await call.forget(SERVER, "get_values");
    },

    /** Adds a note under the videos that the next making task reads. @param {RecordRef} record @param {string[]} cells */
    async note(record, cells) {
      await call.write(SERVER, "append_values", { spreadsheetId: record.spreadsheetId, range: rangeIn(record.tab, "A1"), values: [cells] });
      await call.forget(SERVER, "get_values");
    },
  };
}
