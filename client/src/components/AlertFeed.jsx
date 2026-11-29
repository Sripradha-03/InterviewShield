export const monitoringLabels = {
  tab_hidden: 'Browser tab became hidden', window_blur: 'Browser window lost focus', fullscreen_exit: 'Fullscreen was exited',
  copy_attempt: 'Copy shortcut detected', paste_attempt: 'Paste shortcut detected', print_attempt: 'Print shortcut detected',
  large_paste: 'Large paste event', face_absent: 'Face absent', multiple_faces: 'Multiple faces detected',
  possible_background_speech: 'Possible background speech', multiple_speakers: 'Possible multiple speakers', camera_unavailable: 'Camera unavailable'
};
function parseDetails(details) { if (!details) return {}; if (typeof details === 'object') return details; try { return JSON.parse(details); } catch { return { message: String(details) }; } }
export function eventDescription(event) { const details = parseDetails(event.details); if (details.message) return details.message; if (event.eventType === 'multiple_faces' && details.faceCount) return `${details.faceCount} faces were observed in the camera frame.`; if (event.eventType === 'face_absent' && details.durationMs) return `No face detected for ${Math.round(details.durationMs / 1000)} seconds.`; if (event.eventType === 'camera_unavailable') return `Camera monitoring unavailable (${details.cameraStatus || 'unknown'}); this does not count as face absence.`; return 'Monitoring event recorded.'; }
export function eventDetails(event) { return parseDetails(event.details); }
export default function AlertFeed({ events = [] }) {
  if (!events.length) return <p className="muted">No monitoring events recorded yet.</p>;
  return <div className="event-list">{events.map((event, index) => <article className={`event ${event.severity || 'low'}`} key={event.id || `${event.eventType}-${index}`}>
    <div><strong>{monitoringLabels[event.eventType] || event.eventType}</strong><small>{new Date(event.occurredAt || Date.now()).toLocaleString()}</small></div>
    <span className={`severity ${event.severity || 'low'}`}>{event.severity || 'low'}</span>
    <p>{eventDescription(event)}</p>
    {event.details && <details><summary>Technical details</summary><pre>{JSON.stringify(eventDetails(event), null, 2)}</pre></details>}
  </article>)}</div>;
}
