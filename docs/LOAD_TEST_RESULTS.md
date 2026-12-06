# Local synthetic load test results

**Run date:** 2026-11-27. **Target:** an isolated Django development server on `127.0.0.1:8020`, using a fresh SQLite database and synthetic product/customer/order data under `%TEMP%`. The live PostgreSQL database was not used. Locust exercised the homepage, shop listing, search, product detail, product image URLs, and login/registration pages. The 10/25/50-user runs lasted 20 seconds; the 100-user run lasted 75 seconds. Results describe this Windows development environment only.

## Read-only browse runs

| Virtual users | Requests | Failures | Throughput | Mean response | P95 response |
|---:|---:|---:|---:|---:|---:|
| 10 | 306 | 0 | 16.86 req/s | 249 ms | 580 ms |
| 25 | 369 | 0 | 17.98 req/s | 938 ms | 3,500 ms |
| 50 | 402 | 0 | 12.03 req/s | 2,389 ms | 11,000 ms |
| 100 | 1,514 | 0 | 18.02 req/s | 4,381 ms | 7,100 ms |

The runs are short and the virtual users include pauses, so throughput is not a maximum-capacity number. At 50 users, the request count was modest and P95 rose sharply. The 100-user result included a longer 75-second run. Do not extrapolate these local figures to public hosting.

## Local resource samples

During the repeated 10-to-100 browse sweep, the sampler collected 58 Windows performance-counter samples. System CPU averaged **91.3%** (77.6–100%), the isolated server process averaged **17.2% CPU** and **69.9 MB private working set** (37.8–97.4 MB), and available RAM averaged **1,013 MB** with a low of **853 MB**. System CPU was already heavily occupied by other local processes, so this is not a clean server benchmark. Database connection counts and PostgreSQL query timings were not measured because this run used disposable SQLite.

## Concurrent checkout check

A 10-user mixed synthetic journey created synthetic accounts and attempted concurrent checkout. **3 checkout submissions returned HTTP 500** with SQLite `OperationalError: database is locked` while inserting orders. The temporary SQLite database cannot model PostgreSQL row locks or concurrent writers. The checkout path and order data-integrity tests pass in the Django suite, but PostgreSQL concurrent-checkout load remains unverified: the configured application role cannot create a disposable database, and production credentials were not used to modify the live database.

## Skipped level and interpretation

The 200-user run was skipped by the safety guard because only **1,075 MB free RAM** was available at that point; the runner requires 2 GB free for 200 users. Detailed Locust CSV/HTML and resource samples are in `loadtest/results-20261127-032830-40597e/`. This test confirms the local development server slows materially under load. It provides no evidence for production customer capacity. Use a dedicated staging host and disposable PostgreSQL database for the next checkout/concurrency test.
