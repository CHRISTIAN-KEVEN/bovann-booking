import { render, screen } from '@testing-library/react';
import { DemoBanner } from './DemoBanner';
import { describe, expect, it } from 'vitest';

describe('DemoBanner', () => {
  it('says the site is a demo when payments are simulated, in the page language', () => {
    const { rerender } = render(<DemoBanner locale="fr" simulation />);
    expect(screen.getByRole('note')).toHaveTextContent(/Site de démonstration.*aucun argent/);
    rerender(<DemoBanner locale="en" simulation />);
    expect(screen.getByRole('note')).toHaveTextContent(
      'Demo site: payments are simulated, no money is taken.',
    );
  });

  it('is absent from a build with real payments', () => {
    render(<DemoBanner locale="fr" simulation={false} />);
    expect(screen.queryByRole('note')).toBeNull();
  });
});
