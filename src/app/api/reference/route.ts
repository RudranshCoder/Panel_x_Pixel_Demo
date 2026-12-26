import type { NextRequest } from "next/server";
import { fetchAniListReference, localReference, parseLookupRequest } from "@/lib/metadata";
import { referenceRateLimiter } from "@/lib/rate-limit";

// Title lookup for the editor. Senpwai has no public title API. Senpwai
// reads anime data from AniList, so this route asks AniList from the server.
// When the service is unreachable or busy it falls back to the bundled catalog
// of the same media type. Each client is limited to a small number of lookups.

function clientKey(request: NextRequest) {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return request.headers.get("cf-connecting-ip")?.trim()
    || forwarded
    || request.headers.get("x-real-ip")?.trim()
    || "local";
}

export async function GET(request: NextRequest) {
  const limit = referenceRateLimiter.check(clientKey(request));
  if (!limit.allowed) {
    return Response.json(
      {
        ok: false,
        code: "rate_limited",
        error: `Too many lookup requests. Try again in ${limit.retryAfterSeconds} seconds.`,
      },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
    );
  }

  const parsed = parseLookupRequest(request.nextUrl.searchParams);
  if (!parsed.ok) return Response.json({ ok: false, code: "invalid_request", error: parsed.error }, { status: parsed.status });

  const live = await fetchAniListReference(parsed.title, parsed.type);
  if (live.status === "ok") {
    return Response.json({ ok: true, source: "anilist", cached: live.cached, reference: live.reference });
  }

  const fallback = localReference(parsed.title, parsed.type);
  if (fallback) {
    return Response.json({
      ok: true,
      source: "local",
      ...(live.status === "error" ? { reason: live.reason } : {}),
      reference: fallback,
    });
  }

  if (live.status === "error") {
    const status = live.reason === "timeout" ? 504 : live.reason === "rate_limited" ? 429 : 502;
    const code = live.reason === "timeout"
      ? "lookup_timeout"
      : live.reason === "rate_limited" ? "lookup_rate_limited" : "lookup_unavailable";
    return Response.json({ ok: false, code, error: live.message }, { status });
  }

  return Response.json(
    {
      ok: false,
      code: "not_found",
      error: "No matching title found. Check the spelling or fill the fields by hand.",
    },
    { status: 404 },
  );
}
