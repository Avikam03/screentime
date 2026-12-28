// Site icons from Chrome's own cache. History stores hosts without "www.", but Chrome
// files icons under the address that was visited, so both have to be tried.

const cachedIconUrl = (host, size) => {
  const url = new URL(chrome.runtime.getURL('/_favicon/'));
  url.searchParams.set('pageUrl', `https://${host}`);
  url.searchParams.set('size', String(size));
  return url.toString();
};

const pixels = async (url) => new Uint8Array(await (await fetch(url)).arrayBuffer()).join();

const placeholders = {};

/**
 * Chrome answers with a blank globe when it has no icon, so compare against that.
 * @param {string} host
 * @param {number} size
 * @returns {Promise<string | null>} null when Chrome has none
 */
export async function findIcon(host, size) {
  placeholders[size] ??= pixels(cachedIconUrl('nothing.invalid', size));
  const plain = cachedIconUrl(host, size);
  const www = cachedIconUrl(`www.${host}`, size);
  const [none, a, b] = await Promise.all([placeholders[size], pixels(plain), pixels(www)]);
  if (a !== none) return plain;
  return b !== none ? www : null;
}
