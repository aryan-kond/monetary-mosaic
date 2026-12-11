# Data API

Everything here needs a signed-in person (the `mm_session` cookie, see `api-auth.md`) and the
`X-Requested-With: monetary-mosaic` header on every request that changes something. A person only
ever sees and changes their own data. Something that exists but belongs to someone else is answered
exactly like something that does not exist: `404 not_found`.

Errors have the same shape as in `api-auth.md`. Money is in rupees, with at most two decimals. Dates
are plain `YYYY-MM-DD` text. Ids are UUIDs.

A transaction: `{ id, merchant, date, categoryId, amount, direction, needsReview, importId, isSample }`
with `direction` either `"out"` or `"in"`. Money in is always the `income` category.

An import record: `{ id, fileName, importedAt, imported, skippedDuplicates, excluded, isSample, undoneAt }`.

A rule: `{ key, merchant, categoryId }`. The key is the merchant in lower case.

| Method and path                       | What it does                                                            |
| ------------------------------------- | ----------------------------------------------------------------------- |
| `GET /api/data`                       | `{ transactions, imports, rules }`, transactions in the order imported. |
| `POST /api/imports`                   | Saves a confirmed import. `201 { import, transactions }`.               |
| `POST /api/imports/:id/undo`          | Removes that import's transactions, keeps its history. `{ import }`.    |
| `PATCH /api/transactions/:id`         | Edit. Sends `merchant, date, categoryId, amount`, optional `needsReview`. |
| `DELETE /api/transactions/:id`        | Hides it. `204`. It can be restored for 30 days, then it is removed.    |
| `POST /api/transactions/:id/restore`  | Brings back a hidden transaction. `{ transaction }`.                    |
| `PUT /api/rules`                      | Saves a rule from `{ merchant, categoryId }`. Replaces the same merchant. |
| `DELETE /api/rules?key=…`             | Removes a rule. `204`.                                                  |
| `POST /api/sample-data`               | Adds example transactions from `{ rows }`. `409 sample_exists` if there already are some. |
| `DELETE /api/sample-data`             | Removes the sample transactions and their history. `204`.               |

`POST /api/imports` takes `{ fileName, isSample?, skippedDuplicates?, excluded?, rows }`. Each row is
`{ merchant, date, categoryId, amount, direction, needsReview? }`. At most 5,000 rows, at least 1. If
any row is invalid nothing is saved, and `fields.rows` says which: `"Transaction 3: …"`.

Editing cannot turn spending into income or income into spending.

## Budgets and hidden items

| Method and path                  | What it does                                                                 |
| -------------------------------- | ---------------------------------------------------------------------------- |
| `GET /api/settings`              | `{ budgets, hidden }`. `budgets` is `null` until the person sets one.         |
| `PUT /api/budgets`               | Replaces the whole budget: `{ monthlyBudget, categoryLimits }`.               |
| `POST /api/hidden`               | Hides one item: `{ list, key }`. `204`. Hiding it twice is harmless.          |
| `DELETE /api/hidden?list=…`      | Restores everything hidden in that list. `204`.                               |

`categoryLimits` is an object such as `{ "housing": 21000, "dining": 4500.25 }`. A category that is left out
has no limit, so saving without it removes the limit. Income cannot have a limit. Amounts are rupees with at
most two decimals. `list` is `"recurring"` or `"unusual"`, and `hidden` is `{ recurring: string[], unusual: string[] }`.
Each list holds at most 2,000 items (`409 too_many_hidden`).
