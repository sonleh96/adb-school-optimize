import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const appPort = process.env.CI_APP_PORT ?? "3105";
const mockPort = process.env.CI_MOCK_API_PORT ?? "4100";
// Lighthouse also measures the sign-in page, which only a server with sign-in required shows. The browser tests start
// their own (e2e/signed-in-required.ts), so this one runs only when its port is given.
const signInPort = process.env.CI_SIGN_IN_PORT;
let mockReady = false;
let appsReady = 0;

const mock = spawn(process.execPath, [path.join(root, "scripts/mock-api.mjs")], {
  cwd: root,
  env: { ...process.env, CI_MOCK_API_PORT: mockPort },
  stdio: ["ignore", "pipe", "inherit"],
});
const startApp = (port, authRequired) =>
  spawn(process.execPath, [path.join(root, "node_modules/next/dist/bin/next"), "start", "-p", port], {
    cwd: root,
    env: {
      ...process.env,
      API_PROXY_TARGET: `http://127.0.0.1:${mockPort}`,
      AUTH_REQUIRED: authRequired,
    },
    stdio: ["ignore", "pipe", "inherit"],
  });
const apps = [startApp(appPort, "false"), ...(signInPort ? [startApp(signInPort, "true")] : [])];

function publishReady() {
  if (mockReady && appsReady === apps.length) console.log(`CI_APP_READY http://127.0.0.1:${appPort}`);
}

mock.stdout.on("data", (chunk) => {
  const output = String(chunk);
  process.stdout.write(output);
  if (output.includes("MOCK_API_READY")) mockReady = true;
  publishReady();
});
for (const app of apps)
  app.stdout.on("data", (chunk) => {
    const output = String(chunk);
    process.stdout.write(output);
    if (!output.includes("Ready")) return;
    appsReady += 1;
    publishReady();
  });

function stop(exitCode = 0) {
  mock.kill("SIGTERM");
  for (const app of apps) app.kill("SIGTERM");
  setTimeout(() => process.exit(exitCode), 250).unref();
}

mock.on("exit", (code, signal) => {
  if (!signal && code) stop(code);
});
for (const app of apps)
  app.on("exit", (code, signal) => {
    if (!signal && code) stop(code);
  });
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => stop());
