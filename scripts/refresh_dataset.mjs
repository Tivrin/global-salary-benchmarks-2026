#!/usr/bin/env node
/**
 * Weekly live dataset generator for tivrin/global-salary-benchmarks-2026
 * Collects 100% live, verified, employer-stated compensation benchmarks from
 * Tivrin's public MCP endpoint (https://tivrin.com/mcp/public) with zero PII.
 *
 * Outputs:
 *   - data/global_salary_benchmarks_2026.csv
 *   - data/global_salary_benchmarks_2026.json
 *   - data/experience_band_salaries_2026.csv
 *   - data/experience_band_salaries_2026.json
 *   - README.md
 *   - DATASET_CARD.md (Hugging Face Hub ready)
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const MCP_URL = "https://tivrin.com/mcp/public";
const USER_AGENT = "TivrinOpenData/1.0 (+https://github.com/Tivrin/global-salary-benchmarks-2026)";

async function callMcp(name, args, attempt = 1) {
  try {
    const res = await fetch(MCP_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "User-Agent": USER_AGENT,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: Math.floor(Math.random() * 1e6),
        method: "tools/call",
        params: { name, arguments: args },
      }),
      signal: AbortSignal.timeout(25000),
    });
    if (res.status === 429) {
      const ra = Number(res.headers.get("retry-after") || 0);
      const waitMs = ra > 0 ? Math.min(ra * 1000, 35000) : 12000 * attempt;
      if (attempt < 5) {
        await new Promise((r) => setTimeout(r, waitMs));
        return callMcp(name, args, attempt + 1);
      }
      return null;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return data?.result?.structuredContent || null;
  } catch (err) {
    if (attempt < 4) {
      await new Promise((r) => setTimeout(r, 2000 * attempt));
      return callMcp(name, args, attempt + 1);
    }
    console.warn(`MCP ${name}(${JSON.stringify(args)}) failed: ${err.message}`);
    return null;
  }
}

function escapeCsv(val) {
  const s = String(val ?? "");
  if (/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
  return s;
}

function parseNumericDisplay(display, currency) {
  if (!display || typeof display !== "string") return null;
  const s = display.replace(/,/g, "").trim();
  // "$240k/yr" or "$241.5k/yr"
  let m = s.match(/([\d.]+)\s*k/i);
  if (m) return Math.round(parseFloat(m[1]) * 1000);
  // "₹15 L a year" or "₹10.7 L"
  m = s.match(/([\d.]+)\s*L\b/i);
  if (m) return Math.round(parseFloat(m[1]) * 100000);
  // Plain number
  m = s.match(/([\d.]+)/);
  if (m) return Math.round(parseFloat(m[1]));
  return null;
}

function parseRangeDisplay(rangeStr, currency) {
  if (!rangeStr || typeof rangeStr !== "string") return [null, null];
  const parts = rangeStr.split(/[–-]/);
  if (parts.length < 2) return [null, null];
  return [parseNumericDisplay(parts[0], currency), parseNumericDisplay(parts[1], currency)];
}

function inferCurrency(display, country, rawCurrency) {
  if (rawCurrency) return rawCurrency;
  if (String(display || "").includes("₹")) return "INR";
  if (String(display || "").includes("$")) return "USD";
  if (String(display || "").includes("£")) return "GBP";
  if (String(display || "").includes("€")) return "EUR";
  if (String(display || "").includes("AED")) return "AED";
  if (country === "IN") return "INR";
  if (country === "US") return "USD";
  if (country === "GB") return "GBP";
  if (country === "AE") return "AED";
  return "USD";
}

function toCsv(rows, columns) {
  const lines = [columns.join(",")];
  for (const r of rows) {
    lines.push(columns.map((c) => escapeCsv(r[c])).join(","));
  }
  return lines.join("\n") + "\n";
}

const ROLE_QUERIES = [
  { role: "software", label: "Software Engineering", domain: "Tech & Engineering", countries: ["US", "IN"] },
  { role: "data-science", label: "AI, Machine Learning & Data Science", domain: "AI & Data", countries: ["US", "IN"] },
  { role: "data-analytics", label: "Data & Business Analytics", domain: "AI & Data", countries: ["IN"] },
  { role: "devops", label: "DevOps & Cloud Engineering", domain: "Tech & Engineering", countries: ["IN"] },
  { role: "security", label: "Cybersecurity Engineering", domain: "Tech & Engineering", countries: ["IN"] },
  { role: "frontend", label: "Frontend & Mobile Engineering", domain: "Tech & Engineering", countries: ["IN"] },
  { role: "qa", label: "QA & Test Engineering", domain: "Tech & Engineering", countries: ["IN"] },
  { role: "product", label: "Product Management", domain: "Product & Design", countries: ["IN"] },
  { role: "design", label: "UI/UX & Product Design", domain: "Product & Design", countries: ["IN"] },
  { role: "finance", label: "Finance, Audit & Banking", domain: "Finance & Consulting", countries: ["IN"] },
  { role: "accounting", label: "Accounting, Financial Reporting & CA/CPA", domain: "Finance & Consulting", countries: ["IN"] },
  { role: "consulting", label: "Management Consulting & Strategy", domain: "Finance & Consulting", countries: ["IN"] },
  { role: "legal", label: "Legal & Compliance", domain: "Corporate", countries: ["IN"] },
  { role: "marketing", label: "Marketing & Growth", domain: "Business & GTM", countries: ["IN"] },
  { role: "sales", label: "Enterprise & B2B Sales", domain: "Business & GTM", countries: ["IN"] },
  { role: "operations", label: "Operations & Program Management", domain: "Operations", countries: ["IN"] },
  { role: "supply-chain", label: "Supply Chain & Logistics", domain: "Operations", countries: ["IN"] },
  { role: "hr", label: "Human Resources & Talent Acquisition", domain: "Business & GTM", countries: ["IN"] },
  { role: "mechanical", label: "Mechanical & Production Engineering", domain: "Core Engineering", countries: ["IN"] },
  { role: "electrical", label: "Electrical & Electronics Engineering", domain: "Core Engineering", countries: ["IN"] },
  { role: "civil", label: "Civil & Construction Engineering", domain: "Core Engineering", countries: ["IN"] },
  { role: "it-support", label: "IT Support & Infrastructure", domain: "Tech & Engineering", countries: ["IN"] },
];

const CITY_BENCHMARKS = [
  { role: "software", label: "Software Engineering", domain: "Tech & Engineering", cities: ["Bengaluru", "Mumbai", "Hyderabad", "Pune", "Gurugram", "Chennai"] },
  { role: "data-science", label: "AI, Machine Learning & Data Science", domain: "AI & Data", cities: ["Bengaluru", "Mumbai", "Hyderabad", "Pune"] },
  { role: "data-analytics", label: "Data & Business Analytics", domain: "AI & Data", cities: ["Bengaluru", "Mumbai", "Hyderabad"] },
  { role: "devops", label: "DevOps & Cloud Engineering", domain: "Tech & Engineering", cities: ["Bengaluru", "Hyderabad"] },
  { role: "product", label: "Product Management", domain: "Product & Design", cities: ["Bengaluru", "Mumbai"] },
  { role: "finance", label: "Finance, Audit & Banking", domain: "Finance & Consulting", cities: ["Mumbai", "Bengaluru", "Gurugram", "Delhi"] },
  { role: "accounting", label: "Accounting, Financial Reporting & CA/CPA", domain: "Finance & Consulting", cities: ["Mumbai", "Bengaluru", "Delhi"] },
  { role: "consulting", label: "Management Consulting & Strategy", domain: "Finance & Consulting", cities: ["Mumbai", "Bengaluru"] },
];

const MARKET_GUIDE_FIELDS = [
  { id: "software", domain: "Tech & Engineering" },
  { id: "data-science", domain: "AI & Data" },
  { id: "data-analytics", domain: "AI & Data" },
  { id: "devops", domain: "Tech & Engineering" },
  { id: "security", domain: "Tech & Engineering" },
  { id: "frontend", domain: "Tech & Engineering" },
  { id: "qa", domain: "Tech & Engineering" },
  { id: "product", domain: "Product & Design" },
  { id: "design", domain: "Product & Design" },
  { id: "finance", domain: "Finance & Consulting" },
  { id: "accounting", domain: "Finance & Consulting" },
  { id: "consulting", domain: "Finance & Consulting" },
  { id: "marketing", domain: "Business & GTM" },
  { id: "sales", domain: "Business & GTM" },
  { id: "hr", domain: "Business & GTM" },
  { id: "operations", domain: "Operations" },
  { id: "supply-chain", domain: "Operations" },
  { id: "legal", domain: "Corporate" },
  { id: "mechanical", domain: "Core Engineering" },
  { id: "electrical", domain: "Core Engineering" },
  { id: "civil", domain: "Core Engineering" },
  { id: "it-support", domain: "Tech & Engineering" },
];

async function main() {
  console.log("Collecting live employer-stated salary benchmarks from Tivrin MCP...");
  const asOf = new Date().toISOString().slice(0, 10);
  const roleRows = [];
  const seenKeys = new Set();

  // 1. Role × Country benchmarks
  for (const item of ROLE_QUERIES) {
    for (const country of item.countries) {
      const res = await callMcp("salary_for_role", { role: item.role, country });
      await new Promise((r) => setTimeout(r, 450));
      if (!res?.figure?.median) continue;
      const posts = Number(res.figure.posts || 0);
      if (posts < 5) continue;
      const currency = inferCurrency(res.figure.median, country, res.currency);
      const medianNum = res.figure.median_inr ?? parseNumericDisplay(res.figure.median, currency);
      const [p25Parsed, p75Parsed] = parseRangeDisplay(res.figure.middle_half, currency);
      const p25Num = res.figure.p25_inr ?? p25Parsed;
      const p75Num = res.figure.p75_inr ?? p75Parsed;
      const key = `${item.role}::${country}::ALL`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);

      roleRows.push({
        domain: item.domain,
        field_id: res.field_id || item.role,
        role_label: item.label,
        country,
        city: "All Cities",
        currency,
        period: res.figure.per || "year",
        median_display: res.figure.median,
        p25_p75_display: res.figure.middle_half || "",
        median_annual: medianNum ?? "",
        p25_annual: p25Num ?? "",
        p75_annual: p75Num ?? "",
        verified_postings: posts,
        source_note: res.source || "Employer-stated full-time pay on open postings indexed by Tivrin (capped at 3 postings per employer).",
        citation_url: res.url || "https://tivrin.com/tools/salary-calculator",
        as_of_date: asOf,
      });
    }
  }

  // 2. Role × City benchmarks
  for (const item of CITY_BENCHMARKS) {
    for (const city of item.cities) {
      const res = await callMcp("salary_for_role", { role: item.role, city, country: "IN" });
      await new Promise((r) => setTimeout(r, 450));
      if (!res?.figure?.median) continue;
      const posts = Number(res.figure.posts || 0);
      if (posts < 5) continue;
      const currency = inferCurrency(res.figure.median, "IN", res.currency);
      const medianNum = res.figure.median_inr ?? parseNumericDisplay(res.figure.median, currency);
      const [p25Parsed, p75Parsed] = parseRangeDisplay(res.figure.middle_half, currency);
      const p25Num = res.figure.p25_inr ?? p25Parsed;
      const p75Num = res.figure.p75_inr ?? p75Parsed;
      const key = `${item.role}::IN::${city}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);

      roleRows.push({
        domain: item.domain,
        field_id: res.field_id || item.role,
        role_label: item.label,
        country: "IN",
        city,
        currency,
        period: res.figure.per || "year",
        median_display: res.figure.median,
        p25_p75_display: res.figure.middle_half || "",
        median_annual: medianNum ?? "",
        p25_annual: p25Num ?? "",
        p75_annual: p75Num ?? "",
        verified_postings: posts,
        source_note: res.source || "Employer-stated full-time pay on open postings indexed by Tivrin (capped at 3 postings per employer).",
        citation_url: res.url || "https://tivrin.com/tools/salary-calculator",
        as_of_date: asOf,
      });
    }
  }

  // 3. Experience-Band Market Salary Guides
  const expRows = [];
  for (const f of MARKET_GUIDE_FIELDS) {
    const guide = await callMcp("get_market_salary_guide", { field: f.id });
    await new Promise((r) => setTimeout(r, 150));
    if (!guide?.figure?.median) continue;

    const guideDate = guide.as_of || asOf;
    const guideUrl = guide.url || "https://tivrin.com/tools/salary-calculator";
    const fresherShare = guide.fresher_share_percent ?? "";
    const stipendMedian = guide.stipend_per_month?.median || "";

    expRows.push({
      domain: f.domain,
      field_id: f.id,
      field_name: guide.field || f.id,
      experience_band: "overall",
      currency: "INR",
      median_annual: guide.figure.median_inr ?? parseNumericDisplay(guide.figure.median, "INR") ?? "",
      p25_annual: guide.figure.p25_inr ?? "",
      p75_annual: guide.figure.p75_inr ?? "",
      median_display: guide.figure.median,
      p25_p75_display: guide.figure.middle_half || "",
      verified_postings: guide.figure.posts || 0,
      fresher_share_percent: fresherShare,
      internship_stipend_monthly: stipendMedian,
      citation_url: guideUrl,
      as_of_date: guideDate,
    });

    for (const band of guide.by_experience || []) {
      if (!band?.figure?.median) continue;
      expRows.push({
        domain: f.domain,
        field_id: f.id,
        field_name: guide.field || f.id,
        experience_band: band.band,
        currency: "INR",
        median_annual: band.figure.median_inr ?? parseNumericDisplay(band.figure.median, "INR") ?? "",
        p25_annual: band.figure.p25_inr ?? "",
        p75_annual: band.figure.p75_inr ?? "",
        median_display: band.figure.median,
        p25_p75_display: band.figure.middle_half || "",
        verified_postings: band.figure.posts || 0,
        fresher_share_percent: fresherShare,
        internship_stipend_monthly: stipendMedian,
        citation_url: guideUrl,
        as_of_date: guideDate,
      });
    }
  }

  console.log(`Collected ${roleRows.length} role×market cohorts and ${expRows.length} experience-band rows.`);
  if (roleRows.length < 20 || expRows.length < 20) {
    throw new Error(`Too few live cohorts collected (roles=${roleRows.length}, exp=${expRows.length})`);
  }

  await fs.mkdir(path.join(ROOT, "data"), { recursive: true });

  const roleCols = [
    "domain",
    "field_id",
    "role_label",
    "country",
    "city",
    "currency",
    "period",
    "median_display",
    "p25_p75_display",
    "median_annual",
    "p25_annual",
    "p75_annual",
    "verified_postings",
    "citation_url",
    "as_of_date",
  ];
  const expCols = [
    "domain",
    "field_id",
    "field_name",
    "experience_band",
    "currency",
    "median_annual",
    "p25_annual",
    "p75_annual",
    "median_display",
    "p25_p75_display",
    "verified_postings",
    "fresher_share_percent",
    "internship_stipend_monthly",
    "citation_url",
    "as_of_date",
  ];

  await fs.writeFile(path.join(ROOT, "data", "global_salary_benchmarks_2026.csv"), toCsv(roleRows, roleCols), "utf8");
  await fs.writeFile(
    path.join(ROOT, "data", "global_salary_benchmarks_2026.json"),
    JSON.stringify(
      {
        dataset: "Tivrin 2026 Verified Global Tech, AI & Finance Stated-Salary Benchmarks",
        updated_at: new Date().toISOString(),
        as_of_date: asOf,
        source: "https://tivrin.com/mcp/public",
        methodology: "Employer-stated full-time annual compensation extracted directly from live verified career-site job postings indexed by Tivrin. Capped at 3 postings per employer per cohort to prevent single-company skew. Zero PII, zero self-reported guesses.",
        license: "CC-BY-4.0",
        total_cohorts: roleRows.length,
        benchmarks: roleRows,
      },
      null,
      2
    ) + "\n",
    "utf8"
  );

  await fs.writeFile(path.join(ROOT, "data", "experience_band_salaries_2026.csv"), toCsv(expRows, expCols), "utf8");
  await fs.writeFile(
    path.join(ROOT, "data", "experience_band_salaries_2026.json"),
    JSON.stringify(
      {
        dataset: "Tivrin 2026 Experience-Band Stated-Salary Guides",
        updated_at: new Date().toISOString(),
        as_of_date: asOf,
        source: "https://tivrin.com/mcp/public",
        license: "CC-BY-4.0",
        total_rows: expRows.length,
        guides: expRows,
      },
      null,
      2
    ) + "\n",
    "utf8"
  );

  // Build README.md + DATASET_CARD.md
  const nationalRows = roleRows.filter((r) => r.city === "All Cities");
  const usRows = nationalRows.filter((r) => r.country === "US");
  const inRows = nationalRows.filter((r) => r.country === "IN");
  const totalSamplePostings = nationalRows.reduce((s, r) => s + Number(r.verified_postings || 0), 0);

  const mdTable = (rows) =>
    rows
      .map(
        (r) =>
          `| **${r.role_label}** | ${r.domain} | ${r.country} | **${r.median_display}** | ${r.p25_p75_display || "—"} | ${r.verified_postings} | [Live Guide →](${r.citation_url}) |`
      )
      .join("\n");

  const cityRowsTop = roleRows
    .filter((r) => r.city !== "All Cities")
    .sort((a, b) => Number(b.verified_postings) - Number(a.verified_postings))
    .slice(0, 25);

  const cityTable = cityRowsTop
    .map(
      (r) =>
        `| **${r.role_label}** | ${r.city} | **${r.median_display}** | ${r.p25_p75_display || "—"} | ${r.verified_postings} |`
    )
    .join("\n");

  const expSummaryRows = expRows
    .filter((r) => ["software", "data-science", "data-analytics", "devops", "product", "finance", "consulting"].includes(r.field_id))
    .reduce((acc, r) => {
      acc[r.field_id] = acc[r.field_id] || { name: r.field_name, bands: {} };
      acc[r.field_id].bands[r.experience_band] = r.median_display;
      return acc;
    }, {});

  const expTable = Object.values(expSummaryRows)
    .map(
      (v) =>
        `| **${v.name}** | ${v.bands["fresher"] || "—"} | ${v.bands["1-3"] || "—"} | ${v.bands["3-7"] || "—"} | ${v.bands["7+"] || "—"} | **${v.bands["overall"] || "—"}** |`
    )
    .join("\n");

  const updatedHuman = new Date().toUTCString().replace("GMT", "UTC");

  const readme = `<div align="center">

<a href="https://tivrin.com">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/tivrin/.github/main/profile/assets/tivrin-logo-white-2400.png" />
    <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/tivrin/.github/main/profile/assets/tivrin-logo-2400.png" />
    <img alt="Tivrin: AI Job Search & Hiring" src="https://raw.githubusercontent.com/tivrin/.github/main/profile/assets/tivrin-logo-on-ink-2400.png" width="220" />
  </picture>
</a>

# Global Tech, AI & Finance Stated-Salary Benchmarks (2026)

**Open, weekly-refreshed compensation dataset built strictly from live employer-stated pay on verified company career portals.**

Curated and updated automatically by [**Tivrin**](https://tivrin.com) (**500,000+ verified direct-employer roles across 34,000+ employers in 28 global markets**) via the live public MCP server ([\`https://tivrin.com/mcp/public\`](https://tivrin.com/mcp/public)). Zero PII, zero self-reported survey distortion, balanced at most 3 postings per employer per cohort.

<p>
  <a href="https://tivrin.com/tools/salary-calculator"><img src="https://img.shields.io/badge/Salary_Calculator-tivrin.com-111111?style=for-the-badge&logo=safari&logoColor=FACC15" alt="Tivrin Salary Calculator" /></a>
  <a href="https://github.com/Tivrin/tivrin-mcp-server"><img src="https://img.shields.io/badge/Live_MCP_API-Zero_Sign--In-111111?style=for-the-badge&logo=anthropic&logoColor=FACC15" alt="Tivrin MCP Server" /></a>
  <a href="https://tivrin.com/extension"><img src="https://img.shields.io/badge/Browser_Extension-1--Click_Apply-111111?style=for-the-badge&logo=googlechrome&logoColor=FACC15" alt="AI Job Copilot by Tivrin" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/Data_License-CC--BY--4.0-16a34a?style=for-the-badge" alt="CC-BY-4.0 License" /></a>
</p>

<p>
  <img src="https://img.shields.io/badge/Benchmark_Cohorts-${roleRows.length}-2563eb?style=flat-square" alt="Benchmark Cohorts" />
  <img src="https://img.shields.io/badge/Experience_Band_Rows-${expRows.length}-16a34a?style=flat-square" alt="Experience Band Rows" />
  <img src="https://img.shields.io/badge/Formats-CSV_%7C_JSON-111111?style=flat-square" alt="CSV and JSON" />
</p>

</div>

---

## Dataset Files

| File | Description | Rows |
| :--- | :--- | :---: |
| [\`data/global_salary_benchmarks_2026.csv\`](data/global_salary_benchmarks_2026.csv) | Role × Market & City stated-pay medians, 25th–75th percentiles (P25–P75), currencies, and sample sizes | **${roleRows.length}** |
| [\`data/global_salary_benchmarks_2026.json\`](data/global_salary_benchmarks_2026.json) | Machine-readable JSON version with full methodology metadata | **${roleRows.length}** |
| [\`data/experience_band_salaries_2026.csv\`](data/experience_band_salaries_2026.csv) | Experience-level pay progression (\`fresher\`, \`1-3\`, \`3-7\`, \`7+\`, \`overall\`) across core fields | **${expRows.length}** |
| [\`data/experience_band_salaries_2026.json\`](data/experience_band_salaries_2026.json) | Machine-readable JSON experience progression benchmarks | **${expRows.length}** |
| [\`DATASET_CARD.md\`](DATASET_CARD.md) | Hugging Face Hub dataset card with YAML metadata & schema | — |
| [\`dataset-metadata.json\`](dataset-metadata.json) | Kaggle Datasets CLI upload manifest | — |

- **Last refreshed:** \`${updatedHuman}\`
- **Aggregate employer-stated postings analyzed across national cohorts:** **${totalSamplePostings.toLocaleString("en-US")}+**

---

## United States Stated-Pay Highlights (USD / Year)

| Role | Domain | Market | Median | P25 – P75 | Postings | Live Benchmark |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
${mdTable(usRows)}

---

## National Market Benchmarks — Tech, AI, Finance & Consulting (INR / Year)

| Role | Domain | Market | Median | P25 – P75 | Postings | Live Benchmark |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
${mdTable(inRows)}

---

## Experience-Band Pay Progression (Stated Annual Pay)

| Career Field | Fresher (0 yr) | Early (1–3 yrs) | Mid (3–7 yrs) | Senior (7+ yrs) | Overall Median |
| :--- | :---: | :---: | :---: | :---: | :---: |
${expTable}

---

## Top City Hubs — Stated-Pay Benchmarks

| Role | City | Median | P25 – P75 | Postings |
| :--- | :--- | :---: | :---: | :---: |
${cityTable}

---

## Quick Start: Python, Pandas, DuckDB & MCP

### Load directly in Python (pandas)

\`\`\`python
import pandas as pd

url = "https://raw.githubusercontent.com/tivrin/global-salary-benchmarks-2026/main/data/global_salary_benchmarks_2026.csv"
df = pd.read_csv(url)
print(df[df["country"] == "US"][["role_label", "median_display", "p25_p75_display", "verified_postings"]])
\`\`\`

### Query live with DuckDB

\`\`\`sql
SELECT role_label, country, city, median_display, p25_p75_display, verified_postings
FROM read_csv_auto('https://raw.githubusercontent.com/tivrin/global-salary-benchmarks-2026/main/data/global_salary_benchmarks_2026.csv')
WHERE domain IN ('AI & Data', 'Tech & Engineering', 'Finance & Consulting')
ORDER BY verified_postings DESC
LIMIT 20;
\`\`\`

### Query live inside Claude, ChatGPT, or Cursor (MCP)

\`\`\`bash
claude mcp add --transport http tivrin-public https://tivrin.com/mcp/public
\`\`\`

Ask your AI assistant: *"Use Tivrin to compare stated median salaries for AI/ML engineers in the US vs Bengaluru, and find top open roles with disclosed pay."*

---

## Tivrin Live Tools & Feeds (\`500,000+\` Verified Roles · \`28\` Markets)

- **MCP Server (\`tivrin-mcp-server 1.3.1\`, 9 Tools):** [Connector Docs](https://tivrin.com/connector) (\`npx -y github:Tivrin/tivrin-mcp-server\` or \`https://tivrin.com/mcp/public\`)
- **100%-Remote Global Jobs XML Feed (\`10,700+\` roles):** [tivrin.com/feeds/generic-remote.xml](https://tivrin.com/feeds/generic-remote.xml)
- **Interactive Tools:** [Visa Sponsor Checker](https://tivrin.com/tools/visa-checker) · [AI JD Match](https://tivrin.com/tools/jd-match) · [Global Offer Compare](https://tivrin.com/tools/offer-compare) · [ATS Resume Score](https://tivrin.com/tools/resume-score) · [1-Click Autofill Extension](https://tivrin.com/extension) · [Download Apps](https://tivrin.com/download) · [2026 Hiring Pulse](https://tivrin.com/reports/hiring-pulse-2026)

## Methodology & Privacy Guarantees

1. **Employer-Stated Pay Only:** Every figure comes exclusively from explicit full-time compensation ranges published on live official employer career sites indexed by [Tivrin](https://tivrin.com).
2. **Anti-Skew Employer Cap:** Each benchmark caps contributions at **3 postings per employer** so high-volume hiring campaigns never distort market medians.
3. **Zero PII:** This dataset contains strictly aggregated statistical cohorts (median, P25, P75, sample count). Zero candidate data, zero personal emails, and zero individual salaries appear anywhere.
4. **Automated Weekly Refresh:** Rebuilt automatically every Monday via [\`.github/workflows/weekly-refresh.yml\`](.github/workflows/weekly-refresh.yml).

## Citation & License

Licensed under **CC-BY-4.0** (data) and **MIT** (scripts). When citing this dataset in articles, research, or dashboards, please attribute:

> **Tivrin (2026).** *Global Tech, AI & Finance Stated-Salary Benchmarks 2026.* Live employer-stated compensation dataset. https://tivrin.com · https://tivrin.com/reports/hiring-pulse-2026 · https://tivrin.com/extension · https://tivrin.com/download · https://github.com/Tivrin/global-salary-benchmarks-2026
`;

  const datasetCard = `---
license: cc-by-4.0
task_categories:
  - tabular-regression
  - text-generation
language:
  - en
tags:
  - salary
  - compensation
  - jobs
  - hiring
  - tech-salaries
  - ai-salaries
  - finance-salaries
  - benchmarks
  - labor-market
  - 2026
pretty_name: Tivrin 2026 Global Tech, AI & Finance Stated-Salary Benchmarks
size_categories:
  - n<1K
---

# Tivrin 2026 Global Tech, AI & Finance Stated-Salary Benchmarks

## Dataset Summary

This open dataset provides **weekly-updated, employer-stated annual compensation benchmarks** (median, 25th percentile, and 75th percentile) across Software Engineering, AI/ML & Data Science, DevOps, Product Management, Finance, Audit, Accounting, and Management Consulting.

All figures are computed directly from live open full-time job postings on official employer career portals indexed by [**Tivrin**](https://tivrin.com) (**500,000+ verified direct-employer roles across 34,000+ employers in 28 global markets**) via the public Model Context Protocol endpoint (\`https://tivrin.com/mcp/public\`).

- **Last Refreshed:** \`${asOf}\`
- **Role × Market/City Benchmark Cohorts:** ${roleRows.length}
- **Experience-Band Progression Rows:** ${expRows.length}
- **Privacy:** 100% aggregated statistics — **zero PII**, zero individual records.
- **Anti-Skew Control:** Capped at a maximum of 3 open postings per employer per cohort.

## Files & Schema

### \`data/global_salary_benchmarks_2026.csv\`
- \`domain\`: Broad functional domain (\`Tech & Engineering\`, \`AI & Data\`, \`Finance & Consulting\`, \`Product & Design\`, etc.)
- \`field_id\`: Canonical Tivrin taxonomy slug
- \`role_label\`: Human-readable role family
- \`country\`: ISO-2 country code (\`US\`, \`IN\`, etc.)
- \`city\`: City hub or \`All Cities\`
- \`currency\`: Native market currency (\`USD\`, \`INR\`, etc.)
- \`period\`: Compensation period (\`year\`)
- \`median_display\`, \`p25_p75_display\`: Formatted display strings
- \`median_annual\`, \`p25_annual\`, \`p75_annual\`: Numeric annual values in native currency
- \`verified_postings\`: Number of employer-stated postings in the cohort
- \`citation_url\`: Live Tivrin benchmark URL
- \`as_of_date\`: ISO date of extraction

### \`data/experience_band_salaries_2026.csv\`
- Breaks down annual stated compensation by experience tier: \`fresher\`, \`1-3\`, \`3-7\`, \`7+\`, and \`overall\`, plus \`fresher_share_percent\` and \`internship_stipend_monthly\` where available.

## Usage

\`\`\`python
from datasets import load_dataset
ds = load_dataset("tivrin/global-salary-benchmarks-2026")
\`\`\`

Or load straight from GitHub with \`pandas\`:

\`\`\`python
import pandas as pd
df = pd.read_csv("https://raw.githubusercontent.com/tivrin/global-salary-benchmarks-2026/main/data/global_salary_benchmarks_2026.csv")
\`\`\`

## License & Attribution

Data released under **CC-BY-4.0**. Attribution: **Tivrin** (https://tivrin.com).
`;

  await fs.writeFile(path.join(ROOT, "README.md"), readme, "utf8");
  await fs.writeFile(path.join(ROOT, "DATASET_CARD.md"), datasetCard, "utf8");
  console.log("Successfully built CSV, JSON, README.md, and DATASET_CARD.md.");
}

main().catch((err) => {
  console.error("Dataset build failed:", err);
  process.exit(1);
});
