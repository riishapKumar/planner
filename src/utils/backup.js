import { format } from 'date-fns';

export function downloadBackup(state, schemaVersion) {
  const payload = JSON.stringify({ version: schemaVersion, state }, null, 2);
  downloadRawBackup(payload, 'planner-backup');
}

// Keep the original bytes when the schema/JSON cannot be read. Serializing it
// as a JSON string would make the user's last raw copy harder to recover.
export function downloadRawBackup(payload, prefix = 'planner-raw-backup') {
  const blob = new Blob([payload], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${prefix}-${format(new Date(), 'yyyy-MM-dd')}.json`;
  a.click();
  URL.revokeObjectURL(url);
}
