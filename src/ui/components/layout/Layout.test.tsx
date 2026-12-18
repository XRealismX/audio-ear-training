import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Layout } from './Layout';

let desktopChangeListener: ((event: MediaQueryListEvent) => void) | undefined;

describe('Layout responsive navigation', () => {
  beforeEach(() => {
    desktopChangeListener = undefined;
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: vi.fn(() => ({
        matches: false,
        media: '(min-width: 1024px)',
        onchange: null,
        addEventListener: vi.fn((type: string, listener: (event: MediaQueryListEvent) => void) => {
          if (type === 'change') desktopChangeListener = listener;
        }),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  });

  it('closes the mobile sidebar and restores the main landmark at desktop width', async () => {
    const user = userEvent.setup();
    let container: HTMLElement | undefined;
    await act(async () => {
      const rendered = render(
        <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <Layout>
            <h1>Dashboard</h1>
          </Layout>
        </MemoryRouter>
      );
      container = rendered.container;
      await Promise.resolve();
    });

    await act(async () => {
      await user.click(screen.getByRole('button', { name: 'Open navigation' }));
    });
    const main = container?.querySelector('main');
    expect(main).toHaveAttribute('aria-hidden', 'true');

    await act(async () => {
      desktopChangeListener?.({ matches: true } as MediaQueryListEvent);
      await Promise.resolve();
    });

    expect(main).not.toHaveAttribute('aria-hidden');
  });
});
