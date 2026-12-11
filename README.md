# LSRE-MS

Internal real estate management system for our Dubai brokerage (secondary sales and off-plan sales).

- [`docs/SPEC.md`](docs/SPEC.md): functional spec: roles, modules, deal stages, compliance rules, phases, open questions.
- [`db/schema.sql`](db/schema.sql): PostgreSQL 16 schema.

Load the schema into an empty database:

```bash
psql -v ON_ERROR_STOP=1 -d <database> -f db/schema.sql
```

All regulated fees and thresholds (VAT, DLD fee, AML cash threshold, etc.) are rows in `fee_rules`,
not hard-coded. Verify them against current DLD / RERA / FTA guidance before go-live.
