import { model as app, go } from '../state';
import type { Mode } from '../types';
export function selectMode(mode: Mode) {
  app.selectedMode = mode;
  if (mode !== 'check') app.setPrefs({ provider: mode });
  else app.notify(false);
}
export function connect() {
  if (app.dirty || !app.profile.id) {
    go('persona');
    app.toast('Сначала сохраните профиль', true);
    return;
  }
  if (
    (app.selectedMode === 'live' && !app.status?.cloud) ||
    (app.selectedMode === 'codex' && app.status?.codex?.state !== 'ready')
  ) {
    go('settings');
    return;
  }
  app.connectDialog = true;
  app.call.resetConsent();
  app.call.transcribe = false;
  app.notify(false);
}
