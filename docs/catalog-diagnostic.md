# Read-only catalog diagnostic

Run the production catalog check from the project root with `MONGO_URI` set to the intended MongoDB replica set:

```powershell
$env:MONGO_URI = "mongodb+srv://<read-only-user>@<cluster>/<database>"
npm run diagnose:catalog
```

The diagnostic uses `secondaryPreferred`, disables Mongoose index creation, reads categories and product catalog fields, and prints a JSON report to standard output. It does not create, update, or delete catalog records. Use a database account with read-only permissions.

The report includes the product and category totals, the number of products with findings, and each affected product's ID, legacy ID, name, SKU, raw and normalized product type, mapped category type, and issue list. Findings include missing, null, empty, unsupported or noncanonical product types; unresolved categories; product type/category conflicts; inferred product types; and inactive categories.

Exit code `0` means the diagnostic completed, even if it found records to review. Exit code `1` means the database check failed. Exit code `2` means `MONGO_URI` was not supplied or was not a MongoDB URI. The diagnostic never repairs findings; review its output before deciding whether any record should be changed.
