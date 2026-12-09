import { existsSync, readFileSync, readdirSync } from "node:fs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";

const port = Number(process.env.CI_MOCK_API_PORT ?? 4100);
// Screening responses come from e2e/fixtures/screening, which services/api/scripts/generate_screening_fixtures.py
// saved from the real API. Only a request that was captured is answered; any other screening request fails loudly,
// so a test cannot pass on a response the API never gave (for example a filter the fixtures do not cover).
//
// The folder holds several datasets: the default one in the folder itself and one per subfolder with an index.json
// ("worst-names", "ties-and-ranges", "one", "empty"). A test picks one for its own requests, so tests that run in
// parallel never share a choice:
//   cookie  mock-screening-dataset=worst-names           or header  x-mock-screening-dataset: worst-names
//   cookie  mock-screening-fail=results:503|inputs:500   or header  x-mock-screening-fail: results:503
// A failure names the first path segment after /api/v1/screening/ (rules, results, inputs, schools, compare, exports) and
// the status to answer with; the body has the API's error envelope shape. A fixture saved with a status of its
// own (the 404 of the empty dataset) is answered with that status.
//
// A read that names the dataset's own version (input_version=...) gets the answer captured without a name, which is
// the same answer, since each dataset holds one version. A read that names any other version is not answered.
//
// A data release, for tests of the screen following the latest data while it is open:
//   cookie  mock-screening-release=<version>   a read that names no version, or names <version>, gets the captured
//           answer with the dataset's own version renamed <version>, and the rules list <version> as the default
//           beside the dataset's own, as the API answers after a release that marks <version> the default.
//   cookie  mock-screening-cache=api           answers carry the API's Cache-Control headers instead of no-store,
//           so the browser keeps answers from before a release as it does in production.
//   cookie  mock-screening-deleted=<version>   the release also deleted <version>: a read that names it is not found,
//           and the rules no longer list it.
//
// A school sent to the research team (POST /api/v1/submissions) gets the API's own answer, saved in
// e2e/fixtures/submissions.json, which services/api/tests/test_submissions.py holds to the real API. It is stored unless
//   cookie  mock-submissions=<name>   one of that file's answers (limit, off, invalid, in_list, version_gone), a status
//           an older API gives for a route it lacks (404, 405), or hang, which never answers.
// As in the API, the same id and body again get the same answer, and the same id with another body is refused.
const submissionAnswers = JSON.parse(
  readFileSync(new URL("../e2e/fixtures/submissions.json", import.meta.url), "utf8")
).answers;
const submitted = new Map();
const screeningDir = fileURLToPath(new URL("../e2e/fixtures/screening/", import.meta.url));
const DEFAULT_DATASET = "default";
const screeningDatasets = new Map([
  [DEFAULT_DATASET, { dir: screeningDir, requests: readIndex(screeningDir) }],
]);
for (const entry of readdirSync(screeningDir, { withFileTypes: true })) {
  const dir = `${screeningDir}${entry.name}/`;
  if (entry.isDirectory() && existsSync(`${dir}index.json`)) {
    screeningDatasets.set(entry.name, { dir, requests: readIndex(dir) });
  }
}
const sameQuery = (a, b) =>
  JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());

function readIndex(dir) {
  return JSON.parse(readFileSync(`${dir}index.json`, "utf8")).requests;
}

