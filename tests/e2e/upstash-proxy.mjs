// Lets @upstash/ratelimit run against plain Redis in the end-to-end tests.
// Its Lua scripts start with a shebang flag that only Upstash understands, so
// this forwards every request to serverless-redis-http without that line.
import { createServer } from "node:http";

const target = process.env.UPSTASH_PROXY_TARGET ?? "http://127.0.0.1:8079";
const port = Number(process.env.UPSTASH_PROXY_PORT ?? 8080);

createServer(async (request, response) => {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const body = Buffer.concat(chunks)
    .toString("utf8")
    .replaceAll(/#!lua flags=allow-key-locking\s*(?:\\n)?/g, "");

  try {
    const upstream = await fetch(new URL(request.url ?? "/", target), {
      method: request.method,
      headers: {
        authorization: request.headers.authorization ?? "",
        "content-type": "application/json",
      },
      body: request.method === "GET" ? undefined : body,
    });
    response.writeHead(upstream.status, { "content-type": "application/json" });
    response.end(await upstream.text());
  } catch (error) {
    response.writeHead(502, { "content-type": "application/json" });
    response.end(JSON.stringify({ error: String(error) }));
  }
}).listen(port, "127.0.0.1");
