import { PlugZap, RefreshCw } from 'lucide-react';

import { useDashboard } from '../lib/dashboard-context';
import { pluralize } from '../lib/format';
import { navigate } from '../lib/hooks';
import { Banner, Button } from './ui';

/** Hinweise, die Handlung erfordern: Meta-Problem oder fehlgeschlagene Abrufe. */
export function Alerts() {
  const { overview, metaStatus, refetchFailed, retryingFailed } = useDashboard();
  const problem = metaStatus?.checks.find((check) => check.state === 'error');
  const failed = overview?.totals.failed ?? 0;
  if (!problem && failed === 0) return null;

  return (
    <div className="space-y-3">
      {problem && (
        <Banner
          tone="error"
          title={`Meta-Anbindung: ${problem.title}`}
          action={
            <Button size="sm" icon={<PlugZap />} onClick={() => navigate('/verbindung')}>
              Prüfen
            </Button>
          }
        >
          {problem.message}
        </Banner>
      )}
      {failed > 0 && (
        <Banner
          tone="warning"
          title={`${pluralize(failed, 'Lead konnte', 'Leads konnten')} nicht vollständig abgerufen werden`}
          action={
            <Button size="sm" icon={<RefreshCw />} loading={retryingFailed} onClick={refetchFailed}>
              Erneut abrufen
            </Button>
          }
        >
          Sie sind gespeichert, aber noch ohne Kontaktdaten. Den Grund zeigt die Detailansicht.
        </Banner>
      )}
    </div>
  );
}
