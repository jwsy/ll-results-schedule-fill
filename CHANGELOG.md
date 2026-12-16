# Changelog

## 1.0.1 - 2026-12-16

### Added
- **Season projection.** A "Project final record & standing" button on player profiles fetches the schedules for everyone in the rundle and simulates the remaining matches (4,000 runs) to show the player's projected W-L-T, likely finishing position, and a projected table for the whole rundle.
- **Projected outcome and win %** for upcoming matches in the W/L column, with a red fill from the left for the chance of losing and a green fill from the right for the chance of winning. Hover for tie and loss odds.
- **Flags** beside each expected score, showing which score belongs to which player.
- **Expected record and rank by match day.** Upcoming matches show the player's last real record plus the predicted results, and their rank if every match in the rundle goes to its favorite, on a dot-matrix background. Hover the rank for simulated odds. Schedules load automatically and are cached until the standings change.
- **Faster tooltips** on projected cells, appearing after 150ms.

### Reliability
- Schedules are fetched one at a time and retried with backoff, since LearnedLeague returns 403 to bursts of profile requests.
- If a schedule still can't be loaded, the projection names the affected players, as it may be missing matches.
