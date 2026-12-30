/**
 * API /api/version
 * Public lightweight endpoint returning the active Vercel deployment version ID.
 * Always served uncached so clients immediately detect newly deployed versions.
 */

import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const revalidate = 0;

const NO_CACHE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
};

export async function GET() {
  const version =
    process.env.VERCEL_DEPLOYMENT_ID ||
    process.env.VERCEL_GIT_COMMIT_SHA ||
    "local-dev";

  return NextResponse.json(
    {
      version,
      ts: Date.now(),
    },
    { headers: NO_CACHE_HEADERS }
  );
}
