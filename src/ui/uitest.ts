/**
 * Test-only screen jumps for layout checks (?uitest): show screens that are normally deep in a
 * flow with sample data. Not reachable in normal play.
 */
import type { App } from '../app/app.ts';
import { TEAMS } from '../data/teams.ts';
import { resultsScreen } from './screens/results.ts';
import { contestResults } from './screens/allstar.ts';
import { menuScreen } from './screens/menu.ts';

export function installUiTest(app: App) {
  const back = () => app.show(menuScreen(app));
  (window as any).__testScreens = {
    results: () =>
      app.show(
        resultsScreen(app, {
          title: 'TEAM WIN',
          teams: [TEAMS[0], TEAMS[1]],
          scores: [104, 98],
          round: { id: 'c0a8f3e2-5b7d-4e1a-9c3f-2d6b8e4a1f07', stake: 200, odds: 2.85, paid: 570 },
          lines: ['On to the Semi-Final. Stake the next game from the bracket.'],
          actions: [
            { label: 'PLAY AGAIN', primary: true, onClick: back },
            { label: 'MAIN MENU', onClick: back },
          ],
        }),
      ),
    contestres: () =>
      app.show(
        contestResults(app, {
          r: {
            rows: TEAMS.slice(0, 4).map((t, i) => ({ id: i === 1 ? -1 : i, name: t.roster[0].name, team: t, r1: 30 - i * 2, final: i < 2 ? 28 - i : null })),
            place: 2,
            unit: 'PTS',
            higherBetter: true,
            tiebreak: false,
          },
          info: '3-POINT CONTEST',
          round: { id: 'c0a8f3e2-5b7d-4e1a-9c3f-2d6b8e4a1f07', stake: 200, odds: 4.75, paid: 0 },
        }),
      ),
  };
}
