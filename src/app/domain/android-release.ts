/**
 * Versions of the Android app, published as GitHub releases by the Android workflow.
 * Their tag ends with the Android version code: android-<version>-<run number>.
 */

/** API address of the newest release, from the download link `…/<owner>/<repo>/releases/latest/download/<file>`. */
export function latestReleaseApi(downloadUrl: string): string | null {
  const match = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/releases\/latest\/download\/[^/]+$/.exec(downloadUrl);
  return match ? `https://api.github.com/repos/${match[1]}/${match[2]}/releases/latest` : null;
}

export interface AndroidRelease {
  /** Android version code. */
  build: number;
  /** As shown to people, e.g. 0.1.0 (12). */
  label: string;
}

/** The release described by GitHub's answer, or null when it is not an Android package. */
export function parseRelease(body: unknown, file: string): AndroidRelease | null {
  if (typeof body !== 'object' || body === null) return null;
  const { tag_name: tag, assets, draft, prerelease } = body as Record<string, unknown>;
  if (draft === true || prerelease === true || typeof tag !== 'string') return null;
  const match = /^android-(.+)-(\d+)$/.exec(tag);
  if (!match) return null;
  const hasFile = Array.isArray(assets) && assets.some((a) => (a as { name?: unknown } | null)?.name === file);
  if (!hasFile) return null;
  return { build: Number(match[2]), label: `${match[1]} (${match[2]})` };
}

/** True when the release replaces the installed app (Android refuses a lower version code). */
export function isNewer(release: AndroidRelease | null, installedBuild: string | number): release is AndroidRelease {
  const installed = Number(installedBuild);
  return release !== null && Number.isInteger(installed) && installed > 0 && release.build > installed;
}
