import { Capacitor } from "@capacitor/core";

/** True inside the App Store / Google Play app, false on the website. */
export const isNative = Capacitor.isNativePlatform();

/** The public website. Links people send each other must point here, not at the app's internal address. */
export const SITE = "https://www.passthespoon.app";
export const siteOrigin = isNative || typeof location === "undefined" ? SITE : location.origin;

/** Saves a file and opens the phone's share sheet (Save to Files, Mail, Print...). Used for the PDF in the app. */
export async function shareFile(name: string, base64: string, title: string) {
  const [{ Filesystem, Directory }, { Share }] = await Promise.all([import("@capacitor/filesystem"), import("@capacitor/share")]);
  const { uri } = await Filesystem.writeFile({ path: name, data: base64, directory: Directory.Cache });
  try { await Share.share({ title, files: [uri] }); } catch { /* closed */ }
}

/** Plain-text share sheet in the app (the website uses navigator.share). */
export async function shareText(title: string, text: string) {
  const { Share } = await import("@capacitor/share");
  try { await Share.share({ title, text }); } catch { /* closed */ }
}
