import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyFaceLandmarks } from '../src/utils/headPoseGaze.js';

test('head-pose and gaze classifier is safe when landmarks are unavailable', () => {
  assert.deepEqual(classifyFaceLandmarks([]), { headPose: 'Unavailable', gaze: 'Unavailable' });
});

test('head-pose and gaze utility does not emit monitoring events or risk values', () => {
  const result = classifyFaceLandmarks(new Array(264).fill(null));
  assert.deepEqual(Object.keys(result).sort(), ['gaze', 'headPose']);
  assert.equal('riskScore' in result, false);
});

test('deterministic landmarks classify forward and turned states without scoring fields', () => {
  const landmarks = new Array(478).fill(null).map(() => ({ x: 0.5, y: 0.5 }));
  landmarks[1] = { x: 0.5, y: 0.5 }; landmarks[10] = { x: 0.5, y: 0.35 }; landmarks[152] = { x: 0.5, y: 0.65 }; landmarks[234] = { x: 0.2, y: 0.5 }; landmarks[454] = { x: 0.8, y: 0.5 };
  landmarks[33] = { x: 0.2, y: 0.45 }; landmarks[133] = { x: 0.4, y: 0.45 }; landmarks[468] = { x: 0.3, y: 0.45 };
  landmarks[362] = { x: 0.6, y: 0.45 }; landmarks[263] = { x: 0.8, y: 0.45 }; landmarks[473] = { x: 0.7, y: 0.45 };
  assert.deepEqual(classifyFaceLandmarks(landmarks), { headPose: 'Facing forward', gaze: 'Looking near screen' });
  landmarks[1] = { x: 0.7, y: 0.5 };
  assert.equal(classifyFaceLandmarks(landmarks).headPose, 'Head turned');
});

test('invalid landmark coordinates remain unavailable instead of producing guesses', () => {
  const landmarks = new Array(478).fill(null).map(() => ({ x: 0.5, y: 0.5 }));
  landmarks[1] = { x: Number.NaN, y: 0.5 };
  assert.deepEqual(classifyFaceLandmarks(landmarks), { headPose: 'Unavailable', gaze: 'Unavailable' });
});
