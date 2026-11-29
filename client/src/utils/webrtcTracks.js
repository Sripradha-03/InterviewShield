export async function synchronizeLocalTracks(pc, stream, onError = () => {}) {
  const currentTracks = stream?.getTracks().filter(track => track.readyState === 'live') || [];
  const senders = pc.getSenders();
  for (const sender of senders) {
    if (!sender.track) continue;
    const replacement = currentTracks.find(track => track.kind === sender.track.kind);
    if (!replacement) pc.removeTrack(sender);
    else if (replacement.id !== sender.track.id) await sender.replaceTrack(replacement).catch(onError);
  }
  for (const track of currentTracks) {
    if (senders.some(sender => sender.track?.kind === track.kind)) continue;
    const transceiver = pc.getTransceivers().find(item => !item.sender.track && item.currentDirection !== 'inactive' && item.receiver.track.kind === track.kind);
    if (transceiver) {
      if (transceiver.direction === 'recvonly') transceiver.direction = 'sendrecv';
      await transceiver.sender.replaceTrack(track).catch(onError);
    } else pc.addTrack(track, stream);
  }
}
