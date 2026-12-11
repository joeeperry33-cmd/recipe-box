import type { CapacitorConfig } from "@capacitor/cli";

// The phone apps bundle the built web app (dist/) so it opens fast and works like a real app.
// It still talks to the same Supabase backend as https://www.reciperolodex.app.
const config: CapacitorConfig = {
  appId: "app.passthespoon",
  appName: "Pass the Spoon",
  webDir: "dist",
  backgroundColor: "#f3f5f1",
  ios: { contentInset: "never" },
};

export default config;
