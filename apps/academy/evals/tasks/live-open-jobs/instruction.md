The badge in the depot drive app updates only after a reload. Read the number of open jobs from the existing local work-order index and keep it current as jobs open or close. Switching depots should switch the count straight away. A job completed in the previous depot mustn’t change the new badge.

Fix the registered app in `editors/depot/editor.tsx`. Keep its **Open jobs** output, with the count as a number, including zero. The local `WorkOrderIndex` in `processors/work-order-index/` already maintains one `work_orders` table per drive. Each row has a `document_id` and a `closed` flag.

Keep the existing index and drive navigation. The badge should follow the selected drive and update while the app stays open.
