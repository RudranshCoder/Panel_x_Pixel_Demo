import type { Metadata } from "next";
import { headers } from "next/headers";
import "@fontsource-variable/fraunces/wght.css";
import "@fontsource-variable/outfit/wght.css";
import "@fontsource-variable/newsreader/wght.css";
import "@fontsource/cormorant-garamond/400.css";
import "@fontsource/cormorant-garamond/500.css";
import "@fontsource/cormorant-garamond/600.css";
import "@fontsource/instrument-serif/latin-400.css";
import "@fontsource/ibm-plex-mono/latin-400.css";
import "./globals.css";
import { AppFrame } from "@/components/archive-app";

const siteName = "Panel × Pixel";
const title = "Panel × Pixel — Demo";
const description = "A demo of a personal anime and manga collection journal, with sample titles that reset when you reload.";
const preview = { url: "/preview.jpg", width: 1200, height: 630, type: "image/jpeg", alt: "Panel × Pixel dashboard with the archive shelf and reading journal" };

function requestOrigin(host: string | null, proto: string | null) {
  const safeHost = (host ?? "localhost:3000").trim() || "localhost:3000";
  const isLocal = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(safeHost);
  const scheme = proto?.split(",")[0].trim() || (isLocal ? "http" : "https");
  try {
    return new URL(`${scheme}://${safeHost}`).origin;
  } catch {
    return "http://localhost:3000";
  }
}

export async function generateMetadata(): Promise<Metadata> {
  const requestHeaders = await headers();
  const origin = requestOrigin(requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host"), requestHeaders.get("x-forwarded-proto"));
  return {
    metadataBase: new URL(origin),
    title,
    description,
    openGraph: {
      title,
      description,
      siteName,
      type: "website",
      url: origin,
      images: [preview],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [preview.url],
    },
  };
}

/* Applies the saved theme before first paint so a light page does not flash dark. */
const themeInit = `try{var t=localStorage.getItem("panel-pixel-theme");if(t==="dark"||t==="light"||t==="system"){document.documentElement.dataset.theme=t==="system"?(window.matchMedia("(prefers-color-scheme: light)").matches?"light":"dark"):t;}}catch(e){}`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" suppressHydrationWarning><head><script dangerouslySetInnerHTML={{ __html: themeInit }}/></head>
    <body><AppFrame>{children}</AppFrame></body></html>;
}
