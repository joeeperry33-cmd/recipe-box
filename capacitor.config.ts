import type { CapacitorConfig } from "@capacitor/cli";

// The phone apps bundle the built web app (dist/) so it opens fast and works like a real app.
// It still talks to the same Supabase backend as https://www.passthespoon.app.
// Phone notifications go through Firebase Cloud Messaging (see APP-STORES.md).
const config: CapacitorConfig = {
  appId: "app.passthespoon",
  appName: "Pass the Spoon",
  webDir: "dist",
  backgroundColor: "#f3f5f1",
  ios: { contentInset: "never" },
  plugins: {
    FirebaseMessaging: { presentationOptions: ["alert", "badge", "sound"] },
  },
  experimental: {
    ios: { spm: { packageOptions: { "@capacitor-firebase/messaging": { symlink: true } } } },
  },
};

export default config;
