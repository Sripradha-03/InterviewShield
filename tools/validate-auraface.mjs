import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const require = createRequire(new URL('../client/package.json', import.meta.url));
const ort = require('onnxruntime-node');
const sharp = require('sharp');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const modelDir = path.join(root, 'local-models', 'auraface-v1');
const detectorPath = path.join(modelDir, 'scrfd_10g_bnkps.onnx');
const recognizerPath = path.join(modelDir, 'glintr100.onnx');
const detectorSize = 640;
const detectionThreshold = 0.5;
const nmsThreshold = 0.4;
const detectorAnchorsPerLocation = 2;

const arcfaceTemplate = [
  [38.2946, 51.6963],
  [73.5318, 51.5014],
  [56.0252, 71.7366],
  [41.5493, 92.3655],
  [70.7299, 92.2041],
];

function usage() {
  console.log('Usage:');
  console.log('  node tools/validate-auraface.mjs --same-a <image> --same-b <image> --different <image>');
  console.log('');
  console.log('  Optional: --diagnostic-dir <outside-repository-directory>');
  console.log('Images are local only. The script reports raw cosine similarities and does not apply a threshold.');
}

function args() {
  const values = {};
  for (let i = 2; i < process.argv.length; i += 1) {
    if (process.argv[i] === '--help') return null;
    if (!process.argv[i].startsWith('--') || !process.argv[i + 1]) throw new Error(`Invalid argument near ${process.argv[i]}`);
    values[process.argv[i].slice(2)] = process.argv[i + 1];
    i += 1;
  }
  if (!values['same-a'] || !values['same-b'] || !values.different) throw new Error('same-a, same-b, and different are required.');
  return values;
}

export async function loadRgb(file) {
  try {
    const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    if (info.channels !== 3 || !info.width || !info.height) throw new Error('image must decode to three-channel RGB pixels');
    return { file, data, width: info.width, height: info.height };
  } catch (error) {
    throw new Error(`Could not decode ${file}: ${error.message}`);
  }
}

