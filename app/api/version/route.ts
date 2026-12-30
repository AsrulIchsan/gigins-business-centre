/**
 * API /api/version
 * Public lightweight endpoint returning the active Vercel deployment version ID
 * plus the OWNER-controlled forceReloadNonce and sessionEpoch.
 * Always served uncached so clients immediately detect newly deployed versions
 * or manual force-refresh broadcasts.
 */

import { NextResponse } from "next/server";
import { getSessionControlState } from "@/lib/session-control";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const revalidate = 0;

const NO_CACHE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
};

export async function GET() {
  const baseVersion =
    process.env.VERCEL_DEPLOYMENT_ID ||
    process.env.VERCEL_GIT_COMMIT_SHA ||
    "local-dev";

  const { forceReloadNonce, epoch } = await getSessionControlState();
  const version = `${baseVersion}:${forceReloadNonce}`;

  return NextResponse.json(
    {
      version,
      forceReloadNonce,
      sessionEpoch: epoch,
      ts: Date.now(),
    },
    { headers: NO_CACHE_HEADERS }
  );
}
