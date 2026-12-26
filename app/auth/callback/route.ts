import { NextResponse } from "next/server";

import { getSafeRedirectUrl } from "@/lib/safe-redirect";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { logError } from "@/lib/utils";
import { upsertUserProfile } from "@/services/auth/profile.service";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const redirectUrl = getSafeRedirectUrl(url.searchParams.get("next"), url.origin);

  if (!code) {
    return NextResponse.redirect(new URL("/login?error=missing_code", url.origin));
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);

  if (error || !data.user) {
    return NextResponse.redirect(new URL("/login?error=oauth_callback", url.origin));
  }

  try {
    await upsertUserProfile(data.user);
  } catch (profileError) {
    logError("auth.callback.profileSync", profileError);
  }

  return NextResponse.redirect(redirectUrl);
}