export async function loadRgbBuffer(buffer, label = 'image') {
  try {
    const { data, info } = await sharp(buffer, { limitInputPixels: 16_000_000 }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    if (info.channels !== 3 || !info.width || !info.height) throw new Error('image must decode to three-channel RGB pixels');
    return { file: label, data, width: info.width, height: info.height };
  } catch (error) {
    throw new Error(`Could not decode ${label}: ${error.message}`);
  }
}

async function resizeRgb(image, width, height) {
  const { data, info } = await sharp(image.data, { raw: { width: image.width, height: image.height, channels: 3 } })
    .resize({ width, height, fit: 'fill', kernel: 'linear' })
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

function paddedDetectorImage(image) {
  const ratio = image.height / image.width;
  const modelRatio = 1;
  let width;
  let height;
  if (ratio > modelRatio) {
    height = detectorSize;
    width = Math.round(height / ratio);
  } else {
    width = detectorSize;
    height = Math.round(width * ratio);
  }
  return resizeRgb(image, width, height).then(resized => {
    const padded = new Uint8Array(detectorSize * detectorSize * 3);
    for (let y = 0; y < height; y += 1) {
      padded.set(resized.data.subarray(y * width * 3, (y + 1) * width * 3), y * detectorSize * 3);
    }
    return { data: padded, width: detectorSize, height: detectorSize, scale: height / image.height };
  });
}

function rgbToNchw(data, width, height, mean, std) {
  const plane = width * height;
  const output = new Float32Array(plane * 3);
  for (let i = 0; i < plane; i += 1) {
    output[i] = (data[i * 3] - mean) / std;
    output[plane + i] = (data[i * 3 + 1] - mean) / std;
    output[plane * 2 + i] = (data[i * 3 + 2] - mean) / std;
  }
  return output;
}

function iou(a, b) {
  const left = Math.max(a[0], b[0]);
  const top = Math.max(a[1], b[1]);
  const right = Math.min(a[2], b[2]);
  const bottom = Math.min(a[3], b[3]);
  const intersection = Math.max(0, right - left) * Math.max(0, bottom - top);
  const areaA = Math.max(0, a[2] - a[0]) * Math.max(0, a[3] - a[1]);
  const areaB = Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
  return intersection / Math.max(1e-6, areaA + areaB - intersection);
}

function nms(detections) {
  const ordered = [...detections].sort((a, b) => b.score - a.score);
  const kept = [];
  while (ordered.length) {
    const current = ordered.shift();
    kept.push(current);
    for (let i = ordered.length - 1; i >= 0; i -= 1) {
      if (iou(current.box, ordered[i].box) > nmsThreshold) ordered.splice(i, 1);
    }
  }
  return kept;
}

export function decodeDetections(outputs, image, scale) {
  const scores = [outputs[0], outputs[1], outputs[2]];
  const boxes = [outputs[3], outputs[4], outputs[5]];
  const keypoints = [outputs[6], outputs[7], outputs[8]];
  const strides = [8, 16, 32];
  const candidates = [];
  for (let level = 0; level < strides.length; level += 1) {
    const stride = strides[level];
    const score = scores[level].data;
    const box = boxes[level].data;
    const kps = keypoints[level].data;
    const height = detectorSize / stride;
    const width = detectorSize / stride;
    for (let i = 0; i < score.length; i += 1) {
      if (score[i] < detectionThreshold) continue;
      const gridIndex = Math.floor(i / detectorAnchorsPerLocation);
      const cx = (gridIndex % width) * stride;
      const cy = Math.floor(gridIndex / width) * stride;
      const boxOffset = i * 4;
      const decodedBox = [
        cx - box[boxOffset] * stride,
        cy - box[boxOffset + 1] * stride,
        cx + box[boxOffset + 2] * stride,
        cy + box[boxOffset + 3] * stride,
      ].map(value => value / scale);
      const kpOffset = i * 10;
      const decodedKeypoints = [];
      for (let point = 0; point < 5; point += 1) {
        decodedKeypoints.push([
          (cx + kps[kpOffset + point * 2] * stride) / scale,
          (cy + kps[kpOffset + point * 2 + 1] * stride) / scale,
        ]);
      }
      candidates.push({ score: score[i], box: decodedBox, keypoints: decodedKeypoints });
    }
  }
  return nms(candidates).map(face => ({
    ...face,
    box: [
      Math.max(0, Math.min(image.width, face.box[0])),
      Math.max(0, Math.min(image.height, face.box[1])),
      Math.max(0, Math.min(image.width, face.box[2])),
      Math.max(0, Math.min(image.height, face.box[3])),
    ],
  }));
}

function similarityTransform(source, target) {
  const sourceMean = source.reduce((sum, point) => [sum[0] + point[0] / source.length, sum[1] + point[1] / source.length], [0, 0]);
  const targetMean = target.reduce((sum, point) => [sum[0] + point[0] / target.length, sum[1] + point[1] / target.length], [0, 0]);
  let dot = 0;
  let cross = 0;
  let sourceNorm = 0;
  for (let i = 0; i < source.length; i += 1) {
    const sx = source[i][0] - sourceMean[0];
    const sy = source[i][1] - sourceMean[1];
    const tx = target[i][0] - targetMean[0];
    const ty = target[i][1] - targetMean[1];
    dot += sx * tx + sy * ty;
    cross += sx * ty - sy * tx;
    sourceNorm += sx * sx + sy * sy;
  }
  const scale = Math.hypot(dot, cross) / sourceNorm;
  const angle = Math.atan2(cross, dot);
  const cos = Math.cos(angle) * scale;
  const sin = Math.sin(angle) * scale;
  return { cos, sin, tx: targetMean[0] - cos * sourceMean[0] + sin * sourceMean[1], ty: targetMean[1] - sin * sourceMean[0] - cos * sourceMean[1] };
}

export function warpAligned(image, landmarks) {
  const transform = similarityTransform(landmarks, arcfaceTemplate);
  const determinant = transform.cos * transform.cos + transform.sin * transform.sin;
  const output = new Uint8Array(112 * 112 * 3);
  for (let y = 0; y < 112; y += 1) {
    for (let x = 0; x < 112; x += 1) {
      const dx = x - transform.tx;
      const dy = y - transform.ty;
      const sourceX = (transform.cos * dx + transform.sin * dy) / determinant;
      const sourceY = (-transform.sin * dx + transform.cos * dy) / determinant;
      const outputOffset = (y * 112 + x) * 3;
      if (sourceX < 0 || sourceY < 0 || sourceX > image.width - 1 || sourceY > image.height - 1) continue;
      const sx = sourceX;
      const sy = sourceY;
      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const x1 = Math.min(image.width - 1, x0 + 1);
      const y1 = Math.min(image.height - 1, y0 + 1);
      const wx = sx - x0;
      const wy = sy - y0;
      for (let channel = 0; channel < 3; channel += 1) {
        const a = image.data[(y0 * image.width + x0) * 3 + channel];
        const b = image.data[(y0 * image.width + x1) * 3 + channel];
        const c = image.data[(y1 * image.width + x0) * 3 + channel];
        const d = image.data[(y1 * image.width + x1) * 3 + channel];
        output[outputOffset + channel] = Math.round(a * (1 - wx) * (1 - wy) + b * wx * (1 - wy) + c * (1 - wx) * wy + d * wx * wy);
      }
    }
  }
  return output;
}

export async function detect(detector, image) {
  const input = await paddedDetectorImage(image);
  const tensor = new ort.Tensor('float32', rgbToNchw(input.data, detectorSize, detectorSize, 127.5, 128), [1, 3, detectorSize, detectorSize]);
  const output = await detector.run({ [detector.inputNames[0]]: tensor });
  const values = detector.outputNames.map(name => output[name]);
  return decodeDetections(values, image, input.scale);
}

export async function embedding(recognizer, image, face) {
  const aligned = warpAligned(image, face.keypoints);
  const tensor = new ort.Tensor('float32', rgbToNchw(aligned, 112, 112, 127.5, 127.5), [1, 3, 112, 112]);
  const output = await recognizer.run({ [recognizer.inputNames[0]]: tensor });
  const raw = output[recognizer.outputNames[0]].data;
  const magnitude = Math.hypot(...raw);
  if (!Number.isFinite(magnitude) || magnitude === 0) throw new Error('recognizer returned an invalid embedding');
  return { vector: Float32Array.from(raw, value => value / magnitude), rawNorm: magnitude };
}

export function cosine(a, b) {
  return a.reduce((sum, value, index) => sum + value * b[index], 0);
}

export async function inspectImage(detector, file) {
  const image = await loadRgb(file);
  const faces = await detect(detector, image);
  if (faces.length !== 1) throw new Error(`${file}: expected exactly one face, found ${faces.length}`);
  return { image, face: faces[0] };
}

export async function inspectBuffer(detector, buffer, label = 'image') {
  const image = await loadRgbBuffer(buffer, label);
  const faces = await detect(detector, image);
  if (faces.length !== 1) throw new Error(`${label}: expected exactly one face, found ${faces.length}`);
  return { image, face: faces[0] };
}

export async function createSessions({ detector = detectorPath, recognizer = recognizerPath } = {}) {
  return {
    detector: await ort.InferenceSession.create(detector, { executionProviders: ['cpu'] }),
    recognizer: await ort.InferenceSession.create(recognizer, { executionProviders: ['cpu'] }),
  };
}

async function main() {
  const values = args();
  if (!values) { usage(); return; }
  const { detector, recognizer } = await createSessions();
  try {
    const sameA = await inspectImage(detector, values['same-a']);
    const sameB = await inspectImage(detector, values['same-b']);
    const different = await inspectImage(detector, values.different);
    const referenceEmbedding = await embedding(recognizer, sameA.image, sameA.face);
    const sameEmbedding = await embedding(recognizer, sameB.image, sameB.face);
    const differentEmbedding = await embedding(recognizer, different.image, different.face);
    if (values['diagnostic-dir']) {
      await fs.mkdir(values['diagnostic-dir'], { recursive: true });
      for (const [name, item] of [['same-a', sameA], ['same-b', sameB], ['different', different]]) {
        const aligned = warpAligned(item.image, item.face.keypoints);
        await sharp(aligned, { raw: { width: 112, height: 112, channels: 3 } }).jpeg({ quality: 95 }).toFile(path.join(values['diagnostic-dir'], `${name}-aligned.jpg`));
      }
    }
    console.log(JSON.stringify({
      threshold: 'unresolved',
      samePerson: { files: [values['same-a'], values['same-b']], similarity: cosine(referenceEmbedding.vector, sameEmbedding.vector) },
      differentPerson: { files: [values['same-a'], values.different], similarity: cosine(referenceEmbedding.vector, differentEmbedding.vector) },
      embeddingChecks: {
        referenceRawL2Norm: referenceEmbedding.rawNorm,
        sameRawL2Norm: sameEmbedding.rawNorm,
        differentRawL2Norm: differentEmbedding.rawNorm,
        normalizedL2Norms: [cosine(referenceEmbedding.vector, referenceEmbedding.vector), cosine(sameEmbedding.vector, sameEmbedding.vector), cosine(differentEmbedding.vector, differentEmbedding.vector)],
      },
      detections: { sameA: sameA.face, sameB: sameB.face, different: different.face },
      note: 'Raw cosine similarities only; two pairs cannot establish accuracy or a production threshold.',
    }, null, 2));
  } finally {
    await detector.release();
    await recognizer.release();
  }
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) main().catch(error => { console.error(error.message); process.exitCode = 1; });
