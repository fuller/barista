# Data provenance

The bundled menu directory records public Starbucks website JSON. Its 313 product/form identities preserve source IDs, names, available source sizes, category paths and acquisition metadata. Recorded detail fixtures support normalizer regression tests. Acquisition metadata and source references live alongside the snapshots and fixtures. Caramel Macchiato defaults are captured separately for hot and iced forms, preserving each size’s milk, espresso, vanilla syrup, caramel drizzle and preparation settings. A Grande includes two shots, three vanilla pumps and regular drizzle; hot and iced Venti differ in shot and syrup counts.

```sh
# Reset the active directory from recorded fixtures (overwrites the snapshot)
node scripts/sync-menu-directory.mjs
# Fetch public source data and replace the active directory
node scripts/sync-menu-directory.mjs --live
```

Both commands replace the active directory after validation. The first resets it to the recorded fixture data, discarding any previously refreshed directory. `--live` reads the public source instead. Replacement is atomic; failed validation retains last-good data. Restart the server afterward. The separate catalog synchronizer maintains internal recipe compatibility snapshots.

A recorded listing does not verify current availability, store inventory, local pricing, ingredient suitability or fulfillment support. Generic customizations remain literal requests. Photographs represent base products and may be loaded remotely from the source asset host.

Starbucks names, descriptions, photographs and other upstream materials are not covered by this project's code license. Public availability does not establish redistribution permission. Review upstream rights before redistributing or hosting those materials; replace them with content you have permission to use where necessary. See [third-party notices](../THIRD_PARTY_NOTICES.md).

## Stored drink recipes

`src/catalog/data/menu-recipes.json` stores source defaults for all 188 prepared drinks and 664 sizes in the bundled directory. The 19 packaged drinks are recorded as noncustomizable. Each product records its source URL, acquisition time and content hash. Size records preserve the actual included quantities, portion codes and source ingredient names. Published serving volumes and full container volumes are distinct: a Coffee Traveler holds 96 fl oz while its nutrition panel describes one 8 fl oz serving. A valid empty modifier list means no included modifiers, as with black coffee; missing data remains distinct. One recipe follows the explicit base-drink and add/remove instructions published in its description and retains that derivation as evidence.

The application imports this versioned snapshot locally. Opening the app or editing an order does not fetch recipe defaults from Starbucks. Browser asset caching reuses the saved data between visits; a new deployment changes the asset fingerprint when recipes change. Live price checks remain separate.

Refresh explicitly from saved public product captures, then commit the validated snapshot:

```sh
npm run recipes:sync -- /path/to/captures
npm test
npm run check
npm run build
```

Each capture is a JSON object with `url`, numeric `status`, `fetchedAt`, and `data` containing the public product response. `REQUIRE_RECIPE_CAPTURES=1` requires a response for every beverage identity. The importer writes atomically and records unavailable responses without inventing quantities. Normal builds and deployments use the checked-in snapshot and need no captures or network refresh.
