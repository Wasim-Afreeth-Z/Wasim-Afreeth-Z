import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CONFIG_PATH = path.join(__dirname, 'config.json');
const DATA_DIR = path.join(__dirname, 'data');
const OUTPUT_PATH = path.join(DATA_DIR, 'github.json');

const GRAPHQL_ENDPOINT = 'https://api.github.com/graphql';

const USER_QUERY = `
  query ProfileData($login: String!) {
    user(login: $login) {
      login
      name
      followers {
        totalCount
      }
      pullRequests {
        totalCount
      }
      issues {
        totalCount
      }
      repositories(ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC) {
        totalCount
      }
      contributionsCollection {
        totalCommitContributions
        totalPullRequestContributions
        totalIssueContributions
        totalRepositoryContributions
        restrictedContributionsCount
        contributionCalendar {
          totalContributions
          weeks {
            contributionDays {
              date
              contributionCount
              weekday
            }
          }
        }
      }
    }
  }
`;

const REPOS_QUERY = `
  query UserRepos($login: String!, $cursor: String) {
    user(login: $login) {
      repositories(
        first: 100
        after: $cursor
        ownerAffiliations: OWNER
        isFork: false
        privacy: PUBLIC
        orderBy: { field: UPDATED_AT, direction: DESC }
      ) {
        totalCount
        pageInfo {
          hasNextPage
          endCursor
        }
        nodes {
          name
          stargazerCount
          languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
            edges {
              size
              node {
                name
                color
              }
            }
          }
        }
      }
    }
  }
`;

async function graphql(token, query, variables) {
  const res = await fetch(GRAPHQL_ENDPOINT, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': 'Wasim-Afreeth-Z-profile-cards',
    },
    body: JSON.stringify({ query, variables }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`GitHub GraphQL HTTP ${res.status}: ${text}`);
  }

  const json = await res.json();
  if (json.errors && json.errors.length > 0) {
    throw new Error(`GitHub GraphQL error: ${JSON.stringify(json.errors)}`);
  }

  return json.data;
}

function computeStreaks(days) {
  const sorted = [...days].sort((a, b) => a.date.localeCompare(b.date));
  let longest = { count: 0, start: null, end: null };
  let runCount = 0;
  let runStart = null;

  for (const day of sorted) {
    if (day.contributionCount > 0) {
      if (runCount === 0) runStart = day.date;
      runCount += 1;
      if (runCount > longest.count) {
        longest = { count: runCount, start: runStart, end: day.date };
      }
    } else {
      runCount = 0;
      runStart = null;
    }
  }

  let current = { count: 0, start: null, end: null };
  if (sorted.length > 0) {
    // Allow today to still be 0 without breaking yesterday's active streak
    let idx = sorted.length - 1;
    if (sorted[idx].contributionCount === 0 && idx > 0 && sorted[idx - 1].contributionCount > 0) {
      idx -= 1;
    }
    if (sorted[idx].contributionCount > 0) {
      const end = sorted[idx].date;
      let start = end;
      let count = 0;
      while (idx >= 0 && sorted[idx].contributionCount > 0) {
        start = sorted[idx].date;
        count += 1;
        idx -= 1;
      }
      current = { count, start, end };
    }
  }

  return { current, longest };
}

async function main() {
  const token = process.env.GITHUB_TOKEN?.trim();
  if (!token) {
    console.log('No GITHUB_TOKEN found — skipping GitHub API fetch (renderer will use sample data if profile/data/github.json is missing).');
    return;
  }

  const configRaw = await fs.readFile(CONFIG_PATH, 'utf8');
  const config = JSON.parse(configRaw);
  const login = config.username;

  console.log(`Fetching public GitHub data for ${login}...`);
  const profileData = await graphql(token, USER_QUERY, { login });
  const user = profileData.user;
  if (!user) {
    throw new Error(`GitHub user "${login}" was not found.`);
  }

  let stars = 0;
  let repoCount = user.repositories.totalCount;
  const languageSizes = new Map();
  let cursor = null;
  let hasNextPage = true;

  while (hasNextPage) {
    const repoData = await graphql(token, REPOS_QUERY, { login, cursor });
    const repos = repoData.user.repositories;
    repoCount = repos.totalCount;

    for (const node of repos.nodes || []) {
      stars += node.stargazerCount || 0;
      for (const edge of node.languages?.edges || []) {
        const name = edge.node?.name;
        if (!name || !edge.size) continue;
        const prev = languageSizes.get(name) || { name, size: 0, color: edge.node?.color || null };
        prev.size += edge.size;
        languageSizes.set(name, prev);
      }
    }

    hasNextPage = repos.pageInfo?.hasNextPage ?? false;
    cursor = repos.pageInfo?.endCursor ?? null;
  }

  const languages = [...languageSizes.values()]
    .sort((a, b) => b.size - a.size);

  const totalLangSize = languages.reduce((acc, l) => acc + l.size, 0);
  const languagesWithPct = languages.map((l) => ({
    name: l.name,
    size: l.size,
    color: l.color,
    percentage: totalLangSize > 0 ? Number(((l.size / totalLangSize) * 100).toFixed(2)) : 0,
  }));

  const calendar = user.contributionsCollection.contributionCalendar;
  const allDays = calendar.weeks.flatMap((w) => w.contributionDays);
  const streaks = computeStreaks(allDays);

  const output = {
    fetchedAt: new Date().toISOString(),
    username: user.login,
    sample: false,
    stats: {
      commits: user.contributionsCollection.totalCommitContributions,
      prs: user.pullRequests.totalCount,
      issues: user.issues.totalCount,
      stars,
      repos: repoCount,
      followers: user.followers.totalCount,
      totalContributions: calendar.totalContributions,
    },
    languages: languagesWithPct,
    calendar: {
      totalContributions: calendar.totalContributions,
      weeks: calendar.weeks,
    },
    streaks,
  };

  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(OUTPUT_PATH, JSON.stringify(output, null, 2) + '\n', 'utf8');
  console.log(`Saved GitHub data to ${path.relative(ROOT, OUTPUT_PATH)}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
