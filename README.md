# LearnedLeague Results Schedule Fill (Chrome Extension)

## What it does

- On LearnedLeague player profile pages, this extension fetches the player’s current rundle standings to project outcomes for future matches.
- It fills any blank cells in the “LL* Results” table for Match Days 2 through 25 with the following projected stats:
  - **Result**: A projection based on a detailed statistical comparison. The cell displays each side's expected points (Q% × 6 × the other side's PCAA), opponent first, between the two players’ flags. The cell is shaded red on the left if the opponent is favored and green on the right if the player is favored.
  - A tooltip on this cell provides a full breakdown of the calculation:
      - Each side's Q% (question percentage, from the expanded standings, so forfeits don't distort it) and PCAA.
      - Expected correct answers per match (Q% × 6), and the tie tolerance in effect.
  - **W/L column**: The projected outcome (W/T/L) and the player’s win probability, with a red fill from the left for the chance of losing and a green fill from the right for the chance of winning. The gap between them is the chance of a tie.
  - **Record**: The player’s expected record after that match day: their last real record plus the predicted results.
  - **Rank**: The player’s expected rank after that match day, if every match in the rundle goes to its favorite. Simulated odds are in the tooltip.

- **Tie tolerance**: matches with expected scores within a configurable margin (default 0.5 points) count as ties for the projected outcome, record and rank.

## Scope and behavior

- **Only operates after Match Day 1:** Rows with MD number 2 through 25 are considered.
- **Only fills blank cells:** If a Result/Record/Rank cell already has content, the extension leaves it unchanged.
- **Works with `learnedleague.com` and `www.learnedleague.com` domains.**
- **Uses your logged-in session** (fetch with credentials) and does not send data elsewhere.

## Install

1. Open Chrome → Extensions → enable Developer Mode
2. Click “Load Unpacked” and select the folder with `manifest.json`.

## Notes

- Name normalization handles non-breaking spaces and minor spacing differences; if an opponent's name can’t be matched in the standings, the row remains unchanged.
- If LearnedLeague changes its site layout, the extension may need to be updated.


## Release notes

See [CHANGELOG.md](CHANGELOG.md).
