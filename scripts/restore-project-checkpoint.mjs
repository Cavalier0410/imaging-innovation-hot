import { copyFile, readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

async function readSnapshot(path) {
  let raw;
  try {
    raw = await readFile(path, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
  const data = JSON.parse(raw);
  const timestamp = Date.parse(data.generatedAt);
  if (!Array.isArray(data.projects) || !Number.isFinite(timestamp)) {
    throw new Error(`Invalid project snapshot: ${path}`);
  }
  return { timestamp, generatedAt: data.generatedAt };
}

export async function restoreProjectCheckpoint(checkpoint, current) {
  const saved = await readSnapshot(checkpoint);
  if (!saved) return null;
  const existing = await readSnapshot(current);
  if (existing && existing.timestamp >= saved.timestamp) return null;
  await copyFile(checkpoint, current);
  return saved.generatedAt;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const restored = await restoreProjectCheckpoint(
    ".radar-project-checkpoint/innovation-projects.json",
    "data/innovation-projects.json"
  );
  if (restored) console.log(`Recovered project snapshot generated at ${restored}`);
}
