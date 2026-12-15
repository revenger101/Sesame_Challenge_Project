import { isNewer, latestReleaseApi, parseRelease } from './android-release';

const FILE = 'challenge-sesame.apk';
const release = (tag: string, extra: Record<string, unknown> = {}) => ({
  tag_name: tag,
  draft: false,
  prerelease: false,
  assets: [{ name: FILE }],
  ...extra,
});

describe('latestReleaseApi', () => {
  it('turns the download link into the API address', () => {
    expect(latestReleaseApi('https://github.com/me/my-repo/releases/latest/download/challenge-sesame.apk')).toBe(
      'https://api.github.com/repos/me/my-repo/releases/latest',
    );
  });

  it('refuses other links', () => {
    expect(latestReleaseApi('')).toBeNull();
    expect(latestReleaseApi('https://example.com/challenge-sesame.apk')).toBeNull();
    expect(latestReleaseApi('https://github.com/me/repo/releases/download/v1/challenge-sesame.apk')).toBeNull();
  });
});

describe('parseRelease', () => {
  it('reads the version code from the tag', () => {
    expect(parseRelease(release('android-0.1.0-12'), FILE)).toEqual({ build: 12, label: '0.1.0 (12)' });
  });

  it('ignores other releases, drafts and releases without the APK', () => {
    expect(parseRelease(release('v1.0.0'), FILE)).toBeNull();
    expect(parseRelease(release('android-0.1.0-12', { draft: true }), FILE)).toBeNull();
    expect(parseRelease(release('android-0.1.0-12', { prerelease: true }), FILE)).toBeNull();
    expect(parseRelease(release('android-0.1.0-12', { assets: [{ name: 'other.apk' }] }), FILE)).toBeNull();
    expect(parseRelease(release('android-0.1.0-12', { assets: null }), FILE)).toBeNull();
    expect(parseRelease({ message: 'Not Found' }, FILE)).toBeNull();
    expect(parseRelease(null, FILE)).toBeNull();
  });
});

describe('isNewer', () => {
  const r = { build: 12, label: '0.1.0 (12)' };

  it('compares version codes', () => {
    expect(isNewer(r, '11')).toBe(true);
    expect(isNewer(r, '12')).toBe(false);
    expect(isNewer(r, '13')).toBe(false);
  });

  it('stays quiet when the installed version is unknown', () => {
    expect(isNewer(r, '')).toBe(false);
    expect(isNewer(r, 'abc')).toBe(false);
    expect(isNewer(null, '1')).toBe(false);
  });
});
