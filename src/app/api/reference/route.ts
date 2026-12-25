import type { NextRequest } from "next/server";
import { fetchAniListReference, localReference, parseLookupRequest } from "@/lib/metadata";

// Title lookup for the editor. Senpwai has no public title API. Senpwai
// reads anime data from AniList, so this route asks AniList from the server.
// When the service is unreachable it falls back to the bundled catalog of the
// same media type.

export async function GET(request: NextRequest) {
  const parsed = parseLookupRequest(request.nextUrl.searchParams);
  if (!parsed.ok) return Response.json({ ok: false, error: parsed.error }, { status: parsed.status });

  const live = await fetchAniListReference(parsed.title, parsed.type);
  if (live) return Response.json({ ok: true, source: "anilist", reference: live });

  const fallback = localReference(parsed.title, parsed.type);
  if (fallback) return Response.json({ ok: true, source: "local", reference: fallback });

  return Response.json(
    { ok: false, error: "No matching title found. Check the spelling or fill the fields by hand." },
    { status: 404 },
  );
}
