// Tells IndexNow (Bing, Yandex, Seznam, Naver, Yep) about every page after a
// production deploy is live, so Bing recrawls without waiting for the sitemap.
// The key file is public/<KEY>.txt; IndexNow fetches it to prove we own the host.
// Never fails the build: a missed ping only means search engines learn later.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const HOST = 'gruntzfit.com';
const KEY = '2f35098fd183a153666d7077a61a5f4d';

/** Every <loc> in the built sitemap(s), following sitemap-index.xml. */
async function sitemapUrls(dist) {
  const locs = async (file) =>
    [...(await readFile(join(dist, file), 'utf8')).matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim());
  const urls = [];
  for (const sitemap of await locs('sitemap-index.xml')) {
    urls.push(...(await locs(new URL(sitemap).pathname.slice(1))));
  }
  return [...new Set(urls)].filter((u) => new URL(u).host === HOST);
}

export const onSuccess = async ({ constants, utils }) => {
  if (process.env.CONTEXT !== 'production') {
    console.log(`IndexNow: skipped (${process.env.CONTEXT} deploy)`);
    return;
  }
  try {
    const urls = await sitemapUrls(constants.PUBLISH_DIR);
    // The API takes up to 10,000 URLs per request.
    for (let i = 0; i < urls.length; i += 10000) {
      const res = await fetch('https://api.indexnow.org/indexnow', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify({
          host: HOST,
          key: KEY,
          keyLocation: `https://${HOST}/${KEY}.txt`,
          urlList: urls.slice(i, i + 10000),
        }),
      });
      console.log(`IndexNow: submitted ${Math.min(10000, urls.length - i)} URLs, HTTP ${res.status}`);
    }
    utils.status.show({ title: 'IndexNow', summary: `Submitted ${urls.length} URLs` });
  } catch (error) {
    console.log(`IndexNow: not submitted (${error.message})`);
  }
};
