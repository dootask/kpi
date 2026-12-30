# Quick Start: CSV Item Import, Two-Level BOM & Parallel Sign-Off

## 1. Import Master Items & Units
1. Open the **Items & UOMs** tab and click **Import CSV**.
2. Upload or paste UTF-8 BOM CSV (`source_key,item_code,name,spec,item_type,base_uom_code,unit_cost_cents,factory_id`).
3. Click **Validate Preview** to inspect unknown units, missing fields, and duplicate `source_key` rows. Download the Error CSV if any rows fail.
4. Click **Commit Valid Rows** to save valid items while skipping duplicates cleanly.

## 2. Build a Two-Level BOM
1. Click **New BOM**, choose the product item, factory (e.g. Shenzhen Plant 1 `FAC-SZ-01`), and BOM type (`EBOM` or `MBOM`) to create a draft revision.
2. Open the BOM detail drawer and click **Add Line** to specify component items, exact fractional quantities (`24`, `1/3`, `0.25`), scrap rate, reference designators, alternative groups, and mutex options.
3. Multi-level structures can be built either by referencing a subassembly with its own effective BOM (e.g. `SA-ARM-01`) or by linking child lines under a phantom parent line.

## 3. Validation & Parallel Sign-Off
1. Run **Validate** to detect cycles, orphan nodes, unconvertible units, missing primary alternatives, mutex option conflicts, and overlapping effectivity windows.
2. Click **Submit Review** to launch parallel Quality, Manufacturing, and Cost sign-offs.
3. Once all three roles approve (`approved`), an authorized reviewer confirms the effectivity dates in the UI and activates the revision, freezing an immutable read-only snapshot.
