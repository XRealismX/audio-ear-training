export const ONBOARDING_WIZARD_STEPS = [
  'device-select',
  'autoeq-match',
  'spl-calibration',
  'complete',
] as const;

export type OnboardingWizardStep = (typeof ONBOARDING_WIZARD_STEPS)[number];
export type CalibrationStep = 'idle' | 'rew-import' | OnboardingWizardStep;

export function isOnboardingWizardStep(step: CalibrationStep): step is OnboardingWizardStep {
  return ONBOARDING_WIZARD_STEPS.includes(step as OnboardingWizardStep);
}

export function isOnboardingInProgress(step: CalibrationStep): boolean {
  return step !== 'idle' && step !== 'complete';
}
