import type { NextConfig } from "next";
import { privilegedPublicVariables } from "./src/lib/supabase/keys";

// Stop the build before a secret or service-role key is copied into browser JavaScript.
// The app also refuses such keys at runtime (src/lib/config.ts); this makes sure one never ships.
const leaked = privilegedPublicVariables(process.env);
if (leaked.length) {
  throw new Error(
    `${leaked.join(", ")} holds a Supabase secret or service-role key. NEXT_PUBLIC_ variables are sent to every ` +
      "browser, so use the publishable (or legacy anon) key, and rotate the secret key in the Supabase dashboard.",
  );
}

const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
        ],
      },
      {
        source: "/join/:code",
        headers: [{ key: "Referrer-Policy", value: "no-referrer" }],
      },
    ];
  },
};

export default nextConfig;
