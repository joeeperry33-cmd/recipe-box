import type { CapacitorConfig } from "@capacitor/cli";

// The phone apps bundle the built web app (dist/) so it opens fast and works like a real app.
// It still talks to the same Supabase backend as https://www.passthespoon.app.
// Phone notifications go through Firebase Cloud Messaging (see APP-STORES.md).
const config: CapacitorConfig = {
  appId: "app.passthespoon",
  appName: "Pass the Spoon",
  webDir: "dist",
  backgroundColor: "#f5f0e6",
  ios: { contentInset: "never" },
  plugins: {
    // Android: the app is edge-to-edge (viewport-fit=cover), so the CSS keeps clear of the bars.
    // The hint avoids a layout jump while the page loads. The bars sit over the dark marble header and tab bar, so they get light icons.
    SystemBars: { insetsHandling: "native", initialViewportFitValueHint: "cover", style: "DARK" },
    FirebaseMessaging: { presentationOptions: ["alert", "badge", "sound"] },
  },
  experimental: {
    ios: { spm: { packageOptions: { "@capacitor-firebase/messaging": { symlink: true } } } },
  },
};

export default config;
