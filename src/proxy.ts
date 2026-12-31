import { NextResponse } from "next/server";
import { auth } from "@/auth";

// Gates the main app only. Tournament pod join links (/t/[token]), the
// tournament round's Live Results (/tournament/[id]/live), the TV/kiosk
// board (/live), a game's TV scoreboard (/tv), and joining a game with
// your phone as the controller (/join) stay open on purpose —
// they're read-only or gated by possessing an unguessable link or a short
// code, and requiring a Google sign-in there
// would break the whole point of those (a friend joining from their own
// phone with zero setup, a TV that just displays with nobody signed in).
export default auth((req) => {
  // Escape hatch: if the login gate ever locks everyone out (a data
  // mismatch, a broken Google OAuth config, etc.), set AUTH_DISABLED=true
  // in Vercel's env vars to restore the pre-login behavior immediately,
  // no code change or redeploy of app code needed.
  if (process.env.AUTH_DISABLED === "true") {
    return NextResponse.next();
  }
  if (!req.auth) {
    const signIn = new URL("/signin", req.nextUrl.origin);
    // Remember where they were headed (e.g. /wrapped from the Wrapped
    // email) so sign-in lands them there instead of the home screen.
    if (req.nextUrl.pathname !== "/") signIn.searchParams.set("next", req.nextUrl.pathname);
    return NextResponse.redirect(signIn);
  }
  return NextResponse.next();
});

export const config = {
  matcher: [
    // Static files (public/ assets: images, manifest, fonts, etc.) are
    // excluded by extension — without this, an unauthenticated request
    // for e.g. /mtg-logo.png gets redirected to /signin instead of
    // served, which silently breaks the image rather than erroring
    // loudly (a well-known proxy/middleware gotcha).
    "/((?!api|_next/static|_next/image|favicon\\.ico|signin(?:/|$)|t(?:/|$)|tournament(?:/|$)|live(?:/|$)|tv(?:/|$)|join(?:/|$)|.*\\.(?:png|jpg|jpeg|gif|svg|ico|webp|webmanifest|css|js|txt|xml|json|woff2?|ttf|map|mp3)$).*)",
  ],
};
