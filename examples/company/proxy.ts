import { type NextRequest, NextResponse } from "next/server";
import { auth, sessionSecret, signedInWith } from "@/lib/auth";
import { env } from "@/lib/env";
import { isMembersVersion, isPageRequest, membersVersionUrl, readerFor, routedPaths } from "@/lib/paywall";

/** Pages only people who are signed in see; anyone else is sent to sign in first. */
const SIGNED_IN_ONLY = /^\/(?:members|admin\/(?:editors|subscribers|payments)|account)(?:\/|$)/;

// Runs before any page, so pages themselves stay the same for everyone they're for and are served from the cache: it
// only chooses where a request goes.
//
// - Subscribers' requests for pages go to the pages' members' versions (lib/paywall.ts), which show members-only
//   pages in full; everyone else's get the pages as they are, where those are teasers. A request for a members'
//   version itself is "Page not found", whoever asks, since only the cookie says who may see one.
// - Pages for people who are signed in send everyone else to sign in first. The session is read from the database,
//   not only its cookie seen, so a made-up, ended, or banned one gets no further.
export async function proxy(request: NextRequest): Promise<NextResponse> {
  // Every reading of the address, so an escaped slash before a `..` can't route to a page while it reads as another.
  const paths = routedPaths(request.nextUrl.pathname);
  if (paths === undefined || paths.some(isMembersVersion)) {
    return NextResponse.rewrite(new URL("/404/", request.url));
  }
  const [path = "/"] = paths;

  if (paths.some((reading) => SIGNED_IN_ONLY.test(reading))) {
    const { signedIn, cookies } = await signedInWith(await auth(), request);
    let response = NextResponse.next();
    if (!signedIn) {
      const signIn = new URL("/sign-in/", request.url);
      signIn.searchParams.set("next", request.nextUrl.pathname);
      response = NextResponse.redirect(signIn);
    }
    for (const cookie of cookies) response.headers.append("set-cookie", cookie);
    return response;
  }

  if (!isPageRequest(request.method, path)) return NextResponse.next();
  const { reader, cookies } = await readerFor(request, async () => ({
    siteAuth: await auth(),
    secret: sessionSecret(await env()),
  }));
  const response =
    reader === "members" ? NextResponse.rewrite(membersVersionUrl(request.nextUrl)) : NextResponse.next();
  // The members' version is only theirs: no cache between the site and the browser may keep it for anyone else.
  if (reader === "members") response.headers.set("cache-control", "private, no-store");
  // Everyone's version is the same for everyone, but a subscriber's request for the same address gets the members'
  // version, so a shared cache may keep it only for requests with the same cookies.
  else response.headers.append("vary", "Cookie");
  for (const cookie of cookies) response.headers.append("set-cookie", cookie);
  return response;
}

// Every request but Next.js's own built files, so every spelling of a members' version's address is checked.
export const config = { matcher: ["/((?!_next/static/|_next/image).*)"] };
