import dashboard from "../web/index.html?raw";

export function GET() {
  return new Response(dashboard, {
    headers: {
      "Cache-Control": "private, no-cache",
      "Content-Type": "text/html; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
}
