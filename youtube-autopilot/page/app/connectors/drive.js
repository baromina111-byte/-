/** Google Drive: finished videos, their pictures and their text files. */
import { plainFromMarkdown, readKit } from "../domain/record.js";
import { pick } from "./call.js";

/** @import { Caller } from "./call.js" */

const SERVER = "Google Drive";

/** Largest file a page may send along with a call. */
export const FILE_LIMIT = 22 * 1024 * 1024;

/** The address a shared file is downloaded from. @param {string} fileId */
export const downloadLink = (fileId) => `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}`;

/** @param {string} fileId */
export const viewLink = (fileId) => `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/view`;

/** @param {string} base64 */
function bytesOf(base64) {
  const text = atob(base64.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(text, (character) => character.charCodeAt(0));
}

/**
 * @typedef {object} DriveFile
 * @property {string} id
 * @property {string} name
 * @property {number} size
 * @property {number} changedAt
 */

/** @typedef {ReturnType<typeof createDrive>} Drive */

/** @param {Caller} call */
export function createDrive(call) {
  /** @param {string} fileId */
  async function content(fileId) {
    const result = await call.read(SERVER, "download_file_content", { fileId }, { fresh: 86_400_000, keep: 86_400_000 });
    return /** @type {{ content: string, mimeType?: string }} */ (pick(result, (value) => typeof value.content === "string", SERVER));
  }

  return {
    server: SERVER,

    /** Newest videos in the person's Drive. @param {string} [words] @returns {Promise<DriveFile[]>} */
    async videos(words = "") {
      const name = words.trim().replaceAll("\\", "").replaceAll("'", "\\'");
      const query = `mimeType contains 'video/' and owner = 'me'${name ? ` and title contains '${name}'` : ""}`;
      const result = await call.read(
        SERVER,
        "search_files",
        { query, orderBy: "modifiedTime desc", pageSize: 30, excludeContentSnippets: true },
        { fresh: 60_000 },
      );
      const page = /** @type {{ files?: any[] }} */ (pick(result, (value) => typeof value === "object" && !Array.isArray(value), SERVER));
      return (page.files ?? []).map((file) => ({
        id: String(file.id),
        name: String(file.title ?? file.name ?? "이름 없는 영상"),
        size: Number(file.fileSize ?? file.size ?? 0),
        changedAt: Date.parse(file.modifiedTime ?? "") || 0,
      }));
    },

    /** Title, description and tags written for a video. @param {string} fileId */
    async kit(fileId) {
      try {
        const file = await content(fileId);
        return readKit(new TextDecoder().decode(bytesOf(file.content)));
      } catch {
        const result = await call.read(SERVER, "read_file_content", { fileId }, { fresh: 86_400_000, keep: 86_400_000 });
        const file = /** @type {{ fileContent: string }} */ (pick(result, (value) => typeof value.fileContent === "string", SERVER));
        return readKit(plainFromMarkdown(file.fileContent));
      }
    },

    /** A picture as an address the page can show. @param {string} fileId @returns {Promise<string>} */
    async picture(fileId) {
      const file = await content(fileId);
      const type = /^image\/(png|jpeg|webp|gif)$/.test(file.mimeType ?? "") ? file.mimeType : "image/jpeg";
      return URL.createObjectURL(new Blob([bytesOf(file.content)], { type }));
    },

    /** Lets anyone with the link read this one file, so that it can be fetched from outside. @param {string} fileId */
    async shareByLink(fileId) {
      await call.write(SERVER, "share_file", { fileId, role: "reader", permissionId: "anyoneWithLink" });
    },

    /** Whether anyone with the link can already read it. @param {string} fileId */
    async isOpen(fileId) {
      const result = await call.read(SERVER, "get_file_permissions", { fileId }, { refresh: true });
      const { permissions } = /** @type {{ permissions: any[] }} */ (pick(result, (value) => Array.isArray(value.permissions), SERVER));
      return permissions.some((permission) => permission?.type === "anyone" || permission?.id === "anyoneWithLink");
    },

    /** Puts a video from this device into Drive. @param {File} file @returns {Promise<DriveFile>} */
    async add(file) {
      const type = file.type || "video/mp4";
      const result = await call.write(SERVER, "create_file", {
        title: file.name,
        contentMimeType: type,
        disableConversionToGoogleType: true,
        base64Content: { $file: { data: file, name: file.name, type } },
      });
      const made = /** @type {any} */ (pick(result, (value) => Boolean(value.id), SERVER));
      await call.forget(SERVER, "search_files");
      return { id: String(made.id), name: file.name, size: file.size, changedAt: Date.now() };
    },
  };
}
