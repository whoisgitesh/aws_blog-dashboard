const fs = require("fs/promises");
const path = require("path");
const Parser = require("rss-parser");

const parser = new Parser({
  timeout: 15000,
  headers: {
    "User-Agent": "aws-cloud-news-dashboard/1.0"
  }
});

const FEEDS = [
  { source: "AWS What's New", url: "https://aws.amazon.com/about-aws/whats-new/recent/feed/" },
  { source: "AWS News Blog", url: "https://aws.amazon.com/blogs/aws/feed/" },
  { source: "AWS Architecture Blog", url: "https://aws.amazon.com/blogs/architecture/feed/" },
  { source: "AWS Security Blog", url: "https://aws.amazon.com/blogs/security/feed/" }
];

const MAX_ITEMS = 30;

function normalizeUrl(value) {
  if (!value || typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    url.hash = "";
    const normalized = url.toString();
    return normalized.endsWith("/") ? normalized.slice(0, -1) : normalized;
  } catch {
    return trimmed.endsWith("/") ? trimmed.slice(0, -1) : trimmed;
  }
}

function toIsoDate(value) {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

async function fetchFeed(feed) {
  const parsedFeed = await parser.parseURL(feed.url);
  const items = parsedFeed.items || [];

  return items
    .map((item) => ({
      title: (item.title || "Untitled").replace(/\s+/g, " ").trim(),
      link: normalizeUrl(item.link || item.guid),
      source: feed.source,
      pubDate: toIsoDate(item.isoDate || item.pubDate)
    }))
    .filter((item) => item.link && item.pubDate);
}

async function main() {
  console.log("Fetching AWS RSS feeds...");

  const feedResults = await Promise.allSettled(FEEDS.map((feed) => fetchFeed(feed)));

  const allItems = [];
  const failures = [];

  feedResults.forEach((result, index) => {
    if (result.status === "fulfilled") {
      allItems.push(...result.value);
    } else {
      failures.push({
        source: FEEDS[index].source,
        reason: result.reason?.message || "Unknown error"
      });
    }
  });

  if (!allItems.length) {
    throw new Error("No items were fetched from any feed.");
  }

  const sortedItems = allItems.sort((a, b) => new Date(b.pubDate) - new Date(a.pubDate));
  const seenLinks = new Set();
  const deduplicatedItems = [];

  for (const item of sortedItems) {
    if (seenLinks.has(item.link)) continue;
    seenLinks.add(item.link);
    deduplicatedItems.push(item);
  }

  const topItems = deduplicatedItems.slice(0, MAX_ITEMS);
  const output = {
    lastUpdated: new Date().toISOString(),
    items: topItems
  };

  const outputPath = path.resolve(__dirname, "..", "news.json");
  await fs.writeFile(outputPath, `${JSON.stringify(output, null, 2)}\n`, "utf8");

  console.log(`Saved ${topItems.length} items to ${outputPath}`);

  if (failures.length > 0) {
    console.warn("Some feeds could not be fetched:");
    failures.forEach((failure) => {
      console.warn(`- ${failure.source}: ${failure.reason}`);
    });
  }
}

main().catch((error) => {
  console.error(`Failed to update news: ${error.message}`);
  process.exit(1);
});
