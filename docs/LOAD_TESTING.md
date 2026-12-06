# Synthetic load test

The suite uses Locust and creates only synthetic data in a fresh SQLite database under the operating-system temp directory. It never connects to `tahirs_frame_db`. The application PostgreSQL role cannot create a disposable PostgreSQL database, so this local run is a Django/SQLite functional benchmark and does not measure production PostgreSQL locking, storage, network or hosting capacity.

## Run on Windows

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-loadtest.txt
.\scripts\run_isolated_loadtest.ps1
```

The script migrates a unique temporary database, adds a clearly synthetic product and image, starts a local test server on port 8020, and runs the 10/25/50/100/200 user levels progressively. The Locust journey browses the homepage, catalog, search and product detail, requests an image, registers a synthetic `example.invalid` customer, adds the synthetic item to cart and submits a COD order. It never emails customers or calls a payment provider. Each level writes CSV/HTML stats; the test server and temporary database/media are stopped and removed after the run. Benchmark-only CSV/HTML results are copied into a unique `loadtest/results-*` directory.

Do not point Locust at the public domain or the production database. Before testing an actual staging deployment, create a separate staging database/media volume, synthetic customer cohort and dedicated test host; set the run host explicitly and adapt the script only after verifying that isolation. Start with a smaller level and stop if resource use, error rate or database waits become unsafe.

CSV reports record request count, failures, mean, median, max and requests/second; the resource sampler records whole-machine CPU and available memory plus test-server CPU and working set once per second. Values from this local Windows/SQLite setup are not estimates of public production capacity.
