---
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
  - "2026"
pretty_name: Tivrin 2026 Global Tech, AI & Finance Stated-Salary Benchmarks
size_categories:
  - n<1K
---

# Tivrin 2026 Global Tech, AI & Finance Stated-Salary Benchmarks

## Dataset Summary

This open dataset provides **weekly-updated, employer-stated annual compensation benchmarks** (median, 25th percentile, and 75th percentile) across Software Engineering, AI/ML & Data Science, DevOps, Product Management, Finance, Audit, Accounting, and Management Consulting.

All figures are computed directly from live open full-time job postings on official employer career portals indexed by [**Tivrin**](https://tivrin.com) (**500,000+ verified direct-employer roles across 34,000+ employers in 28 global markets**) via the public Model Context Protocol endpoint (`https://tivrin.com/mcp/public`).

- **Last Refreshed:** `2026-12-07`
- **Role × Market/City Benchmark Cohorts:** 50
- **Experience-Band Progression Rows:** 27
- **Privacy:** 100% aggregated statistics — **zero PII**, zero individual records.
- **Anti-Skew Control:** Capped at a maximum of 3 open postings per employer per cohort.

## Files & Schema

### `data/global_salary_benchmarks_2026.csv`
- `domain`: Broad functional domain (`Tech & Engineering`, `AI & Data`, `Finance & Consulting`, `Product & Design`, etc.)
- `field_id`: Canonical Tivrin taxonomy slug
- `role_label`: Human-readable role family
- `country`: ISO-2 country code (`US`, `IN`, etc.)
- `city`: City hub or `All Cities`
- `currency`: Native market currency (`USD`, `INR`, etc.)
- `period`: Compensation period (`year`)
- `median_display`, `p25_p75_display`: Formatted display strings
- `median_annual`, `p25_annual`, `p75_annual`: Numeric annual values in native currency
- `verified_postings`: Number of employer-stated postings in the cohort
- `citation_url`: Live Tivrin benchmark URL
- `as_of_date`: ISO date of extraction

### `data/experience_band_salaries_2026.csv`
- Breaks down annual stated compensation by experience tier: `fresher`, `1-3`, `3-7`, `7+`, and `overall`, plus `fresher_share_percent` and `internship_stipend_monthly` where available.

## Usage

```python
from datasets import load_dataset
ds = load_dataset("tivrin/global-salary-benchmarks-2026")
```

Or load straight from GitHub with `pandas`:

```python
import pandas as pd
df = pd.read_csv("https://raw.githubusercontent.com/tivrin/global-salary-benchmarks-2026/main/data/global_salary_benchmarks_2026.csv")
```

## License & Attribution

Data released under **CC-BY-4.0**. Attribution: **Tivrin** (https://tivrin.com).
