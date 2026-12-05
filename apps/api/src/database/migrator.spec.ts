import { knownMigrationNames, planDeployMigrations } from './migrator';

describe('planDeployMigrations', () => {
  const known = ['001_a', '002_b', '003_c'];

  it('applies what is pending on a new or older database', () => {
    expect(planDeployMigrations([], known)).toEqual({ action: 'migrate', pending: known });
    expect(planDeployMigrations(['001_a'], known)).toEqual({
      action: 'migrate',
      pending: ['002_b', '003_c'],
    });
  });

  it('has nothing to do when the database is level with the code', () => {
    expect(planDeployMigrations(known, known)).toEqual({ action: 'migrate', pending: [] });
  });

  it('skips on a rollback: the database has newer migrations the code does not know', () => {
    expect(planDeployMigrations([...known, '004_d'], known)).toEqual({
      action: 'skip-database-ahead',
      unknown: ['004_d'],
    });
  });

  it('refuses a diverged history instead of guessing', () => {
    const plan = planDeployMigrations(['001_a', '002_x'], known);
    expect(plan.action).toBe('refuse');
  });
});

describe('knownMigrationNames', () => {
  it('lists the registered migrations in order', () => {
    const names = knownMigrationNames();
    expect(names[0]).toBe('2026_11_08_001_initial_schema');
    expect([...names].sort()).toEqual(names);
  });
});
