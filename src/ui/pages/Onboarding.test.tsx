import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioProvider } from '../app/providers/AudioProvider';
import { CalibrationProvider } from '../app/providers/CalibrationProvider';
import { Onboarding } from './Onboarding';

type TestUser = ReturnType<typeof userEvent.setup>;

async function renderOnboarding() {
  await act(async () => {
    render(
      <MemoryRouter
        initialEntries={['/onboarding']}
        future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
      >
        <AudioProvider>
          <CalibrationProvider>
            <Routes>
              <Route path="/onboarding" element={<Onboarding />} />
              <Route path="/diagnostic" element={<h1>Diagnostic Assessment</h1>} />
            </Routes>
          </CalibrationProvider>
        </AudioProvider>
      </MemoryRouter>
    );
    await Promise.resolve();
  });
}

async function click(user: TestUser, element: Element) {
  await act(async () => {
    await user.click(element);
  });
}

async function type(user: TestUser, element: Element, text: string) {
  await act(async () => {
    await user.type(element, text);
  });
}

async function clear(user: TestUser, element: Element) {
  await act(async () => {
    await user.clear(element);
  });
}

async function selectOptions(user: TestUser, element: Element, values: string) {
  await act(async () => {
    await user.selectOptions(element, values);
  });
}

describe('Onboarding', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.spyOn(navigator.mediaDevices, 'enumerateDevices').mockResolvedValue([
      { deviceId: 'default', kind: 'audiooutput', label: 'Default Device', groupId: '' },
      { deviceId: 'headphones', kind: 'audiooutput', label: 'Headphones', groupId: '' },
    ] as MediaDeviceInfo[]);
  });

  it('requires a device selection and moves focus to the AutoEQ step on continue', async () => {
    const user = userEvent.setup();
    await renderOnboarding();

    const device = await screen.findByRole('radio', { name: /Headphones/ });
    const continueButton = screen.getByRole('button', { name: 'Continue' });
    expect(continueButton).toBeDisabled();

    await click(user, device);
    expect(continueButton).toBeEnabled();
    await click(user, continueButton);

    const heading = await screen.findByRole('heading', { name: 'Headphone Calibration' });
    expect(heading).toHaveFocus();
    expect(screen.getByRole('progressbar', { name: 'Onboarding progress' })).toHaveAttribute(
      'aria-valuenow',
      '2'
    );
  });

  it('allows skipping AutoEQ and going back without losing the device selection', async () => {
    const user = userEvent.setup();
    await renderOnboarding();

    const device = await screen.findByRole('radio', { name: /Headphones/ });
    await click(user, device);
    await click(user, screen.getByRole('button', { name: 'Continue' }));

    expect(await screen.findByRole('heading', { name: 'Headphone Calibration' })).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Apply & Continue' })).toBeDisabled();
    await click(user, screen.getByRole('button', { name: 'Skip' }));
    expect(await screen.findByRole('heading', { name: 'SPL Calibration' })).toHaveFocus();

    await click(user, screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByRole('heading', { name: 'Headphone Calibration' })).toHaveFocus();
    await click(user, screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByRole('heading', { name: 'Select Your Audio Output' })).toHaveFocus();
    expect(screen.getByRole('radio', { name: /Headphones/ })).toBeChecked();
  });

  it('keeps focus on the manual model selector after choosing a headphone', async () => {
    const user = userEvent.setup();
    await renderOnboarding();

    await click(user, await screen.findByRole('radio', { name: /Headphones/ }));
    await click(user, screen.getByRole('button', { name: 'Continue' }));
    await click(user, screen.getByRole('button', { name: 'Manually Select Headphone Model' }));

    const modelSelect = screen.getByLabelText('Headphone model');
    expect(modelSelect).toHaveFocus();
    await selectOptions(user, modelSelect, 'Sennheiser HD 600');

    expect(modelSelect).toHaveFocus();
    expect(screen.getByText('Match Found: Sennheiser HD 600')).toBeVisible();
  });

  it('shows the fuzzy-match confidence instead of the model confidence', async () => {
    vi.spyOn(navigator.mediaDevices, 'enumerateDevices').mockResolvedValue([
      { deviceId: 'sony-output', kind: 'audiooutput', label: 'Sony', groupId: '' },
    ] as MediaDeviceInfo[]);
    const user = userEvent.setup();
    await renderOnboarding();

    await click(user, await screen.findByRole('radio', { name: /Sony/ }));
    await click(user, screen.getByRole('button', { name: 'Continue' }));

    expect(await screen.findByText('Match Found: Sony MDR-7506')).toBeVisible();
    expect(screen.getByText(/Confidence: 57%/)).toBeVisible();
  });

  it('validates SPL, completes setup, and starts the diagnostic assessment', async () => {
    vi.spyOn(navigator.mediaDevices, 'enumerateDevices').mockResolvedValue([
      {
        deviceId: 'sony-headphones',
        kind: 'audiooutput',
        label: 'Sony MDR-7506',
        groupId: '',
      },
    ] as MediaDeviceInfo[]);
    const user = userEvent.setup();
    await renderOnboarding();

    await click(user, await screen.findByRole('radio', { name: /Sony MDR-7506/ }));
    await click(user, screen.getByRole('button', { name: 'Continue' }));

    expect(await screen.findByText('Match Found: Sony MDR-7506')).toBeVisible();
    expect(screen.getByText(/Confidence: 85%/)).toBeVisible();
    await click(user, screen.getByRole('button', { name: 'Apply & Continue' }));

    const splInput = await screen.findByRole('spinbutton', { name: 'Measured SPL (dB SPL)' });
    await type(user, splInput, '39');
    await click(user, screen.getByRole('button', { name: 'Complete Setup' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'SPL value out of range (40-120 dB)'
    );

    await clear(user, splInput);
    await type(user, splInput, '81.5');
    await click(user, screen.getByRole('button', { name: 'Complete Setup' }));

    expect(await screen.findByRole('heading', { name: "You're Ready!" })).toHaveFocus();
    await click(user, screen.getByRole('button', { name: 'Start Diagnostic Assessment' }));
    expect(await screen.findByRole('heading', { name: 'Diagnostic Assessment' })).toBeVisible();
  });
});