function cookieValue(request, name) {
  for (const part of (request.headers.cookie ?? "").split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return undefined;
}

const choice = (request, name) => request.headers[`x-${name}`] ?? cookieValue(request, name);

function screeningFixture(dataset, url) {
  const path = decodeURIComponent(url.pathname);
  const query = Object.fromEntries(url.searchParams);
  return dataset.requests.find(
    (entry) => decodeURIComponent(entry.path) === path && sameQuery(entry.query, query)
  );
}

/** The version a dataset's captured answers are of, from its captured rules. */
function datasetVersion(dataset) {
  const entry = dataset.requests.find((e) => e.path.endsWith("/rules") && Object.keys(e.query).length === 0);
  if (!entry) return null;
  const rules = JSON.parse(readFileSync(`${dataset.dir}${entry.file}`, "utf8"));
  return rules.input_versions?.[0]?.input_version ?? null;
}

// The API's own headers (services/api/app/http_cache.py): a read that names a version keeps longer.
const API_CACHE = {
  latest: "private, max-age=60, stale-while-revalidate=120",
  named: "private, max-age=300, stale-while-revalidate=600",
};

function screeningFailure(request, url) {
  const route = url.pathname.split("/")[4];
  const wanted = String(choice(request, "mock-screening-fail") ?? "")
    .split("|")
    .map((item) => item.split(":"))
    .find(([name]) => name === route);
  return wanted ? Number(wanted[1]) : undefined;
}

function answerScreening(request, response, url) {
  const name = choice(request, "mock-screening-dataset") || DEFAULT_DATASET;
  const dataset = screeningDatasets.get(name);
  if (!dataset) {
    const known = [...screeningDatasets.keys()].join(", ");
    const message = `No fixture dataset ${name}; known: ${known}`;
    return json(response, { error: { code: "fixture_dataset_unknown", message } }, 501);
  }
  const failure = screeningFailure(request, url);
  if (failure !== undefined) {
    const message = `The mock was asked to answer ${failure}`;
    return json(response, { error: { code: "mock_failure", message } }, failure);
  }
  const release = choice(request, "mock-screening-release");
  const own = datasetVersion(dataset);
  const named = url.searchParams.get("input_version");
  const deleted = choice(request, "mock-screening-deleted");
  if (deleted && named === deleted) {
    const message = `Input version ${deleted} is not held`;
    return json(response, { error: { code: "not_found", message } }, 404);
  }
  // A read that names the dataset's own version, or the released one, gets the answer captured without a name: it is
  // the same answer, since the dataset holds one version. Any other name is not answered.
  let entry = screeningFixture(dataset, url);
  let renamed = release && named === null ? release : named;
  if (!entry && named !== null && (named === own || (release && named === release))) {
    const unnamed = new URL(url);
    unnamed.searchParams.delete("input_version");
    entry = screeningFixture(dataset, unnamed);
  }
  if (!entry) {
    const message = `No saved response for ${request.url}`;
    return json(response, { error: { code: "fixture_not_captured", message } }, 501);
  }
  // A download (the top list's CSV) carries the headers the API sent with it; everything else is the API's JSON.
  const cache =
    choice(request, "mock-screening-cache") === "api"
      ? API_CACHE[named === null ? "latest" : "named"]
      : "no-store";
  response.writeHead(
    entry.status ?? 200,
    entry.headers ?? { "Content-Type": "application/json", "Cache-Control": cache }
  );
  const body = readFileSync(`${dataset.dir}${entry.file}`);
  if (!own || !renamed || renamed === own) return response.end(body);
  if (url.pathname.endsWith("/rules")) {
    // The API lists every version it holds, the released one first and marked as the default.
    const rules = JSON.parse(body.toString("utf8"));
    const held = rules.input_versions
      .filter((v) => v.input_version !== deleted)
      .map((v) => ({ ...v, is_default: false }));
    rules.input_versions = [
      { ...rules.input_versions[0], input_version: renamed, is_default: true },
      ...held,
    ];
    return response.end(JSON.stringify(rules));
  }
  return response.end(body.toString("utf8").replaceAll(own, renamed));
}

async function answerSubmission(request, response) {
  let text = "";
  for await (const chunk of request) text += chunk;
  const wanted = choice(request, "mock-submissions") ?? "stored";
  if (wanted === "hang") return;
  if (/^\d+$/.test(wanted)) return json(response, { detail: "Not here" }, Number(wanted));
  const { id } = JSON.parse(text);
  const reused = wanted === "stored" && submitted.has(id) && submitted.get(id) !== text;
  if (wanted === "stored" && !reused) submitted.set(id, text);
  const { status, body } = submissionAnswers[reused ? "id_reused" : wanted];
  return json(response, body.id ? { ...body, id } : body, status);
}

function json(response, value, status = 200) {
  response.writeHead(status, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  });
  response.end(JSON.stringify(value));
}

async function route(request, response) {
  const url = new URL(request.url ?? "/", `http://127.0.0.1:${port}`);
  if (url.pathname === "/healthz") return json(response, { status: "ok" });
  if (url.pathname === "/api/v1/test/basemap-style.json") {
    // A tile-less basemap, so the browser tests never depend on CARTO. Its two lines are named as CARTO's styles name
    // the national and provincial borders, which the map must never draw (e2e/screening-no-borders.spec.ts).
    const line = {
      type: "Feature",
      properties: {},
      geometry: {
        type: "LineString",
        coordinates: [
          [141, -2.6],
          [141, -9.1],
        ],
      },
    };
    return json(response, {
      version: 8,
      sources: { lines: { type: "geojson", data: { type: "FeatureCollection", features: [line] } } },
      layers: [
        { id: "background", type: "background", paint: { "background-color": "#ece9e2" } },
        { id: "boundary_country_inner", type: "line", source: "lines", paint: { "line-color": "#c9c5bb" } },
        { id: "boundary_state", type: "line", source: "lines", paint: { "line-color": "#c9c5bb" } },
      ],
    });
  }
  if (url.pathname === "/api/v1/submissions" && request.method === "POST")
    return answerSubmission(request, response);
  if (url.pathname.startsWith("/api/v1/screening/")) return answerScreening(request, response, url);
  return json(response, { error: "Not found" }, 404);
}

const server = createServer((request, response) => {
  void route(request, response).catch((error) => {
    console.error(error);
    json(response, { error: "Fixture request failed" }, 500);
  });
});
server.listen(port, "127.0.0.1", () => console.log(`MOCK_API_READY ${port}`));
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
