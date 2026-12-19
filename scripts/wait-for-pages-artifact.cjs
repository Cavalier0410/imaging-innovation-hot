const { setTimeout: sleep } = require("node:timers/promises");

async function waitForPagesArtifact({
  client,
  expectedId,
  artifactName = "github-pages",
  delays = [1000, 2000, 4000, 8000, 15000, 30000],
  wait = sleep,
  log = () => {}
}) {
  const id = String(expectedId);
  if (!/^[1-9]\d*$/.test(id)) throw new Error("Missing or invalid uploaded Pages artifact ID");
  for (let attempt = 0; attempt <= delays.length; attempt += 1) {
    // Match deploy-pages: the runner's artifact service, not the public REST list.
    const { artifacts } = await client.listArtifacts();
    const matches = artifacts.filter((artifact) => artifact.name === artifactName);
    if (matches.length > 1) throw new Error(`Multiple artifacts named "${artifactName}" are visible`);
    if (matches.length === 1) {
      if (String(matches[0].id) !== id) {
        throw new Error(`Artifact "${artifactName}" does not match uploaded ID ${id}`);
      }
      log(`Pages artifact ${id} visible on lookup ${attempt + 1}`);
      return matches[0];
    }
    if (attempt < delays.length) {
      log(`Pages artifact ${id} not visible yet; checking again in ${delays[attempt]} ms`);
      await wait(delays[attempt]);
    }
  }
  throw new Error(`Uploaded Pages artifact ${id} is still not visible after ${delays.length + 1} lookups`);
}

async function waitForUploadedPagesArtifact(expectedId, log) {
  const { DefaultArtifactClient } = await import("@actions/artifact");
  return waitForPagesArtifact({ client: new DefaultArtifactClient(), expectedId, log });
}

module.exports = { waitForPagesArtifact, waitForUploadedPagesArtifact };
