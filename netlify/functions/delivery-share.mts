import {
  fetchPublicDeliveryShareServer,
  renderDeliveryOgHtml,
} from "../../server/deliveryShareEngine.ts";

export default async function handler(req: Request): Promise<Response> {
  const url = new URL(req.url);

  if (url.pathname.endsWith("/ping")) {
    return new Response(JSON.stringify({ ok: true, og: true }), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Access-Control-Allow-Origin": "*",
        "Cache-Control": "public, max-age=60",
      },
    });
  }

  const match = url.pathname.match(/\/(?:entrega|delivery-share)\/([0-9a-f-]{36})\/?$/i);
  const budgetId = match?.[1] || url.searchParams.get("id") || "";

  if (url.pathname.includes("/api/delivery-share/")) {
    const share = budgetId ? await fetchPublicDeliveryShareServer(budgetId) : null;
    return new Response(
      JSON.stringify(share ? { ok: true, data: share } : { ok: false, error: "Not found" }),
      {
        status: share ? 200 : 404,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Access-Control-Allow-Origin": "*",
          "Cache-Control": "no-cache",
        },
      }
    );
  }

  const share = budgetId ? await fetchPublicDeliveryShareServer(budgetId) : null;
  const canonicalUrl = `${url.origin}/entrega/${budgetId}`;
  const html = renderDeliveryOgHtml(share, canonicalUrl);

  return new Response(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "X-GM-Delivery-OG": "1",
      "Cache-Control": "public, max-age=60, s-maxage=120",
    },
  });
}
