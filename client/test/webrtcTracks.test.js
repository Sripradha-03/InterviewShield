import test from 'node:test';
import assert from 'node:assert/strict';
import { synchronizeLocalTracks } from '../src/utils/webrtcTracks.js';

function track(id, kind, readyState = 'live') { return { id, kind, readyState }; }

test('sender synchronization adds both media kinds and removes only missing local media', async () => {
  const senders = [];
  const removed = [];
  const pc = {
    getSenders: () => senders,
    getTransceivers: () => [],
    addTrack: (mediaTrack, stream) => senders.push({ track: mediaTrack, stream, replaceTrack: async value => { this.track = value; } }),
    removeTrack: sender => { removed.push(sender.track.kind); sender.track = null; },
  };
  await synchronizeLocalTracks(pc, { getTracks: () => [track('v1', 'video'), track('a1', 'audio')] });
  assert.deepEqual(senders.map(sender => sender.track.kind), ['video', 'audio']);
  await synchronizeLocalTracks(pc, { getTracks: () => [track('a1', 'audio')] });
  assert.deepEqual(removed, ['video']);
  assert.equal(senders.find(sender => sender.track?.kind === 'audio').track.id, 'a1');
});

test('sender synchronization reuses a compatible transceiver when media is enabled again', async () => {
  const sender = { track: null, replaced: null, async replaceTrack(value) { this.track = value; this.replaced = value; } };
  const transceiver = { sender, receiver: { track: { kind: 'video' } }, currentDirection: 'recvonly', direction: 'recvonly' };
  const pc = { getSenders: () => [sender], getTransceivers: () => [transceiver], addTrack() { assert.fail('should reuse transceiver'); }, removeTrack() {} };
  const camera = track('camera-2', 'video');
  await synchronizeLocalTracks(pc, { getTracks: () => [camera] });
  assert.equal(sender.track, camera);
  assert.equal(transceiver.direction, 'sendrecv');
});
