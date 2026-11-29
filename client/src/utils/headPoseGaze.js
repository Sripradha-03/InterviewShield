const FORWARD_YAW = 0.12;
const TILTED_PITCH = 0.14;
const GAZE_AWAY = 0.2;

function point(landmarks, index) { return landmarks?.[index] || null; }
function validPoint(value) { return value && Number.isFinite(value.x) && Number.isFinite(value.y); }
function horizontalRatio(iris, left, right) {
  if (!validPoint(iris) || !validPoint(left) || !validPoint(right) || Math.abs(right.x - left.x) < 0.001) return null;
  return (iris.x - left.x) / (right.x - left.x);
}

export function classifyFaceLandmarks(landmarks) {
  if (!Array.isArray(landmarks) || landmarks.length < 455) return { headPose: 'Unavailable', gaze: 'Unavailable' };
  const nose = point(landmarks, 1);
  const forehead = point(landmarks, 10);
  const chin = point(landmarks, 152);
  const leftSide = point(landmarks, 234);
  const rightSide = point(landmarks, 454);
  if (!validPoint(nose) || !validPoint(forehead) || !validPoint(chin) || !validPoint(leftSide) || !validPoint(rightSide)) return { headPose: 'Unavailable', gaze: 'Unavailable' };
  const width = Math.abs(rightSide.x - leftSide.x);
  const height = Math.abs(chin.y - forehead.y);
  if (width < 0.01 || height < 0.01) return { headPose: 'Unavailable', gaze: 'Unavailable' };
  const yaw = (nose.x - (leftSide.x + rightSide.x) / 2) / width;
  const pitch = (nose.y - (forehead.y + chin.y) / 2) / height;
  const headPose = Math.abs(yaw) > FORWARD_YAW ? 'Head turned' : Math.abs(pitch) > TILTED_PITCH ? 'Head tilted' : 'Facing forward';
  const leftEye = horizontalRatio(point(landmarks, 468), point(landmarks, 33), point(landmarks, 133));
  const rightEye = horizontalRatio(point(landmarks, 473), point(landmarks, 362), point(landmarks, 263));
  const gaze = leftEye === null || rightEye === null || Math.abs(((leftEye + rightEye) / 2) - 0.5) > GAZE_AWAY ? 'Gaze away' : 'Looking near screen';
  return { headPose, gaze };
}
