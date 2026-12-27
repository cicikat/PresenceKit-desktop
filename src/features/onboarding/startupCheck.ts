import { getTokenStatus, verifySavedToken } from '../../shared/api/connectionSettings';
import { startupProbe } from '../../shared/api/authRecovery';
import { checkTokenStatus, resolveStartupTokenGate, type StartupTokenGateResult } from './tokenCheck';

export let startupCheck: Promise<StartupTokenGateResult> | undefined;
export let startupResult: StartupTokenGateResult | undefined;

/** Check local configuration and probe saved token once before mounting chat. */
export function prepareOnboarding(): void {
  if (startupCheck) return;
  startupCheck = resolveStartupTokenGate(
    () => checkTokenStatus(getTokenStatus),
    () => startupProbe(verifySavedToken),
  ).then(result => {
    startupResult = result;
    return result;
  });
  // The mounted gate presents timeout/failure and its existing retry action.
  void startupCheck.catch(() => {});
}
