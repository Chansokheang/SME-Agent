// Finds openly licensed photos for the design (UI Design runs: npm run design-images -- "keywords" [count]).
//
// Searches Openverse (images free for commercial use, with credits): Rawpixel's professional
// public-domain photos first, then the rest. When Openverse is busy it waits and tries again, and
// when it still finds nothing it searches Wikimedia Commons (openly licensed photos only).
// Downloads each photo into docs/03-design/imagery/ (so the designer can look at it before using
// it, and the website can ship it) and records its credit, licence and source in
// docs/03-design/imagery.json. Prints what it saved.
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..", "..");
const DIR = path.join(ROOT, "docs", "03-design", "imagery");
const LIST = path.join(ROOT, "docs", "03-design", "imagery.json");
const API = "https://api.openverse.org/v1/images/";
const COMMONS = "https://commons.wikimedia.org/w/api.php";
const AGENT = "Stackee/0.1 (website builder)";
const MAX_BYTES = 6 * 1024 * 1024;
const MIN_WIDTH = 1200;
const TRIES = 3; // per source: a busy service gets two more chances, a few seconds apart
// Photos that would look wrong on someone else's site: brands, signage, text, art, events.
const REJECT =
  /logo|brand|advert|billboard|packag|label|screenshot|poster|flyer|drawing|illustration|cartoon|meme|mockup|vector|psd|png|text|sign|watermark|wedding|party|halloween|christmas|protest|museum|exhibit|sculpture|map|diagram|chart|coat of arms|flag/i;

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function again(what, run) {
  let last;
  for (let i = 0; i < TRIES; i++) {
    try {
      return await run();
    } catch (e) {
      last = e;
      if (i < TRIES - 1) {
        console.log(`${what} is busy (${e.message}); trying again...`);
        await wait(4000 * (i + 1));
      }
    }
  }
  throw last;
}

async function search(words, source) {
  const query = new URLSearchParams({
    q: words,
    page_size: "20", // the most Openverse allows without an account
    license_type: "commercial",
    mature: "false",
    category: "photograph",
    ...(source ? { source } : {}),
  });
  const res = await fetch(`${API}?${query}`, { headers: { "User-Agent": AGENT }, signal: AbortSignal.timeout(25000) });
  if (!res.ok) throw new Error(`Openverse answered ${res.status}`);
  const data = await res.json();
  return (data.results || []).filter((r) => {
    const about = [r.title || "", ...(r.tags || []).map((t) => t.name || "")].join(" ");
    return r.url && (r.width || 0) >= MIN_WIDTH && !REJECT.test(about);
  });
}

// Wikimedia Commons licence names -> Openverse-style codes ("cc0", "pdm", "by", "by-sa").
function commonsLicense(name) {
  const n = (name || "").trim();
  if (/^cc0/i.test(n)) return ["cc0", ""];
  if (/^public domain|^pd\b|^pdm/i.test(n)) return ["pdm", ""];
  const m = /^cc[ -](by(?:-sa)?)[ -]?([\d.]+)?$/i.exec(n);
  return m ? [m[1].toLowerCase(), m[2] || ""] : null; // anything else (NC, ND, GFDL only...) is left out
}

const plain = (html) => (html || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);

async function searchCommons(words) {
  const query = new URLSearchParams({
    action: "query", format: "json", origin: "*", generator: "search", gsrnamespace: "6",
    gsrsearch: `${words} filetype:bitmap`, gsrlimit: "30", prop: "imageinfo",
    iiprop: "url|size|mime|extmetadata", iiurlwidth: "2000",
  });
  const res = await fetch(`${COMMONS}?${query}`, { headers: { "User-Agent": AGENT }, signal: AbortSignal.timeout(25000) });
  if (!res.ok) throw new Error(`Wikimedia Commons answered ${res.status}`);
  const data = await res.json();
  const out = [];
  for (const page of Object.values((data.query || {}).pages || {})) {
    const info = (page.imageinfo || [])[0];
    if (!info || !/^image\/(jpeg|webp)$/.test(info.mime || "") || (info.width || 0) < MIN_WIDTH) continue;
    const meta = info.extmetadata || {};
    const license = commonsLicense((meta.LicenseShortName || {}).value);
    const title = (page.title || "").replace(/^File:/, "").replace(/\.\w+$/, "");
    const about = `${title} ${plain((meta.ImageDescription || {}).value)} ${(meta.Categories || {}).value || ""}`;
    if (!license || REJECT.test(about)) continue;
    out.push({
      url: info.thumburl || info.url, title, creator: plain((meta.Artist || {}).value) || "Unknown",
      license: license[0], license_version: license[1], source: "Wikimedia Commons",
      foreign_landing_url: info.descriptionurl || "", width: info.thumbwidth || info.width,
      height: info.thumbheight || info.height,
    });
  }
  return out;
}

