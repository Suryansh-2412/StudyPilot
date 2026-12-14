# Optional subject skill: Bode Plots & Root Locus Technique

## Bode Plots
- Standardize into Bode form: `K * (1 + s/z) / (s^n * (1 + s/p))` so DC gain and corner frequencies are explicit.
- Initial magnitude slope = `-20 * n dB/decade` (for `n` poles at origin).
- Each simple pole adds `-20 dB/decade` after its corner frequency; each simple zero adds `+20 dB/decade`.
- Phase margin `PM = 180° + ∠G(jω_gc)H(jω_gc)` at `|GH(jω_gc)| = 1` (0 dB).
- Gain margin `GM = 1 / |G(jω_pc)H(jω_pc)|` at `∠GH(jω_pc) = -180°`.

## Root Locus
- Start on open-loop poles (`K=0`), end on open-loop zeros or infinity (`K→∞`).
- Real-axis segments exist to the left of an odd number of real poles + zeros.
- Centroid `σ_a = (Σ poles - Σ zeros) / (P - Z)`; asymptote angles `(2k + 1) * 180° / (P - Z)`.
- Solve one complete 8–10 mark problem unassisted before moving on.

> Load this skill only when the active syllabus includes the named Control Systems topic. It is an example of a subject-specific skill, not a default tutor instruction.
