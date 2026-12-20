import { isNative, SITE } from "./native";
import { blobToBase64 } from "./images";

/** The words that go with a shared "I made this" post. */
export function postCaption(title: string, comment?: string | null) {
  const note = comment?.trim();
  return `I made ${title}!${note ? "\n\n" + note : ""}\n\nShared from Pass the Spoon ${SITE}`;
}

// Photos already downloaded, so a second tap shares right away (Safari only lets a page share during a tap).
const ready = new Map<string, File>();

async function photoFile(url: string, title: string): Promise<File | null> {
  if (ready.has(url)) return ready.get(url)!;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    const name = (title.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "dish") + ".jpg";
    const f = new File([blob], name, { type: blob.type || "image/jpeg" });
    ready.set(url, f);
    return f;
  } catch { return null; }
}

/** shared = the share sheet opened (and closed); copied = no share sheet, but the caption was copied. */
export type ShareResult = { result: "shared" | "tap-again" | "copied" | "failed"; copied: boolean };

/**
 * Opens the phone's share sheet with the dish photo and caption, so people can pick
 * Facebook, Instagram, Messages and so on. Facebook and Instagram don't accept pre-filled
 * text from other apps, so the caption is also copied for the person to paste.
 */
export async function sharePost(title: string, comment: string | null | undefined, photoUrl: string): Promise<ShareResult> {
  const text = postCaption(title, comment);
  // Copy first, while the tap still counts, so it works on Safari.
  let copied = false;
  try { await navigator.clipboard.writeText(text); copied = true; } catch { /* not allowed here */ }

  const done = (result: ShareResult["result"]): ShareResult => ({ result, copied });
  const file = photoUrl ? await photoFile(photoUrl, title) : null;

  if (isNative) {
    const [{ Filesystem, Directory }, { Share }] = await Promise.all([import("@capacitor/filesystem"), import("@capacitor/share")]);
    try {
      let files: string[] | undefined;
      if (file) {
        const { uri } = await Filesystem.writeFile({ path: file.name, data: await blobToBase64(file), directory: Directory.Cache });
        files = [uri];
      }
      await Share.share({ title, text, files });
      return done("shared");
    } catch (e) {
      // Capacitor rejects with "Share canceled" when they close the sheet.
      return done(/cancel/i.test(String((e as Error)?.message)) ? "shared" : copied ? "copied" : "failed");
    }
  }

  const data: ShareData = file && navigator.canShare?.({ files: [file] }) ? { title, text, files: [file] } : { title, text };
  if (navigator.share) {
    try { await navigator.share(data); return done("shared"); }
    catch (e) {
      if ((e as Error).name === "AbortError") return done("shared"); // they closed the sheet
      if ((e as Error).name === "NotAllowedError" && file) return done("tap-again"); // photo took too long to load
    }
  }
  return done(copied ? "copied" : "failed");
}
