// Bitrix Drive uploads — files into ONE folder of the webhook user's own Drive, so a task or a task
// comment can carry them (UF_TASK_WEBDAV_FILES / UF_FORUM_MESSAGE_DOC take Drive file ids, „n<id>“).
// Shapes from apidocs.bitrix24.com (b24restdocs):
//  1. profile → result.ID (the webhook's user)
//  2. disk.storage.getlist { filter: { ENTITY_TYPE: user, ENTITY_ID } } → that user's storage
//  3. disk.storage.getchildren { id, filter: { NAME } } → the folder; none → disk.storage.addfolder
//  4. disk.folder.uploadfile { id, data: { NAME }, fileContent: [name, base64], generateUniqueName } → result.ID
// The folder id is kept for the process; an upload that says the folder is gone forgets it and
// resolves the folder once more.
import { BitrixError, type BitrixClient } from "./bitrix.js";

export const DRIVE_FOLDER_KASSENANTRAG = "Konfigurator – Antragsmappen";

export interface DriveFile { filename: string; base64: string }

/** the field value of a task / task comment attachment: Drive file ids with the prefix „n“ */
export const driveAttachmentIds = (fileIds: string[]) => fileIds.map((id) => `n${id}`);

const positiveId = (v: unknown): string | null => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? String(n) : null;
};
const listOf = (v: unknown): any[] => (Array.isArray(v) ? v : []);

/** the user's own storage among the answer (the filter is not trusted: unknown filter fields are ignored by Bitrix) */
export const userStorageId = (storages: unknown, userId: string): string | null =>
  positiveId(listOf(storages).find((s) => String(s?.ENTITY_TYPE) === "user" && String(s?.ENTITY_ID) === userId)?.ID);

/** an existing, not deleted folder with exactly that name */
export const folderIdOf = (children: unknown, name: string): string | null =>
  positiveId(listOf(children).find((c) => c?.TYPE === "folder" && c?.NAME === name && (c?.DELETED_TYPE == null || String(c.DELETED_TYPE) === "0"))?.ID);

/** Bitrix's answer when the target folder no longer exists (deleted, moved to the trash) */
export const isFolderGone = (err: unknown) => {
  const e = err as Partial<BitrixError> & Error;
  return e?.bitrixCode === "ERROR_NOT_FOUND" || /could not find|not found/i.test(e?.message || "");
};

export function driveUploads(bx: Pick<BitrixClient, "get" | "post">, folderName: string) {
  let folder: Promise<string> | null = null;

  async function resolveFolder(): Promise<string> {
    const userId = positiveId((await bx.get("profile"))?.result?.ID);
    if (!userId) throw new Error("profile returned no user id");
    const storageId = userStorageId((await bx.post("disk.storage.getlist", { filter: { ENTITY_TYPE: "user", ENTITY_ID: userId } }))?.result, userId);
    if (!storageId) throw new Error("the webhook user's Drive storage was not found");
    const found = folderIdOf((await bx.post("disk.storage.getchildren", { id: storageId, filter: { NAME: folderName } }))?.result, folderName);
    if (found) return found;
    const created = positiveId((await bx.post("disk.storage.addfolder", { id: storageId, data: { NAME: folderName } }))?.result?.ID);
    if (!created) throw new Error("disk.storage.addfolder returned no id");
    return created;
  }
  /** one resolution per process (shared by parallel callers); a failed one is not kept */
  const folderId = () => (folder ??= resolveFolder().catch((err) => { folder = null; throw err; }));

  async function uploadOne(id: string, f: DriveFile): Promise<string> {
    const r = await bx.post("disk.folder.uploadfile", { id, data: { NAME: f.filename }, fileContent: [f.filename, f.base64], generateUniqueName: true });
    const fileId = positiveId(r?.result?.ID);
    if (!fileId) throw new Error("disk.folder.uploadfile returned no id");
    return fileId;
  }

  /** uploads the files in order and returns their Drive file ids; throws when any of them fails */
  async function uploadFiles(files: DriveFile[]): Promise<string[]> {
    const ids: string[] = [];
    for (const f of files) {
      try {
        ids.push(await uploadOne(await folderId(), f));
      } catch (err) {
        if (!isFolderGone(err)) throw err;
        folder = null; // the cached folder is gone: find or create it again, once
        ids.push(await uploadOne(await folderId(), f));
      }
    }
    return ids;
  }

  return { uploadFiles };
}
export type DriveUploads = ReturnType<typeof driveUploads>;
