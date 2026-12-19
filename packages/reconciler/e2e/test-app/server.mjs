import { createServer } from "node:http";

// GET /api/health: 200, or 500 when TEST_FAIL_HEALTH is set (to test a
// failed deployment). GET /env: the names of the variables the platform
// injected, never their values. GET /probe-api: the status code the
// reconciler's API gives this container with its token (the status page).
// GET /toggle-health: makes a running app unhealthy, or healthy again.
// GET /forwarded-for: the X-Forwarded-For header as the app received it.
const injected = Object.keys(process.env).filter((name) =>
  /^(PORT|DATABASE_URL|OIDC_|MCP_|SMTP_|TEST_|BIVOUAC_|SESSION_|APP_SECRET_)/.test(name),
);

// Leaves at once when asked: as process 1 it would otherwise ignore the
// signal, and every replacement would wait for Docker to kill it.
process.on("SIGTERM", () => process.exit(0));

let failing = Boolean(process.env.TEST_FAIL_HEALTH);

createServer((request, response) => {
  if (request.url === "/api/health") {
    response.writeHead(failing ? 500 : 200).end();
  } else if (request.url === "/toggle-health") {
    failing = !failing;
    response.writeHead(200).end(String(failing));
  } else if (request.url === "/probe-api") {
    fetch(`${process.env.BIVOUAC_API_URL}/v1/state`, { headers: { authorization: `Bearer ${process.env.BIVOUAC_API_TOKEN}` } }).then(
      (answer) => response.writeHead(200).end(String(answer.status)),
      (error) => response.writeHead(200).end(`unreachable: ${error.cause?.message ?? error.message}`),
    );
  } else if (request.url === "/forwarded-for") {
    response.writeHead(200).end(String(request.headers["x-forwarded-for"] ?? ""));
  } else if (request.url === "/env") {
    response.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(injected.sort()));
  } else {
    response.writeHead(404).end();
  }
}).listen(Number(process.env.PORT ?? 3000));
