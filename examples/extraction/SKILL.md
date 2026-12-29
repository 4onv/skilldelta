---
name: extraction
description: Implement and test ideal equilibrium extraction calculations on a solute-free carrier basis.
---

Keep a ledger for carrier, solvent and solute. In a sequence of independent washes, include solute brought in by each solvent charge. Check the sum of all entering solute against the final raffinate plus every extract. Loaded solvent can add solute to the raffinate.

For countercurrent stages with a fixed extraction factor, start with no contacts. Accumulate the geometric sum one term at a time. Avoid subtracting nearly equal powers near unity. Compare with the tolerance at every step and stop on the first passing count. Test a target that cannot be attained within the cap.

Validate inputs before early returns. Reject holes in arrays and preserve the original data.
