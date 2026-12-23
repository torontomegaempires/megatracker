import { describe, expect, it } from 'vitest';
import type { RuleSet } from '../data';
import { RULES, rulesFor } from '../data';
import { calamityEffect, effectAdvances, resolveOrder } from './calamities';
import type { GameState } from './game';
import { loadCalamities, newGame, reducer } from './game';
import { calamityDescription } from './selectors';

const calamity = (s: GameState, name: string) => rulesFor(s.block).calamities.find((c) => c.name === name)!;
const values = (s: GameState, name: string) => Object.fromEntries(calamityEffect(s, calamity(s, name)).values.map((v) => [v.label, [v.text, v.tone]]));

describe('calamity effects', () => {
  it('only names Advances the generated data says change that calamity', () => {
    for (const rules of ['we', 'fe'] as RuleSet[]) {
      const known = new Set(RULES[rules].calamities.flatMap((c) => c.advances.map((i) => `${c.name}|${i.advance}`)));
      for (const { calamity, advance } of effectAdvances(rules)) expect(known.has(`${calamity}|${advance}`), `${rules} ${calamity} ${advance}`).toBe(true);
    }
  });

  it('shows the printed numbers when no owned Advance changes them', () => {
    const g = newGame('west', 5);
    expect(values(g, 'Famine')).toEqual({ Damage: ['10', 'normal'], 'Damage as a secondary victim': ['5', 'normal'] });
    expect(values(g, 'Slave Revolt')).toEqual({ 'Increase to your city support rate': ['+2', 'normal'] });
  });

  it('adds up owned Advances and marks the result better or worse', () => {
    const g = newGame('west', 5);
    expect(values({ ...g, owned: ['Agriculture'] }, 'Famine').Damage).toEqual(['15', 'worse']);
    expect(values({ ...g, owned: ['Pottery', 'Calendar'] }, 'Famine')).toEqual({ Damage: ['0', 'better'], 'Damage as a secondary victim': ['0', 'better'] });
    expect(values({ ...g, owned: ['Agriculture', 'Pottery'] }, 'Famine').Damage).toEqual(['10', 'normal']);
    // Keeping more is better.
    expect(values({ ...g, owned: ['Democracy'] }, 'Civil War')['Unit points you keep']).toEqual(['45', 'better']);
    expect(values({ ...g, owned: ['Trade Empire'] }, 'Cyclone')).toEqual({
      'Cities reduced': ['4', 'worse'],
      'Cities reduced as another player at that sea': ['3', 'worse'],
    });
    expect(values({ ...g, owned: ['Naval Warfare'] }, 'Civil Disorder')['Cities not reduced']).toEqual(['2', 'worse']);
  });

  it('uses the city count where the calamity depends on it', () => {
    const g = { ...newGame('fareast', 6), owned: ['Theater'] };
    expect(values(g, 'Splintered Empire')['Unit points annexed']).toEqual(['2 × cities − 5', 'better']);
    const withCities = { ...g, board: { ...g.board, cities: 7 } };
    expect(values(withCities, 'Splintered Empire')['Unit points annexed']).toEqual(['9', 'better']);
    expect(values(withCities, 'Rebellion')['Cities reduced']).toEqual(['1', 'better']);
  });

  it('lists owned Advances whose effect is not a number as notes', () => {
    const g = { ...newGame('west', 5), owned: ['Engineering', 'Enlightenment'] };
    expect(calamityEffect(g, calamity(g, 'Volcanic Eruption')).notes).toEqual([
      { advance: 'Engineering', text: 'Earthquake reduces your city instead of destroying it', tone: 'better' },
    ]);
    expect(calamityEffect(g, calamity(g, 'Regression')).notes.map((n) => n.advance)).toEqual(['Enlightenment']);
    expect(calamityEffect(g, calamity(g, 'Flood')).notes).toEqual([]);
  });
});

describe('calamity texts', () => {
  it('gives Pirate Invasion two secondary victims with 5 or more players, and one with 3-4', () => {
    const text = (players: number) => calamityDescription(newGame('fareast', players), calamity(newGame('fareast', players), 'Pirate Invasion'));
    expect(text(6)).toContain('two secondary victims');
    expect(text(5)).toContain('two secondary victims');
    expect(text(4)).toContain('one secondary victim');
  });
});

describe('resolving calamities', () => {
  it('orders minors by stack, then majors by stack with non-tradeable first', () => {
    const g = newGame('west', 5);
    const order = resolveOrder(g, ['Corruption', 'Iconoclasm', 'Famine', 'City Riots', 'Tempest', 'Slave Revolt']);
    expect(order.map((c) => c.name)).toEqual(['Tempest', 'City Riots', 'Famine', 'Slave Revolt', 'Corruption', 'Iconoclasm']);
  });

  it('picks and clears drawn calamities', () => {
    let g = newGame('west', 5);
    g = reducer(g, { type: 'toggleCalamity', name: 'Famine' });
    g = reducer(g, { type: 'toggleCalamity', name: 'Not a calamity' });
    g = reducer(g, { type: 'toggleCalamity', name: 'Tempest' });
    expect(g.calamities).toEqual(['Famine', 'Tempest']);
    g = reducer(g, { type: 'toggleCalamity', name: 'Famine' });
    expect(g.calamities).toEqual(['Tempest']);
    expect(reducer(g, { type: 'clearCalamities' }).calamities).toEqual([]);
  });

  it('keeps only known calamities from a saved game', () => {
    expect(loadCalamities(['Famine', 'Monsoon', 'Famine', 3], 'west')).toEqual(['Famine']);
    expect(loadCalamities(undefined, 'west')).toEqual([]);
  });
});
