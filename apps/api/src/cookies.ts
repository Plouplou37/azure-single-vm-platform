import type { CookieOptions, Request } from "express";

// Every cookie of the platform: unreadable by the page's JavaScript, HTTPS only,
// not sent on requests started by other sites (except plain links, needed for sign-in)
export const cookieOptions: CookieOptions = { httpOnly: true, secure: true, sameSite: "lax", path: "/" };

// Value of one cookie from the request, or undefined
export function readCookie(req: Request, name: string): string | undefined {
  for (const part of (req.get("cookie") ?? "").split(";")) {
    const eq = part.indexOf("=");
    if (eq > 0 && part.slice(0, eq).trim() === name) {
      try {
        return decodeURIComponent(part.slice(eq + 1).trim());
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}
