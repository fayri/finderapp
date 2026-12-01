// Build stamp shown top right on every page, to confirm the latest build is loaded.
// Format "<commit>|<built at ISO time>". Pages are pre-rendered, so both values are fixed when the site is built.
// Commit: Vercel's VERCEL_GIT_COMMIT_SHA, Render's RENDER_GIT_COMMIT (passed into the Docker build), else "development".
const BUILT_AT = new Date().toISOString();

export function getBuildVersion(): string {
  const commit =
    process.env.VERCEL_GIT_COMMIT_SHA?.trim() ||
    process.env.RENDER_GIT_COMMIT?.trim() ||
    process.env.BUILD_COMMIT?.trim() ||
    "development";
  return `${commit}|${process.env.BUILD_TIME?.trim() || BUILT_AT}`;
}
