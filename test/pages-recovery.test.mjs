import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import readiness from "../scripts/wait-for-pages-artifact.cjs";
import { restoreProjectCheckpoint } from "../scripts/restore-project-checkpoint.mjs";

const { waitForPagesArtifact } = readiness;
const artifact = { id: 42, name: "github-pages" };
function check(replies, delays = [1, 2]) {
  const waits = [];
  let calls = 0;
  return {
    waits,
    calls: () => calls,
    run: () => waitForPagesArtifact({
      client: { listArtifacts: async () => {
        const reply = replies[calls++];
        if (reply instanceof Error) throw reply;
        return { artifacts: reply ?? [] };
      }},
      expectedId: "42", delays, wait: async (ms) => waits.push(ms)
    })
  };
}

test("checks immediately and waits only while the exact Pages artifact is missing", async () => {
  const immediate = check([[artifact]]);
  assert.equal(await immediate.run(), artifact);
  assert.equal(immediate.calls(), 1);
  assert.deepEqual(immediate.waits, []);
  const delayed = check([[{ id: 7, name: "other" }], [], [artifact]]);
  assert.equal(await delayed.run(), artifact);
  assert.deepEqual(delayed.waits, [1, 2]);
});

test("times out on missing artifact, but does not retry duplicates, ID mismatch, or service errors", async () => {
  const timed = check([]);
  await assert.rejects(timed.run(), /still not visible after 3 lookups/);
  assert.deepEqual(timed.waits, [1, 2]);
  for (const [reply, expected] of [
    [[artifact, artifact], /Multiple artifacts/],
    [[{ ...artifact, id: 23 }], /does not match/],
    [new Error("service unavailable"), /service unavailable/]
  ]) {
    const fixture = check([reply]);
    await assert.rejects(fixture.run(), expected);
    assert.equal(fixture.calls(), 1);
    assert.deepEqual(fixture.waits, []);
  }
});

test("restores newer project data without rewinding a newer snapshot or altering Feishu state", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "radar-checkpoint-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const checkpoint = join(dir, "checkpoint.json");
  const current = join(dir, "current.json");
  const state = join(dir, "notify-state.json");
  const old = JSON.stringify({ generatedAt: "2026-11-29T00:00:00Z", projects: [] });
  const fresh = JSON.stringify({ generatedAt: "2026-11-30T00:00:00Z", projects: [{ id: "new" }] });
  await writeFile(current, old);
  await writeFile(state, '{"sentProjectIds":["already-sent"]}');
  assert.equal(await restoreProjectCheckpoint(checkpoint, current), null);
  await writeFile(checkpoint, fresh);
  assert.equal(await restoreProjectCheckpoint(checkpoint, current), "2026-11-30T00:00:00Z");
  assert.equal(await readFile(current, "utf8"), fresh);
  assert.equal(await restoreProjectCheckpoint(checkpoint, current), null);
  await writeFile(checkpoint, old);
  assert.equal(await restoreProjectCheckpoint(checkpoint, current), null);
  assert.equal(await readFile(current, "utf8"), fresh);
  assert.equal(await readFile(state, "utf8"), '{"sentProjectIds":["already-sent"]}');
});

test("checkpoints projects before upload and checks readiness before exactly one deploy", async () => {
  const yaml = await readFile(new URL("../.github/workflows/pages.yml", import.meta.url), "utf8");
  const steps = ["Restore project checkpoint", "Recover newer project data", "Refresh reports",
    "Save project checkpoint", "Upload Pages artifact", "Wait for the uploaded Pages artifact",
    "Deploy Pages", "Daily digest fallback"];
  const positions = steps.map((name) => yaml.indexOf(`name: ${name}\n`));
  assert.ok(positions.every((position, i) => position >= 0 && (!i || position > positions[i - 1])));
  assert.equal((yaml.match(/uses: actions\/deploy-pages@/g) ?? []).length, 1);
  assert.match(yaml, /steps\.upload-pages\.outputs\.artifact_id/);
  assert.match(yaml, /path: \.radar-project-checkpoint\/innovation-projects\.json/);
});
