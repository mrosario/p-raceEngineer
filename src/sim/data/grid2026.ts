import type { DriverDef, TeamDef } from '../types';

/**
 * 2026 grid. Team + driver pace = race-pace gap (s/lap) behind the quickest car, from a least-squares fit of
 * ~700 green-flag laps of the 2026 Australian GP (scripts/openf1/fit_pace.py), smoothed where data was thin
 * (DNS/early DNF cars). Tweak freely — everything downstream reads these numbers.
 */
export const TEAMS: TeamDef[] = [
  { id: 'mercedes', name: 'Mercedes', color: '#27F4D2', pace: 0.0, pitMean: 2.45, pitSd: 0.25, reliability: 0.9, powerUnit: 'Mercedes' },
  { id: 'ferrari', name: 'Ferrari', color: '#E8002D', pace: 0.15, pitMean: 2.35, pitSd: 0.25, reliability: 1.0, powerUnit: 'Ferrari' },
  { id: 'mclaren', name: 'McLaren', color: '#FF8000', pace: 0.25, pitMean: 2.3, pitSd: 0.2, reliability: 0.9, powerUnit: 'Mercedes' },
  { id: 'redbull', name: 'Red Bull', color: '#3671C6', pace: 0.45, pitMean: 2.3, pitSd: 0.25, reliability: 1.3, powerUnit: 'Red Bull Ford' },
  { id: 'haas', name: 'Haas', color: '#B6BABD', pace: 1.45, pitMean: 2.6, pitSd: 0.3, reliability: 1.0, powerUnit: 'Ferrari' },
  { id: 'rb', name: 'Racing Bulls', color: '#6692FF', pace: 1.6, pitMean: 2.5, pitSd: 0.3, reliability: 1.3, powerUnit: 'Red Bull Ford' },
  { id: 'alpine', name: 'Alpine', color: '#FF87BC', pace: 1.75, pitMean: 2.6, pitSd: 0.3, reliability: 0.9, powerUnit: 'Mercedes' },
  { id: 'audi', name: 'Audi', color: '#F50537', pace: 1.5, pitMean: 2.65, pitSd: 0.3, reliability: 1.5, powerUnit: 'Audi' },
  { id: 'williams', name: 'Williams', color: '#1868DB', pace: 2.15, pitMean: 2.5, pitSd: 0.3, reliability: 0.9, powerUnit: 'Mercedes' },
  { id: 'aston', name: 'Aston Martin', color: '#229971', pace: 3.4, pitMean: 2.6, pitSd: 0.3, reliability: 2.0, powerUnit: 'Honda' },
  { id: 'cadillac', name: 'Cadillac', color: '#E9D8A6', pace: 4.1, pitMean: 2.8, pitSd: 0.35, reliability: 1.6, powerUnit: 'Ferrari' },
];

export const DRIVERS: DriverDef[] = [
  { id: 'RUS', name: 'George Russell', number: 63, team: 'mercedes', pace: 0.05, consistency: 0.17, tyreMgmt: 0.97, craft: 1.05, err: 0.9 },
  { id: 'ANT', name: 'Kimi Antonelli', number: 12, team: 'mercedes', pace: 0.0, consistency: 0.24, tyreMgmt: 1.02, craft: 1.0, err: 1.3 },
  { id: 'LEC', name: 'Charles Leclerc', number: 16, team: 'ferrari', pace: 0.0, consistency: 0.18, tyreMgmt: 1.0, craft: 1.06, err: 1.0 },
  { id: 'HAM', name: 'Lewis Hamilton', number: 44, team: 'ferrari', pace: 0.0, consistency: 0.19, tyreMgmt: 0.95, craft: 1.08, err: 0.9 },
  { id: 'NOR', name: 'Lando Norris', number: 1, team: 'mclaren', pace: 0.05, consistency: 0.18, tyreMgmt: 0.98, craft: 1.03, err: 1.0 },
  { id: 'PIA', name: 'Oscar Piastri', number: 81, team: 'mclaren', pace: 0.0, consistency: 0.17, tyreMgmt: 0.97, craft: 1.03, err: 1.0 },
  { id: 'VER', name: 'Max Verstappen', number: 3, team: 'redbull', pace: 0.0, consistency: 0.15, tyreMgmt: 0.96, craft: 1.15, err: 0.8 },
  { id: 'HAD', name: 'Isack Hadjar', number: 6, team: 'redbull', pace: 0.3, consistency: 0.24, tyreMgmt: 1.02, craft: 1.0, err: 1.2 },
  { id: 'OCO', name: 'Esteban Ocon', number: 31, team: 'haas', pace: 0.3, consistency: 0.2, tyreMgmt: 0.97, craft: 1.02, err: 1.0 },
  { id: 'BEA', name: 'Oliver Bearman', number: 87, team: 'haas', pace: 0.0, consistency: 0.24, tyreMgmt: 1.02, craft: 1.02, err: 1.2 },
  { id: 'LAW', name: 'Liam Lawson', number: 30, team: 'rb', pace: 0.25, consistency: 0.23, tyreMgmt: 1.01, craft: 1.04, err: 1.2 },
  { id: 'LIN', name: 'Arvid Lindblad', number: 41, team: 'rb', pace: 0.0, consistency: 0.28, tyreMgmt: 1.04, craft: 0.98, err: 1.4 },
  { id: 'GAS', name: 'Pierre Gasly', number: 10, team: 'alpine', pace: 0.0, consistency: 0.2, tyreMgmt: 0.99, craft: 1.02, err: 1.0 },
  { id: 'COL', name: 'Franco Colapinto', number: 43, team: 'alpine', pace: 0.35, consistency: 0.27, tyreMgmt: 1.03, craft: 0.98, err: 1.4 },
  { id: 'HUL', name: 'Nico Hülkenberg', number: 27, team: 'audi', pace: 0.05, consistency: 0.19, tyreMgmt: 0.98, craft: 1.0, err: 0.9 },
  { id: 'BOR', name: 'Gabriel Bortoleto', number: 5, team: 'audi', pace: 0.0, consistency: 0.24, tyreMgmt: 1.01, craft: 1.0, err: 1.1 },
  { id: 'SAI', name: 'Carlos Sainz', number: 55, team: 'williams', pace: 0.0, consistency: 0.18, tyreMgmt: 0.97, craft: 1.04, err: 1.0 },
  { id: 'ALB', name: 'Alexander Albon', number: 23, team: 'williams', pace: 0.0, consistency: 0.19, tyreMgmt: 0.98, craft: 1.02, err: 1.0 },
  { id: 'ALO', name: 'Fernando Alonso', number: 14, team: 'aston', pace: 0.0, consistency: 0.17, tyreMgmt: 0.95, craft: 1.12, err: 0.8 },
  { id: 'STR', name: 'Lance Stroll', number: 18, team: 'aston', pace: 0.2, consistency: 0.25, tyreMgmt: 1.03, craft: 0.98, err: 1.3 },
  { id: 'PER', name: 'Sergio Pérez', number: 11, team: 'cadillac', pace: 0.3, consistency: 0.22, tyreMgmt: 0.95, craft: 1.02, err: 1.1 },
  { id: 'BOT', name: 'Valtteri Bottas', number: 77, team: 'cadillac', pace: 0.0, consistency: 0.2, tyreMgmt: 0.99, craft: 0.98, err: 1.0 },
];

export const teamById = (id: string) => TEAMS.find((t) => t.id === id)!;
export const driverById = (id: string) => DRIVERS.find((d) => d.id === id)!;
