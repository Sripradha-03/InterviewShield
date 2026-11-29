import { useEffect, useRef, useState } from 'react';
import { ICE_SERVERS } from '../config/runtime';
import { mediaDebug, mediaDebugError } from '../utils/mediaDiagnostics';
import { synchronizeLocalTracks } from '../utils/webrtcTracks';

export function useWebRTC({ socket, role, stream, streamRevision = 0, peerPresent = false, active = true }) {
  const [remoteStream, setRemoteStream] = useState(null);
  const [connectionState, setConnectionState] = useState('new');
  const [iceConnectionState, setIceConnectionState] = useState('new');
  const [mediaStats, setMediaStats] = useState({ inboundAudioPackets: 0, inboundVideoPackets: 0, inboundVideoFrames: 0, outboundAudioPackets: 0, outboundVideoPackets: 0, outboundVideoFrames: 0 });
  const [error, setError] = useState('');
  const peerReady = useRef(false);
  const creatingOffer = useRef(false);
  const makingOffer = useRef(false);
  const ignoreOffer = useRef(false);
  const polite = role === 'recruiter';
  const renegotiationPending = useRef(false);
  const negotiationVersion = useRef(0);
  const iceRestartNeeded = useRef(false);
  const pendingCandidates = useRef([]);
  const createOfferRef = useRef(null);
  const syncTracksRef = useRef(null);
  const peerPresentRef = useRef(peerPresent);
  const streamRef = useRef(stream);
  peerPresentRef.current = peerPresent;
  streamRef.current = stream;

  useEffect(() => {
    if (!socket || !active) {
      setRemoteStream(null);
      setConnectionState(active ? 'new' : 'closed');
      return undefined;
    }
    if (typeof RTCPeerConnection === 'undefined') {
      setError('This browser does not support WebRTC media connections.');
      setConnectionState('failed');
      return undefined;
    }
    let disposed = false;
    peerReady.current = peerPresentRef.current;
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    setMediaStats({ inboundAudioPackets: 0, inboundVideoPackets: 0, inboundVideoFrames: 0, outboundAudioPackets: 0, outboundVideoPackets: 0, outboundVideoFrames: 0 });
    setConnectionState('connecting');
    setIceConnectionState(pc.iceConnectionState);
    setError('');
    mediaDebug('peer connection created', { role, iceServerCount: ICE_SERVERS.length });
    const received = new MediaStream();

    pc.ontrack = event => {
      if (disposed) return;
      mediaDebug('remote media track received', { role, kind: event.track.kind, readyState: event.track.readyState, enabled: event.track.enabled });
      const source = event.streams?.[0];
      if (source) setRemoteStream(source);
      else {
        if (!received.getTracks().some(track => track.id === event.track.id)) received.addTrack(event.track);
        setRemoteStream(new MediaStream(received.getTracks()));
      }
      event.track.addEventListener('ended', () => {
        const remaining = (source || received).getTracks().filter(track => track.readyState === 'live');
        mediaDebug('remote media track ended', { role, kind: event.track.kind, remainingTracks: remaining.map(track => track.kind) });
        if (remaining.length) setRemoteStream(new MediaStream(remaining));
        else setRemoteStream(null);
      }, { once: true });
    };
    pc.onicecandidate = event => {
      if (event.candidate && socket.connected) {
        mediaDebug('local ICE candidate sent', { role, candidateType: event.candidate.type || 'candidate' });
        socket.emit('webrtc:ice', { candidate: event.candidate });
      }
    };
    pc.onconnectionstatechange = () => {
      if (disposed) return;
      setConnectionState(pc.connectionState);
      mediaDebug('peer connection state changed', { role, state: pc.connectionState });
      if (pc.connectionState === 'failed') {
        setError('WebRTC media connection failed. Check firewall/NAT access and configure a TURN server if needed.');
        if (role === 'candidate' && peerReady.current) {
          try { iceRestartNeeded.current = true; pc.restartIce(); renegotiationPending.current = true; void createOfferRef.current?.(); } catch (cause) { mediaDebugError('ICE restart failed', cause); }
        }
      } else if (pc.connectionState === 'connected') setError('');
      else if (pc.connectionState === 'disconnected') setError('WebRTC media connection was interrupted. Reconnecting…');
    };
    pc.oniceconnectionstatechange = () => {
      if (disposed) return;
      setIceConnectionState(pc.iceConnectionState);
      mediaDebug('ICE connection state changed', { role, state: pc.iceConnectionState });
    };

    const statsTimer = window.setInterval(async () => {
      if (disposed || pc.signalingState === 'closed') return;
      try {
        const stats = await pc.getStats();
        const next = { inboundAudioPackets: 0, inboundVideoPackets: 0, inboundVideoFrames: 0, outboundAudioPackets: 0, outboundVideoPackets: 0, outboundVideoFrames: 0 };
        for (const report of stats.values()) {
          if (report.type === 'inbound-rtp' && !report.isRemote) {
            if (report.kind === 'audio' || report.mediaType === 'audio') next.inboundAudioPackets += report.packetsReceived || 0;
            if (report.kind === 'video' || report.mediaType === 'video') {
              next.inboundVideoPackets += report.packetsReceived || 0;
              next.inboundVideoFrames += report.framesDecoded || 0;
            }
          }
          if (report.type === 'outbound-rtp' && !report.isRemote) {
            if (report.kind === 'audio' || report.mediaType === 'audio') next.outboundAudioPackets += report.packetsSent || 0;
            if (report.kind === 'video' || report.mediaType === 'video') {
              next.outboundVideoPackets += report.packetsSent || 0;
              next.outboundVideoFrames += report.framesEncoded || 0;
            }
          }
        }
        setMediaStats(next);
        mediaDebug('WebRTC RTP statistics', { role, connectionState: pc.connectionState, iceConnectionState: pc.iceConnectionState, ...next });
      } catch (cause) { mediaDebugError('WebRTC statistics unavailable', cause); }
    }, 2000);

    const createOffer = async () => {
      const requestedVersion = ++negotiationVersion.current;
      renegotiationPending.current = true;
      const localTracksReady = streamRef.current?.getTracks().some(track => track.readyState === 'live');
      if (!localTracksReady || !peerReady.current || pc.signalingState !== 'stable' || creatingOffer.current || !socket.connected) return;
      creatingOffer.current = true;
      makingOffer.current = true;
      try {
        const offer = await pc.createOffer({ iceRestart: iceRestartNeeded.current });
        await pc.setLocalDescription(offer);
        if (socket.connected && pc.localDescription) {
          socket.emit('webrtc:offer', { description: pc.localDescription });
          renegotiationPending.current = negotiationVersion.current !== requestedVersion;
          iceRestartNeeded.current = false;
          mediaDebug('WebRTC offer sent', { role, signalingState: pc.signalingState });
        }
      } catch (cause) {
        setError('Could not start the WebRTC media connection. Retry the camera or reconnect to the session.');
        mediaDebugError('offer creation or delivery failed', cause);
      } finally { creatingOffer.current = false; makingOffer.current = false; }
    };
    createOfferRef.current = createOffer;
    pc.onnegotiationneeded = () => { void createOffer(); };

    const onReady = ({ role: peerRole } = {}) => {
      mediaDebug('authorized session peer ready', { role, peerRole });
      if (peerRole && peerRole !== role) {
        peerReady.current = true;
        void createOfferRef.current?.();
      }
    };
    const onOffer = async ({ description } = {}) => {
      if (description?.type !== 'offer') return;
      try {
        const collision = makingOffer.current || pc.signalingState !== 'stable';
        ignoreOffer.current = !polite && collision;
        if (ignoreOffer.current) return;
        if (collision && polite) await pc.setLocalDescription({ type: 'rollback' });
        await pc.setRemoteDescription(description);
        mediaDebug('remote offer applied', { role, signalingState: pc.signalingState });
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        if (socket.connected) {
          socket.emit('webrtc:answer', { description: pc.localDescription });
          mediaDebug('WebRTC answer sent', { role, signalingState: pc.signalingState });
        }
      } catch (cause) {
        setError('The recruiter could not complete WebRTC negotiation. Check the browser console and network/TURN settings.');
        mediaDebugError('offer handling failed', cause);
      }
    };
    const onAnswer = async ({ description } = {}) => {
      if (description?.type !== 'answer' || pc.signalingState !== 'have-local-offer') return;
      try {
        await pc.setRemoteDescription(description);
        ignoreOffer.current = false;
        mediaDebug('remote answer applied', { role, signalingState: pc.signalingState });
        await addPendingCandidates();
        if (renegotiationPending.current) void createOfferRef.current?.();
      } catch (cause) {
        setError('The candidate could not apply the WebRTC answer. Reconnect and retry.');
        mediaDebugError('answer handling failed', cause);
      }
    };
    const onIce = async ({ candidate } = {}) => {
      if (!candidate) return;
      if (ignoreOffer.current) return;
      if (!pc.remoteDescription) {
        pendingCandidates.current.push(candidate);
        mediaDebug('remote ICE candidate buffered', { role, pendingCount: pendingCandidates.current.length });
        return;
      }
      try {
        await pc.addIceCandidate(candidate);
        mediaDebug('remote ICE candidate applied', { role });
      } catch (cause) { mediaDebugError('remote ICE candidate rejected', cause); }
    };
    async function addPendingCandidates() {
      const candidates = pendingCandidates.current.splice(0);
      for (const candidate of candidates) {
        try { await pc.addIceCandidate(candidate); }
        catch (cause) { mediaDebugError('buffered ICE candidate rejected', cause); }
      }
    }
    const onOfferWithIce = async payload => { await onOffer(payload); if (pc.remoteDescription) await addPendingCandidates(); };

    const onPeerLeft = () => {
      peerReady.current = false;
      iceRestartNeeded.current = true;
      pendingCandidates.current = [];
      setRemoteStream(null);
      setConnectionState('disconnected');
      mediaDebug('authorized peer left session room', { role });
    };
    const onSocketDisconnect = () => {
      peerReady.current = false;
      iceRestartNeeded.current = true;
      pendingCandidates.current = [];
      setRemoteStream(null);
      setConnectionState('disconnected');
      mediaDebug('signaling socket disconnected', { role });
    };
    socket.on('session:peer-ready', onReady);
    socket.on('session:peer-left', onPeerLeft);
    socket.on('disconnect', onSocketDisconnect);
    socket.on('webrtc:offer', onOfferWithIce);
    socket.on('webrtc:answer', onAnswer);
    socket.on('webrtc:ice', onIce);
    syncTracksRef.current = () => {
      if (disposed) return;
      void synchronizeLocalTracks(pc, streamRef.current, cause => mediaDebugError('local track synchronization failed', cause));
    };
    syncTracksRef.current();

    return () => {
      disposed = true;
      socket.off('session:peer-ready', onReady);
      socket.off('session:peer-left', onPeerLeft);
      socket.off('disconnect', onSocketDisconnect);
      socket.off('webrtc:offer', onOfferWithIce);
      socket.off('webrtc:answer', onAnswer);
      socket.off('webrtc:ice', onIce);
      pc.ontrack = null;
      pc.onicecandidate = null;
      pc.onnegotiationneeded = null;
      pc.onconnectionstatechange = null;
      pc.oniceconnectionstatechange = null;
      pc.close();
      window.clearInterval(statsTimer);
      pendingCandidates.current = [];
      createOfferRef.current = null;
      syncTracksRef.current = null;
      mediaDebug('peer connection closed and signaling listeners removed', { role });
      setRemoteStream(null);
    };
  }, [socket, role, active]);

  useEffect(() => { syncTracksRef.current?.(); }, [streamRevision, stream]);
  useEffect(() => {
    if (peerPresent && active) {
      peerReady.current = true;
      void createOfferRef.current?.();
    }
  }, [peerPresent, active]);

  const mediaConnected = connectionState === 'connected' && (role === 'candidate'
    ? mediaStats.outboundVideoPackets > 0
    : mediaStats.inboundVideoPackets > 0 && mediaStats.inboundVideoFrames > 0);
  return { remoteStream, connectionState, iceConnectionState, mediaConnected, mediaStats, error };
}
