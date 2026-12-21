import { MonitorUp, SlidersHorizontal } from 'lucide-react';
import { model as app } from '../state';

import { connect } from './actions';
export function ConnectButton() {
  const viaCodex = app.selectedMode === 'codex';
  const setup =
    viaCodex && app.status?.codex?.state !== 'ready'
      ? 'Настроить Codex'
      : app.selectedMode === 'live' && !app.status?.cloud
        ? 'Настроить API'
        : '';
  return (
    <button
      type="button"
      className="primary connect"
      data-testid="connect"
      onClick={connect}
      disabled={!app.launched || app.call.pending || !app.status?.ready}
    >
      {setup ? <SlidersHorizontal /> : <MonitorUp />}
      {setup || (app.windows ? 'Подключить Windows' : 'Подключить вкладку')}
    </button>
  );
}
