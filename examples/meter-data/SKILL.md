---
name: meter-data
description: Apply when implementing exact unit conversions or integrating measurements over time with gaps.
---

Treat decimal text as digits plus a scale. Validate the whole token before conversion. Normalize units to integers at the finest required scale. Use integer arithmetic for products and sums, and convert to display strings only at the boundary.

For ordered samples, draw one interval with distinct values on the two ends and identify which reading applies. Keep missing, zero and negative readings distinct. Account for every second exactly once. Check intervals just below, at and above the maximum gap. Validate the final sample even when it contributes no energy.

Before returning, test cancellation across different units and compare total elapsed time with covered plus skipped durations.
