/**
 * An app server with sign-in required, for the specs that check what a signed-out reader can reach. The shared app
 * server runs with sign-in off, so each such spec starts its own, from the same build, with AUTH_REQUIRED=true and
 * the production allowlist's domain, on a port the system reports free, and waits for that server's own "Ready" line:
 * a port picked by arithmetic can belong to another checkout's run. It ends the server's whole process group, since
 * `next start` runs the server as a child. No Supabase project is configured, so the sign-in page offers no form;
 * that does not change which paths the proxy lets through.
 */
import { type ChildProcess, spawn } from "node:child_process";
import { createServer } from "node:net";
import path from "node:path";

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => resolve(port));
    });
  });

/** Values of `next` that hide another site's address. */
export const CRAFTED_NEXT = [
  "/\\evil.com",
  "/\\/evil.com",
  "//evil.com",
  "/%5Cevil.com",
  "/%2F%2Fevil.com",
  "/\t/evil.com",
  "/.//evil.com",
  "/screening/..//evil.com",
  "/%2e%2e//evil.com",
];

export interface SignedInRequired {
  readonly origin: string;
  stop(): void;
}

export async function startSignedInRequired(): Promise<SignedInRequired> {
  const root = path.resolve(__dirname, "..");
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const child: ChildProcess = spawn(
    process.execPath,
    [path.join(root, "node_modules/next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", String(port)],
    {
      cwd: root,
      detached: true,
      env: {
        ...process.env,
        AUTH_REQUIRED: "true",
        AUTH_BYPASS_LOCAL: "false",
        AUTH_ALLOWED_EMAIL_DOMAINS: "adb.org",
        SUPABASE_URL: "",
        SUPABASE_ANON_KEY: "",
      },
      stdio: ["ignore", "pipe", "inherit"],
    }
  );
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`No app with sign-in required on ${origin}`)), 60_000);
    child.stdout!.on("data", (chunk) => {
      if (!String(chunk).includes("Ready")) return;
      clearTimeout(timer);
      resolve();
    });
    child.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`The app with sign-in required exited with ${code}`));
    });
  });
  return {
    origin,
    stop: () => {
      if (child.pid) process.kill(-child.pid, "SIGTERM");
    },
  };
}
