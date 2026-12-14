# Decisions for Orbit Original

Choices made while building the `original` branch. Each has a one-line reason. Where a rule was ambiguous, the safer reading was taken.

| # | Decision | Reason |
|---|---|---|
| 1 | Started from Janupa's deposit-model contract (`~/orbit/contracts/cardano`), rewritten for the new rules; the teammate's contract moved to `contracts/cardano-v0` | Requested; the deposit model already matches rules 2 and 4a. |
| 2 | The remaining pool at close goes back to the organiser | The organiser seeded it and takes the risk; the 1% fees are a small reward for that. Splitting it among members is a roadmap option. |
