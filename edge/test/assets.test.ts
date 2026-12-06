import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import worker, { looksLikeFile, type Env } from "../src/index";

// A stand-in for the static assets binding with not_found_handling "none": it knows three files.
const files: Record<string, [string, string]> = {
  "/": ["<!doctype html><title>app</title>", "text/html"],
  "/robots.txt": ["User-agent: *\nAllow: /\n", "text/plain"],
  "/assets/app-1.js": ["console.log(1)", "text/javascript"],
};
const ASSETS = {
  fetch: async (req: Request | string) => {
    const path = new URL(typeof req === "string" ? req : req.url).pathname;
    const hit = files[path];
    return hit
      ? new Response(hit[0], { status: 200, headers: { "content-type": hit[1], "cache-control": "public, max-age=0, must-revalidate" } })
      : new Response("", { status: 404 });
  },
} as unknown as Fetcher;

const get = (path: string) =>
  worker.fetch(new Request(`https://edge.test${path}`) as Parameters<typeof worker.fetch>[0], { ...(env as unknown as Env), ASSETS });

describe("static files and app routes", () => {
  it("sends an app route to the page, as UTF-8 HTML the CDN may add its analytics beacon to", async () => {
    const r = await get("/bill/117-hr-5376/votes");
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(r.headers.get("cache-control")).not.toContain("no-transform");
  });

  it("answers 404 for a missing file, never the page", async () => {
    for (const path of ["/assets/nope-123.js", "/sitemap.xml", "/favicon.ico", "/assets/old"]) {
      const r = await get(path);
      expect(r.status).toBe(404);
      expect(r.headers.get("content-type")).toContain("text/plain");
    }
  });

  it("serves files that exist, robots.txt among them", async () => {
    const r = await get("/robots.txt");
    expect(r.status).toBe(200);
    expect(await r.text()).toContain("Allow: /");
    expect((await get("/assets/app-1.js")).headers.get("content-type")).toBe("text/javascript");
  });

  it("tells files from routes", () => {
    expect(looksLikeFile("/assets/x")).toBe(true);
    expect(looksLikeFile("/robots.txt")).toBe(true);
    expect(looksLikeFile("/member/W000817")).toBe(false);
    expect(looksLikeFile("/org")).toBe(false);
  });
});