async function download(url, file) {
  const res = await fetch(url, { headers: { "User-Agent": AGENT }, signal: AbortSignal.timeout(45000) });
  const type = res.headers.get("content-type") || "";
  if (!res.ok || !type.startsWith("image/")) return false;
  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.length > MAX_BYTES || buffer.length < 10_000) return false;
  fs.writeFileSync(file, buffer);
  return true;
}

function slug(text) {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 40) || "photo"
  );
}

async function main() {
  const args = process.argv.slice(2);
  const count = Math.min(Math.max(parseInt(args[args.length - 1], 10) || 0, 0), 8);
  const words = (count ? args.slice(0, -1) : args).join(" ").trim();
  const wanted = count || 4;
  if (!words) {
    console.log('Usage: npm run design-images -- "laboratory microscope" 4');
    process.exit(1);
  }
  fs.mkdirSync(DIR, { recursive: true });
  const list = fs.existsSync(LIST) ? JSON.parse(fs.readFileSync(LIST, "utf8")) : [];
  const known = new Set(list.map((i) => i.source_url));

  const candidates = [];
  const add = (results) => {
    for (const r of results) if (!known.has(r.url) && !candidates.some((c) => c.url === r.url)) candidates.push(r);
  };
  for (const source of ["rawpixel", null]) {
    try {
      add(await again("Openverse", () => search(words, source)));
    } catch (e) {
      console.log(`Search failed (${source || "all sources"}): ${e.message}`);
    }
    if (candidates.length >= wanted * 2) break;
  }
  if (candidates.length < wanted) {
    try {
      add(await again("Wikimedia Commons", () => searchCommons(words)));
    } catch (e) {
      console.log(`Search failed (Wikimedia Commons): ${e.message}`);
    }
  }

  const saved = [];
  for (const r of candidates) {
    if (saved.length >= wanted) break;
    const ext = (/\.(jpe?g|png|webp)(\?|$)/i.exec(r.url) || [, "jpg"])[1].toLowerCase().replace("jpeg", "jpg");
    const file = `${slug(words)}-${list.length + saved.length + 1}.${ext}`;
    try {
      if (!(await download(r.url, path.join(DIR, file)))) continue;
    } catch {
      continue;
    }
    const license = `${(r.license || "").toUpperCase()}${r.license_version ? " " + r.license_version : ""}`.trim();
    saved.push({
      file: `imagery/${file}`,
      keywords: words,
      title: r.title || "",
      creator: r.creator || "Unknown",
      license,
      needs_credit: !["CC0", "PDM"].includes((r.license || "").toUpperCase()),
      credit: `Photo: ${r.creator || "Unknown"}, ${license} via ${r.source || "Openverse"}`,
      source_url: r.url,
      page: r.foreign_landing_url || "",
      width: r.width,
      height: r.height,
    });
  }
  fs.writeFileSync(LIST, JSON.stringify([...list, ...saved], null, 2));
  if (!saved.length) {
    console.log(`No usable photos found for "${words}". Try other, simpler English keywords; if every search fails, ` +
      "the photo services are down: wait a few minutes and try again.");
    return;
  }
  console.log(`Saved ${saved.length} photo(s) for "${words}". Look at each with Read before using it:`);
  for (const s of saved) console.log(`- docs/03-design/${s.file}  (${s.width}x${s.height}, ${s.license}${s.needs_credit ? ", credit needed" : ""}) ${s.title}`);
}

main().catch((e) => {
  console.log(`Image search failed: ${e.message}`);
  process.exit(1);
});
