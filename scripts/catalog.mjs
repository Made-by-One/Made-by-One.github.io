// The release page is the safe fallback for missing or ambiguous builds.
export function releaseRecord(product, release) {
  const base = `https://github.com/${product.repo}/releases/`;
  if (!release || release.draft || !release.published_at ||
      !/^v?[0-9][0-9A-Za-z._+-]{0,40}$/.test(release.tag_name) ||
      release.html_url !== base + "tag/" + release.tag_name ||
      (release.prerelease && !product.includePrereleases)) {
    throw new Error("Unpublished or unexpected release");
  }
  const builds = (release.assets || []).filter(a =>
    /\.(zip|apk|tar\.gz|exe|dmg|appimage)$/i.test(a.name) &&
    a.browser_download_url?.startsWith(base + "download/" + release.tag_name + "/")
  ).map(a => {
    const name = a.name.toLowerCase();
    const os = name.endsWith(".apk") ? "android"
      : name.includes("windows") ? "windows"
      : name.includes("linux") ? "linux"
      : /macos|darwin/.test(name) ? "macos" : "unknown";
    const arch = /x86_64|amd64|x64/.test(name) ? "x86_64"
      : /arm64|aarch64/.test(name) ? "arm64"
      : os === "macos" && /Intel x86_64/i.test(release.body || "") ? "x86_64" : null;
    const sha256 = /^sha256:[0-9a-f]{64}$/.test(a.digest) ? a.digest.slice(7) : null;
    return {os, arch, name:a.name, url:a.browser_download_url, size:a.size, sha256};
  });
  const primary = builds.length === 1 ? builds[0] : null;
  return {
    repo: product.repo, displayName: product.name, summary: product.desc,
    version: release.tag_name, channel: release.prerelease ? "beta" : "stable",
    name: release.name || release.tag_name, publishedAt: release.published_at,
    htmlUrl: release.html_url, downloadUrl: primary?.url || release.html_url,
    assetName: primary?.name || null, builds
  };
}

// A newer preview is a separate choice. Never redirect a stable download to it.
export function previewFor(product, stable, releases) {
  const latest = releases.filter(r => r.prerelease && !r.draft &&
    Date.parse(r.published_at) > Date.parse(stable.publishedAt))
    .sort((a,b) => Date.parse(b.published_at) - Date.parse(a.published_at))[0];
  if (!latest) return null;
  const preview = releaseRecord({...product,includePrereleases:true},latest);
  if (!preview.builds.length) return null;
  return {version:preview.version, htmlUrl:preview.htmlUrl};
}
