export const dynamic = "force-dynamic";

/**
 * Minimal embed page for provider channels.
 *
 * Serves a bare HTML shell that loads only the provider's player iframe —
 * no ads, trackers, or heavy scripts from the intermediary page. This cuts
 * mobile load time dramatically because the browser skips the provider's
 * landing page entirely.
 */
export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const src = url.searchParams.get("src");
  if (!src) {
    return new Response("Missing src", { status: 400 });
  }

  let target: URL;
  try {
    target = new URL(src);
  } catch {
    return new Response("Invalid src", { status: 400 });
  }
  if (target.protocol !== "https:") {
    return new Response("Invalid src", { status: 400 });
  }

  const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
html,body{margin:0;padding:0;width:100%;height:100%;background:#000;overflow:hidden}
iframe{position:absolute;inset:0;width:100%;height:100%;border:0}
</style>
</head>
<body>
<iframe src="${target.href}" allow="autoplay;fullscreen;picture-in-picture;encrypted-media" allowfullscreen></iframe>
</body>
</html>`;

  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
